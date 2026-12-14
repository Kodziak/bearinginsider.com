/**
 * Feed answers that are far out of line with the rest of a NAV series, typically a value posted
 * without its scaling. Pure: the caller says what to read from each item.
 */

/** A point further than this factor above or below the reference is out of range. */
export const NAV_OUTLIER_FACTOR = 50;

const median = (xs: number[]): number => {
  const s = xs.toSorted((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/**
 * The level a series is judged against: the median of the largest group of points that agree
 * within `factor` of one another. A plain median breaks when the bad answers are the majority
 * (two bad and two good points have a median between the two levels), so agreement is counted
 * first. When two groups are the same size, the one holding the newest point wins.
 */
export function navReference(values: number[], factor = NAV_OUTLIER_FACTOR): number | null {
  const usable = values.map((v, i) => ({ v, i })).filter((p) => Number.isFinite(p.v) && p.v > 0);
  if (usable.length === 0) return null;
  let best: { size: number; newest: number; members: number[] } | null = null;
  for (const a of usable) {
    const members = usable.filter((p) => p.v <= a.v * factor && p.v >= a.v / factor);
    const newest = Math.max(...members.map((p) => p.i));
    if (
      !best ||
      members.length > best.size ||
      (members.length === best.size && newest > best.newest)
    )
      best = { size: members.length, newest, members: members.map((p) => p.v) };
  }
  return median(best!.members);
}

/**
 * Splits items into those kept and those dropped as out of range: more than `factor` times above
 * or below the series' reference level (see navReference). Non-positive and non-finite values are
 * dropped too. Order is preserved. A clean series is returned as it came.
 */
export function dropNavOutliers<T>(
  items: T[],
  value: (item: T) => number,
  factor = NAV_OUTLIER_FACTOR,
): { kept: T[]; dropped: T[] } {
  const ref = navReference(items.map(value), factor);
  if (ref === null) return { kept: [], dropped: items };
  const kept: T[] = [];
  const dropped: T[] = [];
  for (const it of items) {
    const v = value(it);
    (Number.isFinite(v) && v > 0 && v <= ref * factor && v >= ref / factor ? kept : dropped).push(
      it,
    );
  }
  return { kept, dropped };
}
