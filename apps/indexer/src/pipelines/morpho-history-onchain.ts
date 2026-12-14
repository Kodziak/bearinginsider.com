import {
  borrowApyAt,
  borrowRateAt,
  isAdaptiveCurveIrm,
  morphoHistorySnapshotSchema,
  morphoSnapshotSchema,
  supplyApyAt,
  MORPHO_BLUE_ADDRESS,
  type MorphoHistorySnapshot,
  type MorphoSnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq } from 'drizzle-orm';
import { parseAbi, type Abi, type ContractFunctionParameters } from 'viem';
import type { RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';
import { apiOriginMorpho, MORPHO_MARKETS_SOURCE } from './morpho-markets-onchain';
import {
  IRM_ABI,
  MORPHO_ABI,
  accrueMarket,
  adaptedRateAtTarget,
  type MarketState,
} from './morpho-onchain';

export const MORPHO_HISTORY_SOURCE = 'morpho:history';
const HOUR_S = 3_600;
const WINDOW_S = 7 * 24 * HOUR_S;
const API_FRESH_MS = 65 * 60_000;
const RETRY_PAUSE_MS = 20_000;
const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';
const MULTICALL3_ABI = parseAbi(['function getCurrentBlockTimestamp() view returns (uint256)']);
export const ONCHAIN_APY_WINDOW = 'rate at each hourly block, read on-chain';

type Market = MorphoSnapshot['markets'][number];
type Series = MorphoHistorySnapshot['markets'][number];
type Point = Series['points'][number];
type Res = { status: 'success'; result: unknown } | { status: 'failure'; error: unknown };

/**
 * One hourly sample from raw reads; APYs only for the verified AdaptiveCurveIrm. Totals are accrued
 * from the market's last update to the block time at the curve rate, as Morpho Blue would.
 */
export function pointOf(
  m: { chainId: number; irm: string },
  stored: MarketState,
  storedRateAtTarget: bigint | null,
  ts: number,
): Point {
  const verified = isAdaptiveCurveIrm(m.chainId, m.irm) && storedRateAtTarget !== null;
  const u0 =
    stored.totalSupplyAssets > 0n
      ? Math.min(1, Number(stored.totalBorrowAssets) / Number(stored.totalSupplyAssets))
      : 0;
  const s = verified
    ? accrueMarket(
        stored,
        BigInt(
          Math.round(
            borrowRateAt(
              u0,
              Number(adaptedRateAtTarget(storedRateAtTarget!, stored, BigInt(ts))) / 1e18,
            ) * 1e18,
          ),
        ),
        BigInt(ts),
      )
    : stored;
  const supply = Number(s.totalSupplyAssets);
  const u = supply > 0 ? Math.min(1, Number(s.totalBorrowAssets) / supply) : null;
  const curve = verified && u !== null;
  const rate = curve
    ? Number(adaptedRateAtTarget(storedRateAtTarget!, stored, BigInt(ts))) / 1e18
    : 0;
  const fee = Number(s.fee) / 1e18;
  return {
    timestamp: ts,
    total_supply_assets: s.totalSupplyAssets.toString(),
    total_borrow_assets: s.totalBorrowAssets.toString(),
    borrow_apy: curve ? borrowApyAt(u!, rate) : null,
    supply_apy: curve ? supplyApyAt(u!, rate, fee) : null,
  };
}

/** Insert a sample in time order; a sample for a timestamp already held replaces it. */
export function mergePoint(points: Point[], p: Point): Point[] {
  const out = points.filter((x) => x.timestamp !== p.timestamp);
  out.push(p);
  return out.sort((a, b) => a.timestamp - b.timestamp);
}

/** Whole hours after the one `after` stands for, up to `now`, at most the last 7 days. */
export function hoursToRead(after: number | null, nowS: number): number[] {
  const end = Math.floor(nowS / HOUR_S) * HOUR_S;
  // A sample lands within seconds of its hour, on either side: round it to the hour it stands for.
  const from = Math.max(
    end - WINDOW_S + HOUR_S,
    after === null ? 0 : Math.round(after / HOUR_S) * HOUR_S + HOUR_S,
  );
  const out: number[] = [];
  for (let t = from; t <= end; t += HOUR_S) out.push(t);
  return out;
}

/**
 * Seven days of hourly market samples (utilization, borrow and supply APY) rebuilt from chain
 * state while the Morpho REST API is unavailable: Morpho Blue market(id) and the IRM's stored rate
 * at target, read at the block nearest each whole hour through archive RPCs. Same source and shape
 * as the API's history, so the web needs no second path. Each run appends the hours since the last
 * on-chain row; an API row is replaced whole, because its APYs are 24 h trailing averages.
 */
export class MorphoHistoryOnchainPipeline extends Pipeline {
  readonly name = 'morpho-history-onchain';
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
    if ((await this.snapshotAgeMs(MORPHO_HISTORY_SOURCE)) < this.intervalMs - 60_000) return;

    const latest = async (source: string) =>
      (
        await this.db
          .select({ payload: apiSnapshots.payload })
          .from(apiSnapshots)
          .where(eq(apiSnapshots.source, source))
          .orderBy(desc(apiSnapshots.fetchedAt))
          .limit(1)
      )[0]?.payload;
    const marketsRow = await latest(MORPHO_MARKETS_SOURCE);
    if (!marketsRow) return;
    const markets = morphoSnapshotSchema.parse(marketsRow).markets;
    const prevRow = await latest(MORPHO_HISTORY_SOURCE);
    const prev = prevRow ? morphoHistorySnapshotSchema.safeParse(prevRow) : null;
    const base = prev?.success && prev.data.origin === 'onchain' ? prev.data : null;

    const payload = await this.collect(markets, base);
    await this.db
      .insert(apiSnapshots)
      .values({ source: MORPHO_HISTORY_SOURCE, status: 200, payload });
    this.logger.info(
      { pipeline: this.name, markets: payload.markets.length, read: payload.onchain },
      'on-chain history stored',
    );
  }

  /** Read the missing hours and merge them into `base`. Touches no database. */
  async collect(
    markets: Market[],
    base: MorphoHistorySnapshot | null,
    nowMs = Date.now(),
  ): Promise<MorphoHistorySnapshot> {
    const nowS = Math.floor(nowMs / 1000);
    const key = (chainId: number, id: string) => `${chainId}:${id.toLowerCase()}`;
    const series = new Map<string, Point[]>();
    for (const s of base?.markets ?? []) series.set(key(s.chain_id, s.market_id), [...s.points]);

    const byChain = new Map<number, Market[]>();
    for (const m of markets) {
      const c = m.config.chain_id;
      if (!MORPHO_BLUE_ADDRESS[c] || !this.pools.has(c)) continue;
      byChain.set(c, [...(byChain.get(c) ?? []), m]);
    }

    let read = 0;
    let failed = 0;
    for (const [chainId, list] of byChain) {
      // Newest sample on this chain: a market listed later starts from there, not a full backfill.
      const last = Math.max(
        0,
        ...list.map((m) => series.get(key(chainId, m.config.market_id))?.at(-1)?.timestamp ?? 0),
      );
      const hours = hoursToRead(last || null, nowS);
      if (!hours.length) continue;
      try {
        const blocks = await this.blocksAt(chainId, hours);
        // Public archive RPCs throttle in bursts: failed hours get one more try after a pause.
        let pending = blocks;
        for (let pass = 0; pass < 2 && pending.length; pass++) {
          if (pass > 0) await Bun.sleep(RETRY_PAUSE_MS);
          const again: bigint[] = [];
          for (const block of pending) {
            try {
              for (const [m, p] of await this.readAt(chainId, list, block)) {
                const k = key(chainId, m.config.market_id);
                series.set(k, mergePoint(series.get(k) ?? [], p));
              }
              read++;
            } catch (err) {
              again.push(block);
              this.logger.debug(
                { chainId, block: String(block), pass, err: String(err).slice(0, 200) },
                'hour read failed',
              );
            }
          }
          pending = again;
        }
        failed += pending.length;
      } catch (err) {
        this.logger.warn({ chainId, err: String(err).slice(0, 200) }, 'chain history failed');
      }
    }
    if (read === 0 && failed > 0) throw new Error('morpho history on-chain: no hour read');

    const cutoff = nowS - WINDOW_S;
    return morphoHistorySnapshotSchema.parse({
      source: 'morpho-read-api',
      origin: 'onchain',
      fetchedAt: new Date(nowMs).toISOString(),
      lookback: 'seven_days',
      apyWindow: ONCHAIN_APY_WINDOW,
      onchain: { read, failed },
      markets: markets
        .map((m) => ({
          chain_id: m.config.chain_id,
          market_id: m.config.market_id,
          points: (series.get(key(m.config.chain_id, m.config.market_id)) ?? []).filter(
            (p) => p.timestamp >= cutoff,
          ),
        }))
        .filter((s) => s.points.length > 0),
    });
  }

  /** Block numbers near each timestamp, interpolated between the head and a block a week back. */
  private async blocksAt(chainId: number, hours: number[]): Promise<bigint[]> {
    const pool = this.pools.get(chainId)!;
    const head = await pool.call('any', (c) => c.getBlock(), { maxAttempts: 4 });
    const probe = await pool.call(
      'archive',
      async (c) => {
        // Estimate a week back from a sample, then read that block for its real timestamp.
        const sample = await c.getBlock({ blockNumber: head.number - 10_000n });
        const perBlock = Number(head.timestamp - sample.timestamp) / 10_000;
        const back = BigInt(Math.ceil((WINDOW_S + 2 * HOUR_S) / perBlock));
        return c.getBlock({ blockNumber: head.number > back ? head.number - back : 1n });
      },
      { maxAttempts: 4 },
    );
    const t0 = Number(probe.timestamp);
    const t1 = Number(head.timestamp);
    const span = Number(head.number - probe.number);
    return hours
      .filter((t) => t <= t1)
      .map((t) => probe.number + BigInt(Math.max(0, Math.round(((t - t0) / (t1 - t0)) * span))));
  }

  private async readAt(chainId: number, list: Market[], blockNumber: bigint) {
    const morpho = MORPHO_BLUE_ADDRESS[chainId]!;
    const contracts: ContractFunctionParameters[] = [
      { address: MULTICALL3, abi: MULTICALL3_ABI as Abi, functionName: 'getCurrentBlockTimestamp' },
      ...list.flatMap(
        (m) =>
          [
            {
              address: morpho,
              abi: MORPHO_ABI as Abi,
              functionName: 'market',
              args: [m.config.market_id],
            },
            {
              address: m.config.irm_address,
              abi: IRM_ABI as Abi,
              functionName: 'rateAtTarget',
              args: [m.config.market_id],
            },
          ] as ContractFunctionParameters[],
      ),
    ];
    const res = (await this.pools
      .get(chainId)!
      .call(
        'archive',
        (c) => c.multicall({ contracts, allowFailure: true, blockNumber, batchSize: 1_000_000 }),
        { maxAttempts: 4 },
      )) as Res[];
    const tsRes = res[0]!;
    if (tsRes.status !== 'success') throw new Error('no block timestamp');
    const ts = Number(tsRes.result as bigint);
    const out: [Market, Point][] = [];
    list.forEach((m, i) => {
      const mk = res[1 + 2 * i]!;
      const rat = res[2 + 2 * i]!;
      if (mk.status !== 'success') return; // market not created yet at this block
      const [tsa, tss, tba, tbs, lu, fee] = mk.result as readonly bigint[];
      if (lu === 0n) return;
      const state: MarketState = {
        totalSupplyAssets: tsa!,
        totalSupplyShares: tss!,
        totalBorrowAssets: tba!,
        totalBorrowShares: tbs!,
        lastUpdate: lu!,
        fee: fee!,
      };
      const stored = rat.status === 'success' ? (rat.result as bigint) : null;
      out.push([m, pointOf({ chainId, irm: m.config.irm_address }, state, stored, ts)]);
    });
    return out;
  }
}
