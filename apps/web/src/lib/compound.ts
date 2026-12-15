import 'server-only';
import {
  COMPOUND_MARKETS_SOURCE,
  cometRateAt,
  compoundSnapshotSchema,
  type CometMarket,
  type CompoundSnapshot,
} from '@bearing/core';
import { MARKET_FLOOR_USD } from '@/components/markets/format';
import { sql } from 'drizzle-orm';
import { connection } from 'next/server';
import { getDb } from './db';
import { memoized } from './request-memo';

/**
 * Compound v3 (Comet) markets from the latest compound:markets snapshot. One Comet is one market:
 * a single base asset lent and borrowed, against collateral that earns nothing and is not lent.
 *
 * DEV ONLY: like AAVE_MARKETS_FIXTURE, COMPOUND_MARKETS_FIXTURE (a JSON CompoundSnapshot) is read
 * instead of the database when NODE_ENV is 'development'. Never active in production or on Workers.
 */
export interface CometRow extends CometMarket {
  /** URL id: `${chainId}-${comet address, lowercase}`. */
  id: string;
  /** Under MARKET_FLOOR_USD supplied (or no USD price). Rates are not shown in tables. */
  small: boolean;
  /** Supplied minus borrowed, USD; null without a USD price. */
  liquidityUsd: number | null;
  /** Collateral accepted for new borrows: factor above 0 and supply not closed (cap 0). */
  openCollateral: CometMarket['collaterals'];
  /** Total collateral posted, USD, over collateral with a price; never added to supplied. */
  collateralUsd: number;
  /** This Comet failed the latest run: its numbers are from an earlier block. */
  carried: boolean;
  /**
   * Name in lists: the base symbol, with the Comet's symbol when another Comet on the chain lends
   * a token of the same symbol (bridged USDC.e reports itself as "USDC" on Arbitrum).
   */
  label: string;
}

export interface CompoundData {
  markets: CometRow[];
  snapshotAt: string;
  /** Comets the listing rule leaves out (see cometLeftOut). */
  leftOut: number;
}

export const cometId = (chainId: number, comet: string) => `${chainId}-${comet.toLowerCase()}`;

/**
 * Listing rule, the same as the Aave pools: a Comet with supply paused and under MARKET_FLOOR_USD
 * supplied is a wind-down and left out; every other Comet is listed, under the floor in the
 * smaller-markets fold with no rates.
 */
export const cometLeftOut = (m: Pick<CometMarket, 'paused' | 'totalSuppliedUsd'>) =>
  Boolean(m.paused?.supply) && (m.totalSuppliedUsd ?? 0) < MARKET_FLOOR_USD;

export function toCompoundData(snap: CompoundSnapshot, snapshotAt: string): CompoundData {
  const failed = new Set((snap.failed ?? []).map((f) => f.key));
  const listed = snap.markets.filter((m) => !cometLeftOut(m));
  const dup = (m: CometMarket) =>
    listed.some((o) => o !== m && o.chainId === m.chainId && o.base.symbol === m.base.symbol);
  return {
    snapshotAt,
    leftOut: snap.markets.length - listed.length,
    markets: listed
      .map((m): CometRow => {
        const open = m.collaterals.filter((c) => c.borrowCollateralFactor > 0 && c.supplyCap > 0);
        return {
          ...m,
          id: cometId(m.chainId, m.comet),
          small: m.totalSuppliedUsd === null || m.totalSuppliedUsd < MARKET_FLOOR_USD,
          liquidityUsd: m.base.priceUsd === null ? null : m.availableLiquidity * m.base.priceUsd,
          openCollateral: open,
          collateralUsd: m.collaterals.reduce((a, c) => a + (c.totalSuppliedUsd ?? 0), 0),
          carried: failed.has(`${m.chainId}:${m.key}`),
          label: dup(m) ? `${m.base.symbol} (${m.symbol})` : m.base.symbol,
        };
      })
      .toSorted((a, b) => (b.totalSuppliedUsd ?? 0) - (a.totalSuppliedUsd ?? 0)),
  };
}

async function load(): Promise<CompoundData | null> {
  try {
    let payload: unknown;
    let fetchedAt: string | null = null;
    const fixture = process.env.COMPOUND_MARKETS_FIXTURE;
    if (process.env.NODE_ENV === 'development' && fixture) {
      const { readFile } = await import('node:fs/promises');
      payload = JSON.parse(await readFile(fixture, 'utf8'));
    } else {
      const r = (await getDb().execute(sql`
        select payload, fetched_at from api_snapshots where source = ${COMPOUND_MARKETS_SOURCE}
        order by fetched_at desc limit 1`)) as unknown as { payload: unknown; fetched_at: Date }[];
      if (!r[0]) return null;
      payload = r[0].payload;
      fetchedAt = new Date(r[0].fetched_at).toISOString();
    }
    const parsed = compoundSnapshotSchema.safeParse(payload);
    if (!parsed.success) return null;
    return toCompoundData(parsed.data, fetchedAt ?? parsed.data.fetchedAt);
  } catch {
    return null;
  }
}

/** Latest Compound v3 snapshot; null when there is none. Memoised 60 s. Never throws. */
export async function getCompound(): Promise<CompoundData | null> {
  await connection();
  return memoized('compound-markets', load);
}

export async function getComet(id: string) {
  const data = await getCompound();
  const market = data?.markets.find((m) => m.id === id.toLowerCase());
  return data && market ? { data, market } : null;
}

const SECONDS_PER_YEAR = 31_536_000;
const aprToApy = (apr: number) => Math.expm1(SECONDS_PER_YEAR * Math.log1p(apr / SECONDS_PER_YEAR));

/**
 * Supply and borrow APY at every utilization from the Comet's kinked rate model (two curves of
 * their own, no reserve factor), compounded per second like the headline rates. Samples 0..1 in
 * steps of 0.01 plus the borrow kink exactly.
 */
export function cometCurve(m: CometMarket): { u: number; borrow: number; supply: number }[] | null {
  const p = m.irm;
  if (!p || !(p.borrowKink > 0) || !(p.borrowKink < 1)) return null;
  const us = new Set<number>([p.borrowKink]);
  for (let i = 0; i <= 100; i++) us.add(i / 100);
  return [...us]
    .toSorted((a, b) => a - b)
    .map((u) => ({
      u,
      borrow: aprToApy(
        cometRateAt(u, {
          kink: p.borrowKink,
          slopeLow: p.borrowSlopeLow,
          slopeHigh: p.borrowSlopeHigh,
          base: p.borrowBase,
        }),
      ),
      supply: aprToApy(
        cometRateAt(u, {
          kink: p.supplyKink,
          slopeLow: p.supplySlopeLow,
          slopeHigh: p.supplySlopeHigh,
          base: p.supplyBase,
        }),
      ),
    }));
}
