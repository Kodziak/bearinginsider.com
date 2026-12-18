import 'server-only';
import { afterLastRebase, apy } from '@bearing/core';
import { sql } from 'drizzle-orm';
import { getAaveMarkets, getReserveHistory, isTydroPool } from '../aave';
import { getDb } from '../db';
import { getMorpho } from '../morpho';
import { memoized } from '../request-memo';
import { getVaultSeries } from '../vault';
import { PAST_DAYS, type Past, type PastDays, type PastRate, type PastSeries } from './past';
import { meanOver, type RatePoint } from './past-mean';

/**
 * Stored rates behind the "in the past" figures of /strategies. Share prices come from the series of
 * the product page. Market rates are kept as samples: Tydro since its launch, Morpho for a week,
 * and every other market as one read a day from the snapshots we keep.
 */
async function vault(slug: string): Promise<PastSeries | null> {
  const d = await getVaultSeries(slug);
  if (!d) return null;
  const { series } = afterLastRebase(d.priceSeries.map((p) => ({ t: p.day, nav: p.v })));
  const windows: PastSeries['windows'] = {};
  for (const days of PAST_DAYS) {
    // Long histories hold one price a week before the last 90 days.
    const a = apy(series, days, { asOf: d.now, toleranceDays: days > 90 ? 8 : 3 });
    if (a) windows[days] = { rate: a.apy, from: a.fromT, to: a.toT };
  }
  return { source: d.priceSource, since: series[0]?.t ?? null, windows };
}

const fromPoints = (points: RatePoint[], now: number, source: string): PastSeries => {
  const windows: PastSeries['windows'] = {};
  for (const days of PAST_DAYS) {
    const m = meanOver(points, days, now);
    if (m) windows[days] = m;
  }
  return { source, since: points[0]?.t ?? null, windows };
};

type Daily = Record<string, { since: number; windows: { s?: PastRate; b?: PastRate }[] }>;

/**
 * Means of one read a day for every market in a kind of snapshot, worked out by the database so
 * that a year of snapshots never crosses the wire. One entry per window of PAST_DAYS; a window
 * counts only when reads cover its first day and at least 80% of its days.
 */
async function daily(source: string, items: ReturnType<typeof sql>): Promise<Daily> {
  const rows = (await getDb().execute(sql`
    with d as (
      select distinct on (fetched_at::date) id, fetched_at
      from api_snapshots
      where source = ${source} and status = 200 and fetched_at > now() - interval '367 days'
      order by fetched_at::date, fetched_at desc
    ), x as (
      select d.fetched_at as t, i.k, i.s, i.b
      from d join api_snapshots p on p.id = d.id cross join lateral (${items}) i
    )
    select k, w.days, avg(s) as s, avg(b) as b,
      extract(epoch from min(t)) * 1000 as a, extract(epoch from max(t)) * 1000 as z
    from x join (values (0), (7), (30), (90), (365)) w(days)
      on w.days = 0 or x.t > now() - (w.days + 1) * interval '1 day'
    where k is not null
    group by k, w.days
    having w.days = 0 or (min(t) <= now() - (w.days - 1) * interval '1 day'
      and max(t) > now() - interval '2 days' and count(*) >= w.days * 0.8)`)) as unknown as {
    k: string;
    days: number;
    s: number | string | null;
    b: number | string | null;
    a: number | string;
    z: number | string;
  }[];
  const out: Daily = {};
  for (const r of rows) {
    const at = { from: Number(r.a), to: Number(r.z) };
    const held = (out[r.k] ??= { since: at.from, windows: PAST_DAYS.map(() => ({})) });
    // The row for 0 days is the whole history: it says when it starts.
    held.since = Math.min(held.since, at.from);
    const i = PAST_DAYS.indexOf(Number(r.days) as PastDays);
    if (i < 0) continue;
    held.windows[i] = {
      ...(r.s === null ? {} : { s: { rate: Number(r.s), ...at } }),
      ...(r.b === null ? {} : { b: { rate: Number(r.b), ...at } }),
    };
  }
  return out;
}

const SNAPSHOTS = {
  aave: () =>
    daily(
      'aave:markets',
      sql`select (m->>'key') || ':' || lower(r->>'asset') as k,
            (r->>'supplyApy')::float8 as s, (r->>'borrowApy')::float8 as b
          from jsonb_array_elements(p.payload->'markets') m, jsonb_array_elements(m->'reserves') r`,
    ),
  compound: () =>
    daily(
      'compound:markets',
      sql`select (m->>'chainId') || '-' || lower(m->>'comet') as k,
            (m->>'supplyApy')::float8 as s, (m->>'borrowApy')::float8 as b
          from jsonb_array_elements(p.payload->'markets') m`,
    ),
  curvance: () =>
    daily(
      'curvance:markets',
      sql`select (p.payload->>'chainId') || '-' || lower(t->>'address') as k,
            (t->>'supplyApy')::float8 as s, (t->>'borrowApy')::float8 as b
          from jsonb_array_elements(p.payload->'markets') m, jsonb_array_elements(m->'tokens') t
          where t->>'role' = 'lend'`,
    ),
  euler: () =>
    daily(
      'euler:vaults',
      sql`select (v->>'chainId') || ':' || lower(v->>'address') as k,
            (v->>'supplyApy')::float8 as s, (v->>'borrowApy')::float8 as b
          from jsonb_array_elements(p.payload->'vaults') v`,
    ),
};
const SNAPSHOT_SOURCE = {
  aave: 'Mean of one on-chain reserve read a day',
  compound: 'Mean of one on-chain Comet read a day',
  curvance: 'Mean of one on-chain Curvance read a day',
  euler: 'Mean of one stored Euler snapshot a day (vault contract read on-chain since 2026-12-18)',
};

async function snapshot(
  kind: keyof typeof SNAPSHOTS,
  id: string,
  side: 's' | 'b',
): Promise<PastSeries> {
  const all = await memoized(`past-rates-${kind}`, SNAPSHOTS[kind], 30 * 60_000, 6 * 3_600_000, {
    shared: true,
  });
  const windows: PastSeries['windows'] = {};
  all[id]?.windows.forEach((w, i) => {
    const v = w[side];
    if (v) windows[PAST_DAYS[i]!] = v;
  });
  return { source: SNAPSHOT_SOURCE[kind], since: all[id]?.since ?? null, windows };
}

async function market(side: 's' | 'b', kind: string, id: string): Promise<PastSeries | null> {
  if (kind === 'morpho') {
    const h = (await getMorpho())?.history;
    const points = h?.byMarket.get(id);
    if (!h || !points) return null;
    return {
      ...fromPoints(
        points.flatMap((p) => {
          const v = side === 's' ? p.supplyApy : p.borrowApy;
          return v === null ? [] : [{ t: p.t * 1000, v }];
        }),
        Date.now(),
        'Mean of hourly Morpho samples, kept for 7 days',
      ),
      keptDays: 7,
    };
  }
  if (kind === 'compound') return snapshot('compound', id.toLowerCase(), side);
  if (kind === 'curvance') return snapshot('curvance', id.toLowerCase(), side);
  if (kind === 'euler') return snapshot('euler', id.toLowerCase(), side);
  const pools = await getAaveMarkets();
  const cut = id.lastIndexOf(':');
  for (const pool of pools)
    for (const r of pool.reserves) {
      const mine =
        kind === 'reserve'
          ? r.id === id
          : pool.key === id.slice(0, cut) && r.asset.toLowerCase() === id.slice(cut + 1);
      if (!mine) continue;
      if (!isTydroPool(pool.key))
        return snapshot('aave', `${pool.key}:${r.asset.toLowerCase()}`, side);
      const points = await getReserveHistory(r.chainId, r.asset, pool.key);
      return fromPoints(
        points.map((p) => ({ t: p.t, v: side === 's' ? p.supplyApy : p.borrowApy })),
        Date.now(),
        'Mean of stored on-chain Tydro reserve samples',
      );
    }
  return null;
}

async function one(key: string): Promise<PastSeries | null> {
  const [side, kind, ...rest] = key.split(':');
  if (side === 'v') return vault(key.slice(2));
  return market(side as 's' | 'b', kind!, rest.join(':'));
}

/**
 * The series of `keys`, null for one we hold nothing for. A read that fails fails the whole call:
 * the reader gets "try again", never "no stored rates". Keys are checked by the caller.
 */
export async function getPast(keys: string[]): Promise<Past> {
  const out: Past = {};
  // A few at a time: a share price is several queries.
  for (let i = 0; i < keys.length; i += 4)
    await Promise.all(
      keys.slice(i, i + 4).map(async (k) => {
        out[k] = await memoized(`past-series-2:${k}`, () => one(k), 10 * 60_000, 2 * 3_600_000, {
          shared: true,
        });
      }),
    );
  return out;
}
