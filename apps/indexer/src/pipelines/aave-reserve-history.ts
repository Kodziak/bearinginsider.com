import {
  AAVE_MARKETS,
  INK_CHAIN_ID,
  type AaveMarketDef,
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
 *
 * Samples are keyed by chain and asset, so every Tydro pool is sampled as long as no asset sits in
 * two of them; `store` refuses a batch where one does.
 */
const CHAIN_ID = INK_CHAIN_ID;
const CHUNK_DAYS = 30;
/** A run stops starting new backfill days after this long, whatever the chunk size. */
const RUN_BUDGET_MS = 45_000;
const DAY_S = 86_400;
const INK_BLOCK_SEC = 1;

const TYDRO_POOLS = AAVE_MARKETS.filter((m) => m.protocol === 'tydro');

interface Cursor {
  deployBlock?: number;
  /** Unix seconds (UTC midnight) of the next backfill day to sample, going backwards. */
  backfillNext?: number;
  backfillDone?: boolean;
}

/** The main pool's cursor sits at the top level (as stored since launch), the others under `pools`. */
interface Meta extends Cursor {
  pools?: Record<string, Cursor>;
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
      const rows: Row[] = [];
      for (const pool of TYDRO_POOLS)
        rows.push(...(await this.sample(client, head.number, hour, pool)));
      await this.store(rows);
      this.logger.info(
        { pipeline: this.name, hour: new Date(hour * 1000).toISOString(), reserves: rows.length },
        'forward sample stored',
      );
    }

    this.backfillPending = false;
    for (const pool of TYDRO_POOLS) {
      const main = pool === TYDRO_POOLS[0];
      const cursor = main ? meta : { ...meta.pools?.[pool.key] };
      const save = main
        ? (patch: Cursor) => this.saveMeta(patch)
        : async (patch: Cursor) => {
            // The merge in saveMeta is one level deep, so the whole `pools` object is written.
            meta.pools = { ...meta.pools, [pool.key]: { ...cursor, ...patch } };
            await this.saveMeta({ pools: meta.pools });
          };
      if (!cursor.backfillDone)
        await this.backfill(client, pool, cursor, save, head.number, headTs);
      if (!cursor.backfillDone) this.backfillPending = true;
    }
    this.logger.debug({ pipeline: this.name, rpcRequests: counter.rpc }, 'cycle requests');
  }

  private async backfill(
    client: PublicClient,
    pool: AaveMarketDef,
    meta: Cursor,
    save: (patch: Cursor) => Promise<void>,
    headBlock: bigint,
    headTs: number,
  ): Promise<void> {
    const started = Date.now();
    if (meta.deployBlock === undefined) {
      meta.deployBlock = Number(await findDeployBlock(client, headBlock, pool.pool as Address));
      await save({ deployBlock: meta.deployBlock });
      this.logger.info(
        { pipeline: this.name, pool: pool.key, deployBlock: meta.deployBlock },
        'pool deploy found',
      );
    }
    const deployBlock = BigInt(meta.deployBlock);
    const deployTs = Number((await client.getBlock({ blockNumber: deployBlock })).timestamp);
    const firstDay = floorToDay(deployTs);

    if (meta.backfillNext === undefined) {
      // First run: resume below the oldest stored sample, else from yesterday.
      // Only the main pool has samples from before its cursor was stored.
      const [oldestRow] =
        pool === TYDRO_POOLS[0]
          ? await this.db
              .select({ oldest: min(aaveReserveSamples.hour) })
              .from(aaveReserveSamples)
              .where(eq(aaveReserveSamples.chainId, CHAIN_ID))
          : [];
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
        const rows = await this.sample(client, block, day, pool);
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
      await save({ backfillNext: meta.backfillNext });
    }
    if (meta.backfillNext < firstDay) {
      meta.backfillDone = true;
      await save({ backfillDone: true });
    }
    this.logger.info(
      {
        pipeline: this.name,
        pool: pool.key,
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
  async sample(
    client: PublicClient,
    block: bigint,
    hourTs: number,
    pool: AaveMarketDef,
  ): Promise<Row[]> {
    const provider = pool.addressesProvider as Address;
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
    if (new Set(rows.map((r) => r.asset)).size !== rows.length)
      throw new Error(
        'aave-reserve-history: one asset in two Tydro pools, samples need a pool key',
      );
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

/** First block at which a pool proxy has code (binary search on eth_getCode). */
export async function findDeployBlock(
  client: PublicClient,
  head: bigint,
  pool: Address,
): Promise<bigint> {
  return firstBlockWhere(
    async (n) => {
      const code = await client.getCode({
        address: pool,
        blockNumber: n,
      });
      return !!code && code !== '0x';
    },
    0n,
    head,
  );
}
