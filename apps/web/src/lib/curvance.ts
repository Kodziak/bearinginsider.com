import 'server-only';
import {
  CURVANCE_MARKETS_SOURCE,
  curvanceSnapshotSchema,
  type CurvanceMarket,
  type CurvanceSnapshot,
  type CurvanceToken,
} from '@bearing/core';
import { MARKET_FLOOR_USD } from '@/components/markets/format';
import { sql } from 'drizzle-orm';
import { connection } from 'next/server';
import { getDb } from './db';
import { memoized } from './request-memo';

/**
 * Curvance lending markets from the latest curvance:markets snapshot. One row per lend token: the
 * asset lenders deposit and borrowers take, against the other token of its market as collateral.
 * A token with no debt cap and no debt is collateral only: it earns nothing, so it has no row, is
 * never added to supplied, and is shown on the row of the market it backs.
 *
 * DEV ONLY: like COMPOUND_MARKETS_FIXTURE, CURVANCE_MARKETS_FIXTURE (a JSON CurvanceSnapshot) is
 * read instead of the database when NODE_ENV is 'development'. Never active in production.
 */
export type CurvanceState =
  /** Deposits, borrows and redemptions all work. */
  | 'open'
  /** The market manager froze redemptions and liquidations (the eBTC market). */
  | 'paused'
  /** Principal-token collateral past maturity: not offered as open. */
  | 'matured'
  /** New deposits (mint) are paused on this token; redemptions still work. */
  | 'deposits-paused';

export interface CurvanceRow {
  /** URL id: `${chainId}-${lend cToken address, lowercase}`. */
  id: string;
  chainId: number;
  market: CurvanceMarket;
  /** The lend token this row is about. */
  token: CurvanceToken;
  /** The other token of the market: the collateral it is borrowed against. */
  collateral: CurvanceToken;
  /** "wsrUSD / AUSD": collateral over loan, the way the other lending pages name a pair. */
  label: string;
  state: CurvanceState;
  /** Under MARKET_FLOOR_USD supplied (or no USD price): rates are not shown in tables. */
  small: boolean;
  /** Deposited, USD: counts what is lent out, not collateral. Null without a price. */
  suppliedUsd: number | null;
  borrowedUsd: number | null;
  liquidityUsd: number | null;
  /** Debt cap minus debt, underlying units. */
  borrowRoom: number;
  /** The collateral token accepts new posts and borrows are allowed. */
  borrowable: boolean;
  /** Not in the headline: it sits in a market the manager has paused. */
  inPausedMarket: boolean;
  /** This market failed the latest run: its numbers are from an earlier block. */
  carried: boolean;
  /** Earn vault deposits inside this token (already in suppliedUsd). */
  vaultHeldUsd: number | null;
}

export interface CurvanceData {
  chainId: number;
  registry: string;
  oracleManager: string;
  blockNumber: number;
  blockTimestamp: number;
  snapshotAt: string;
  rows: CurvanceRow[];
  /** Markets in the snapshot, with the two tokens. */
  markets: CurvanceMarket[];
  /**
   * Headline: lend-token deposits in markets the manager has not paused, USD. Collateral-only
   * tokens are not in it; neither is the paused market, shown apart as `paused`.
   */
  suppliedUsd: number;
  borrowedUsd: number;
  /** Collateral-only cToken deposits, USD: backs borrows, earns nothing, never in suppliedUsd. */
  collateralUsd: number;
  paused: { markets: string[]; suppliedUsd: number; borrowedUsd: number; collateralUsd: number };
  /** Lend-token deposits with no USD price, left out of every sum. */
  unpriced: number;
}

export const curvanceId = (chainId: number, token: string) => `${chainId}-${token.toLowerCase()}`;

/** Principal-token collateral is past maturity. */
export const marketMatured = (m: Pick<CurvanceMarket, 'expiry'>, nowMs: number) =>
  m.expiry !== null && m.expiry * 1000 <= nowMs;

function stateOf(m: CurvanceMarket, t: CurvanceToken, nowMs: number): CurvanceState {
  if (m.redeemPaused || m.liquidationPaused) return 'paused';
  if (marketMatured(m, nowMs)) return 'matured';
  if (t.mintPaused) return 'deposits-paused';
  return 'open';
}

export function toCurvanceData(snap: CurvanceSnapshot, snapshotAt: string, nowMs: number) {
  const failed = new Set((snap.failed ?? []).map((f) => f.key.toLowerCase()));
  const rows: CurvanceRow[] = [];
  let suppliedUsd = 0;
  let borrowedUsd = 0;
  let collateralUsd = 0;
  let unpriced = 0;
  const paused = { markets: [] as string[], suppliedUsd: 0, borrowedUsd: 0, collateralUsd: 0 };
  for (const m of snap.markets) {
    const isPaused = m.redeemPaused || m.liquidationPaused;
    if (isPaused) paused.markets.push(m.name);
    for (const t of m.tokens) {
      const other = m.tokens.find((x) => x !== t)!;
      if (t.role === 'collateral') {
        if (isPaused) paused.collateralUsd += t.totalAssetsUsd ?? 0;
        else collateralUsd += t.totalAssetsUsd ?? 0;
        continue;
      }
      if (t.totalAssetsUsd === null) unpriced++;
      if (isPaused) {
        paused.suppliedUsd += t.totalAssetsUsd ?? 0;
        paused.borrowedUsd += t.debtUsd ?? 0;
      } else {
        suppliedUsd += t.totalAssetsUsd ?? 0;
        borrowedUsd += t.debtUsd ?? 0;
      }
      const vaultHeld = t.vaultHeld.reduce((a, v) => a + v.assets, 0);
      rows.push({
        id: curvanceId(snap.chainId, t.address),
        chainId: snap.chainId,
        market: m,
        token: t,
        collateral: other,
        label: `${other.asset.symbol} / ${t.asset.symbol}`,
        state: stateOf(m, t, nowMs),
        small: t.totalAssetsUsd === null || t.totalAssetsUsd < MARKET_FLOOR_USD,
        suppliedUsd: t.totalAssetsUsd,
        borrowedUsd: t.debtUsd,
        liquidityUsd: t.liquidityUsd,
        borrowRoom: Math.max(0, t.debtCap - t.debt),
        borrowable:
          other.maxLtv > 0 &&
          other.collateralCap > 0 &&
          !other.collateralizationPaused &&
          !t.borrowPaused &&
          t.debtCap > 0,
        inPausedMarket: isPaused,
        carried: failed.has(m.manager.toLowerCase()),
        vaultHeldUsd: t.asset.priceUsd === null ? null : vaultHeld * t.asset.priceUsd,
      });
    }
  }
  const data: CurvanceData = {
    chainId: snap.chainId,
    registry: snap.registry,
    oracleManager: snap.oracleManager,
    blockNumber: snap.blockNumber,
    blockTimestamp: snap.blockTimestamp,
    snapshotAt,
    rows: rows.toSorted((a, b) => (b.suppliedUsd ?? 0) - (a.suppliedUsd ?? 0)),
    markets: snap.markets,
    suppliedUsd,
    borrowedUsd,
    collateralUsd,
    paused,
    unpriced,
  };
  return data;
}

async function load(): Promise<CurvanceData | null> {
  try {
    let payload: unknown;
    let fetchedAt: string | null = null;
    const fixture = process.env.CURVANCE_MARKETS_FIXTURE;
    if (process.env.NODE_ENV === 'development' && fixture) {
      const { readFile } = await import('node:fs/promises');
      payload = JSON.parse(await readFile(fixture, 'utf8'));
    } else {
      const r = (await getDb().execute(sql`
        select payload, fetched_at from api_snapshots where source = ${CURVANCE_MARKETS_SOURCE}
        order by fetched_at desc limit 1`)) as unknown as { payload: unknown; fetched_at: Date }[];
      if (!r[0]) return null;
      payload = r[0].payload;
      fetchedAt = new Date(r[0].fetched_at).toISOString();
    }
    const parsed = curvanceSnapshotSchema.safeParse(payload);
    if (!parsed.success) return null;
    return toCurvanceData(parsed.data, fetchedAt ?? parsed.data.fetchedAt, Date.now());
  } catch {
    return null;
  }
}

/** Latest Curvance snapshot; null when there is none. Memoised 60 s. Never throws. */
export async function getCurvance(): Promise<CurvanceData | null> {
  await connection();
  return memoized('curvance-markets', load);
}

export async function getCurvanceRow(id: string) {
  const data = await getCurvance();
  const row = data?.rows.find((r) => r.id === id.toLowerCase());
  return data && row ? { data, row } : null;
}

/** What lending market supply adds for Curvance: lend-token deposits of markets that are not paused. */
export const curvanceLending = (d: CurvanceData | null) =>
  d ? { chainId: d.chainId, suppliedUsd: d.suppliedUsd, blockTimestamp: d.blockTimestamp } : null;

/** A row that routes, leverage and the strategy catalogue may offer: open, priced and borrowed from. */
export const curvanceOffer = (r: CurvanceRow) =>
  r.state === 'open' && !r.small && r.token.supplyApy !== null && r.token.debt > 0;
