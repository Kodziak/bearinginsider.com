import { apiSnapshots } from '@bearing/db';
import { eq, sql } from 'drizzle-orm';
import { Pipeline } from './base';

const SOFR_SOURCE = 'benchmark:sofr';
const BASE = 'https://markets.newyorkfed.org/api/rates/secured/sofr/search.json';
const DAY = 86_400_000;
const REFRESH_MS = 20 * 3_600_000;
/** First run fetches this much history so 1Y comparisons work. */
const BACKFILL_DAYS = 4 * 366;
/** Later runs re-fetch a short window: the NY Fed can revise recent rates. */
const REFRESH_DAYS = 14;

export interface SofrRate {
  effectiveDate: string;
  percentRate: number;
}

/** Structural parse of the NY Fed payload (no zod in the indexer). Throws on drift. */
export function parseSofr(payload: unknown): SofrRate[] {
  const rows = (payload as { refRates?: unknown } | null)?.refRates;
  if (!Array.isArray(rows)) throw new Error('sofr payload: refRates missing');
  return rows.map((r: Record<string, unknown>, i) => {
    if (
      typeof r?.effectiveDate !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(r.effectiveDate) ||
      typeof r.percentRate !== 'number' ||
      !Number.isFinite(r.percentRate)
    ) {
      throw new Error(`sofr payload: bad row ${i}`);
    }
    return { effectiveDate: r.effectiveDate, percentRate: r.percentRate };
  });
}

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/**
 * Daily SOFR from the New York Fed Markets API (free, no key). The raw response of each fetch is
 * stored in api_snapshots (source 'benchmark:sofr'); readers merge snapshots, newest wins per date.
 * First run backfills ~4 years in one date-range request.
 */
export class BenchmarksPipeline extends Pipeline {
  readonly name = 'benchmarks';
  readonly intervalMs = 60 * 60_000;

  async poll(): Promise<void> {
    const [prior] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, SOFR_SOURCE));
    const hasHistory = (prior?.n ?? 0) > 0;
    if (hasHistory && (await this.snapshotAgeMs(SOFR_SOURCE)) < REFRESH_MS) return;

    const end = Date.now();
    const start = end - (hasHistory ? REFRESH_DAYS : BACKFILL_DAYS) * DAY;
    const url = `${BASE}?startDate=${iso(start)}&endDate=${iso(end)}&type=rate`;
    const res = await fetch(url, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`sofr ${res.status}`);
    const payload: unknown = await res.json();
    const rates = parseSofr(payload);
    if (rates.length === 0) throw new Error('sofr: empty response');

    await this.db.insert(apiSnapshots).values({ source: SOFR_SOURCE, status: res.status, payload });
    this.logger.info(
      {
        pipeline: this.name,
        rows: rates.length,
        from: rates.at(-1)?.effectiveDate,
        to: rates[0]?.effectiveDate,
      },
      'sofr snapshot stored',
    );
  }
}
