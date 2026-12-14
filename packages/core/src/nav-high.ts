/**
 * Facts about a NAV or share-price series, for products whose net APY is a trailing NAV change.
 * Pure: no ratings, only how far the latest value sits from its own high and from its first value.
 */

export interface NavSample {
  /** Epoch ms. */
  t: number;
  /** NAV or share price, in the product's own unit. */
  v: number;
}

export interface BelowHigh {
  /** How far the latest value is below the high, as a ratio of the high (0.097 = 9.7% below). */
  pct: number;
  /** ISO date (UTC) of the high. */
  highAt: string;
  high: number;
  latest: number;
}

/** The look-back for the high, and how far below it the latest value must be to be reported. */
export const NAV_HIGH_WINDOW_DAYS = 90;
export const NAV_HIGH_MIN_BELOW = 0.01;

const DAY = 86_400_000;

/**
 * The latest value against the highest value of the last `windowDays` days (counted back from the
 * latest point). Null when the latest is within `minBelow` of the high, or the series is too short.
 * When the high occurs more than once, the earliest date is reported.
 */
export function navBelowHigh(
  series: NavSample[],
  windowDays = NAV_HIGH_WINDOW_DAYS,
  minBelow = NAV_HIGH_MIN_BELOW,
): BelowHigh | null {
  const pts = series.filter((p) => Number.isFinite(p.v) && p.v > 0).toSorted((a, b) => a.t - b.t);
  const latest = pts.at(-1);
  if (!latest || pts.length < 2) return null;
  let high = latest;
  for (const p of pts) if (p.t >= latest.t - windowDays * DAY && p.v > high.v) high = p;
  const pct = (high.v - latest.v) / high.v;
  if (!(pct > minBelow)) return null;
  return {
    pct,
    highAt: new Date(high.t).toISOString().slice(0, 10),
    high: high.v,
    latest: latest.v,
  };
}

/** Return from the first point of the series to the latest, as a ratio. Null under two points. */
export function returnSinceFirst(series: NavSample[]): number | null {
  const pts = series.filter((p) => Number.isFinite(p.v) && p.v > 0).toSorted((a, b) => a.t - b.t);
  if (pts.length < 2) return null;
  return pts.at(-1)!.v / pts[0]!.v - 1;
}
