/**
 * Return analytics over a NAV (or share-price) series. Pure functions, no I/O.
 *
 * Principles
 * - Facts only: no interpolation, nothing carried forward. A missing day stays missing and a
 *   window whose start has no nearby observation returns null instead of a guess.
 * - Every result carries the observations it was computed from (`fromT`/`toT`), so the UI can
 *   show the actual dates behind each number.
 * - All calendar logic is UTC.
 *
 * Annualisation (apy): compounded, `(nav_end / nav_start) ^ (365 / elapsedDays) - 1`, with
 * elapsedDays taken from the two observations actually used, not the nominal window. This is
 * NOT the SEC 7-day yield that US money-market funds publish (a simple, non-compounded
 * annualisation of net income per share); the two differ by the compounding effect and by what
 * counts as income, so do not compare them directly.
 */

export interface NavPoint {
  /** Observation time, epoch ms. */
  t: number;
  nav: number;
}

const DAY = 86_400_000;
/** Default distance allowed between a window start and the observation standing in for it. */
export const DEFAULT_TOLERANCE_DAYS = 3;
/** Cumulative returns over less than this are not annualised: the figure would be noise. */
export const MIN_ANNUALISE_DAYS = 30;

const dayOf = (t: number) => Math.floor(t / DAY) * DAY;

function valid(p: NavPoint): boolean {
  return Number.isFinite(p.t) && Number.isFinite(p.nav) && p.nav > 0;
}

export interface DailyPoint extends NavPoint {
  /** UTC midnight of the observation's day, epoch ms. */
  day: number;
}

export interface Gap {
  /** First missing UTC day (midnight, epoch ms). */
  from: number;
  /** Last missing UTC day. */
  to: number;
  days: number;
}

export interface DailyIndex {
  points: DailyPoint[];
  /** Runs of UTC days with no observation between the first and last point. */
  gaps: Gap[];
}

/**
 * Last observation per UTC day. Days without an observation are not filled; they are reported
 * in `gaps`. Non-finite or non-positive NAVs are dropped.
 */
export function dailyIndex(series: NavPoint[]): DailyIndex {
  const sorted = series.filter(valid).toSorted((a, b) => a.t - b.t);
  const byDay = new Map<number, DailyPoint>();
  for (const p of sorted) byDay.set(dayOf(p.t), { t: p.t, nav: p.nav, day: dayOf(p.t) });
  const points = [...byDay.values()];
  const gaps: Gap[] = [];
  for (let i = 1; i < points.length; i++) {
    const missing = Math.round((points[i]!.day - points[i - 1]!.day) / DAY) - 1;
    if (missing > 0) {
      gaps.push({ from: points[i - 1]!.day + DAY, to: points[i]!.day - DAY, days: missing });
    }
  }
  return { points, gaps };
}

/** Last point whose UTC day is on or before `day`. */
function lastOnOrBefore(points: DailyPoint[], day: number): DailyPoint | null {
  for (let i = points.length - 1; i >= 0; i--) if (points[i]!.day <= day) return points[i]!;
  return null;
}

export interface Window {
  /** Cumulative return as a ratio (0.012 = 1.2%). */
  ret: number;
  fromT: number;
  toT: number;
  fromNav: number;
  toNav: number;
}

function between(from: DailyPoint, to: DailyPoint): Window | null {
  if (to.t <= from.t) return null;
  return { ret: to.nav / from.nav - 1, fromT: from.t, toT: to.t, fromNav: from.nav, toNav: to.nav };
}

/** Latest observation at or before asOf, null when it is older than the tolerance (stale). */
function endPoint(points: DailyPoint[], asOf: number, toleranceDays: number): DailyPoint | null {
  const end = lastOnOrBefore(points, dayOf(asOf));
  if (!end || dayOf(asOf) - end.day > toleranceDays * DAY) return null;
  return end;
}

/** Observation standing in for a window start: latest on or before targetDay, within tolerance. */
function startPoint(
  points: DailyPoint[],
  targetDay: number,
  toleranceDays: number,
): DailyPoint | null {
  const p = lastOnOrBefore(points, targetDay);
  if (!p || targetDay - p.day > toleranceDays * DAY) return null;
  return p;
}

export interface ApyOptions {
  /** End of the window (epoch ms). Defaults to the last observation. */
  asOf?: number;
  toleranceDays?: number;
}

export interface Apy {
  /** Annualised, compounded, as a ratio. */
  apy: number;
  /** Cumulative return over the actual window. */
  cumulative: number;
  /** Elapsed days between the two observations used (can differ from the nominal window). */
  actualDays: number;
  fromT: number;
  toT: number;
}

/**
 * Annualised return over a trailing window of `days`: `(end/start)^(365/actualDays) - 1`.
 * Null when there is no observation within tolerance of the window start, when the latest
 * observation is stale relative to `asOf`, or when the history does not reach back that far.
 */
export function apy(series: NavPoint[], days: number, opts: ApyOptions = {}): Apy | null {
  const { points } = dailyIndex(series);
  const last = points.at(-1);
  if (!last || days <= 0) return null;
  const tol = opts.toleranceDays ?? DEFAULT_TOLERANCE_DAYS;
  const asOf = opts.asOf ?? last.t;
  const end = endPoint(points, asOf, tol);
  if (!end) return null;
  const start = startPoint(points, end.day - days * DAY, tol);
  if (!start) return null;
  const w = between(start, end);
  if (!w) return null;
  const actualDays = (end.t - start.t) / DAY;
  return {
    apy: (end.nav / start.nav) ** (365 / actualDays) - 1,
    cumulative: w.ret,
    actualDays,
    fromT: start.t,
    toT: end.t,
  };
}

export interface MonthReturn {
  year: number;
  /** 1..12 */
  month: number;
  /** Null when the month has no usable start or end observation. */
  ret: number | null;
  /**
   * True for the inception month (starts at the first observation, not at a month end) and for
   * the month containing asOf (ends before the month does).
   */
  partial: boolean;
  /** Observations the return was computed between (epoch ms), null if ret is null. */
  fromT: number | null;
  toT: number | null;
}

const monthKey = (day: number) => {
  const d = new Date(day);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
};

/**
 * Per calendar month (UTC): last observation of the previous month to last observation of the
 * month. The inception month starts at the first observation and the month of asOf ends at the
 * last one; both are `partial`. A month whose previous month has no observation (a gap) gets
 * `ret: null` rather than a return measured from further back. Months with no observation
 * between inception and asOf appear with `ret: null`.
 */
export function monthlyReturns(series: NavPoint[], asOf?: number): MonthReturn[] {
  const { points } = dailyIndex(series);
  const first = points[0];
  if (!first) return [];
  const limit = asOf ?? points.at(-1)!.t;
  const usable = points.filter((p) => p.day <= dayOf(limit));
  if (usable.length === 0) return [];

  const lastByMonth = new Map<number, DailyPoint>();
  const firstByMonth = new Map<number, DailyPoint>();
  for (const p of usable) {
    const k = monthKey(p.day);
    lastByMonth.set(k, p);
    if (!firstByMonth.has(k)) firstByMonth.set(k, p);
  }
  const startKey = monthKey(first.day);
  const endKey = monthKey(dayOf(limit));
  const out: MonthReturn[] = [];

  for (let k = startKey; k <= endKey; k++) {
    const year = Math.floor(k / 12);
    const month = (k % 12) + 1;
    const isInception = k === startKey;
    const monthEnd = Date.UTC(year, month, 0);
    const isCurrent = k === endKey && dayOf(limit) < monthEnd;
    const partial = isInception || isCurrent;
    const end = lastByMonth.get(k);
    const base = isInception ? firstByMonth.get(k) : lastByMonth.get(k - 1);
    const w = end && base ? between(base, end) : null;
    out.push({
      year,
      month,
      ret: w ? w.ret : null,
      partial,
      fromT: w ? w.fromT : null,
      toT: w ? w.toT : null,
    });
  }
  return out;
}

export type PeriodKey = '1M' | '3M' | 'YTD' | '1Y' | 'SI';

export interface PeriodicReturns {
  asOf: number;
  /** Cumulative returns, not annualised. Null where history is too short or stale. */
  oneMonth: Window | null;
  threeMonth: Window | null;
  ytd: Window | null;
  oneYear: Window | null;
  sinceInception: Window | null;
  /** Compounded annualisation of sinceInception; null under MIN_ANNUALISE_DAYS of history. */
  sinceInceptionAnnualised: number | null;
}

/** Same calendar day `months` earlier (UTC), clamped to the end of a shorter month. */
function monthsBefore(day: number, months: number): number {
  const d = new Date(day);
  const total = d.getUTCFullYear() * 12 + d.getUTCMonth() - months;
  const y = Math.floor(total / 12);
  const m = total % 12;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return Date.UTC(y, m, Math.min(d.getUTCDate(), lastDay));
}

/**
 * 1M, 3M, YTD, 1Y and since-inception cumulative returns at `asOf`. Window starts are the
 * latest observation on or before the calendar target (same day N months earlier; 31 Dec of the
 * previous year for YTD) within tolerance, otherwise the window is null. Since inception runs
 * from the first observation.
 */
export function periodicReturns(
  series: NavPoint[],
  asOf: number,
  toleranceDays = DEFAULT_TOLERANCE_DAYS,
): PeriodicReturns {
  const { points } = dailyIndex(series);
  const empty: PeriodicReturns = {
    asOf,
    oneMonth: null,
    threeMonth: null,
    ytd: null,
    oneYear: null,
    sinceInception: null,
    sinceInceptionAnnualised: null,
  };
  const end = endPoint(points, asOf, toleranceDays);
  if (!end) return empty;
  const endDay = end.day;
  const from = (target: number) => {
    const s = startPoint(points, target, toleranceDays);
    return s ? between(s, end) : null;
  };
  const yearStart = Date.UTC(new Date(endDay).getUTCFullYear(), 0, 1);
  const si = between(points[0]!, end);
  const siDays = si ? (si.toT - si.fromT) / DAY : 0;
  return {
    asOf,
    oneMonth: from(monthsBefore(endDay, 1)),
    threeMonth: from(monthsBefore(endDay, 3)),
    ytd: from(yearStart - DAY),
    oneYear: from(monthsBefore(endDay, 12)),
    sinceInception: si,
    sinceInceptionAnnualised:
      si && siDays >= MIN_ANNUALISE_DAYS ? (1 + si.ret) ** (365 / siDays) - 1 : null,
  };
}

export interface RatePoint {
  /** Effective date, epoch ms. */
  t: number;
  /** Annualised overnight rate as a ratio (0.0532 = 5.32%). */
  rate: number;
}

/**
 * Daily compounded index from an annualised overnight rate (SOFR, act/360):
 * `I_t = I_{t-1} * (1 + r_{t-1} * d / 360)` where d is the calendar days between the two
 * observations (3 across a weekend). The rate of an observation applies until the next one, as
 * a published overnight rate does. The index starts at 1 on the first observation. A missing
 * publication day is not filled: the earlier rate then spans the gap in d, which the caller
 * can detect with dailyIndex(...).gaps.
 */
export function rateToIndex(rates: RatePoint[]): NavPoint[] {
  const sorted = rates
    .filter((r) => Number.isFinite(r.t) && Number.isFinite(r.rate))
    .toSorted((a, b) => a.t - b.t);
  const out: NavPoint[] = [];
  let index = 1;
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0) {
      const prev = sorted[i - 1]!;
      index *= 1 + (prev.rate * (sorted[i]!.t - prev.t)) / DAY / 360;
    }
    out.push({ t: sorted[i]!.t, nav: index });
  }
  return out;
}

/** Day-over-day NAV change beyond this ratio (up or down) is treated as a re-denomination. */
export const MAX_NAV_JUMP = 0.5;

/**
 * Cuts the series at its last discontinuity: a step between consecutive daily observations of
 * more than +/-50%, which for a yield product means the feed was re-based or re-denominated, not
 * that value was made or lost. Returns the part from the break onward and the break time, so the
 * caller can say so. Nothing is rescaled or stitched across the break.
 */
export function afterLastRebase(
  series: NavPoint[],
  maxJump = MAX_NAV_JUMP,
): { series: NavPoint[]; rebasedAt: number | null } {
  const { points } = dailyIndex(series);
  let cut = 0;
  for (let i = 1; i < points.length; i++) {
    const ratio = points[i]!.nav / points[i - 1]!.nav;
    if (ratio > 1 + maxJump || ratio < 1 - maxJump) cut = i;
  }
  return cut === 0
    ? { series: points, rebasedAt: null }
    : { series: points.slice(cut), rebasedAt: points[cut]!.t };
}
