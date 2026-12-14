import 'server-only';
import { couponEquivalentToApy, latestTbill, tbillCsvUrl, TBILL_SOURCE } from '@bearing/core';
import type { TbillRow, TbillSnapshot } from '@bearing/core';
import { sql } from 'drizzle-orm';
import { getDb } from './db';
import { memoized } from './request-memo';

export interface Tbill {
  /** ISO date of the quote (a business day, published the next day). */
  date: string;
  /** 13-week coupon-equivalent yield, percent as published. */
  w13Percent: number;
  /** The same rate as an APY, ratio (0.0439), assuming the bill is rolled. */
  apy: number;
  curve: {
    w4: number | null;
    w8: number | null;
    w13: number;
    w26: number | null;
    w52: number | null;
  };
  /** When we last fetched the data, ISO. */
  fetchedAt: string;
  /** The CSV the quote came from. */
  url: string;
}

const WEEKDAY = (t: number) => {
  const d = new Date(t).getUTCDay();
  return d !== 0 && d !== 6;
};

/**
 * Business days the newest quote is behind: weekdays strictly after the quote date and strictly
 * before today (UTC), since Treasury posts a day's rates in the evening. Thursday's quote read on
 * Monday morning is 1 (Friday is missing), not the 4 calendar days it looks like. Holidays are not
 * modelled; the stale threshold leaves room for one.
 */
export function businessDaysBehind(quoteDate: string, nowMs: number): number {
  const DAY_MS = 86_400_000;
  const today = Math.floor(nowMs / DAY_MS) * DAY_MS;
  let n = 0;
  for (let t = Date.parse(`${quoteDate}T00:00:00Z`) + DAY_MS; t < today; t += DAY_MS)
    if (WEEKDAY(t)) n++;
  return n;
}

/** A T-bill quote is stale when more than this many business days are missing (2 absorbs a holiday). */
export const TBILL_STALE_BUSINESS_DAYS = 2;

export const tbillIsStale = (quoteDate: string, nowMs: number) =>
  businessDaysBehind(quoteDate, nowMs) > TBILL_STALE_BUSINESS_DAYS;

/** Latest 3-month T-bill from the stored Treasury snapshots (newest fetch wins per date). */
/** Every stored Treasury snapshot, oldest first: shared by getTbill and getTbillIndex, 60 s memo. */
const tbillSnapshots = () =>
  memoized(
    'tbill-snapshots',
    async () =>
      (await getDb().execute(sql`
        select payload, fetched_at from api_snapshots
        where source = ${TBILL_SOURCE} order by fetched_at asc`)) as unknown as {
        payload: TbillSnapshot;
        fetched_at: Date;
      }[],
  );

export async function getTbill(): Promise<Tbill | null> {
  const found = await tbillSnapshots();
  if (found.length === 0) return null;

  const byDate = new Map<string, TbillRow>();
  for (const snap of found) {
    for (const r of snap.payload?.rows ?? []) {
      byDate.set(r.date, r);
    }
  }
  const latest = latestTbill([...byDate.values()]);
  if (!latest) return null;
  const year = Number(latest.date.slice(0, 4));
  return {
    date: latest.date,
    w13Percent: latest.w13,
    apy: couponEquivalentToApy(latest.w13 / 100),
    curve: { w4: latest.w4, w8: latest.w8, w13: latest.w13, w26: latest.w26, w52: latest.w52 },
    fetchedAt: new Date(found.at(-1)!.fetched_at).toISOString(),
    url: tbillCsvUrl(year),
  };
}

const DAY = 86_400_000;

export interface TbillIndex {
  /** Daily index levels, 1 on the first date: the 13-week bill rolled and compounded daily. */
  points: { day: number; v: number }[];
  /** First and last quote date used, ISO. */
  from: string;
  to: string;
  fetchedAt: string;
}

/**
 * Rolling 3-month T-bill as an index. Each calendar day grows by (1 + APY)^(1/365), where the APY is
 * the latest published 13-week rate on or before that day (weekends and holidays carry the last
 * rate). Null when fewer than two quotes are stored.
 */
export async function getTbillIndex(): Promise<TbillIndex | null> {
  const found = await tbillSnapshots();
  if (found.length === 0) return null;
  const byDate = new Map<string, number>();
  for (const snap of found) {
    for (const r of snap.payload?.rows ?? []) if (r.w13 !== null) byDate.set(r.date, r.w13);
  }
  const quotes = [...byDate]
    .map(([date, w13]) => ({ date, t: Date.parse(`${date}T00:00:00Z`), w13 }))
    .toSorted((a, b) => a.t - b.t);
  if (quotes.length < 2) return null;
  const points: { day: number; v: number }[] = [];
  let level = 1;
  let q = 0;
  const end = quotes.at(-1)!.t;
  for (let t = quotes[0]!.t; t <= end; t += DAY) {
    while (q + 1 < quotes.length && quotes[q + 1]!.t <= t) q++;
    if (t > quotes[0]!.t)
      level *= Math.pow(1 + couponEquivalentToApy(quotes[q]!.w13 / 100), 1 / 365);
    points.push({ day: t, v: level });
  }
  return {
    points,
    from: quotes[0]!.date,
    to: quotes.at(-1)!.date,
    fetchedAt: new Date(found.at(-1)!.fetched_at).toISOString(),
  };
}
