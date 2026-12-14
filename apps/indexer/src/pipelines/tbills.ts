import {
  TBILL_SOURCE,
  latestTbill,
  parseTbillCsv,
  tbillCsvUrl,
  type TbillRow,
  type TbillSnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq } from 'drizzle-orm';
import { Pipeline } from './base';

// Treasury posts a day's rates in the evening (US time): 6 hours keeps the lag under a business day.
const REFRESH_MS = 6 * 3_600_000;

/**
 * Daily US Treasury bill rates (free, no key) as the benchmark. Kept apart from BenchmarksPipeline
 * so a Treasury failure never blocks SOFR. One CSV per calendar year; the previous year is fetched
 * too because a January file can be nearly empty.
 */
export class TbillsPipeline extends Pipeline {
  readonly name = 'tbills';
  readonly intervalMs = 60 * 60_000;

  async poll(): Promise<void> {
    const [last] = await this.db
      .select({ fetchedAt: apiSnapshots.fetchedAt })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, TBILL_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    if (last && Date.now() - last.fetchedAt.getTime() < REFRESH_MS) return;

    const year = new Date().getUTCFullYear();
    const urls = [tbillCsvUrl(year), tbillCsvUrl(year - 1)];
    const rows: TbillRow[] = [];
    for (const url of urls) {
      const res = await fetch(url, { headers: { accept: 'text/csv' } });
      if (!res.ok) throw new Error(`tbill ${res.status}`);
      rows.push(...parseTbillCsv(await res.text()));
    }
    if (rows.length === 0) throw new Error('tbill: no rows in either year');

    const payload = { urls, rows } satisfies TbillSnapshot;
    await this.db.insert(apiSnapshots).values({ source: TBILL_SOURCE, status: 200, payload });
    this.logger.info(
      { pipeline: this.name, rows: rows.length, newest: latestTbill(rows)?.date ?? rows[0]?.date },
      'tbill snapshot stored',
    );
  }
}
