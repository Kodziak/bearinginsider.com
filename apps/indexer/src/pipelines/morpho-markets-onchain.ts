import { MORPHO_BLUE_ADDRESS, morphoSnapshotSchema, type MorphoSnapshot } from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq, sql } from 'drizzle-orm';
import type { Abi, ContractFunctionParameters } from 'viem';
import type { RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';
import { IRM_ABI, MORPHO_ABI, applyMarketOnchain, type MarketRead } from './morpho-onchain';

export const MORPHO_MARKETS_SOURCE = 'morpho';
const BATCH = 150;
/** An API snapshot younger than this means the API pipeline works again: it wins, we stand down. */
const API_FRESH_MS = 65 * 60_000;
/** Below this share of markets read, the overlay would mostly be the stale base: write nothing. */
const MIN_REFRESHED = 0.8;
const RETRY_PAUSE_MS = 45_000;
const ZERO = /^0x0+$/;

type Res = { status: 'success'; result: unknown } | { status: 'failure'; error: unknown };
type Market = MorphoSnapshot['markets'][number];

/** The query both Morpho market pipelines use to find the newest API-origin 'morpho' row. */
export const apiOriginMorpho = sql`${apiSnapshots.source} = ${MORPHO_MARKETS_SOURCE} and coalesce(${apiSnapshots.payload}->>'origin', 'api') <> 'onchain'`;

/**
 * Keeps the 'morpho' market snapshot fresh from chain state while the Morpho REST API is
 * unavailable. Market ids, token metadata, USD prices and reallocatable liquidity come from the
 * newest row (API or a previous on-chain one); totals, fee and rate at target are read from Morpho
 * Blue and the IRM through our RPC pool. Markets created after the API row are not listed.
 */
export class MorphoMarketsOnchainPipeline extends Pipeline {
  readonly name = 'morpho-markets-onchain';
  readonly intervalMs = 60 * 60_000;

  constructor(
    deps: PipelineDeps,
    private readonly pools: Map<number, RpcPool>,
  ) {
    super(deps);
  }

  async poll(): Promise<void> {
    const [api] = await this.db
      .select({ fetchedAt: apiSnapshots.fetchedAt })
      .from(apiSnapshots)
      .where(apiOriginMorpho)
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    if (api && Date.now() - api.fetchedAt.getTime() < API_FRESH_MS) return;
    if ((await this.snapshotAgeMs(MORPHO_MARKETS_SOURCE)) < this.intervalMs - 60_000) return;

    const [latest] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, MORPHO_MARKETS_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    if (!latest) return;
    const base = morphoSnapshotSchema.parse(latest.payload);

    const snapshot = await this.collect(base);
    await this.db
      .insert(apiSnapshots)
      .values({ source: MORPHO_MARKETS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      { pipeline: this.name, onchain: snapshot.onchain },
      'on-chain market snapshot stored',
    );
  }

  /** Read every market and overlay it on `base`. Touches no database. */
  async collect(base: MorphoSnapshot, nowMs = Date.now()): Promise<MorphoSnapshot> {
    const nowSec = BigInt(Math.floor(nowMs / 1000));
    const byChain = new Map<number, Market[]>();
    for (const m of base.markets) {
      const id = m.config.chain_id;
      if (!MORPHO_BLUE_ADDRESS[id] || !this.pools.has(id)) continue;
      byChain.set(id, [...(byChain.get(id) ?? []), m]);
    }

    const reads = new Map<string, MarketRead>();
    const keyOf = (m: Market) => `${m.config.chain_id}:${m.config.market_id.toLowerCase()}`;
    for (let pass = 0; pass < 2; pass++) {
      const pending = [...byChain].filter(([, ms]) => !ms.every((m) => reads.has(keyOf(m))));
      if (!pending.length) break;
      if (pass > 0) await Bun.sleep(RETRY_PAUSE_MS);
      for (const [chainId, markets] of pending) {
        try {
          for (const r of (await this.readChain(chainId, markets)).values())
            reads.set(keyOf(r.m), r.read);
        } catch (err) {
          this.logger.warn({ chainId, pass, err: String(err).slice(0, 200) }, 'chain read failed');
        }
      }
    }

    let refreshed = 0;
    const markets = base.markets.map((m) => {
      const read = reads.get(keyOf(m));
      if (!read) return m;
      refreshed++;
      return { ...m, ...applyMarketOnchain(m, read, nowSec) };
    });
    if (refreshed < base.markets.length * MIN_REFRESHED)
      throw new Error(`morpho markets on-chain: only ${refreshed}/${base.markets.length} read`);

    const b = base as MorphoSnapshot & { baseFetchedAt?: string; priceAsOf?: string };
    return morphoSnapshotSchema.parse({
      ...base,
      fetchedAt: new Date(nowMs).toISOString(),
      markets,
      origin: 'onchain',
      onchainAt: new Date(nowMs).toISOString(),
      baseFetchedAt: b.baseFetchedAt ?? base.fetchedAt,
      priceAsOf: b.priceAsOf ?? base.fetchedAt,
      onchain: { refreshed, kept: base.markets.length - refreshed },
    });
  }

  private async multicall(
    chainId: number,
    contracts: ContractFunctionParameters[],
  ): Promise<Res[]> {
    const out: Res[] = [];
    for (let i = 0; i < contracts.length; i += BATCH) {
      const res = await this.pools.get(chainId)!.call(
        'any',
        (c) =>
          c.multicall({
            contracts: contracts.slice(i, i + BATCH),
            allowFailure: true,
            batchSize: 1_000_000,
          }),
        { maxAttempts: 4 },
      );
      out.push(...(res as Res[]));
    }
    return out;
  }

  private async readChain(
    chainId: number,
    markets: Market[],
  ): Promise<Map<string, { m: Market; read: MarketRead }>> {
    const morpho = MORPHO_BLUE_ADDRESS[chainId]!;
    const block = await this.pools.get(chainId)!.call('any', (c) => c.getBlockNumber(), {
      maxAttempts: 4,
    });
    const a = await this.multicall(
      chainId,
      markets.map(
        (m) =>
          ({
            address: morpho,
            abi: MORPHO_ABI as Abi,
            functionName: 'market',
            args: [m.config.market_id],
          }) as ContractFunctionParameters,
      ),
    );
    const states = markets.map((m, i) => {
      const r = a[i]!;
      if (r.status !== 'success') return null;
      const [tsa, tss, tba, tbs, lu, fee] = r.result as readonly bigint[];
      return {
        totalSupplyAssets: tsa!,
        totalSupplyShares: tss!,
        totalBorrowAssets: tba!,
        totalBorrowShares: tbs!,
        lastUpdate: lu!,
        fee: fee!,
      };
    });

    // IRM: view rate (for accrual) and stored rate at target, for markets with an IRM.
    const withIrm = markets
      .map((m, i) => ({ m, s: states[i] }))
      .filter((x) => x.s && !ZERO.test(x.m.config.irm_address));
    const b = await this.multicall(
      chainId,
      withIrm.flatMap(({ m, s }) => {
        const params = {
          loanToken: m.config.loan_token,
          collateralToken: m.config.collateral_token,
          oracle: m.config.oracle_address,
          irm: m.config.irm_address,
          lltv: BigInt(m.config.lltv_wad),
        };
        return [
          {
            address: m.config.irm_address,
            abi: IRM_ABI as Abi,
            functionName: 'borrowRateView',
            args: [params, s],
          },
          {
            address: m.config.irm_address,
            abi: IRM_ABI as Abi,
            functionName: 'rateAtTarget',
            args: [m.config.market_id],
          },
        ] as ContractFunctionParameters[];
      }),
    );
    const irm = new Map<Market, { borrowRate: bigint | null; rateAtTarget: bigint | null }>();
    withIrm.forEach(({ m }, i) => {
      const big = (r: Res | undefined) =>
        r?.status === 'success' && typeof r.result === 'bigint' ? r.result : null;
      irm.set(m, { borrowRate: big(b[2 * i]), rateAtTarget: big(b[2 * i + 1]) });
    });

    const out = new Map<string, { m: Market; read: MarketRead }>();
    markets.forEach((m, i) => {
      const state = states[i];
      if (!state) return;
      const r = irm.get(m);
      // A market with an IRM whose view rate failed cannot be accrued: keep its base values.
      if (!ZERO.test(m.config.irm_address) && r?.borrowRate == null) return;
      out.set(m.config.market_id, {
        m,
        read: {
          state,
          borrowRate: r?.borrowRate ?? null,
          rateAtTarget: r?.rateAtTarget ?? null,
          block,
        },
      });
    });
    return out;
  }
}
