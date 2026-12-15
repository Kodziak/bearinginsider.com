import { DAY_MS, blockAtOrBefore, utcDayStart, type FallbackPrice } from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq } from 'drizzle-orm';
import { parseAbi, type PublicClient } from 'viem';
// Relative until packages/core/src/index.ts re-exports it (coordinator-owned).
import {
  ONCHAIN_PRODUCTS,
  ONCHAIN_VAULTS_CHECKED_AT,
  ONCHAIN_VAULTS_SOURCE,
  countRule,
  mergePoints,
  onchainHouseApy,
  onchainSnapshotSchema,
  onchainTotals,
  priceProbeShares,
  rayRateToApy,
  resolveAssetUsd,
  sharePriceOf,
  toUnits,
  trimPoints,
  tvlUsdOf,
  type OnchainPoint,
  type OnchainProduct,
  type OnchainReading,
  type OnchainSnapshot,
} from '@bearing/core';
import { chainConfig } from '@bearing/chains';
import { logger } from '../logger';
import { rpcPool, type RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';
import { loadFallbackPrices } from './morpho-prices';

/**
 * On-chain yield-bearing tokens (Sky, Ethena, Spark, Maple, Fluid, Circle USYC, Centrifuge): one
 * snapshot an hour from contract reads, no provider API. Each chain is read at one pinned
 * (finalized) block in multicalls; a call that reverts leaves that one field null and the product
 * carries the error, so one failing product never loses the others, and a failed chain loses only
 * its own products for that run (the previous reading's history is kept).
 *
 * History: one share-price point per product per UTC day, read through archive RPCs at the last
 * block before 00:00 UTC, kept in the snapshot itself (no table, no migration). Backfill goes
 * newest day first, at most BACKFILL_DAYS_PER_RUN days per chain per run, and resumes from what
 * the previous snapshot holds; while days are missing the pipeline runs again after 10 minutes.
 * A day whose read throws (RPC failure) is retried next run; a day where the contract reverts
 * (not deployed yet) is recorded as a gap and not retried.
 */

const HOUR = 3_600_000;
const MIN_AGE_MS = HOUR - 5 * 60_000;
/** Days of daily history kept and backfilled: 30-day window plus slack. */
export const HISTORY_DAYS = 36;
/** Long enough for the 3-month return; the backfill only goes HISTORY_DAYS back. */
const KEEP_DAYS = 120;
const BACKFILL_DAYS_PER_RUN = 12;

const shareAbi = parseAbi([
  'function totalSupply() view returns (uint256)',
  'function totalAssets() view returns (uint256)',
  'function convertToAssets(uint256 shares) view returns (uint256)',
  'function balanceOf(address) view returns (uint256)',
  'function ssr() view returns (uint256)',
  'function vsr() view returns (uint256)',
  'function cooldownDuration() view returns (uint24)',
  'function totalShares() view returns (uint256)',
]);
const feedAbi = parseAbi([
  'function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
  'function decimals() view returns (uint8)',
  'function description() view returns (string)',
]);
/** Centrifuge hub ShareClassManager (centrifuge/protocol, IShareClassManager). */
const hubAbi = parseAbi([
  'function pricePoolPerShare(uint64 poolId, bytes16 scId) view returns (uint128 price, uint64 computedAt)',
]);
/**
 * Fluid LendingResolver as deployed at 0x48D3…1569 (Sourcify exact match, checked 2026-12-15):
 * the deployed struct is older than the repository's main branch. Rates are APR in basis points
 * (Fluid docs: 390 = 3.90%).
 */
const fluidAbi = parseAbi([
  'struct UserSupplyData { bool modeWithInterest; uint256 supply; uint256 withdrawalLimit; uint256 lastUpdateTimestamp; uint256 expandPercent; uint256 expandDuration; uint256 baseWithdrawalLimit; uint256 withdrawableUntilLimit; uint256 withdrawable; }',
  'struct FTokenDetails { address tokenAddress; bool eip2612Deposits; bool isNativeUnderlying; string name; string symbol; uint256 decimals; address asset; uint256 totalAssets; uint256 totalSupply; uint256 convertToShares; uint256 convertToAssets; uint256 rewardsRate; uint256 supplyRate; int256 rebalanceDifference; UserSupplyData liquidityUserSupplyData; }',
  'function getFTokenDetails(address fToken_) view returns (FTokenDetails)',
]);

const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';
const SENTINEL = {
  address: MULTICALL3,
  abi: parseAbi(['function getCurrentBlockTimestamp() view returns (uint256)']),
  functionName: 'getCurrentBlockTimestamp',
} as const;

type Call = {
  address: `0x${string}`;
  abi: readonly unknown[];
  functionName: string;
  args?: readonly unknown[];
};
type Res = { status: 'success'; result: unknown } | { status: 'failure'; error: unknown };

/** Head calls of one product, by field. */
function headCalls(p: OnchainProduct): Record<string, Call> {
  const c: Record<string, Call> = {
    supply: { address: p.address, abi: shareAbi, functionName: 'totalSupply' },
    ...priceCalls(p, true),
  };
  for (const h of p.heldBy ?? [])
    c[`held:${h.key}`] = {
      address: p.address,
      abi: shareAbi,
      functionName: 'balanceOf',
      args: [h.holder],
    };
  if (p.price.kind === 'erc4626')
    c.totalAssets = { address: p.address, abi: shareAbi, functionName: 'totalAssets' };
  if (p.rate) c.rate = { address: p.address, abi: shareAbi, functionName: p.rate.fn };
  if (p.liquidity?.kind === 'asset-balance' && p.asset.address)
    c.liquidity = {
      address: p.asset.address,
      abi: shareAbi,
      functionName: 'balanceOf',
      args: [p.address],
    };
  if (p.cooldown) c.cooldown = { address: p.address, abi: shareAbi, functionName: p.cooldown.fn };
  if (p.queue) c.queue = { address: p.queue.address, abi: shareAbi, functionName: 'totalShares' };
  if (p.fluidResolver)
    c.fluid = {
      address: p.fluidResolver,
      abi: fluidAbi,
      functionName: 'getFTokenDetails',
      args: [p.address],
    };
  return c;
}

/**
 * The calls that give the share price, at the head and at every history block. The Centrifuge hub
 * price (for its computedAt) is read at the head only: at blocks before 2026-12-15 it answered 0.
 */
function priceCalls(p: OnchainProduct, head = false): Record<string, Call> {
  const probe = priceProbeShares(p.shareDecimals);
  switch (p.price.kind) {
    case 'erc4626':
      return {
        price: {
          address: p.address,
          abi: shareAbi,
          functionName: 'convertToAssets',
          args: [probe],
        },
      };
    case 'oracle':
      return {
        round: { address: p.price.oracle, abi: feedAbi, functionName: 'latestRoundData' },
        oracleDecimals: { address: p.price.oracle, abi: feedAbi, functionName: 'decimals' },
        oracleDescription: { address: p.price.oracle, abi: feedAbi, functionName: 'description' },
      };
    case 'centrifuge-vault':
      return {
        price: {
          address: p.price.vault,
          abi: shareAbi,
          functionName: 'convertToAssets',
          args: [probe],
        },
        ...(head && {
          hubPrice: {
            address: p.price.hub,
            abi: hubAbi,
            functionName: 'pricePoolPerShare',
            args: [BigInt(p.price.poolId), p.price.scId],
          },
        }),
      };
  }
}

/** Share price and the time it stands for, from the price calls' results. */
export function priceFrom(
  p: OnchainProduct,
  r: Record<string, Res | undefined>,
  blockMs: number,
): { price: number; t: number; error?: string } | { price: null; error: string } {
  const ok = (k: string) =>
    r[k]?.status === 'success' ? (r[k] as { result: unknown }).result : undefined;
  switch (p.price.kind) {
    case 'erc4626': {
      const v = ok('price') as bigint | undefined;
      if (v === undefined || v <= 0n) return { price: null, error: 'convertToAssets failed' };
      return { price: sharePriceOf(v, p.asset.decimals), t: blockMs };
    }
    case 'oracle': {
      const round = ok('round') as readonly [bigint, bigint, bigint, bigint, bigint] | undefined;
      const dec = ok('oracleDecimals') as number | undefined;
      const label = ok('oracleDescription') as string | undefined;
      if (!round || round[1] <= 0n) return { price: null, error: 'oracle latestRoundData failed' };
      if (dec !== undefined && dec !== p.price.decimals)
        return { price: null, error: `oracle decimals ${dec}, config says ${p.price.decimals}` };
      if (label !== undefined && label !== p.price.description)
        return {
          price: null,
          error: `oracle description "${label}", config says "${p.price.description}"`,
        };
      return { price: toUnits(round[1], p.price.decimals), t: Number(round[3]) * 1000 };
    }
    case 'centrifuge-vault': {
      const v = ok('price') as bigint | undefined;
      if (v === undefined || v <= 0n) return { price: null, error: 'vault convertToAssets failed' };
      const hub = ok('hubPrice') as readonly [bigint, bigint] | undefined;
      const computed = hub && hub[1] > 0n ? Number(hub[1]) * 1000 : null;
      return computed === null
        ? {
            price: sharePriceOf(v, p.asset.decimals),
            t: blockMs,
            error: 'Centrifuge hub price time not read; dated by block',
          }
        : { price: sharePriceOf(v, p.asset.decimals), t: Math.min(computed, blockMs) };
    }
  }
}

/** History calls of one product: the price, the share supply and holdings by tracked products. */
function historyCalls(p: OnchainProduct): Record<string, Call> {
  const c: Record<string, Call> = {
    ...priceCalls(p),
    supply: { address: p.address, abi: shareAbi, functionName: 'totalSupply' },
  };
  for (const h of p.heldBy ?? [])
    c[`held:${h.key}`] = {
      address: p.address,
      abi: shareAbi,
      functionName: 'balanceOf',
      args: [h.holder],
    };
  return c;
}

/** Run named calls as one multicall at `block`; results keyed back by product and field. */
export async function multicallAt(
  pool: RpcPool,
  block: bigint,
  calls: Map<string, Record<string, Call>>,
): Promise<Map<string, Record<string, Res>>> {
  const flat: { key: string; field: string; call: Call }[] = [];
  for (const [key, fields] of calls)
    for (const [field, call] of Object.entries(fields)) flat.push({ key, field, call });
  // One chunk, led by a call that cannot revert: if it fails, the endpoint failed (not a contract),
  // so the pool retries elsewhere instead of every field coming back as a revert.
  const res = (await pool.call('archive', async (c: PublicClient) => {
    const r = (await c.multicall({
      contracts: [SENTINEL, ...flat.map((f) => f.call)] as never,
      allowFailure: true,
      blockNumber: block,
      batchSize: 0,
    })) as Res[];
    if (r[0]?.status !== 'success') throw new Error(`multicall failed at block ${block}`);
    return r.slice(1);
  })) as Res[];
  const out = new Map<string, Record<string, Res>>();
  flat.forEach((f, i) => {
    const row = out.get(f.key) ?? {};
    row[f.field] = res[i]!;
    out.set(f.key, row);
  });
  return out;
}

/** Days (00:00 UTC, ms) of the backfill window, newest first. */
export function historyDays(now: number, days = HISTORY_DAYS): number[] {
  const today = utcDayStart(now);
  const out: number[] = [];
  for (let i = 0; i <= days; i++) out.push(today - i * DAY_MS);
  return out;
}

/** Days a product still needs: neither a point nor a recorded gap. */
export function missingFor(
  have: { days: ReadonlySet<number>; gaps: ReadonlySet<number> },
  window: number[],
): number[] {
  return window.filter((d) => !have.days.has(d) && !have.gaps.has(d));
}

interface Prev {
  history: OnchainPoint[];
  gaps: number[];
}

export interface CollectOptions {
  pools: Map<number, RpcPool>;
  prev: OnchainSnapshot | null;
  fallback: ReadonlyMap<string, FallbackPrice>;
  log: (msg: string) => void;
  now?: number;
  products?: OnchainProduct[];
  backfillDaysPerRun?: number;
}

/** One run: head reads per chain, then a paced slice of the daily backfill. Never throws per product. */
export async function collectOnchainSnapshot(o: CollectOptions): Promise<{
  snapshot: OnchainSnapshot;
  pendingDays: number;
}> {
  const now = o.now ?? Date.now();
  const products = o.products ?? ONCHAIN_PRODUCTS;
  const errors: string[] = [];
  const prevOf = new Map<string, Prev>();
  for (const r of o.prev?.products ?? [])
    prevOf.set(r.key, { history: r.history, gaps: r.historyGaps ?? [] });

  // Chainlink feeds (all on Ethereum) are read with the Ethereum head multicall.
  const feeds = new Map<string, { feed: `0x${string}`; description: string }>();
  for (const p of products)
    if (p.asset.usd.kind === 'chainlink')
      feeds.set(p.asset.usd.feed.toLowerCase(), {
        feed: p.asset.usd.feed,
        description: p.asset.usd.description,
      });
  const chainlink = new Map<string, { price: number; at: string } | null>();

  const chains = [...new Set(products.map((p) => p.chainId))].toSorted((a, b) =>
    a === 1 ? -1 : b === 1 ? 1 : a - b,
  );
  const head = new Map<string, { res: Record<string, Res>; block: number; blockMs: number }>();
  const blocks: OnchainSnapshot['blocks'] = {};
  let pendingDays = 0;
  const newPoints = new Map<string, OnchainPoint[]>();
  const newGaps = new Map<string, number[]>();

  for (const chainId of chains) {
    const pool = o.pools.get(chainId);
    const mine = products.filter((p) => p.chainId === chainId);
    if (!pool) {
      errors.push(`chain ${chainId}: no RPC pool`);
      continue;
    }
    let pinned: { number: bigint; timestamp: bigint };
    try {
      pinned = await pool.call('any', (c) => c.getBlock({ blockTag: 'finalized' }));
      // A finalized block over an hour old means finality is stalled: read 64 below the head
      // instead and say so in the snapshot's errors.
      if (now - Number(pinned.timestamp) * 1000 > HOUR) {
        const latest = await pool.call('any', (c) => c.getBlockNumber());
        pinned = await pool.call('archive', (c) => c.getBlock({ blockNumber: latest - 64n }));
        errors.push(`chain ${chainId}: finalized block older than an hour; read 64 below the head`);
      }
      const calls = new Map(mine.map((p) => [p.key, headCalls(p)]));
      if (chainId === 1)
        calls.set(
          '__feeds',
          Object.fromEntries(
            [...feeds.values()].flatMap((f) => [
              [
                `${f.feed}:round`,
                { address: f.feed, abi: feedAbi, functionName: 'latestRoundData' },
              ],
              [`${f.feed}:desc`, { address: f.feed, abi: feedAbi, functionName: 'description' }],
              [`${f.feed}:dec`, { address: f.feed, abi: feedAbi, functionName: 'decimals' }],
            ]),
          ),
        );
      const res = await multicallAt(pool, pinned.number, calls);
      const blockMs = Number(pinned.timestamp) * 1000;
      blocks[String(chainId)] = {
        number: Number(pinned.number),
        time: new Date(blockMs).toISOString(),
      };
      for (const p of mine)
        head.set(p.key, { res: res.get(p.key) ?? {}, block: Number(pinned.number), blockMs });
      if (chainId === 1) {
        const fr = res.get('__feeds') ?? {};
        for (const f of feeds.values()) {
          const round = fr[`${f.feed}:round`];
          const label = fr[`${f.feed}:desc`];
          const dec = fr[`${f.feed}:dec`];
          if (round?.status !== 'success' || dec?.status !== 'success') {
            chainlink.set(f.feed.toLowerCase(), null);
            errors.push(`chainlink ${f.description}: read failed`);
            continue;
          }
          if (label?.status === 'success' && label.result !== f.description) {
            chainlink.set(f.feed.toLowerCase(), null);
            errors.push(
              `chainlink ${f.feed}: description "${String(label.result)}", expected "${f.description}"`,
            );
            continue;
          }
          const r = round.result as readonly [bigint, bigint, bigint, bigint, bigint];
          chainlink.set(f.feed.toLowerCase(), {
            price: toUnits(r[1], Number(dec.result)),
            at: new Date(Number(r[3]) * 1000).toISOString(),
          });
        }
      }
    } catch (err) {
      errors.push(`chain ${chainId}: head read failed: ${String(err).slice(0, 200)}`);
      continue;
    }

    // Daily history, newest missing day first, capped per run.
    const window = historyDays(now);
    const need = new Map<number, OnchainProduct[]>();
    for (const p of mine) {
      const prev = prevOf.get(p.key);
      // A day counts as read once its point carries the supply too; older points without it
      // are read again once (a supply revert then records the day as a gap).
      const days = new Set(
        (prev?.history ?? []).filter((x) => x.supply !== undefined).map((x) => x.day ?? -1),
      );
      for (const d of missingFor({ days, gaps: new Set(prev?.gaps ?? []) }, window))
        need.set(d, [...(need.get(d) ?? []), p]);
    }
    const todo = [...need.keys()].toSorted((a, b) => b - a);
    pendingDays += Math.max(0, todo.length - (o.backfillDaysPerRun ?? BACKFILL_DAYS_PER_RUN));
    let hi = { number: Number(pinned.number), timestamp: Number(pinned.timestamp) };
    const blockTimeSec = chainConfig(chainId).blockTimeSec;
    const stamps = new Map<number, number>();
    for (const day of todo.slice(0, o.backfillDaysPerRun ?? BACKFILL_DAYS_PER_RUN)) {
      const target = day / 1000;
      try {
        if (hi.timestamp <= target) continue; // today 00:00 not yet finalized
        const ts = async (n: number) => {
          const hit = stamps.get(n);
          if (hit !== undefined) return hit;
          const t = Number(
            (await pool.call('archive', (c) => c.getBlock({ blockNumber: BigInt(n) }))).timestamp,
          );
          stamps.set(n, t);
          return t;
        };
        // A lower bracket: step back from the upper one by the block-time estimate, doubling.
        let back = Math.ceil(((hi.timestamp - target) / blockTimeSec) * 1.2) + 10;
        let lo = { number: Math.max(1, hi.number - back), timestamp: 0 };
        lo.timestamp = await ts(lo.number);
        while (lo.timestamp > target && lo.number > 1) {
          back *= 2;
          lo = { number: Math.max(1, hi.number - back), timestamp: 0 };
          lo.timestamp = await ts(lo.number);
        }
        const { block } = await blockAtOrBefore(target, { timestampOf: ts, lo, hi, blockTimeSec });
        const blockMs = (await ts(block)) * 1000;
        const ps = need.get(day)!;
        const res = await multicallAt(
          pool,
          BigInt(block),
          new Map(ps.map((p) => [p.key, historyCalls(p)])),
        );
        const read = ps.map((p) => ({ p, pr: priceFrom(p, res.get(p.key) ?? {}, blockMs) }));
        for (const { p, pr } of read) {
          const row = res.get(p.key) ?? {};
          const supply = row.supply?.status === 'success' ? (row.supply.result as bigint) : null;
          if (pr.price === null || supply === null)
            newGaps.set(p.key, [...(newGaps.get(p.key) ?? []), day]);
          if (pr.price === null) continue;
          const point: OnchainPoint = { t: pr.t, nav: pr.price, block, day };
          if (supply !== null) point.supply = toUnits(supply, p.shareDecimals);
          const held: Record<string, number> = {};
          for (const h of p.heldBy ?? []) {
            const b = row[`held:${h.key}`];
            if (b?.status === 'success') held[h.key] = toUnits(b.result as bigint, p.shareDecimals);
          }
          if (Object.keys(held).length) point.held = held;
          newPoints.set(p.key, [...(newPoints.get(p.key) ?? []), point]);
        }
        // block + 1 is after this day's 00:00, so it brackets every earlier day from above.
        hi = { number: block + 1, timestamp: target + 1 };
      } catch (err) {
        o.log(
          `chain ${chainId}: history ${new Date(day).toISOString().slice(0, 10)} failed: ${String(err).slice(0, 160)}`,
        );
        pendingDays += 1;
      }
    }
  }

  // Readings: price first, then asset USD (which may reference another product's reading).
  const readings = new Map<string, OnchainReading>();
  const reasons = new Map<string, string>();
  for (const p of products) {
    const h = head.get(p.key);
    const prev = prevOf.get(p.key);
    const history = trimPoints(
      mergePoints(prev?.history ?? [], newPoints.get(p.key) ?? []),
      now,
      KEEP_DAYS,
    );
    const gaps = [...new Set([...(prev?.gaps ?? []), ...(newGaps.get(p.key) ?? [])])]
      .filter((d) => d >= now - (KEEP_DAYS + 1) * DAY_MS)
      .toSorted((a, b) => a - b);
    const base: OnchainReading = {
      key: p.key,
      provider: p.provider,
      chainId: p.chainId,
      address: p.address,
      symbol: p.symbol,
      block: null,
      blockTime: null,
      totalSupply: null,
      sharePrice: null,
      priceAt: null,
      tvlAsset: null,
      totalAssets: null,
      assetUsd: null,
      tvlUsd: null,
      liquidity: null,
      cooldownSeconds: null,
      queuedShares: null,
      currentRate: null,
      paused: null,
      history,
      historyGaps: gaps,
      historyDatedBy: p.price.kind === 'oracle' ? 'price-update' : 'block',
      houseApy: onchainHouseApy(history, now),
      counted: false,
      error: null,
    };
    if (!h) {
      readings.set(p.key, { ...base, error: 'chain not read this run' });
      continue;
    }
    const ok = (k: string) =>
      h.res[k]?.status === 'success' ? (h.res[k] as { result: unknown }).result : undefined;
    const errs: string[] = [];
    const supply = ok('supply') as bigint | undefined;
    if (supply === undefined) errs.push('totalSupply failed');
    const pr = priceFrom(p, h.res, h.blockMs);
    if (pr.error) errs.push(pr.error);
    const totalSupply = supply === undefined ? null : toUnits(supply, p.shareDecimals);
    const sharePrice = pr.price;
    const r: OnchainReading = {
      ...base,
      block: h.block,
      blockTime: new Date(h.blockMs).toISOString(),
      totalSupply,
      sharePrice,
      priceAt: pr.price === null ? null : new Date(pr.t).toISOString(),
      tvlAsset: totalSupply !== null && sharePrice !== null ? totalSupply * sharePrice : null,
    };
    if (p.heldBy?.length)
      r.heldBy = p.heldBy.flatMap((x) => {
        const b = ok(`held:${x.key}`) as bigint | undefined;
        if (b === undefined) {
          errs.push(`balanceOf(${x.label}) failed`);
          return [];
        }
        return [{ key: x.key, label: x.label, shares: toUnits(b, p.shareDecimals), usd: null }];
      });
    const ta = ok('totalAssets') as bigint | undefined;
    if (ta !== undefined) r.totalAssets = toUnits(ta, p.asset.decimals);
    const rate = ok('rate') as bigint | undefined;
    if (p.rate && rate !== undefined)
      r.currentRate = {
        value: rayRateToApy(rate),
        kind: 'apy',
        label: p.rate.label,
        source: p.rate.source,
      };
    else if (p.rate) errs.push(`${p.rate.fn}() failed`);
    const liq = ok('liquidity') as bigint | undefined;
    if (p.liquidity?.kind === 'asset-balance' && liq !== undefined)
      r.liquidity = { assets: toUnits(liq, p.asset.decimals), label: p.liquidity.label };
    const cd = ok('cooldown');
    if (p.cooldown) r.cooldownSeconds = cd === undefined ? null : Number(cd);
    const q = ok('queue') as bigint | undefined;
    if (p.queue) r.queuedShares = q === undefined ? null : toUnits(q, p.shareDecimals);
    if (p.fluidResolver) {
      const f = ok('fluid') as
        | {
            supplyRate: bigint;
            rewardsRate: bigint;
            liquidityUserSupplyData: { withdrawable: bigint };
          }
        | undefined;
      if (f) {
        // APR in basis points (Fluid docs), not compounded here.
        r.currentRate = {
          value: Number(f.supplyRate) / 10_000,
          kind: 'apr',
          label: 'Fluid Liquidity supply rate (APR, lending resolver)',
          source: p.docsUrl,
        };
        r.rewardsApr = Number(f.rewardsRate) / 10_000;
        if (p.liquidity?.kind === 'fluid-resolver')
          r.liquidity = {
            assets: toUnits(f.liquidityUserSupplyData.withdrawable, p.asset.decimals),
            label: p.liquidity.label,
          };
      } else errs.push('Fluid resolver getFTokenDetails failed');
    }
    r.error = errs.length ? errs.join('; ') : null;
    readings.set(p.key, r);
  }
  for (const p of products) {
    const r = readings.get(p.key)!;
    if (r.sharePrice !== null) {
      r.assetUsd = resolveAssetUsd(p, chainlink, o.fallback, readings);
      r.tvlUsd = tvlUsdOf(p, r.tvlAsset, r.assetUsd);
      const price = r.sharePrice;
      r.heldBy = r.heldBy?.map((h) => ({ ...h, usd: tvlUsdOf(p, h.shares * price, r.assetUsd) }));
    }
    const c = countRule(p, r.tvlUsd);
    r.counted = c.counted;
    if (c.reason) reasons.set(p.key, c.reason);
  }

  const list = products.map((p) => readings.get(p.key)!);
  const snapshot = onchainSnapshotSchema.parse({
    fetchedAt: new Date(now).toISOString(),
    checkedAt: ONCHAIN_VAULTS_CHECKED_AT,
    blocks,
    products: list,
    totals: onchainTotals(list, reasons),
    errors,
  } satisfies OnchainSnapshot);
  return { snapshot, pendingDays };
}

export class OnchainVaultsPipeline extends Pipeline {
  readonly name = 'onchain-vaults';
  readonly intervalMs = 15 * 60_000;
  private pending = 0;

  constructor(
    deps: PipelineDeps,
    private readonly pools: Map<number, RpcPool>,
  ) {
    super(deps);
  }

  override nextDelayMs(): number {
    return this.pending > 0 ? 10 * 60_000 : this.intervalMs;
  }

  async poll(): Promise<void> {
    if (this.pending === 0 && (await this.snapshotAgeMs(ONCHAIN_VAULTS_SOURCE)) < MIN_AGE_MS)
      return;
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, ONCHAIN_VAULTS_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const parsed = row ? onchainSnapshotSchema.safeParse(row.payload) : null;
    const { snapshot, pendingDays } = await collectOnchainSnapshot({
      pools: this.pools,
      prev: parsed?.success ? parsed.data : null,
      fallback: await loadFallbackPrices(this.db),
      log: (m) => this.logger.warn({ pipeline: this.name }, m),
    });
    this.pending = pendingDays;
    if (snapshot.products.every((p) => p.block === null))
      throw new Error(`onchain-vaults: no chain read (${snapshot.errors.join('; ')})`);
    await this.db
      .insert(apiSnapshots)
      .values({ source: ONCHAIN_VAULTS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      {
        pipeline: this.name,
        products: snapshot.products.length,
        countedUsd: Math.round(snapshot.totals.countedUsd),
        pendingDays,
        errors: snapshot.errors.length,
      },
      'snapshot stored',
    );
  }
}

/**
 * Dry run, no database: `bun apps/indexer/src/pipelines/onchain-vaults.ts [out.json]`. Resumes
 * from the output file when it exists, so repeated runs complete the backfill. Fallback (CoinGecko)
 * prices are not available without the database, so USDT0, USDG and USDtb stay unpriced here.
 */
if (import.meta.main) {
  const out = process.argv[2] ?? '/tmp/p23/onchain-vaults.json';
  const file = Bun.file(out);
  const prev = (await file.exists())
    ? (onchainSnapshotSchema.safeParse(await file.json()).data ?? null)
    : null;
  const chainIds = [...new Set(ONCHAIN_PRODUCTS.map((p) => p.chainId))];
  const pools = new Map(chainIds.map((id) => [id, rpcPool(id, logger)]));
  const days = Number(process.env.BACKFILL_DAYS ?? BACKFILL_DAYS_PER_RUN);
  const { snapshot, pendingDays } = await collectOnchainSnapshot({
    pools,
    prev,
    fallback: new Map(),
    log: (m) => console.error('warn:', m),
    backfillDaysPerRun: days,
  });
  await Bun.write(out, JSON.stringify(snapshot, null, 2) + '\n');
  console.error(
    `wrote ${out}: ${snapshot.products.length} products, counted $${Math.round(snapshot.totals.countedUsd).toLocaleString('en-US')}, pending days ${pendingDays}, errors ${snapshot.errors.length}`,
  );
}
