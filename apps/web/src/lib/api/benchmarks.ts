import 'server-only';
import {
  couponEquivalentToApy,
  TBILL_SOURCE,
  tbillCsvUrl,
  type TbillSnapshot,
} from '@bearing/core';
import type { BenchmarksDto, SofrPointDto, TbillPointDto } from '@bearing/core/api';
import { sql } from 'drizzle-orm';
import { getDb } from '@/lib/db';
import { isPublic, LICENCE, type LicencePolicy } from '@bearing/core/api';

const inRange = (d: string, from?: number, to?: number) => {
  const t = Date.parse(`${d}T00:00:00Z`);
  return (from === undefined || t >= from) && (to === undefined || t <= to);
};

interface SofrPayload {
  refRates?: { effectiveDate?: string; percentRate?: number }[];
}

type SnapRow = { source: string; payload: unknown; fetched_at: Date };

/** Every stored T-bill and SOFR snapshot in one query, merged by date (newest snapshot wins). */
export async function loadBenchmarks() {
  const rows = (await getDb().execute(sql`
    select source, payload, fetched_at from api_snapshots
    where source in (${TBILL_SOURCE}, 'benchmark:sofr') order by fetched_at asc`)) as unknown as SnapRow[];

  const tbill = new Map<string, Record<'w4' | 'w8' | 'w13' | 'w26' | 'w52', number | null>>();
  const sofr = new Map<string, number>();
  let tbillFetched: string | null = null;
  let sofrFetched: string | null = null;
  for (const r of rows) {
    const at = new Date(r.fetched_at).toISOString();
    if (r.source === TBILL_SOURCE) {
      tbillFetched = at;
      for (const x of (r.payload as TbillSnapshot)?.rows ?? []) {
        tbill.set(x.date, { w4: x.w4, w8: x.w8, w13: x.w13, w26: x.w26, w52: x.w52 });
      }
    } else {
      sofrFetched = at;
      for (const x of (r.payload as SofrPayload)?.refRates ?? []) {
        if (typeof x.effectiveDate === 'string' && typeof x.percentRate === 'number') {
          sofr.set(x.effectiveDate, x.percentRate);
        }
      }
    }
  }

  return {
    tbill: { fetchedAt: tbillFetched, map: tbill },
    sofr: { fetchedAt: sofrFetched, map: sofr },
    build(
      opts: { series: boolean; from?: number; to?: number },
      policy: LicencePolicy = LICENCE,
    ): BenchmarksDto {
      const sofrOk = isPublic('ny-fed-sofr', policy);
      const tbillOk = isPublic('us-treasury', policy);
      const frac = (percent: number | null): number | null =>
        percent === null ? null : Number((percent / 100).toFixed(6));
      const tb: TbillPointDto[] = [...tbill]
        .filter(([, v]) => v.w13 !== null)
        .map(([date, v]) => ({
          date,
          couponYield: frac(v.w13)!,
          apy: Number(couponEquivalentToApy(v.w13! / 100).toFixed(6)),
          curve: {
            w4: frac(v.w4),
            w8: frac(v.w8),
            w13: frac(v.w13),
            w26: frac(v.w26),
            w52: frac(v.w52),
          },
        }))
        .toSorted((a, b) => a.date.localeCompare(b.date));
      const sf: SofrPointDto[] = [...sofr]
        .map(([date, percent]) => ({ date, rate: Number((percent / 100).toFixed(6)) }))
        .toSorted((a, b) => a.date.localeCompare(b.date));
      const latestTb = tb.at(-1) ?? null;
      const latestSf = sf.at(-1) ?? null;
      return {
        tbill: {
          name: '13-week U.S. Treasury bill, coupon-equivalent yield',
          source: 'U.S. Treasury daily par yield curve',
          sourceUrl: latestTb ? tbillCsvUrl(Number(latestTb.date.slice(0, 4))) : null,
          fetchedAt: tbillFetched,
          latest: tbillOk ? latestTb : null,
          series:
            opts.series && tbillOk ? tb.filter((p) => inRange(p.date, opts.from, opts.to)) : null,
        },
        sofr: {
          name: 'Secured Overnight Financing Rate',
          source: 'Federal Reserve Bank of New York reference rates',
          sourceUrl: 'https://markets.newyorkfed.org/api/rates/secured/sofr/search.json',
          fetchedAt: sofrFetched,
          latest: sofrOk ? latestSf : null,
          series:
            opts.series && sofrOk ? sf.filter((p) => inRange(p.date, opts.from, opts.to)) : null,
        },
      };
    },
  };
}
