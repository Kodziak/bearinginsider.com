/**
 * US Treasury bill rates as the risk-free benchmark, and the comparison of a product's yield to it.
 *
 * Source: U.S. Treasury "Daily Treasury Bill Rates" CSV (free, no key), one file per calendar year:
 *   https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/<YEAR>/all?type=daily_treasury_bill_rates&field_tdr_date_value=<YEAR>&page&_format=csv
 * Header (checked 2026-12-04): Date,"4 WEEKS BANK DISCOUNT","4 WEEKS COUPON EQUIVALENT",…,"52 WEEKS COUPON EQUIVALENT".
 * Dates are MM/DD/YYYY, newest first. Rates are percents. Missing tenors are empty cells.
 *
 * We use the coupon-equivalent (investment) yield, not the bank discount rate: the discount rate is
 * quoted on face value and understates what a holder earns.
 */

export const TBILL_SOURCE = 'benchmark:tbill';

export const tbillCsvUrl = (year: number) =>
  `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${year}/all?type=daily_treasury_bill_rates&field_tdr_date_value=${year}&page&_format=csv`;

export const TBILL_PAGE_URL =
  'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_bill_rates';

/** Coupon-equivalent yields in percent, as published. Null when the tenor was not quoted that day. */
export interface TbillRow {
  /** ISO date, YYYY-MM-DD. */
  date: string;
  w4: number | null;
  w8: number | null;
  w13: number | null;
  w26: number | null;
  w52: number | null;
}

/** Payload stored in api_snapshots (source TBILL_SOURCE). Readers merge snapshots, newest wins per date. */
export interface TbillSnapshot {
  urls: string[];
  rows: TbillRow[];
}

const TENORS = { w4: 4, w8: 8, w13: 13, w26: 26, w52: 52 } as const;

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/** Parse one Treasury bill-rates CSV. Throws when the header no longer has what we read. */
export function parseTbillCsv(text: string): TbillRow[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length === 0) return [];
  const header = splitCsvLine(lines[0]!).map((h) => h.toUpperCase());
  if (header[0] !== 'DATE') throw new Error('tbill csv: first column is not Date');
  const col = Object.fromEntries(
    Object.entries(TENORS).map(([k, w]) => [k, header.indexOf(`${w} WEEKS COUPON EQUIVALENT`)]),
  ) as Record<keyof typeof TENORS, number>;
  if (col.w13 < 0) throw new Error('tbill csv: 13 WEEKS COUPON EQUIVALENT missing');

  return lines.slice(1).map((line, i) => {
    const cells = splitCsvLine(line);
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(cells[0] ?? '');
    if (!m) throw new Error(`tbill csv: bad date on row ${i + 1}`);
    const read = (k: keyof typeof TENORS) => {
      const raw = col[k] < 0 ? '' : (cells[col[k]] ?? '');
      if (raw === '' || raw.toUpperCase() === 'N/A') return null;
      const n = Number(raw);
      if (!Number.isFinite(n)) throw new Error(`tbill csv: bad ${k} on row ${i + 1}`);
      return n;
    };
    return {
      date: `${m[3]}-${m[1]}-${m[2]}`,
      w4: read('w4'),
      w8: read('w8'),
      w13: read('w13'),
      w26: read('w26'),
      w52: read('w52'),
    };
  });
}

/**
 * Coupon-equivalent yield of a bill (simple, 365-day basis) to an APY, assuming the holder rolls the
 * bill at the same rate: (1 + r × d/365)^(365/d) − 1. Vault yields are quoted as APY, so the
 * comparison is made on this basis. 13 weeks = 91 days.
 */
export function couponEquivalentToApy(ratio: number, days = 91): number {
  return Math.pow(1 + (ratio * days) / 365, 365 / days) - 1;
}

/** Latest row that has a 13-week quote, from rows in any order. */
export function latestTbill(rows: TbillRow[]): (TbillRow & { w13: number }) | null {
  let best: (TbillRow & { w13: number }) | null = null;
  for (const r of rows) {
    if (r.w13 === null) continue;
    if (!best || r.date > best.date) best = r as TbillRow & { w13: number };
  }
  return best;
}

/**
 * Where a product's yield sits against the benchmark.
 * - base-above: the base yield alone beats T-bills.
 * - incentives-carry: base is below T-bills, the total beats them only because of incentives.
 * - below: even the total (with counted incentives) is below T-bills.
 * - total-above-unsplit: the total beats T-bills but base and incentives cannot be separated.
 * - total-below-unsplit: the total is below T-bills and the split is unknown.
 * - not-comparable: not a USD product, or no yield to compare.
 */
export type BenchmarkClass =
  | 'base-above'
  | 'incentives-carry'
  | 'below'
  | 'total-above-unsplit'
  | 'total-below-unsplit'
  | 'not-comparable';

export interface YieldVsBenchmark {
  class: BenchmarkClass;
  /** base − benchmark, ratio. Null when base is unknown. */
  baseSpread: number | null;
  /** total − benchmark, ratio. Null when the total is unknown (Midas: incentives not tracked). */
  totalSpread: number | null;
  /** True when part of what lifts the total over the benchmark is a points estimate. */
  reliesOnPoints: boolean;
  /** Why the product is not comparable, when it is not. */
  reason?: string;
}

export interface ComparableYield {
  base: number | null;
  total: number | null;
  incentives: { form: 'points' | 'token' | 'unknown'; apy: number | null; inTotal: boolean }[];
  /** False when incentives are not tracked (Midas): only the base is compared. */
  incentivesTracked: boolean;
}

/**
 * Compare a yield to the benchmark APY (both ratios). `usd` false puts the product in not-comparable:
 * a BTC or gold yield is earned in that asset, so a USD rate says nothing about it.
 * With incentives not tracked, the total is unknown and the class is decided on the base alone
 * (base-above or below); the UI must say the total was not measured.
 */
export function compareToBenchmark(
  y: ComparableYield | null,
  benchmark: number,
  usd: boolean,
): YieldVsBenchmark {
  const none = (reason: string): YieldVsBenchmark => ({
    class: 'not-comparable',
    baseSpread: null,
    totalSpread: null,
    reliesOnPoints: false,
    reason,
  });
  if (!usd) return none('Not a USD product. Its yield is earned in another asset.');
  if (!y || (y.base === null && y.total === null)) return none('No yield to compare.');

  const total = y.incentivesTracked ? y.total : null;
  const baseSpread = y.base === null ? null : y.base - benchmark;
  const totalSpread = total === null ? null : total - benchmark;
  const counted = y.incentives.filter((i) => i.inTotal && (i.apy ?? 0) > 0);

  if (baseSpread === null) {
    // Without a base there is no split, and an untracked total cannot be compared at all.
    if (totalSpread === null) return none('Base yield unknown and total not tracked.');
    return {
      class: totalSpread >= 0 ? 'total-above-unsplit' : 'total-below-unsplit',
      baseSpread,
      totalSpread,
      reliesOnPoints: false,
    };
  }
  if (baseSpread >= 0)
    return { class: 'base-above', baseSpread, totalSpread, reliesOnPoints: false };
  if (totalSpread !== null && totalSpread >= 0) {
    return {
      class: 'incentives-carry',
      baseSpread,
      totalSpread,
      reliesOnPoints: counted.some((i) => i.form === 'points'),
    };
  }
  return { class: 'below', baseSpread, totalSpread, reliesOnPoints: false };
}
