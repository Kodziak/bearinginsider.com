/** Window arithmetic for the "what changed" page. Pure. */

const DAY = 86_400_000;

export interface TimePoint {
  /** Epoch ms. */
  t: number;
  v: number;
}

export interface Move {
  from: number;
  to: number;
  fromAt: number;
  toAt: number;
  /** to - from. */
  abs: number;
  /** to / from - 1, null when from is not above zero. */
  rel: number | null;
}

/**
 * Change of a series between its newest point and the newest point at or before `days` earlier
 * than that. Both ends come from the same series. Null when no point is old enough: a series that
 * starts later has no base, and a missing base is never read as zero.
 */
export function seriesMove(series: TimePoint[], days: number): Move | null {
  const last = series.at(-1);
  if (!last) return null;
  const cutoff = last.t - days * DAY;
  let base: TimePoint | null = null;
  for (const p of series) {
    if (p.t > cutoff) break;
    base = p;
  }
  if (!base) return null;
  return {
    from: base.v,
    to: last.v,
    fromAt: base.t,
    toAt: last.t,
    abs: last.v - base.v,
    rel: base.v > 0 ? last.v / base.v - 1 : null,
  };
}

/** Annualised growth of a price series over the last `days`, null without a base or on a flat span. */
export function navApy(series: TimePoint[], days: number): number | null {
  const m = seriesMove(series, days);
  if (!m || m.from <= 0) return null;
  const span = (m.toAt - m.fromAt) / DAY;
  if (span < days * 0.5) return null;
  const apy = (m.to / m.from) ** (365 / span) - 1;
  return Number.isFinite(apy) ? apy : null;
}

/** Largest first by absolute size. Entries without a number are dropped. */
export function rankByMagnitude<T>(rows: T[], by: (row: T) => number | null, limit: number): T[] {
  return rows
    .flatMap((row) => {
      const x = by(row);
      return x === null || !Number.isFinite(x) ? [] : [{ row, size: Math.abs(x) }];
    })
    .toSorted((a, b) => b.size - a.size)
    .slice(0, limit)
    .map((e) => e.row);
}
