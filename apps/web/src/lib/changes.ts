import 'server-only';
import {
  afterLastRebase,
  dropNavOutliers,
  apy as coreApy,
  rankByMagnitude,
  seriesMove,
  type Move,
  type TimePoint,
} from '@bearing/core';
import type { AdminFacts } from '@bearing/core';
import { contractFacts } from '@bearing/db';
import { PRODUCTS } from '@bearing/registry';
import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { connection } from 'next/server';
import { morphoSeries, type Universe, type VaultSummary } from './data';
import { getDb } from './db';
import { launchCoverage, launchDate } from './changes-launch';
import { APY_MOVE_MIN_TVL_USD, APY_OUTLIER_RATIO, LAUNCH_MIN_TVL_USD } from './changes-constants';
import { TVL_FLOOR_USD } from './floor';
import { houseApyOf, NET_APY_METHOD_LABEL, statedApy } from './house-apy';
import { adminLabel } from '@/components/risk/format';
import type { ProductEvent } from './events';
import { memoized } from './request-memo';
import { apyRankable } from './rankable';
import { productIndex } from './vault';

/**
 * Facts for the "What changed" page: products that went live recently, TVL moves over 7 and 30
 * days, and moves between a 7d and a 30d APY. Every row says which series it comes from and the
 * dates of both ends. Nothing here ranks products by quality; it orders by size of change.
 */

const DAY = 86_400_000;
/** History pulled from the database. Covers the 30d window plus carry-forward for sparse NAV feeds. */
const LOOKBACK_DAYS = 120;
const NEW_WINDOW_DAYS = 30;
const TOP_N = 15;

export { APY_MOVE_MIN_TVL_USD, APY_OUTLIER_RATIO, LAUNCH_MIN_TVL_USD };

export interface TvlMove {
  slug: string;
  name: string;
  provider: VaultSummary['provider'];
  tvlUsd: number;
  d7: Move | null;
  d30: Move | null;
  /** Where the series comes from, plain words. */
  basis: string;
}

export interface ApyMove {
  slug: string;
  name: string;
  provider: VaultSummary['provider'];
  /** Ratios (0.0642). */
  short: number;
  long: number;
  /** short - long, ratio points. */
  change: number;
  basis: string;
  /** Epoch ms of the data behind the figures. */
  asOf: number | null;
  /** The gap is wider than 25 percentage points: shown, flagged. */
  outlier: boolean;
  /**
   * What moved the NAV over the short window, Midas only: the total change, the number of NAV
   * updates and the largest single update. Null where the series is not a NAV feed.
   */
  nav7d: NavWindow | null;
}

/** NAV feed facts over the last 7 days. Ratios; `at` is epoch ms of the largest update. */
export interface NavWindow {
  /** Epoch ms of the NAV point the change is measured from (at or before the window start). */
  from: number;
  change: number;
  updates: number;
  step: { change: number; at: number } | null;
}

/** One product's trailing 30-day APY, once a week. Null where the series has no value then. */
export interface ApyWeekly {
  slug: string;
  category: VaultSummary['category'];
  points: (number | null)[];
}

/** Trailing 30-day APY at two dates of one product's own price series. Ratios (0.0642). */
export interface ApyShift {
  from: number;
  to: number;
  /** Epoch ms of the last price point behind each figure. */
  fromAt: number;
  toAt: number;
  /** to - from, ratio points. */
  change: number;
}

/**
 * Change of a product's net APY over 7 and 30 days. Both ends are the annualised change of the
 * product's own share price or NAV over the 30 days up to that date, so the method is the same at
 * both ends. It is not the provider's quoted APY.
 */
export interface NetApyMove {
  slug: string;
  name: string;
  provider: VaultSummary['provider'];
  tvlUsd: number;
  /** Trailing 30-day APY at the newest price point. */
  apyNow: number;
  asOf: number;
  d7: ApyShift | null;
  d30: ApyShift | null;
  /** Where the series comes from, plain words. */
  basis: string;
  /** Either window moved by more than 25 percentage points. */
  outlier: boolean;
}

export interface NewProduct {
  slug: string;
  name: string;
  provider: VaultSummary['provider'];
  /** Epoch ms of the launch date its source states (see `launchDate`). */
  since: number;
  basis: string;
  tvlUsd: number | null;
  /** The 30-day APY, or the provider's figure with `method` naming how it is measured. */
  apy: number | null;
  method: string | null;
}

export interface Changes {
  now: number;
  newProducts: NewProduct[];
  /** Products launched in the window, newest first. */
  newWindowDays: number;
  /** The most recent launches when the window is empty, so the page never shows a bare void. */
  latestLaunches: NewProduct[];
  /** Products whose launch date is not known yet (history still backfilling). */
  launchUnknown: number;
  /** Per provider: products with a launch date from a stated source, and all listed products. */
  launchCoverage: ReturnType<typeof launchCoverage>;
  tvl: TvlMove[];
  /** Gaps between the 7d and 30d APY, products at or above the APY floor only. */
  apy: ApyMove[];
  /** Net APY at several dates for every listed product with a usable price series. */
  apyChanges: NetApyMove[];
  /** Week ends (epoch ms, oldest first) of `apyWeekly`. */
  weeks: number[];
  /** Trailing 30-day APY of each listed, rankable product with a price series, once a week. */
  apyWeekly: ApyWeekly[];
  /** Products at or above the APY floor, and how many of them have each window. */
  apyCoverage: { eligible: number; d7: number; d30: number };
  /** Products at or above the APY floor left out of APY moves because their NAV is below its 90-day high. */
  apyBelowHigh: number;
  /** Launches left out for TVL under the launch floor or not yet known. */
  launchesHidden: number;
  /** Series-latest against the live TVL, so a method gap is visible instead of read as a move. */
  asOf: {
    midas: number | null;
    accountable: string | null;
    morpho: string | null;
    avant: string | null;
  };
  /** Vaults with TVL above the floor that no series could be built for. */
  withoutSeries: number;
}

type Row = Record<string, unknown>;
async function rows<T extends Row>(query: ReturnType<typeof sql>): Promise<T[]> {
  return (await getDb().execute(query)) as unknown as T[];
}

const inList = (values: string[]) =>
  values.length === 0
    ? `('')`
    : `(${values.map((v) => `'${v.replace(/[^0-9a-fx]/gi, '')}'`).join(',')})`;

const dayMs = (d: Date | string) => new Date(d).getTime();
const key = (chainId: number, address: string) => `${chainId}:${address.toLowerCase()}`;

/** Token contracts of a registry product, by role. */
function tokens(slug: string, role: string) {
  const p = PRODUCTS.find((x) => x.slug === slug);
  return (p?.deployments ?? []).flatMap((d) =>
    d.contracts
      .filter((c) => c.role === role)
      .map((c) => ({ chainId: d.chainId as number, address: c.address.toLowerCase() })),
  );
}

const TOKEN_ROLE: Partial<Record<VaultSummary['provider'], string>> = {
  midas: 'midas.token',
  accountable: 'accountable.shares',
  avant: 'avant.shares',
  // First mint only (launch date): the indexer reads Atoma's shares from the proxy deployment block.
  atoma: 'atoma.shares',
};

interface Built {
  tvl: Map<string, { series: TimePoint[]; basis: string }>;
  /** Share price or NAV per day, any unit, for products whose APY history can be derived. */
  price: Map<string, { series: TimePoint[]; basis: string }>;
  nav: Map<string, TimePoint[]>;
  first: Map<string, number>;
}

async function build(u: Universe): Promise<Built> {
  const since = new Date(u.now - LOOKBACK_DAYS * DAY).toISOString();
  const chain = u.vaults.filter((v) => TOKEN_ROLE[v.provider]);
  const tokenOf = new Map(
    chain.map((v) => [v.slug, tokens(v.slug, TOKEN_ROLE[v.provider]!)] as const),
  );
  const allTokens = [...tokenOf.values()].flat();
  const midas = u.vaults.filter((v) => v.provider === 'midas' && v.coverage.complete);
  const feeds = midas.flatMap((v) => tokens(v.slug, 'midas.feed'));
  const acc = u.vaults.filter(
    (v) => v.provider === 'accountable' && v.accountable && v.tvlUsd !== null,
  );

  const [supply, firstRows, navRows, samples] = await Promise.all([
    rows<{ chain_id: number; address: string; day: Date; supply: string }>(sql`
      select chain_id, address, day, supply from daily_supply
      where address in ${sql.raw(inList(allTokens.map((t) => t.address)))} and day >= ${since}
      order by day`),
    rows<{ chain_id: number; address: string; first: Date }>(sql`
      select chain_id, address, min(day) as first from daily_supply
      where address in ${sql.raw(inList(allTokens.map((t) => t.address)))}
      group by 1, 2`),
    rows<{ chain_id: number; address: string; day: Date; nav: string }>(sql`
      select chain_id, address, date_trunc('day', block_time) as day,
        (array_agg((args->>'data')::numeric order by block_number desc, log_index desc))[1] as nav
      from raw_logs
      where event = 'AnswerUpdated' and address in ${sql.raw(inList(feeds.map((f) => f.address)))}
        and block_time >= ${since}
      group by 1, 2, 3 order by 3`),
    acc.length === 0
      ? Promise.resolve(
          [] as { address: string; day: Date; ts: string | null; sp: string | null }[],
        )
      : rows<{ address: string; day: Date; ts: string | null; sp: string | null }>(sql`
          select address, date_trunc('day', hour) as day,
            (array_agg(total_supply order by hour desc))[1] as ts,
            (array_agg(share_price order by hour desc))[1] as sp
          from state_samples
          where address in ${sql.raw(inList(acc.flatMap((v) => tokens(v.slug, 'accountable.shares').map((t) => t.address))))}
            and hour >= ${since}
          group by 1, 2 order by 2`),
  ]);

  // Lagoon and Euler: one on-chain totalAssets() read a day per vault (vault_tvl_daily).
  const dailyRows = await vaultDaily(since);
  const dailyOf = Map.groupBy(dailyRows, (r) => `${r.chain_id}:${r.vault.toLowerCase()}`);

  const supplyOf = Map.groupBy(supply, (r) => key(r.chain_id, r.address));
  // Feed answers far off the level a feed mostly reports (an unscaled 100000) are left out.
  const navOf = new Map(
    [...Map.groupBy(navRows, (r) => key(r.chain_id, r.address))].map(([k, list]) => [
      k,
      dropNavOutliers(list, (r) => Number(r.nav)).kept,
    ]),
  );
  const samplesOf = Map.groupBy(samples, (r) => r.address.toLowerCase());
  const firstOf = new Map(firstRows.map((r) => [key(r.chain_id, r.address), dayMs(r.first)]));

  const out: Built = { tvl: new Map(), price: new Map(), nav: new Map(), first: new Map() };

  for (const v of u.vaults) {
    const toks = tokenOf.get(v.slug);
    if (toks?.length && v.coverage.complete) {
      const firsts = toks.flatMap((t) => firstOf.get(key(t.chainId, t.address)) ?? []);
      if (firsts.length) out.first.set(v.slug, Math.min(...firsts));
    }

    if (v.provider === 'midas' && v.coverage.complete && v.tvlUsd !== null) {
      const price = u.prices[v.denomination] ?? null;
      if (price === null) continue;
      const feedList = tokens(v.slug, 'midas.feed');
      // Per deployment: end-of-day supply times the last NAV update on or before that day.
      const perDeployment: TimePoint[][] = [];
      for (const t of toks ?? []) {
        const feed = feedList.find((f) => f.chainId === t.chainId);
        const nav = (feed ? (navOf.get(key(feed.chainId, feed.address)) ?? []) : []).map((r) => ({
          t: dayMs(r.day),
          v: Number(r.nav) / 1e8,
        }));
        if (feed && nav.length) {
          if (t.chainId === 1 || !out.nav.has(v.slug)) out.nav.set(v.slug, nav);
        }
        const sup = supplyOf.get(key(t.chainId, t.address)) ?? [];
        let i = 0;
        let last: number | null = null;
        const pts: TimePoint[] = [];
        for (const s of sup) {
          const day = dayMs(s.day);
          while (i < nav.length && nav[i]!.t <= day) last = nav[i++]!.v;
          if (last !== null) pts.push({ t: day, v: (Number(s.supply) / 1e18) * last * price });
        }
        if (pts.length) perDeployment.push(pts);
      }
      const navSeries = out.nav.get(v.slug);
      if (navSeries && navSeries.length > 1) {
        const { series } = afterLastRebase(navSeries.map((p) => ({ t: p.t, nav: p.v })));
        out.price.set(v.slug, {
          series: series.map((p) => ({ t: p.t, v: p.nav })),
          basis: 'Midas NAV feed, annualised change over 30 days',
        });
      }
      const merged = sumByDay(perDeployment);
      if (merged.length)
        out.tvl.set(v.slug, {
          series: merged,
          basis: 'End-of-day token supply times the Midas NAV feed',
        });
    } else if (v.provider === 'accountable' && v.accountable && v.tvlUsd !== null) {
      const a = v.accountable;
      const price = a.tvlAsset && a.tvlAsset > 0 ? v.tvlUsd / a.tvlAsset : null;
      const addr = tokens(v.slug, 'accountable.shares')[0]?.address;
      if (!addr || price === null) continue;
      const pts = (samplesOf.get(addr) ?? []).flatMap((r): TimePoint[] =>
        r.ts === null || r.sp === null
          ? []
          : [
              {
                t: dayMs(r.day),
                v:
                  (Number(r.ts) / 10 ** a.assetDecimals) *
                  (Number(r.sp) / 10 ** a.assetDecimals) *
                  price,
              },
            ],
      );
      const prices = (samplesOf.get(addr) ?? []).flatMap((r): TimePoint[] =>
        r.sp === null ? [] : [{ t: dayMs(r.day), v: Number(r.sp) / 10 ** a.assetDecimals }],
      );
      if (prices.length > 1)
        out.price.set(v.slug, {
          series: prices,
          basis: 'Share price read on-chain once a day, annualised change over 30 days',
        });
      if (pts.length)
        out.tvl.set(v.slug, {
          series: pts,
          basis: 'Share supply times share price, read on-chain once a day, at today’s asset price',
        });
    } else if (v.morpho && v.tvlUsd !== null && v.morpho.totalAssets > 0) {
      const price = v.tvlUsd / v.morpho.totalAssets;
      const pts = v.morpho.tvlHistory.map(([t, assets]): TimePoint => ({ t, v: assets * price }));
      if (v.morpho.history.length > 1)
        out.price.set(v.slug, {
          // Same series as the headline: daily history plus the latest on-chain read.
          series: morphoSeries(v.morpho).map(({ t, nav }): TimePoint => ({ t, v: nav })),
          basis: 'Morpho daily share price, annualised change over 30 days',
        });
      if (pts.length)
        out.tvl.set(v.slug, {
          series: pts,
          basis:
            'Daily total assets (Morpho API until 4 Dec 2026, on-chain since), at today’s asset price',
        });
    } else if ((v.lagoon || v.euler) && v.tvlUsd !== null) {
      const f = v.lagoon ?? v.euler!;
      // Dollars per asset unit, as the vault's own TVL implies today (the Overview chart's method).
      const price = f.totalAssets && f.totalAssets > 0 ? v.tvlUsd / f.totalAssets : null;
      const list = dailyOf.get(`${f.chainId}:${f.address.toLowerCase()}`) ?? [];
      const sp = list.flatMap((x): TimePoint[] =>
        x.price === null ? [] : [{ t: Number(x.d) * DAY, v: Number(x.price) }],
      );
      if (sp.length > 1)
        out.price.set(v.slug, {
          series: sp,
          basis: 'Daily on-chain share price, annualised change over 30 days',
        });
      if (price !== null && list.length)
        out.tvl.set(v.slug, {
          series: list.map((x) => ({ t: Number(x.d) * DAY, v: Number(x.units) * price })),
          basis: 'Daily on-chain totalAssets() at 00:00 UTC, at today’s asset price',
        });
    } else if (v.earn && v.tvlUsd !== null) {
      const sup = supplyOf.get(key(INK_CHAIN, v.earn.address)) ?? [];
      const lastSupply = sup.at(-1) ? Number(sup.at(-1)!.supply) : 0;
      if (lastSupply > 0)
        out.tvl.set(v.slug, {
          series: sup.map((s) => ({
            t: dayMs(s.day),
            v: (Number(s.supply) / lastSupply) * v.tvlUsd!,
          })),
          basis: 'End-of-day token supply, at today’s share price and asset price',
        });
    }
  }
  return out;
}

const INK_CHAIN = 57073;

type DailyRow = {
  chain_id: number;
  vault: string;
  d: string;
  units: string;
  /** Assets one share redeems for, decimal-adjusted. Null until the pipeline filled it. */
  price: string | null;
};

const missingRelation = (e: unknown, code: string, pattern: RegExp) => {
  for (let err: unknown = e, i = 0; err && i < 4; i++) {
    const o = err as { code?: string; message?: string; cause?: unknown };
    if (o.code === code || pattern.test(o.message ?? '')) return true;
    err = o.cause;
  }
  return false;
};

/** Daily totalAssets and share price of Lagoon and Euler vaults. Empty while the table does not exist. */
async function vaultDaily(since: string): Promise<DailyRow[]> {
  try {
    return await rows<DailyRow>(sql`
      select chain_id, vault, (extract(epoch from day) / 86400)::bigint as d,
        (total_assets / power(10::numeric, asset_decimals))::text as units,
        (share_price / power(10::numeric, asset_decimals))::text as price
      from vault_tvl_daily where day >= ${since} order by day`);
  } catch (e) {
    // Before migration 0004 the share_price column does not exist: read the totals alone.
    if (!missingRelation(e, '42703', /share_price/i)) {
      if (missingRelation(e, '42P01', /relation .* does not exist/i)) return [];
      throw e;
    }
  }
  try {
    return await rows<DailyRow>(sql`
      select chain_id, vault, (extract(epoch from day) / 86400)::bigint as d,
        (total_assets / power(10::numeric, asset_decimals))::text as units,
        null::text as price
      from vault_tvl_daily where day >= ${since} order by day`);
  } catch (e) {
    if (missingRelation(e, '42P01', /relation .* does not exist/i)) return [];
    throw e;
  }
}

/** Add several daily series on the union of their days, carrying each forward (0 before its start). */
function sumByDay(series: TimePoint[][]): TimePoint[] {
  if (series.length === 1) return series[0]!;
  const days = [...new Set(series.flatMap((s) => s.map((p) => p.t)))].toSorted((a, b) => a - b);
  return days.map((t) => ({
    t,
    v: series.reduce((sum, s) => sum + (s.findLast((p) => p.t <= t)?.v ?? 0), 0),
  }));
}

function launch(v: VaultSummary, first: Map<string, number>): NewProduct | null {
  const d = launchDate(v, first.get(v.slug) ?? null);
  if (d === null) return null;
  return {
    slug: v.slug,
    name: v.name,
    provider: v.provider,
    since: d.since,
    basis: d.basis,
    tvlUsd: v.tvlUsd,
    apy: statedApy(v),
    method:
      houseApyOf(v) === null && v.netApy !== null && v.netApyMethod
        ? NET_APY_METHOD_LABEL[v.netApyMethod]
        : null,
  };
}

async function compute(u: Universe): Promise<Changes> {
  const built = await build(u);
  const listed = u.vaults.filter((v) => v.tvlUsd !== null && v.tvlUsd >= TVL_FLOOR_USD);

  const tvl: TvlMove[] = listed.flatMap((v) => {
    const s = built.tvl.get(v.slug);
    const last = s?.series.at(-1)?.v;
    if (!s || !last || last <= 0) return [];
    // Both ends come from the series. Where the series ends at a different level than the live
    // TVL (a definition gap, for example Accountable's USD TVL against share supply times price),
    // it is scaled to the live figure so the dollar change matches the TVL shown. A gap beyond
    // a quarter is not a scale difference, so such a product is left out.
    const k = v.tvlUsd! / last;
    if (k < 0.75 || k > 1 / 0.75) return [];
    const series = s.series.map((p) => ({ t: p.t, v: p.v * k }));
    return [
      {
        slug: v.slug,
        name: v.name,
        provider: v.provider,
        tvlUsd: v.tvlUsd!,
        d7: seriesMove(series, 7),
        d30: seriesMove(series, 30),
        basis:
          s.basis + (Math.abs(k - 1) > 0.005 ? `, scaled by ${k.toFixed(2)} to the live TVL` : ''),
      },
    ];
  });

  // Products whose NAV is below its 90-day high are left out of APY moves (apyRankable).
  const apyListed = listed.filter((v) => v.tvlUsd! >= APY_MOVE_MIN_TVL_USD && apyRankable(v));
  const apy: ApyMove[] = apyListed.flatMap((v): ApyMove[] => {
    const base = { slug: v.slug, name: v.name, provider: v.provider };
    if (v.morpho) {
      const { d7, d30 } = v.morpho.apy;
      return d7 === null || d30 === null
        ? []
        : [
            {
              ...base,
              short: d7,
              long: d30,
              change: d7 - d30,
              outlier: Math.abs(d7 - d30) > APY_OUTLIER_RATIO,
              basis: 'Realized share-price APY after fees, no rewards',
              asOf: u.morphoFetchedAt ? Date.parse(u.morphoFetchedAt) : null,
              nav7d: null,
            },
          ];
    }
    const a = v.accountable;
    if (a)
      return a.apy7d === null || a.apy30d === null
        ? []
        : [
            {
              ...base,
              short: a.apy7d,
              long: a.apy30d,
              change: a.apy7d - a.apy30d,
              outlier: Math.abs(a.apy7d - a.apy30d) > APY_OUTLIER_RATIO,
              basis: 'Accountable API, 7d and 30d APY',
              asOf: Date.parse(a.fetchedAt),
              nav7d: null,
            },
          ];
    const nav = built.nav.get(v.slug);
    // A feed that last updated more than 7 days ago has no 7-day rate: both windows would
    // annualise the same old update over two spans.
    if (v.provider === 'midas' && nav && u.now - nav.at(-1)!.t <= 7 * DAY) {
      // The windows the headline and the returns card use, so this list never shows another 30d.
      const s = v.apyWindows?.d7 ?? null;
      const l = v.apyWindows?.d30 ?? null;
      return s === null || l === null
        ? []
        : [
            {
              ...base,
              short: s,
              long: l,
              change: s - l,
              outlier: Math.abs(s - l) > APY_OUTLIER_RATIO,
              basis: 'NAV feed change, annualised',
              asOf: nav.at(-1)!.t,
              nav7d: navWindow(nav, 7),
            },
          ];
    }
    return [];
  });

  const launchOf = u.vaults.map((v) => launch(v, built.first));
  const allLaunches = launchOf.flatMap((l) => l ?? []);
  const launches = allLaunches.filter((p) => p.tvlUsd !== null && p.tvlUsd >= LAUNCH_MIN_TVL_USD);

  const apyChanges = listed.filter(apyRankable).flatMap((v): NetApyMove[] => {
    const p = built.price.get(v.slug);
    const m = p ? apyShifts(p.series) : null;
    if (!p || !m) return [];
    return [
      {
        slug: v.slug,
        name: v.name,
        provider: v.provider,
        tvlUsd: v.tvlUsd!,
        apyNow: m.now.apy,
        asOf: m.now.at,
        d7: m.d7,
        d30: m.d30,
        basis: p.basis,
        outlier: [m.d7, m.d30].some((x) => x !== null && Math.abs(x.change) > APY_OUTLIER_RATIO),
      },
    ];
  });
  const eligible = apyChanges.filter((r) => r.tvlUsd >= APY_MOVE_MIN_TVL_USD);
  const today = Math.floor(u.now / DAY) * DAY;
  const weeks = Array.from({ length: WEEKS }, (_, i) => today - (WEEKS - 1 - i) * 7 * DAY);
  const apyWeekly = listed.filter(apyRankable).flatMap((v): ApyWeekly[] => {
    const p = built.price.get(v.slug);
    if (!p || p.series.length < 2) return [];
    const points = weeks.map((t) => trailingApyAt(p.series, t));
    return points.some((x) => x !== null) ? [{ slug: v.slug, category: v.category, points }] : [];
  });
  const cutoff = u.now - NEW_WINDOW_DAYS * DAY;
  const byNewest = launches.toSorted((a, b) => b.since - a.since);
  const newProducts = byNewest.filter((p) => p.since >= cutoff);

  return {
    now: u.now,
    newProducts,
    newWindowDays: NEW_WINDOW_DAYS,
    latestLaunches: newProducts.length ? [] : byNewest.slice(0, 5),
    launchUnknown: u.vaults.length - allLaunches.length,
    launchCoverage: launchCoverage(u.vaults, (i) => launchOf[i] !== null),
    launchesHidden: allLaunches.length - launches.length,
    tvl,
    apy: rankByMagnitude(apy, (r) => r.change, TOP_N * 2),
    apyChanges,
    weeks,
    apyWeekly,
    apyBelowHigh: listed.filter(
      (v) => v.tvlUsd! >= APY_MOVE_MIN_TVL_USD && !apyRankable(v) && v.excluded === undefined,
    ).length,
    apyCoverage: {
      eligible: apyListed.length,
      d7: eligible.filter((r) => r.d7).length,
      d30: eligible.filter((r) => r.d30).length,
    },
    asOf: {
      midas:
        [...built.tvl]
          .filter(([s]) => u.vaults.find((v) => v.slug === s)?.provider === 'midas')
          .map(([, x]) => x.series.at(-1)!.t)
          .toSorted((a, b) => b - a)[0] ?? null,
      accountable: u.accountableFetchedAt,
      morpho: u.morphoFetchedAt,
      avant: u.aave?.fetchedAt ?? null,
    },
    withoutSeries: listed.length - tvl.length,
  };
}

const SHIFT_TOLERANCE_DAYS = { 7: 3, 30: 5 } as const;
/** Weekly points of the APY history: 13 weeks, the newest at today. */
const WEEKS = 13;

/** Trailing 30-day APY of a price series at `t`, from its last point at most 3 days before. */
function trailingApyAt(series: TimePoint[], t: number): number | null {
  const part = series.filter((p) => p.t <= t);
  const end = part.at(-1);
  if (!end || t - end.t > 3 * DAY) return null;
  return headlineApy30(part);
}

/** Trailing 30-day APY with the headline's rule (core apy, start within 3 days of the target). */
function headlineApy30(part: TimePoint[]): number | null {
  const a = coreApy(
    part.map((p) => ({ t: p.t, nav: p.v })),
    30,
  );
  return a && Number.isFinite(a.apy) ? a.apy : null;
}

/** NAV change over the last `days`, how many updates made it, and the largest one. */
export function navWindow(nav: TimePoint[], days: number): NavWindow | null {
  const last = nav.at(-1);
  if (!last) return null;
  const from = last.t - days * DAY;
  const startIdx = nav.findLastIndex((p) => p.t <= from);
  if (startIdx < 0) return null;
  const pts = nav.slice(startIdx);
  const base = pts[0]!.v;
  if (base <= 0) return null;
  let step: NavWindow['step'] = null;
  let updates = 0;
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1]!.v;
    if (prev <= 0 || pts[i]!.v === prev) continue;
    updates++;
    const c = pts[i]!.v / prev - 1;
    if (!step || Math.abs(c) > Math.abs(step.change)) step = { change: c, at: pts[i]!.t };
  }
  return { from: pts[0]!.t, change: last.v / base - 1, updates, step };
}

/** Trailing 30-day APY at the newest point and 7 and 30 days earlier, all from one series. */
function apyShifts(series: TimePoint[]): {
  now: { apy: number; at: number };
  d7: ApyShift | null;
  d30: ApyShift | null;
} | null {
  const last = series.at(-1);
  if (!last) return null;
  const at = (t: number) => {
    const part = series.filter((p) => p.t <= t);
    const end = part.at(-1);
    const apy = end ? headlineApy30(part) : null;
    return end && apy !== null ? { apy, at: end.t } : null;
  };
  const now = at(last.t);
  if (!now) return null;
  const shift = (days: 7 | 30): ApyShift | null => {
    const target = last.t - days * DAY;
    const then = at(target);
    // A past point much older than the target would be a longer window, not this one.
    if (!then || target - then.at > SHIFT_TOLERANCE_DAYS[days] * DAY) return null;
    return {
      from: then.apy,
      to: now.apy,
      fromAt: then.at,
      toAt: now.at,
      change: now.apy - then.apy,
    };
  };
  return { now, d7: shift(7), d30: shift(30) };
}

/**
 * Notable changes in net APY, products with TVL of `minTvlUsd` or more (default $10M), largest
 * absolute change first over `days` (7 or 30). Rows without that window are left out. Both ends
 * are the trailing 30-day APY of the product's own price series. Reusable by the Overview.
 */
export async function apyMoves(
  u: Universe,
  opts: { minTvlUsd?: number; days?: 7 | 30; limit?: number } = {},
): Promise<NetApyMove[]> {
  const { minTvlUsd = APY_MOVE_MIN_TVL_USD, days = 7, limit = TOP_N } = opts;
  const c = await getChanges(u);
  return rankByMagnitude(
    c.apyChanges.filter((r) => r.tvlUsd >= minTvlUsd),
    (r) => (days === 7 ? r.d7 : r.d30)?.change ?? null,
    limit,
  );
}

/** Top rows by absolute USD change over 7 or 30 days. */
export function topTvlMoves(c: Changes, days: 7 | 30, n = TOP_N): TvlMove[] {
  return rankByMagnitude(c.tvl, (r) => (days === 7 ? r.d7 : r.d30)?.abs ?? null, n);
}

/** Memoised like getUniverse (memoized: fresh 60 s, then stale while refreshing). */
export async function getChanges(u: Universe): Promise<Changes> {
  await connection();
  return memoized('getChanges', () => compute(u), 2 * 60_000, 30 * 60_000, { shared: true });
}

const ADDRESS = /^0x[0-9a-f]{40}$/i;
const ZERO_ADDRESS = /^0x0{40}$/;

/** Every address string in an event's details, with the chain it sits on. */
export function eventAddresses(e: Pick<ProductEvent, 'chainId' | 'details'>): string[] {
  const out = new Set<string>();
  const walk = (v: unknown, depth: number) => {
    if (typeof v === 'string') {
      if (ADDRESS.test(v) && !ZERO_ADDRESS.test(v)) out.add(v.toLowerCase());
    } else if (depth < 3 && v && typeof v === 'object') {
      for (const x of Object.values(v)) walk(x, depth + 1);
    }
  };
  if (e.chainId !== null) walk(e.details, 0);
  return [...out];
}

/**
 * What BearingInsider knows about the addresses named in events, keyed "chainId:address" (lowercase):
 * a contract of a registry product, or the class of address a contract check found (Safe with its
 * threshold, timelock with its delay, single key). Only recorded facts: an address with none is
 * absent, and the page shows it shortened with an explorer link.
 */
export async function getAddressLabels(
  events: Pick<ProductEvent, 'chainId' | 'details'>[],
  vaults: VaultSummary[],
): Promise<Record<string, string>> {
  const pairs = new Map<string, { chainId: number; address: string }>();
  for (const e of events)
    for (const address of eventAddresses(e))
      pairs.set(key(e.chainId!, address), { chainId: e.chainId!, address });
  if (pairs.size === 0) return {};
  const labels: Record<string, string> = {};
  const index = productIndex(vaults);
  for (const [k] of pairs) {
    const p = index.get(k);
    if (p) labels[k] = `Contract of ${p.name}`;
  }
  const perChain = Map.groupBy([...pairs.values()], (p) => p.chainId);
  const found = await getDb()
    .select({
      chainId: contractFacts.chainId,
      address: contractFacts.address,
      facts: contractFacts.facts,
    })
    .from(contractFacts)
    .where(
      or(
        ...[...perChain].map(([chainId, list]) =>
          and(
            eq(contractFacts.chainId, chainId),
            inArray(
              contractFacts.address,
              list.map((p) => p.address),
            ),
          ),
        ),
      ),
    );
  for (const r of found) {
    const f = r.facts as unknown as AdminFacts | { kind?: string };
    const k = key(r.chainId, r.address);
    if (f.kind === 'admin' && !labels[k]) labels[k] = adminLabel(f as AdminFacts);
  }
  return labels;
}
