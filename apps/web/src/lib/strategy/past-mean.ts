/** Mean of a sampled rate over a window that ends now. Pure. */
import type { PastRate } from './past';

export interface RatePoint {
  t: number;
  v: number;
}
const DAY = 86_400_000;

/**
 * Weighted by the time each sample stood (samples turn from daily to hourly). Null unless samples
 * reach back to within a day of the window's start and the newest is under two days old.
 */
export function meanOver(points: RatePoint[], days: number, now: number): PastRate | null {
  const from = now - days * DAY;
  const sorted = points.filter((p) => Number.isFinite(p.v)).toSorted((a, b) => a.t - b.t);
  const before = sorted.findLast((p) => p.t <= from);
  const list = [...(before ? [before] : []), ...sorted.filter((p) => p.t > from && p.t <= now)];
  const first = list[0];
  const last = list.at(-1);
  if (!first || !last || first === last) return null;
  if (first.t > from + DAY || now - last.t > 2 * DAY) return null;
  let area = 0;
  let span = 0;
  list.forEach((p, i) => {
    const a = Math.max(p.t, from);
    const b = list[i + 1]?.t ?? now;
    area += p.v * (b - a);
    span += b - a;
  });
  return span > 0 ? { rate: area / span, from: Math.max(first.t, from), to: last.t } : null;
}
