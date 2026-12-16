/**
 * The figures a plan is read by in the list and in a comparison: one definition each, so a plan
 * shows the same number everywhere. Everything is taken from run() (lib/strategy/engine.ts); this
 * only picks and words it. Pure.
 */
import { oldest } from '@/lib/as-of';
import { pct } from '@/lib/format';
import type { Catalog } from '@/lib/strategy/catalog';
import { run, type Result } from '@/lib/strategy/engine';
import { HORIZONS, type Strategy } from '@/lib/strategy/model';
import { dollars, longestExit, units } from './text';

/** How many plans can sit side by side. */
export const PLANS_COMPARED = 4;

const runs = new WeakMap<Strategy, { cat: Catalog; r: Result }>();
/**
 * run() of a plan, kept while the plan and the catalog are the same objects (a plan is replaced,
 * never changed, when it is edited), so ticking a box does not run every plan of the list again.
 */
export function runOf(s: Strategy, cat: Catalog): Result {
  const hit = runs.get(s);
  if (hit && hit.cat === cat) return hit.r;
  const r = run(s, cat);
  runs.set(s, { cat, r });
  return r;
}

/** The oldest read behind a result: places' rates and token prices that count. */
export const readAt = (r: Result): string | null =>
  oldest(
    ...[...r.boxes.values()]
      .filter((b) => b.counted)
      .flatMap((b) => [(b.place ?? b.pair ?? b.loop)?.asOf, b.token?.priceAt]),
  );

export const earned = (r: Result, days: number): number => r.valueAt(days) - r.valueAt(0);

/** The loan closest to liquidation, as the fall of its collateral; words for none. */
export function nearestLiquidation(r: Result): string {
  const l = r.loans.filter((x) => x.debtUsd > 0).toSorted((a, b) => a.buffer - b.buffer)[0];
  if (!l) return 'No loan';
  return l.buffer <= 0 ? 'Over the threshold' : `${pct(l.buffer, 1)} fall`;
}

/** What the plan starts with, from its start boxes: "10,000 USDC + 2 WETH"; empty for none. No catalog needed. */
export function startsWith(s: Strategy): string {
  const starts = s.boxes.flatMap((b) =>
    b.kind === 'start' ? [`${units(b.amount)} ${b.label}`] : [],
  );
  return starts.join(' + ');
}

export interface FigureRow {
  name: string;
  of: (r: Result) => string;
}

/** The rows of a comparison. */
export const COMPARE_ROWS: FigureRow[] = [
  { name: 'You start with', of: (r) => dollars(r.startUsd) },
  { name: 'Total net APY', of: (r) => pct(r.netApy) },
  ...HORIZONS.map((d) => ({
    name: `Earned in ${d} days`,
    of: (r: Result) => dollars(earned(r, d)),
  })),
  { name: 'Interest paid in a year', of: (r) => dollars(r.borrowCostAt(365)) },
  { name: 'Not placed', of: (r) => dollars(r.freeUsd) },
  { name: 'Nearest liquidation', of: nearestLiquidation },
  { name: 'Longest exit', of: (r) => longestExit(r).text },
];

/** The three figures a plan's row in the list carries. */
export const LIST_FIGURES = {
  apy: (r: Result) => pct(r.netApy),
  earned365: (r: Result) => dollars(earned(r, 365)),
  nearest: nearestLiquidation,
};
