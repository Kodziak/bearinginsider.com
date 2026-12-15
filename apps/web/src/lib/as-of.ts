/**
 * As-of dates for a figure built from several inputs. A figure is only as fresh as its oldest input,
 * so the date shown next to it is the oldest one, never the newest.
 */

import { date } from './format';

type DateLike = string | number | Date | null | undefined;

function toMs(value: DateLike): number | null {
  if (value === null || value === undefined) return null;
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/** The oldest of the given dates as an ISO string; null and unparsable inputs are skipped. */
export function oldest(...dates: DateLike[]): string | null {
  let min: number | null = null;
  for (const d of dates) {
    const ms = toMs(d);
    if (ms !== null && (min === null || ms < min)) min = ms;
  }
  return min === null ? null : new Date(min).toISOString();
}

/** The newest of the given dates as an ISO string; null and unparsable inputs are skipped. */
export function newest(...dates: DateLike[]): string | null {
  let max: number | null = null;
  for (const d of dates) {
    const ms = toMs(d);
    if (ms !== null && (max === null || ms > max)) max = ms;
  }
  return max === null ? null : new Date(max).toISOString();
}

/** True when `iso` is older than `maxAgeMs` at `now`, or missing. */
export function isStale(iso: DateLike, now: DateLike, maxAgeMs: number): boolean {
  const t = toMs(iso);
  const n = toMs(now) ?? Date.now();
  return t === null || n - t > maxAgeMs;
}

/** "Dec 15, 2026", UTC, always with the year (the site's `date` format). Empty string when missing. */
export function asOfLabel(iso: DateLike): string {
  const ms = toMs(iso);
  return ms === null ? '' : date(ms, { year: 'numeric' });
}
