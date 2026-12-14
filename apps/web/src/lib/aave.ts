import 'server-only';
import { type AaveEMode, type AaveMarket, type AaveReserve } from '@bearing/core';
import { MARKET_FLOOR_USD } from '@/components/markets/format';
import { sql } from 'drizzle-orm';
import { getUniverse } from './data';
import { getDb } from './db';

/**
 * Tydro (Aave v3 on Ink) reserves, read from the aave:markets snapshot that getUniverse() already
 * loads. No query of its own, so a reserve page costs no extra database work.
 */
export interface AaveReserveRow extends AaveReserve {
  /** URL id: `${chainId}-${asset address, lowercase}`. */
  id: string;
  chainId: number;
  protocol: string;
  /** Under MARKET_FLOOR_USD supplied. Rates are not shown in tables. */
  small: boolean;
  /** Supply minus debt, USD. */
  liquidityUsd: number;
}

export interface AaveData {
  market: Omit<AaveMarket, 'reserves'>;
  reserves: AaveReserveRow[];
  snapshotAt: string;
}

export const reserveId = (chainId: number, asset: string) => `${chainId}-${asset.toLowerCase()}`;

export async function getAave(): Promise<AaveData | null> {
  const { aave } = await getUniverse();
  const m = aave?.snapshot.markets[0];
  if (!aave || !m) return null;
  const { reserves, ...market } = m;
  return {
    market,
    snapshotAt: aave.fetchedAt,
    reserves: reserves
      .map((r): AaveReserveRow => ({
        ...r,
        id: reserveId(m.chainId, r.asset),
        chainId: m.chainId,
        protocol: m.protocol,
        small: r.totalSuppliedUsd < MARKET_FLOOR_USD,
        liquidityUsd: Math.max(0, r.totalSuppliedUsd - r.totalBorrowedUsd),
      }))
      .toSorted((a, b) => b.totalSuppliedUsd - a.totalSuppliedUsd),
  };
}

export async function getReserve(id: string) {
  const data = await getAave();
  const reserve = data?.reserves.find((r) => r.id === id.toLowerCase());
  return data && reserve ? { data, reserve } : null;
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
 */
export async function getReserveHistory(chainId: number, asset: string): Promise<ReservePoint[]> {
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
 * A collateral / debt pair that an e-mode category allows, at the category's LTV. In Tydro the base
 * LTV is 0 and borrowing is off; a user enters a category and then borrows `debt` against
 * `collateral` up to `ltv`, liquidated past `liquidationThreshold`.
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
