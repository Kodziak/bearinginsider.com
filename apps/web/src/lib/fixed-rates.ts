/**
 * Fixed rates (Pendle principal tokens): rows, filters and sorting for /fixed-rates. Client-safe and
 * pure; the loader is fixed-rates.server.ts.
 *
 * A PT's fixed rate is the annualised return of a PT bought at the market's last trade price and held
 * to expiry. It is a quote, not a realised return: it never enters the site's rankings, medians or
 * "highest APY" lists, which use the house metric (lib/house-apy.ts) only.
 */

import type { PendleMarket, PendleSnapshot } from '@bearing/core';
import { oldest } from './as-of';
import { TVL_FLOOR_USD } from './floor';

/** The `pendle:markets` api_snapshots source (PENDLE_MARKETS_SOURCE in @bearing/core). */
export const FIXED_RATES_SOURCE = 'pendle:markets';

/** Pendle's smart contracts at the commit the addresses and maths were read from. */
export const PENDLE_SOURCE_COMMIT = '82e69f0b2279c85f250a87cb0fe16a2b432ebb72';
const GITHUB = `https://github.com/pendle-finance/pendle-core-v2-public/blob/${PENDLE_SOURCE_COMMIT}`;
/** redeemPY: after expiry only PT is burned, for SY worth the PT amount in the accounting asset. */
export const PENDLE_REDEEM_SOURCE = `${GITHUB}/contracts/core/YieldContracts/PendleYieldToken.sol`;
/** lastLnImpliedRate and the PT price maths. */
export const PENDLE_MATH_SOURCE = `${GITHUB}/contracts/core/Market/MarketMathCore.sol`;
export const PENDLE_DEPLOYMENTS_SOURCE = `https://github.com/pendle-finance/pendle-core-v2-public/tree/${PENDLE_SOURCE_COMMIT}/deployments`;

export const FIXED_RATE_CHAINS = { ethereum: 1, arbitrum: 42161, monad: 143 } as const;
export type FixedRateChain = keyof typeof FIXED_RATE_CHAINS;
const CHAIN_SLUG: Record<number, FixedRateChain> = {
  1: 'ethereum',
  42161: 'arbitrum',
  143: 'monad',
};
export const chainSlugOf = (id: number) => CHAIN_SLUG[id] ?? null;

export type FixedRateSort = 'rate' | 'expiry' | 'liquidity';
export interface FixedRateQuery {
  chain: FixedRateChain | null;
  asset: string | null;
  sort: FixedRateSort;
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** URL search params to a query; unknown values fall back to "all" and the default sort. */
export function parseFixedRateQuery(
  sp: Record<string, string | string[] | undefined>,
): FixedRateQuery {
  const chain = first(sp.chain);
  const sort = first(sp.sort);
  const asset = first(sp.asset)?.trim();
  return {
    chain: chain && chain in FIXED_RATE_CHAINS ? (chain as FixedRateChain) : null,
    asset: asset ? asset : null,
    sort: sort === 'expiry' || sort === 'liquidity' ? sort : 'rate',
  };
}

/** The URL for a query, default values left out. */
export function fixedRateHref(q: FixedRateQuery): string {
  const p = new URLSearchParams();
  if (q.chain) p.set('chain', q.chain);
  if (q.asset) p.set('asset', q.asset);
  if (q.sort !== 'rate') p.set('sort', q.sort);
  const s = p.toString();
  return s ? `/fixed-rates?${s}` : '/fixed-rates';
}

export const fixedRateId = (m: Pick<PendleMarket, 'chainId' | 'market'>) =>
  `${chainSlugOf(m.chainId) ?? m.chainId}-${m.market.toLowerCase()}`;

export function parseFixedRateId(id: string): { chainId: number; market: string } | null {
  const m = /^([a-z]+)-(0x[0-9a-f]{40})$/.exec(id.toLowerCase());
  if (!m) return null;
  const chainId = FIXED_RATE_CHAINS[m[1] as FixedRateChain];
  return chainId ? { chainId, market: m[2]! } : null;
}

export interface Tracked {
  slug: string;
  name: string;
}

export interface FixedRateRow {
  id: string;
  chainId: number;
  market: PendleMarket;
  /** The yield-bearing token behind the PT, as its own contract names it. */
  underlying: string;
  /** The accounting asset: what one PT redeems for at expiry. */
  assetSymbol: string;
  expiryIso: string;
  daysLeft: number;
  fixedRate: number;
  /** Fixed rate minus the 3-month T-bill APY, in percentage points; null without a T-bill quote. */
  spreadPp: number | null;
  liquidityUsd: number;
  /** A product we track whose contract is the PT's yield token, matched by address. */
  tracked: Tracked | null;
  /** As-of of the rate: the pinned block of its chain. */
  rateAt: string;
  /** As-of of the liquidity in USD: the older of the block and the asset's USD price. */
  liquidityAt: string;
}

/** What the list needs of a row: the market's raw reads stay on the server. */
export type FixedRateListRow = Omit<FixedRateRow, 'market'> & {
  market: Pick<PendleMarket, 'ptSymbol' | 'expiry'>;
  /** Mark of the underlying token or its tracked product; null means initials. */
  logo: string | null;
};

/** The pipeline reads hourly: a block over three hours old means missed runs. */
export const ratesAreStale = (blockTime: string | null, now: number) =>
  blockTime !== null && now - Date.parse(blockTime) > 3 * 3_600_000;

export interface Tbill {
  apy: number;
  date: string;
}

/** Block time of each chain read in the snapshot. */
export const blockTimes = (s: PendleSnapshot) =>
  new Map(s.chains.map((c) => [c.chainId, c.blockTime]));

/**
 * Listed rows: active markets whose pool liquidity has a dated USD value at or above the floor.
 * `tracked` maps `${chainId}:${lowercase address}` to a product we track.
 */
export function fixedRateRows(
  s: PendleSnapshot,
  tbill: Tbill | null,
  tracked: ReadonlyMap<string, Tracked>,
  floorUsd = TVL_FLOOR_USD,
): FixedRateRow[] {
  const at = blockTimes(s);
  return s.markets.flatMap((m) => {
    const blockTime = at.get(m.chainId);
    if (
      m.expired ||
      m.impliedRate === null ||
      m.liquidityUsd === null ||
      m.liquidityUsd < floorUsd ||
      !blockTime
    )
      return [];
    const blockSec = Date.parse(blockTime) / 1000;
    return [
      {
        id: fixedRateId(m),
        chainId: m.chainId,
        market: m,
        underlying: m.yieldTokenSymbol?.replace(/-scaled18$/, '') ?? m.syName ?? 'Unknown token',
        assetSymbol: m.asset.wraps?.symbol ?? m.asset.symbol ?? 'its accounting asset',
        expiryIso: new Date(m.expiry * 1000).toISOString(),
        daysLeft: Math.max(0, Math.floor((m.expiry - blockSec) / 86_400)),
        fixedRate: m.impliedRate,
        spreadPp: tbill ? (m.impliedRate - tbill.apy) * 100 : null,
        liquidityUsd: m.liquidityUsd,
        tracked: m.yieldToken
          ? (tracked.get(`${m.chainId}:${m.yieldToken.toLowerCase()}`) ?? null)
          : null,
        rateAt: blockTime,
        liquidityAt: oldest(blockTime, m.assetUsd?.at) ?? blockTime,
      },
    ];
  });
}

type Sortable = Pick<FixedRateRow, 'chainId' | 'assetSymbol' | 'fixedRate' | 'liquidityUsd'> & {
  market: Pick<PendleMarket, 'expiry'>;
};

export function filterFixedRates<T extends Sortable>(rows: T[], q: FixedRateQuery): T[] {
  const chainId = q.chain ? FIXED_RATE_CHAINS[q.chain] : null;
  const out = rows.filter(
    (r) =>
      (chainId === null || r.chainId === chainId) &&
      (q.asset === null || r.assetSymbol.toLowerCase() === q.asset.toLowerCase()),
  );
  return out.toSorted((a, b) =>
    q.sort === 'expiry'
      ? a.market.expiry - b.market.expiry || b.fixedRate - a.fixedRate
      : q.sort === 'liquidity'
        ? b.liquidityUsd - a.liquidityUsd
        : b.fixedRate - a.fixedRate,
  );
}

/** "1 day", "43 days". */
export const daysLabel = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'day' : 'days'}`;

/**
 * The token whose mark a row may carry when the underlying has none: the accounting asset, only when
 * the underlying is a wrapped or staked form of it by name (siUSD of iUSD), never an unrelated asset.
 */
export const markFallback = (r: Pick<FixedRateRow, 'underlying' | 'market'>) => {
  const symbol = r.market.asset.symbol?.replace(/-scaled18$/, '').toLowerCase();
  return symbol && r.underlying.toLowerCase().endsWith(symbol) ? r.market.asset.address : null;
};

/** Counts behind the listing rule, for the line under the table. */
export function listingCounts(s: PendleSnapshot, floorUsd = TVL_FLOOR_USD) {
  let listed = 0;
  let belowFloor = 0;
  let unpriced = 0;
  let matured = 0;
  for (const m of s.markets) {
    if (m.expired) matured++;
    else if (m.liquidityUsd === null) unpriced++;
    else if (m.liquidityUsd < floorUsd) belowFloor++;
    else listed++;
  }
  return { listed, belowFloor, unpriced, matured, active: listed + belowFloor + unpriced };
}

/** Accounting assets of listed rows with their counts, most rows first, for the asset filter. */
export function assetFacets(
  rows: Pick<FixedRateRow, 'assetSymbol'>[],
): { symbol: string; count: number }[] {
  const n = new Map<string, number>();
  for (const r of rows) n.set(r.assetSymbol, (n.get(r.assetSymbol) ?? 0) + 1);
  return [...n]
    .map(([symbol, count]) => ({ symbol, count }))
    .toSorted((a, b) => b.count - a.count || a.symbol.localeCompare(b.symbol));
}
