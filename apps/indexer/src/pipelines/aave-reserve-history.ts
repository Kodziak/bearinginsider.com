import {
  INK_CHAIN_ID,
  TYDRO_INK,
  lastBlockAtOrBefore,
  buildReserveSample,
  firstBlockWhere,
  floorToDay,
  floorToHour,
} from '@bearing/core';
import { aaveReserveSamples, pipelineState } from '@bearing/db';
import { eq, min, sql } from 'drizzle-orm';
import type { Address, PublicClient } from 'viem';
import { dataProviderAbi, inkClient, oracleAbi, providerAbi, type Counter } from './aave-markets';
import { Pipeline } from './base';

/**
 * Per-reserve history for Tydro (Aave v3 on Ink): supplied, borrowed, supply/borrow APY, price and
 * utilization, read on-chain at one block per sample (archive RPC state reads, sequential).
 *
 * Forward: one sample per UTC hour at the latest block. Backfill: one sample per UTC day at 00:00,
 * newest first, back to the day the pool was deployed, CHUNK_DAYS per run. The deployment block
 * and the backfill cursor live in pipeline_state.metadata so a restart resumes where it stopped.
 */
const CHAIN_ID = INK_CHAIN_ID;
const CHUNK_DAYS = 30;
/** A run stops starting new backfill days after this long, whatever the chunk size. */
const RUN_BUDGET_MS = 45_000;
const DAY_S = 86_400;
const INK_BLOCK_SEC = 1;

interface Meta {
  deployBlock?: number;
  /** Unix seconds (UTC midnight) of the next backfill day to sample, going backwards. */
  backfillNext?: number;
  backfillDone?: boolean;
}

interface Row {
  chainId: number;
  asset: string;
  hour: Date;
  blockNumber: number;
  supplied: number;
  borrowed: number;
  supplyApy: number;
  borrowApy: number;
  priceUsd: number | null;
  utilization: number;
}

export class AaveReserveHistoryPipeline extends Pipeline {
  readonly name = 'aave-reserve-history';
  readonly intervalMs = 5 * 60_000;
  private backfillPending = false;

  /** Keep going quickly while the backfill has days left. */
  override nextDelayMs(): number {
    return this.backfillPending ? 30_000 : this.intervalMs;
  }

  async poll(): Promise<void> {
    const counter: Counter = { rpc: 0, http: 0 };
    const client = inkClient(counter);
    const meta = await this.loadMeta();
    const head = await client.getBlock();
    const headTs = Number(head.timestamp);

    // Forward: the sample for the current UTC hour, once.
    const hour = floorToHour(headTs);
    const [latestRow] = await this.db
      .select({ latest: sql<Date | null>`max(${aaveReserveSamples.hour})` })
      .from(aaveReserveSamples)
      .where(eq(aaveReserveSamples.chainId, CHAIN_ID));
    const latest = latestRow?.latest;
    const latestTs = latest ? new Date(latest).getTime() / 1000 : 0;
    if (latestTs < hour) {
      const rows = await this.sample(client, head.number, hour);
      await this.store(rows);
      this.logger.info(
        { pipeline: this.name, hour: new Date(hour * 1000).toISOString(), reserves: rows.length },
        'forward sample stored',
      );
    }

    if (!meta.backfillDone) await this.backfill(client, meta, head.number, headTs);
    this.backfillPending = !meta.backfillDone;
    this.logger.debug({ pipeline: this.name, rpcRequests: counter.rpc }, 'cycle requests');
  }

  private async backfill(
    client: PublicClient,
    meta: Meta,
    headBlock: bigint,
    headTs: number,
  ): Promise<void> {
    const started = Date.now();
    if (meta.deployBlock === undefined) {
      meta.deployBlock = Number(await findDeployBlock(client, headBlock));
      await this.saveMeta({ deployBlock: meta.deployBlock });
      this.logger.info({ pipeline: this.name, deployBlock: meta.deployBlock }, 'pool deploy found');
    }
    const deployBlock = BigInt(meta.deployBlock);
    const deployTs = Number((await client.getBlock({ blockNumber: deployBlock })).timestamp);
    const firstDay = floorToDay(deployTs);

    if (meta.backfillNext === undefined) {
      // First run: resume below the oldest stored sample, else from yesterday.
      const [oldestRow] = await this.db
        .select({ oldest: min(aaveReserveSamples.hour) })
        .from(aaveReserveSamples)
        .where(eq(aaveReserveSamples.chainId, CHAIN_ID));
      const oldest = oldestRow?.oldest;
      const oldestTs: number = oldest ? new Date(oldest).getTime() / 1000 : headTs;
      const oldestDay = floorToDay(oldestTs);
      meta.backfillNext = oldestDay === oldestTs ? oldestDay - DAY_S : oldestDay;
    }

    let guess: bigint | undefined;
    let done = 0;
    let stored = 0;
    while (
      meta.backfillNext >= firstDay &&
      done < CHUNK_DAYS &&
      Date.now() - started < RUN_BUDGET_MS
    ) {
      const day: number = meta.backfillNext;
      const block =
        day <= deployTs
          ? deployBlock
          : await lastBlockAtOrBefore(
              day,
              async (n) => Number((await client.getBlock({ blockNumber: n })).timestamp),
              deployBlock,
              headBlock,
              guess ?? headBlock - BigInt(Math.ceil((headTs - day) / INK_BLOCK_SEC)),
            );
      guess = block - BigInt(DAY_S / INK_BLOCK_SEC);
      try {
        const rows = await this.sample(client, block, day);
        await this.store(rows);
        stored += rows.length;
      } catch (err) {
        // A failed day must not skip history silently: stop here and retry next run.
        throw new Error(
          `backfill ${new Date(day * 1000).toISOString().slice(0, 10)} @${block}: ${
            err instanceof Error ? err.message : String(err)
          }`,
          { cause: err },
        );
      }
      meta.backfillNext = day - DAY_S;
      done += 1;
      await this.saveMeta({ backfillNext: meta.backfillNext });
    }
    if (meta.backfillNext < firstDay) {
      meta.backfillDone = true;
      await this.saveMeta({ backfillDone: true });
    }
    this.logger.info(
      {
        pipeline: this.name,
        days: done,
        rows: stored,
        next: new Date(meta.backfillNext * 1000).toISOString().slice(0, 10),
        done: !!meta.backfillDone,
      },
      'backfill chunk',
    );
  }

  /**
   * All reserves at `block` as rows labelled `hourTs`. Reserves, decimals and prices are read at
   * that block, so a reserve listed later simply has no row. An empty list (pool not set up yet)
   * yields no rows.
   */
  async sample(client: PublicClient, block: bigint, hourTs: number): Promise<Row[]> {
    const provider = TYDRO_INK.addressesProvider as Address;
    const [dpRes, oracleRes] = await client.multicall({
      contracts: [
        { address: provider, abi: providerAbi, functionName: 'getPoolDataProvider' },
        { address: provider, abi: providerAbi, functionName: 'getPriceOracle' },
      ],
      allowFailure: true,
      blockNumber: block,
    });
    if (dpRes.status !== 'success') return [];
    const dataProvider = dpRes.result as Address;
    const oracle = oracleRes.status === 'success' ? (oracleRes.result as Address) : null;

    const [tokensRes, unitRes] = (await client.multicall({
      contracts: [
        { address: dataProvider, abi: dataProviderAbi, functionName: 'getAllReservesTokens' },
        ...(oracle
          ? ([{ address: oracle, abi: oracleAbi, functionName: 'BASE_CURRENCY_UNIT' }] as const)
          : []),
      ] as never,
      allowFailure: true,
      blockNumber: block,
    })) as Array<{ status: string; result?: unknown } | undefined>;
    const tokens =
      tokensRes?.status === 'success'
        ? (tokensRes.result as readonly { symbol: string; tokenAddress: Address }[])
        : [];
    if (tokens.length === 0) return [];
    const unit = unitRes?.status === 'success' ? (unitRes.result as bigint) : null;

    const res = (await client.multicall({
      contracts: tokens.flatMap((t) => {
        const dp = { address: dataProvider, abi: dataProviderAbi, args: [t.tokenAddress] } as const;
        return [
          { ...dp, functionName: 'getReserveConfigurationData' },
          { ...dp, functionName: 'getReserveData' },
          oracle
            ? {
                address: oracle,
                abi: oracleAbi,
                functionName: 'getAssetPrice',
                args: [t.tokenAddress],
              }
            : { ...dp, functionName: 'getPaused' },
        ] as const;
      }) as never,
      allowFailure: true,
      blockNumber: block,
    })) as Array<{ status: string; result?: unknown }>;

    const rows: Row[] = [];
    tokens.forEach((t, i) => {
      const cfg = res[i * 3];
      const data = res[i * 3 + 1];
      const price = res[i * 3 + 2];
      if (cfg?.status !== 'success' || data?.status !== 'success') return;
      const d = data.result as readonly bigint[];
      const sampleValues = buildReserveSample({
        decimals: Number((cfg.result as readonly bigint[])[0]),
        totalAToken: d[2]!,
        totalVariableDebt: d[4]!,
        liquidityRate: d[5]!,
        variableBorrowRate: d[6]!,
        priceRaw: oracle && price?.status === 'success' ? (price.result as bigint) : null,
        baseCurrencyUnit: unit,
      });
      rows.push({
        chainId: CHAIN_ID,
        asset: t.tokenAddress.toLowerCase(),
        hour: new Date(hourTs * 1000),
        blockNumber: Number(block),
        ...sampleValues,
      });
    });
    return rows;
  }

  private async store(rows: Row[]): Promise<void> {
    if (rows.length === 0) return;
    await this.db.insert(aaveReserveSamples).values(rows).onConflictDoNothing();
  }

  private async loadMeta(): Promise<Meta> {
    const [row] = await this.db
      .select({ metadata: pipelineState.metadata })
      .from(pipelineState)
      .where(eq(pipelineState.name, this.name));
    return (row?.metadata ?? {}) as Meta;
  }

  /** Merge `patch` into pipeline_state.metadata (creating the row if the first cycle has not). */
  private async saveMeta(patch: Meta): Promise<void> {
    const json = JSON.stringify(patch);
    await this.db
      .insert(pipelineState)
      .values({ name: this.name, metadata: patch as Record<string, unknown> })
      .onConflictDoUpdate({
        target: pipelineState.name,
        set: { metadata: sql`${pipelineState.metadata} || ${json}::jsonb` },
      });
  }
}

/** First block at which the Tydro pool proxy has code (binary search on eth_getCode). */
export async function findDeployBlock(client: PublicClient, head: bigint): Promise<bigint> {
  return firstBlockWhere(
    async (n) => {
      const code = await client.getCode({
        address: TYDRO_INK.pool as Address,
        blockNumber: n,
      });
      return !!code && code !== '0x';
    },
    0n,
    head,
  );
}
