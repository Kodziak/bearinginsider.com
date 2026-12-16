import 'server-only';
import { AAVE_MARKETS, type AaveEMode, type AaveMarket, type AaveReserve } from '@bearing/core';
import { MARKET_FLOOR_USD } from '@/components/markets/format';
import { sql } from 'drizzle-orm';
import { getUniverse } from './data';
import { getDb } from './db';

/**
 * Aave v3 style pools (Tydro on Ink, the Aave v3 pools on Ethereum, SparkLend), read from the
 * aave:markets snapshot that getUniverse() already loads. No query of its own, so a reserve page
 * costs no extra database work.
 *
 * getAave() is Tydro alone, in the shape it always had (providers, wallet, API and OG images use
 * it). getAaveMarkets() is every pool, for the markets list, reserve pages and leveraged yield.
 */
export type AavePlatform = 'tydro' | 'aave' | 'spark';

export interface AaveReserveRow extends AaveReserve {
  /** URL id: `${chainId}-${asset}` on Tydro, `${market key}-${asset}` elsewhere (lowercase). */
  id: string;
  chainId: number;
  protocol: string;
  /** Who runs the pool, for platform labels and filters. */
  platform: AavePlatform;
  /** Market key (AaveMarketDef.key; 'tydro-ink' on Tydro) and display name ("Aave v3 Core"). */
  marketKey: string;
  marketName: string;
  /** Under MARKET_FLOOR_USD supplied. Rates are not shown in tables. */
  small: boolean;
  /** Supply minus debt, USD. */
  liquidityUsd: number;
}

export interface AaveData {
  market: Omit<AaveMarket, 'reserves'>;
  reserves: AaveReserveRow[];
  snapshotAt: string;
  platform: AavePlatform;
  /** AaveMarketDef.key ('tydro-ink' for Tydro, also in snapshots stored before keys existed). */
  key: string;
  name: string;
  /** The pool on its own app. */
  appUrl: string;
  /** Address book the addresses come from and the day they were checked on-chain. */
  sourceUrl: string | null;
  checkedAt: string | null;
  /** False where Merkl incentives are not read: rates then exclude any reward. */
  incentivesRead: boolean;
  /** This pool failed the latest run: its rows are from an earlier block (market.blockTimestamp). */
  carried: boolean;
  /** Reserves the listing rule leaves out (see leftOut), and what they are. */
  leftOut: { count: number; inactive: number; windDown: number };
}

/**
 * Listing rule for every pool but Tydro (whose listing predates it and stays as it was):
 * - inactive reserves are left out;
 * - frozen or paused reserves with under MARKET_FLOOR_USD supplied are left out: wind-downs such
 *   as expired Pendle PT listings, where nothing can be supplied or borrowed and nothing is left;
 * - every other reserve is listed, under the floor in the smaller-markets fold with no rates.
 * Frozen or paused reserves above the floor stay, with their state: debt there still accrues.
 */
export function leftOutReason(
  r: Pick<AaveReserve, 'isActive' | 'isFrozen' | 'isPaused' | 'totalSuppliedUsd'>,
  platform: AavePlatform,
): 'inactive' | 'wind-down' | null {
  if (platform === 'tydro') return null;
  if (!r.isActive) return 'inactive';
  if ((r.isFrozen || r.isPaused) && r.totalSuppliedUsd < MARKET_FLOOR_USD) return 'wind-down';
  return null;
}

export const TYDRO_KEY = 'tydro-ink';

/** Tydro's main pool, or another one it runs on Ink ("Euro"). */
export const isTydroPool = (marketKey: string) =>
  marketKey === TYDRO_KEY ||
  AAVE_MARKETS.some((m) => m.key === marketKey && m.protocol === 'tydro');

export const reserveId = (chainId: number, asset: string, marketKey: string = TYDRO_KEY) =>
  marketKey === TYDRO_KEY
    ? `${chainId}-${asset.toLowerCase()}`
    : `${marketKey}-${asset.toLowerCase()}`;

const platformOf = (protocol: string): AavePlatform =>
  protocol === 'aave' ? 'aave' : protocol === 'spark' ? 'spark' : 'tydro';

/** One stored pool as page data, with the listing rule applied. */
export function toAaveData(m: AaveMarket, snapshotAt: string, failedKeys: Set<string>): AaveData {
  const { reserves, ...market } = m;
  const platform = platformOf(m.protocol);
  const key = m.key ?? TYDRO_KEY;
  const def = AAVE_MARKETS.find((d) => d.key === key);
  const name = m.name ?? def?.name ?? 'Tydro';
  const leftOut = { count: 0, inactive: 0, windDown: 0 };
  const rows: AaveReserveRow[] = [];
  for (const r of reserves) {
    const why = leftOutReason(r, platform);
    if (why) {
      leftOut.count++;
      if (why === 'inactive') leftOut.inactive++;
      else leftOut.windDown++;
      continue;
    }
    rows.push({
      ...r,
      id: reserveId(m.chainId, r.asset, key),
      chainId: m.chainId,
      protocol: m.protocol,
      platform,
      marketKey: key,
      marketName: name,
      small: r.totalSuppliedUsd < MARKET_FLOOR_USD,
      liquidityUsd: Math.max(0, r.totalSuppliedUsd - r.totalBorrowedUsd),
    });
  }
  return {
    market,
    snapshotAt,
    platform,
    key,
    name,
    appUrl: def?.appUrl ?? 'https://app.tydro.com',
    sourceUrl: m.sourceUrl ?? def?.sourceUrl ?? null,
    checkedAt: m.checkedAt ?? def?.checkedAt ?? null,
    incentivesRead: m.incentivesRead ?? true,
    carried: failedKeys.has(key),
    leftOut,
    reserves: rows.toSorted((a, b) => b.totalSuppliedUsd - a.totalSuppliedUsd),
  };
}

/** Every pool in the latest snapshot, Tydro first. Empty when there is no snapshot. */
export async function getAaveMarkets(): Promise<AaveData[]> {
  const { aave } = await getUniverse();
  if (!aave) return [];
  const failed = new Set((aave.snapshot.failed ?? []).map((f) => f.key));
  return aave.snapshot.markets
    .map((m) => toAaveData(m, aave.fetchedAt, failed))
    .toSorted((a, b) => Number(b.platform === 'tydro') - Number(a.platform === 'tydro'));
}

/**
 * Every Tydro pool (Core and Euro) as one venue: the reserves together, largest first, the market
 * facts of the main pool with the totals of both. Each row keeps its own `marketKey` and
 * `marketName`; a pair never crosses pools, so anything that pairs reserves uses getAaveMarkets().
 */
export async function getAave(): Promise<AaveData | null> {
  const pools = (await getAaveMarkets()).filter((p) => p.platform === 'tydro');
  const main = pools.find((p) => p.key === TYDRO_KEY);
  if (!main || pools.length === 1) return main ?? null;
  const blockTime = (p: AaveData) => new Date(p.market.blockTimestamp * 1000).toISOString();
  return {
    ...main,
    // As old as its oldest part: a pool carried forward from an earlier run dates the whole.
    snapshotAt: [main.snapshotAt, ...pools.filter((p) => p.carried).map(blockTime)].toSorted()[0]!,
    carried: pools.some((p) => p.carried),
    market: {
      ...main.market,
      totalSuppliedUsd: pools.reduce((n, p) => n + p.market.totalSuppliedUsd, 0),
      totalBorrowedUsd: pools.reduce((n, p) => n + p.market.totalBorrowedUsd, 0),
    },
    reserves: pools
      .flatMap((p) => p.reserves)
      .toSorted((a, b) => b.totalSuppliedUsd - a.totalSuppliedUsd),
  };
}

/** A reserve of any pool by its URL id. */
export async function getReserve(id: string) {
  const want = id.toLowerCase();
  const pools = await getAaveMarkets();
  // No snapshot means a failed read, not a market that does not exist: an error page, never a 404.
  if (!pools.length) throw new Error('No lending snapshot to look the reserve up in');
  for (const data of pools) {
    const reserve = data.reserves.find((r) => r.id === want);
    if (reserve) return { data, reserve };
  }
  return null;
}

export interface TydroStats {
  reserves: number;
  listed: number;
  suppliedUsd: number;
  borrowedUsd: number;
  chains: number[];
  blockNumber: number;
}

export function tydroStats(data: AaveData): TydroStats {
  return {
    reserves: data.reserves.length,
    listed: data.reserves.filter((r) => !r.small).length,
    suppliedUsd: data.market.totalSuppliedUsd,
    borrowedUsd: data.market.totalBorrowedUsd,
    chains: [data.market.chainId],
    blockNumber: data.market.blockNumber,
  };
}

// --- rate curve ----------------------------------------------------------------------------

const SECONDS_PER_YEAR = 31_536_000;
/** APR (a ratio) to APY with per-second compounding, the same conversion as rayAprToApy. */
const aprToApy = (apr: number) => Math.expm1(SECONDS_PER_YEAR * Math.log1p(apr / SECONDS_PER_YEAR));

export interface AaveCurveSample {
  u: number;
  borrow: number;
  supply: number;
}

/**
 * Variable borrow and supply APY at every utilization, from the reserve's interest rate strategy:
 * borrow APR = base + slope1 * u / optimal up to optimal, then + slope2 * (u - optimal) / (1 - optimal).
 * Supply APR = borrow APR * u * (1 - reserve factor). Samples run 0..1 in steps of 0.01 and always
 * include u = optimal exactly (the chart looks the kink up by value).
 */
export function aaveCurve(r: AaveReserveRow): AaveCurveSample[] | null {
  const m = r.irm;
  if (!m || !(m.optimalUsageRatio > 0) || !(m.optimalUsageRatio < 1)) return null;
  const opt = m.optimalUsageRatio;
  const us = new Set<number>([opt]);
  for (let i = 0; i <= 100; i++) us.add(i / 100);
  return [...us]
    .toSorted((a, b) => a - b)
    .map((u) => {
      const apr =
        u <= opt
          ? m.baseVariableBorrowRate + (m.variableRateSlope1 * u) / opt
          : m.baseVariableBorrowRate +
            m.variableRateSlope1 +
            (m.variableRateSlope2 * (u - opt)) / (1 - opt);
      return {
        u,
        borrow: aprToApy(apr),
        supply: aprToApy(apr * u * (1 - r.reserveFactor)),
      };
    });
}

// --- history -------------------------------------------------------------------------------

export interface ReservePoint {
  /** Sample time, ms since epoch. */
  t: number;
  supplyApy: number;
  borrowApy: number;
  utilization: number;
  /** Supplied and borrowed in USD at the sampled price; null when no price was stored. */
  suppliedUsd: number | null;
  borrowedUsd: number | null;
}

/**
 * Stored samples of one reserve: daily since launch, hourly going forward (aave_reserve_samples).
 * Returns [] while the table does not exist yet or holds nothing for this reserve.
 *
 * Tydro's pools only: the table is keyed by chain and asset (no asset sits in two of them), and the Ethereum pools share assets, so their
 * samples cannot be stored apart until it has a market column. Any other market gets [].
 */
export async function getReserveHistory(
  chainId: number,
  asset: string,
  marketKey: string = TYDRO_KEY,
): Promise<ReservePoint[]> {
  if (!isTydroPool(marketKey)) return [];
  try {
    const rows = (await getDb().execute(sql`
      select hour, supply_apy, borrow_apy, utilization, supplied, borrowed, price_usd
      from aave_reserve_samples
      where chain_id = ${chainId} and asset = ${asset.toLowerCase()}
      order by hour
    `)) as unknown as {
      hour: Date | string;
      supply_apy: number | string;
      borrow_apy: number | string;
      utilization: number | string;
      supplied: number | string;
      borrowed: number | string;
      price_usd: number | string | null;
    }[];
    return rows.map((x) => {
      const price = x.price_usd === null ? null : Number(x.price_usd);
      return {
        t: new Date(x.hour).getTime(),
        supplyApy: Number(x.supply_apy),
        borrowApy: Number(x.borrow_apy),
        utilization: Number(x.utilization),
        suppliedUsd: price === null ? null : Number(x.supplied) * price,
        borrowedUsd: price === null ? null : Number(x.borrowed) * price,
      };
    });
  } catch (e) {
    if (isMissingRelation(e)) return [];
    throw e;
  }
}

/** Postgres 42P01 (undefined_table), possibly wrapped by drizzle in `cause`. */
function isMissingRelation(e: unknown): boolean {
  for (let err: unknown = e, i = 0; err && i < 4; i++) {
    const o = err as { code?: string; message?: string; cause?: unknown };
    if (o.code === '42P01' || /relation .* does not exist/i.test(o.message ?? '')) return true;
    err = o.cause;
  }
  return false;
}

// --- e-mode ----------------------------------------------------------------------------------

/**
 * A collateral / debt pair that an e-mode category allows, at the category's LTV. A user enters a
 * category and then borrows `debt` against `collateral` up to `ltv`, liquidated past
 * `liquidationThreshold`. In Tydro the base LTV is 0 and borrowing is off, so e-mode is the only
 * way to borrow; on the Ethereum pools it raises the LTV of correlated pairs.
 */
export interface AaveEModePair {
  chainId: number;
  /** Aave e-mode category id (1 and up; 0 is "no e-mode"). */
  categoryId: number;
  label: string;
  ltv: number;
  liquidationThreshold: number;
  /** 0.04 = 4%. */
  liquidationBonus: number;
  collateral: AaveReserveRow;
  debt: AaveReserveRow;
}

/**
 * Every (collateral, debt) pair of every e-mode category, from the stored bitmaps. A pair is
 * dropped when the category LTV is 0, the two reserves are the same asset, or either reserve is
 * frozen, paused or inactive. Empty for snapshots stored before e-mode was read.
 */
export function aaveEModePairs(data: AaveData): AaveEModePair[] {
  const out: AaveEModePair[] = [];
  const usable = (r: AaveReserveRow) => r.isActive && !r.isFrozen && !r.isPaused;
  const cats = new Map<
    number,
    { collateral: AaveReserveRow[]; debt: AaveReserveRow[]; e: AaveEMode }
  >();
  for (const r of data.reserves) {
    for (const e of r.eModes ?? []) {
      const c = cats.get(e.id) ?? { collateral: [], debt: [], e };
      if (e.collateral) c.collateral.push(r);
      if (e.borrowable) c.debt.push(r);
      cats.set(e.id, c);
    }
  }
  for (const [categoryId, c] of cats) {
    if (!(c.e.ltv > 0)) continue;
    for (const collateral of c.collateral) {
      for (const debt of c.debt) {
        if (collateral.asset === debt.asset || !usable(collateral) || !usable(debt)) continue;
        out.push({
          chainId: data.market.chainId,
          categoryId,
          label: c.e.label,
          ltv: c.e.ltv,
          liquidationThreshold: c.e.liquidationThreshold,
          liquidationBonus: c.e.liquidationBonus,
          collateral,
          debt,
        });
      }
    }
  }
  return out;
}

// --- page text for pools other than Tydro --------------------------------------------------

/**
 * Title and description of a reserve page outside Tydro. Tydro's come from seo-data.ts, which
 * names Tydro; these name the pool and its chain.
 */
export function poolReserveSeo(
  data: Pick<AaveData, 'name'>,
  r: Pick<
    AaveReserveRow,
    'symbol' | 'chainId' | 'supplyApy' | 'borrowApy' | 'totalSuppliedUsd' | 'small'
  >,
  chain: string,
  fmt: { pct: (v: number) => string; usd: (v: number) => string },
): { title: string; description: string } {
  const rates = r.small
    ? 'Under $10K supplied, so no rates shown.'
    : `Supply APY ${fmt.pct(r.supplyApy)}, borrow APY ${fmt.pct(r.borrowApy)}.`;
  return {
    title: `${r.symbol} on ${data.name}: supply and borrow rates`,
    description: [
      `${r.symbol} reserve on ${data.name}, an Aave v3 style lending pool on ${chain}, read on-chain.`,
      rates,
      r.totalSuppliedUsd ? `${fmt.usd(r.totalSuppliedUsd)} supplied.` : null,
      'Utilization, liquidity, e-mode and risk parameters.',
    ]
      .filter(Boolean)
      .join(' '),
  };
}
