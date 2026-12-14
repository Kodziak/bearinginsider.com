/**
 * Leverage arithmetic for a looped position: deposit equity E of a yield-bearing collateral, borrow
 * (L − 1) × E of a loan asset against it, buy more collateral, repeat. Pure functions, no I/O.
 * Every input is a ratio (0.0642 = 6.42%) unless a name says USD or days.
 *
 * Ignored on purpose: swap and entry costs, changes in the borrow rate, depeg and oracle risk, the
 * collateral's own protocol yield (an Aave aToken earns supply APY on top of the product yield).
 */

const DAY_MS = 86_400_000;
const YEAR_DAYS = 365;

/** Leverage choices on the page. 'max' means the highest leverage the market allows. */
export const LEVERAGE_CHOICES = ['1.5', '2', '3', '4', '5', 'max'] as const;
export type LeverageChoice = (typeof LEVERAGE_CHOICES)[number];

/** L = 1 ÷ (1 − LTV). Infinite at an LTV of 100% or more, 1 at 0%. */
export function maxLeverage(ltv: number): number {
  if (!(ltv > 0)) return 1;
  return ltv < 1 ? 1 / (1 - ltv) : Number.POSITIVE_INFINITY;
}

/**
 * Leverage actually used: the chosen one capped at the market's maximum. 'max' (or a choice above
 * the cap) gives the cap. `capped` is true when a numeric choice had to be lowered.
 */
export function leverageUsed(
  choice: LeverageChoice | number,
  maxLtv: number,
): { leverage: number; capped: boolean; atMax: boolean } {
  const cap = maxLeverage(maxLtv);
  if (choice === 'max') return { leverage: cap, capped: false, atMax: true };
  const want = typeof choice === 'number' ? choice : Number(choice);
  // 1 ÷ (1 − 0.8) is 5.000000000000001: compare with a tolerance so a 5x choice on an 80% LTV is "at max".
  if (want >= cap - 1e-9)
    return { leverage: Math.min(want, cap), capped: want > cap + 1e-9, atMax: true };
  return { leverage: want, capped: false, atMax: false };
}

/** Net APY on equity: L × collateral APY − (L − 1) × borrow APY. Null when either rate is unknown. */
export function leveragedNetApy(
  leverage: number,
  collateralApy: number | null,
  borrowApy: number | null,
): number | null {
  if (collateralApy === null || borrowApy === null) return null;
  if (
    !Number.isFinite(leverage) ||
    !Number.isFinite(collateralApy) ||
    !Number.isFinite(borrowApy)
  ) {
    return null;
  }
  return leverage * collateralApy - (leverage - 1) * borrowApy;
}

/** Debt ÷ collateral value at leverage L: (L − 1) ÷ L. */
export const ltvAtLeverage = (leverage: number): number =>
  leverage <= 1 ? 0 : Number.isFinite(leverage) ? (leverage - 1) / leverage : 1;

/**
 * How far the collateral price can fall (against the loan asset) before liquidation, as a share of
 * its current price: 1 − LTV_used ÷ LLTV. 0 at the liquidation threshold. Null without a threshold.
 */
export function liquidationBuffer(leverage: number, liquidationLtv: number): number | null {
  if (!(liquidationLtv > 0)) return null;
  return Math.max(0, 1 - ltvAtLeverage(leverage) / liquidationLtv);
}

/**
 * Largest equity whose borrow, (L − 1) × E, fits the loan asset's available liquidity.
 * Null at L ≤ 1 (nothing is borrowed, so no limit) or without a liquidity figure.
 */
export function maxInvestment(leverage: number, availableUsd: number | null): number | null {
  if (availableUsd === null || !Number.isFinite(availableUsd) || !(leverage > 1)) return null;
  if (!Number.isFinite(leverage)) return null;
  return Math.max(0, availableUsd) / (leverage - 1);
}

export interface Drawdown {
  /** Fall as a positive ratio: 0.043 means the price dropped 4.3% from peak to trough. */
  depth: number;
  /** ms since epoch of the peak and of the trough that followed it. */
  peakAt: number;
  troughAt: number;
}

/**
 * Worst peak-to-trough fall of a daily price series: the largest drop from any earlier high to a
 * later low. Null with fewer than two valid points. A series that never falls gives depth 0 (with
 * the first point as both dates).
 */
export function worstDrawdown(series: { day: number; v: number }[]): Drawdown | null {
  const pts = series
    .filter((p) => Number.isFinite(p.v) && p.v > 0 && Number.isFinite(p.day))
    .toSorted((a, b) => a.day - b.day);
  if (pts.length < 2) return null;
  let peak = pts[0]!;
  let worst: Drawdown = { depth: 0, peakAt: peak.day, troughAt: peak.day };
  for (const p of pts) {
    if (p.v > peak.v) peak = p;
    const depth = 1 - p.v / peak.v;
    if (depth > worst.depth) worst = { depth, peakAt: peak.day, troughAt: p.day };
  }
  return worst;
}

/**
 * Annualised growth of a price series over the last `days`, compounded: (last ÷ then)^(365 ÷ elapsed) − 1.
 * "then" is the latest point at least `days` before the last one. Null when the history is shorter.
 * Price-only: excludes any reward on top.
 */
export function trailingApy(series: { day: number; v: number }[], days: number): number | null {
  const pts = series.filter((p) => p.v > 0).toSorted((a, b) => a.day - b.day);
  const last = pts.at(-1);
  if (!last) return null;
  const then = pts.findLast((p) => p.day <= last.day - days * DAY_MS);
  if (!then) return null;
  const elapsedDays = (last.day - then.day) / DAY_MS;
  return Math.expm1((YEAR_DAYS / elapsedDays) * Math.log(last.v / then.v));
}
