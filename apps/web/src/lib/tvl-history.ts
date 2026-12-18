import 'server-only';
import {
  dropNavOutliers,
  AVANT_INK,
  INK_CHAIN_ID,
  mergeVaultHistory,
  onchainProduct,
  onchainTvlHistory,
  morphoVaultHistorySnapshotSchema,
  MORPHO_VAULT_HISTORY_SOURCE,
  sumDailyTvl,
  upshiftHistoryKey,
  upshiftHistorySnapshotSchema,
  UPSHIFT_HISTORY_SOURCE,
  UPSHIFT_VAULTS_SOURCE,
} from '@bearing/core';
import { sources } from '@bearing/db';
import { PRODUCTS } from '@bearing/registry';
import { sql } from 'drizzle-orm';
import { connection } from 'next/server';
import { loadKaminoHistory, type Universe } from './data';
import { getDb } from './db';
import { anchorLive, liveByProvider, rejectSpikes } from './overview';
import { oncePerRequest } from './request-memo';
import { getMorphoLongHistory, type VaultDetail } from './vault';

/**
 * Per-provider daily TVL series for the Overview stacked chart. Loaded only by the Overview, so
 * the other pages that call getUniverse() never pay for the extra queries (about 270 KB of Morpho
 * history plus a few small tables).
 */

const DAY = 86_400_000;

export interface DayPoint {
  /** UTC midnight, epoch ms. */
  day: number;
  usd: number;
}

export interface TvlHistory {
  midas: DayPoint[];
  morpho: DayPoint[];
  accountable: DayPoint[];
  avant: DayPoint[];
  /** Empty until the Atoma vaults' NAV posts are fully indexed. */
  atoma: DayPoint[];
  tydro: DayPoint[];
  /**
   * Lagoon vaults' on-chain totalAssets(), one read a day (vault_tvl_daily). Empty until the
   * table has rows, so the chart never shows a provider that has no history yet.
   */
  lagoon: DayPoint[];
  /** Euler lending vaults' on-chain totalAssets(), same table and method as Lagoon. */
  euler: DayPoint[];
  /** Kamino Earn vaults' daily TVL in USD (Kamino's API, the last 90 days). */
  kamino: DayPoint[];
  /** Upshift vaults' daily TVL in USD: Upshift's own daily readings, else our hourly snapshots. */
  upshift: DayPoint[];
  /**
   * Nest (Plume) vaults' daily TVL in USD from Nest's API (120 days). A vault holding shares of
   * another listed Nest vault counts only its other holdings, at today's split for every day.
   */
  nest: DayPoint[];
  /** Ember vaults' daily TVL in USD from Ember's API (120 days), less what sits in other Ember vaults. */
  ember: DayPoint[];
  /** Pareto vaults' daily TVL in USD, read on-chain once a day (120 days), at the feed's price of that block. */
  pareto: DayPoint[];
  /** Concrete vaults' daily TVL, read on-chain once a day (120 days) in the asset, at today's USD price; vaults with no USD price left out. */
  concrete: DayPoint[];
  /**
   * Blockhouse: the Bedrock vault's daily TVL in USD, read on-chain once a day (120 days). The
   * Senior and Junior tranches hold Bedrock shares, so they add nothing.
   */
  blockhouse: DayPoint[];
  /**
   * Savings tokens read on-chain (the onchain:vaults snapshot): supply times share price once a
   * day, at today's USD price of the deposit asset, less shares held by another listed one. Our
   * daily readings start about 37 days before the pipeline's first run, so each series starts there, not when the token did.
   */
  sky: DayPoint[];
  ethena: DayPoint[];
  spark: DayPoint[];
  maple: DayPoint[];
  fluid: DayPoint[];
  circle: DayPoint[];
  centrifuge: DayPoint[];
  curvance: DayPoint[];
  /** Vaults behind each series, for the caption. */
  counts: {
    morpho: number;
    accountable: number;
    lagoon: number;
    lagoonListed: number;
    euler: number;
    eulerListed: number;
    kamino: number;
    upshift: number;
    nest: number;
    ember: number;
    pareto: number;
    concrete: number;
    blockhouse: number;
  };
  /**
   * Where the Upshift days come from: 'history' is the daily readings Upshift's API carries (from
   * 2024), 'hourly' is our own snapshots (days since we started storing them), 'none' is neither.
   */
  upshiftFrom: 'history' | 'hourly' | 'none';
  /** Morpho vaults whose long history is missing, so they only start with the 90-day series. */
  morphoWithoutLongHistory: number;
  /** Daily readings rejected as impossible spikes, per provider that had any. */
  rejected: Record<string, number>;
}

const dayOf = (ms: number) => Math.floor(ms / DAY) * DAY;

async function rows<T>(query: ReturnType<typeof sql>): Promise<T[]> {
  return (await getDb().execute(query)) as unknown as T[];
}

const inList = (values: string[]) =>
  values.length === 0
    ? `('')`
    : `(${values.map((v) => `'${v.replace(/[^0-9a-fx]/gi, '')}'`).join(',')})`;

/** Last value per UTC day, sorted. Points are [ms, usd]. */
function perDay(points: [number, number][]): DayPoint[] {
  const byDay = new Map<number, number>();
  for (const [t, usd] of points.toSorted((a, b) => a[0] - b[0])) byDay.set(dayOf(t), usd);
  return [...byDay.entries()].map(([day, usd]) => ({ day, usd })).toSorted((a, b) => a.day - b.day);
}

/**
 * Sum of several series on the union of their days. Each series is a step: 0 before its first
 * point, its last value carried forward after its last point.
 */
export function sumSteps(series: DayPoint[][]): DayPoint[] {
  const days = [...new Set(series.flatMap((s) => s.map((p) => p.day)))].toSorted((a, b) => a - b);
  const total = new Map<number, number>(days.map((d) => [d, 0]));
  for (const s of series) {
    let i = 0;
    let last = 0;
    for (const day of days) {
      while (i < s.length && s[i]!.day <= day) last = s[i++]!.usd;
      total.set(day, total.get(day)! + last);
    }
  }
  return days.map((day) => ({ day, usd: total.get(day)! }));
}

/** Last point at or before `day`, null before the first. */
function at(points: DayPoint[], day: number): number | null {
  let hit: number | null = null;
  for (const p of points) {
    if (p.day > day) break;
    hit = p.usd;
  }
  return hit;
}

/** Set today's point to a live reading of the same quantity (replaces the 00:00 sample). */
function withToday(points: DayPoint[], today: number, usd: number): DayPoint[] {
  return [...points.filter((p) => p.day < today), { day: today, usd }];
}

const sharesAddress = (slug: string) => {
  const p = PRODUCTS.find((x) => x.slug === slug);
  const d = p?.deployments.find((x) => x.contracts.some((c) => c.role === 'accountable.shares'));
  const c = d?.contracts.find((x) => x.role === 'accountable.shares');
  return d && c ? { chainId: d.chainId as number, address: c.address.toLowerCase() } : null;
};

async function morphoSeries(u: Universe): Promise<{ points: DayPoint[]; withoutLong: number }> {
  const r = await rows<{ payload: unknown }>(sql`
    select payload from api_snapshots where source = ${MORPHO_VAULT_HISTORY_SOURCE}
    order by fetched_at desc limit 1`);
  const parsed = morphoVaultHistorySnapshotSchema.safeParse(r[0]?.payload);
  const long = new Map(
    (parsed.success ? parsed.data.vaults : []).map((v) => [
      `${v.chainId}:${v.address.toLowerCase()}`,
      mergeVaultHistory(v.weekly, v.monthly),
    ]),
  );
  const fetched = u.morphoFetchedAt ? new Date(u.morphoFetchedAt).getTime() : u.now;
  let withoutLong = 0;
  const series = u.morphoSeries.map((m): DayPoint[] => {
    const older = long.get(`${m.chainId}:${m.address}`) ?? [];
    if (older.length === 0) withoutLong++;
    // Daily points win where they overlap: long points only before the first daily one. A vault
    // without a daily series gets its current total assets as the last point.
    const daily: [number, number][] = m.daily.length > 0 ? m.daily : [[fetched, m.totalAssets]];
    const from = daily[0]![0];
    const pts: [number, number][] = [
      ...older.filter((p) => p[0] < from).map((p): [number, number] => [p[0], p[1]]),
      ...daily,
    ];
    return perDay(pts.map(([t, assets]) => [t, assets * m.priceUsd]));
  });
  return { points: sumSteps(series), withoutLong };
}

async function accountableSeries(u: Universe): Promise<{ points: DayPoint[]; vaults: number }> {
  const vaults = u.vaults.flatMap((v) => {
    const a = v.accountable;
    if (v.provider !== 'accountable' || !a || v.tvlUsd === null) return [];
    const shares = sharesAddress(v.slug);
    // USD per asset unit from the API's own pair; without a price the vault cannot be valued.
    const price = a.tvlAsset && a.tvlAsset > 0 ? v.tvlUsd / a.tvlAsset : null;
    return shares && price !== null ? [{ ...shares, price, decimals: a.assetDecimals }] : [];
  });
  if (vaults.length === 0) return { points: [], vaults: 0 };
  const samples = await rows<{
    address: string;
    d: string;
    ts: string | null;
    sp: string | null;
  }>(sql`
    select address, (extract(epoch from hour) / 86400)::bigint as d,
      (array_agg(total_supply order by hour desc))[1] as ts,
      (array_agg(share_price order by hour desc))[1] as sp
    from state_samples
    where address in ${sql.raw(inList(vaults.map((v) => v.address)))}
    group by 1, 2 order by 2`);
  const byAddr = Map.groupBy(samples, (s) => s.address);
  let counted = 0;
  const series = vaults.map((v): DayPoint[] => {
    // convertToAssets(10^decimals) is assets per whole share; ERC-4626 shares share the asset's decimals.
    const pts = (byAddr.get(v.address) ?? []).flatMap((s): DayPoint[] =>
      s.ts === null || s.sp === null
        ? []
        : [
            {
              day: Number(s.d) * DAY,
              usd: (Number(s.ts) / 10 ** v.decimals) * (Number(s.sp) / 10 ** v.decimals) * v.price,
            },
          ],
    );
    if (pts.length) counted++;
    return pts;
  });
  return { points: sumSteps(series), vaults: counted };
}

async function tydroSeries(u: Universe): Promise<DayPoint[]> {
  // Daily backfill rows and each day's first hourly row sit at 00:00 UTC. A reserve joins the sum
  // from its first sample, so the total steps up when a reserve is listed, never mid-day.
  const r = await rows<{ d: string; usd: number | string }>(sql`
    select (extract(epoch from hour) / 86400)::bigint as d, sum(supplied * price_usd) as usd
    from aave_reserve_samples
    where chain_id = ${INK_CHAIN_ID} and extract(epoch from hour)::bigint % 86400 = 0
      and price_usd is not null
    group by 1 order by 1`);
  const points = r.map((x) => ({ day: Number(x.d) * DAY, usd: Number(x.usd) }));
  const pools = (u.aave?.snapshot.markets ?? []).filter((m) => m.protocol === 'tydro');
  const live = pools.length ? pools.reduce((n, m) => n + m.totalSuppliedUsd, 0) : undefined;
  return live === undefined || points.length === 0 ? points : withToday(points, dayOf(u.now), live);
}

async function avantSeries(u: Universe): Promise<DayPoint[]> {
  const earn = (u.aave?.snapshot.earn ?? []).filter((e) => e.protocol === 'avant');
  if (earn.length === 0) return [];
  const market = u.aave?.snapshot.markets.find((m) => m.chainId === INK_CHAIN_ID);
  const kbtc = (
    market?.reserves.find((x) => x.symbol === 'kBTC')?.asset ?? AVANT_INK.kbtc
  ).toLowerCase();
  const [supply, prices] = await Promise.all([
    rows<{ address: string; d: string; supply: string }>(sql`
      select address, (extract(epoch from day) / 86400)::bigint as d, supply
      from daily_supply
      where chain_id = ${INK_CHAIN_ID} and address in ${sql.raw(inList(earn.map((e) => e.address.toLowerCase())))}
      order by 2`),
    rows<{ d: string; p: number }>(sql`
      select (extract(epoch from hour) / 86400)::bigint as d, price_usd as p
      from aave_reserve_samples
      where chain_id = ${INK_CHAIN_ID} and asset = ${kbtc} and price_usd is not null
        and extract(epoch from hour)::bigint % 86400 = 0
      order by 1`),
  ]);
  const kbtcByDay = prices.map((x) => ({ day: Number(x.d) * DAY, usd: Number(x.p) }));
  const series = earn.map((e): DayPoint[] => {
    const rowsOf = supply.filter((s) => s.address === e.address.toLowerCase());
    // Share price in avkBTC is today's (no stored share-price history); avkBTC is treated as kBTC.
    return rowsOf.map((s) => {
      const day = Number(s.d) * DAY;
      const price = at(kbtcByDay, day) ?? e.asset.priceUsd;
      return { day, usd: (Number(s.supply) / 10 ** e.decimals) * e.sharePrice * price };
    });
  });
  return sumSteps(series);
}

/**
 * Atoma: total assets of the two vaults (USDC, 6 decimals) as the operator posts them on-chain
 * (TotalAssetsUpdated.newTotal), last post of each day. Empty while the share contracts are still
 * being backfilled, so a half-read history never shows as a flat line that ends in the past.
 */
async function atomaSeries(u: Universe): Promise<DayPoint[]> {
  const addrs = PRODUCTS.filter((p) => p.provider === 'atoma').flatMap((p) =>
    p.deployments.flatMap((d) =>
      d.contracts
        .filter((c) => c.role === 'atoma.shares')
        .map((c) => ({ chainId: d.chainId, ...c })),
    ),
  );
  if (addrs.length === 0 || !u.vaults.some((v) => v.provider === 'atoma')) return [];
  const list = inList(addrs.map((a) => a.address.toLowerCase()));
  const synced = await getDb()
    .select()
    .from(sources)
    .where(sql`${sources.address} in ${sql.raw(list)}`);
  const done = addrs.every((a) => {
    const s = synced.find((x) => x.address.toLowerCase() === a.address.toLowerCase());
    const head = u.heads[a.chainId]?.finalized;
    return (
      s !== undefined &&
      head !== undefined &&
      (s.syncedTo - s.startBlock + 1) / Math.max(1, head - s.startBlock + 1) >= 0.9999
    );
  });
  if (!done) return [];
  const r = await rows<{ address: string; d: string; v: string }>(sql`
    select address, (extract(epoch from date_trunc('day', block_time)) / 86400)::bigint as d,
      (array_agg((args->>'newTotal')::numeric order by block_number desc, log_index desc))[1] / 1e6 as v
    from raw_logs where event = 'TotalAssetsUpdated' and address in ${sql.raw(list)}
    group by 1, 2 order by 2`);
  const byAddr = Map.groupBy(r, (x) => x.address.toLowerCase());
  const series = [...byAddr.values()].map((rowsOf) =>
    rowsOf.map((x) => ({ day: Number(x.d) * DAY, usd: Number(x.v) })),
  );
  return sumSteps(series);
}

/** Postgres 42P01 (undefined_table), possibly wrapped by drizzle in `cause`. */
function isMissingRelation(e: unknown): boolean {
  for (let err: unknown = e, i = 0; err && i < 4; i++) {
    const o = err as { code?: string; message?: string; cause?: unknown };
    if (o.code === '42P01' || /relation .* does not exist/i.test(o.message ?? '')) return true;
    err = o.cause;
  }
  return false;
}

/**
 * Lagoon: each vault's totalAssets() at 00:00 UTC (the vault's own accounting, which only moves
 * when its curator settles) × the asset's current USD price, summed per day. The price is Lagoon's
 * own valuation of the vault today (TVL in USD / total assets), else the asset's price, so a past
 * day ignores later price moves of non-USD assets. A vault joins the sum on its first on-chain day.
 * Today's point is the live snapshot total, the same figure the headline uses.
 */
async function lagoonSeries(u: Universe) {
  return vaultSeries(
    'lagoon',
    (u.lagoon?.snapshot.vaults ?? []).map((v) => ({
      chainId: v.chainId,
      address: v.address,
      tvlUsd: v.tvlUsd,
      totalAssets: v.totalAssets,
      priceUsd: v.asset.priceUsd,
    })),
    u,
  );
}

/** Euler: the same on-chain daily totalAssets() read, priced at Euler's USD value of the vault today. */
async function eulerSeries(u: Universe) {
  return vaultSeries(
    'euler',
    (u.euler?.snapshot.vaults ?? []).map((v) => ({
      chainId: v.chainId,
      address: v.address,
      tvlUsd: v.tvlUsd,
      totalAssets: v.totalAssets,
      priceUsd: null,
    })),
    u,
  );
}

interface VaultNow {
  chainId: number;
  address: string;
  tvlUsd: number | null;
  totalAssets: number | null;
  priceUsd: number | null;
}

async function vaultSeries(
  provider: string,
  vaults: VaultNow[],
  u: Universe,
): Promise<{ points: DayPoint[]; vaults: number }> {
  if (vaults.length === 0) return { points: [], vaults: 0 };
  let r: { chain_id: number; vault: string; d: string; units: string }[];
  try {
    r = await rows(sql`
      select chain_id, vault, (extract(epoch from day) / 86400)::bigint as d,
        (total_assets / power(10::numeric, asset_decimals))::text as units
      from vault_tvl_daily where provider = ${provider} order by 3`);
  } catch (e) {
    if (isMissingRelation(e)) return { points: [], vaults: 0 };
    throw e;
  }
  if (r.length === 0) return { points: [], vaults: 0 };
  const price = new Map<string, number>();
  for (const v of vaults) {
    const implied = v.tvlUsd !== null && v.totalAssets ? v.tvlUsd / v.totalAssets : null;
    const p = implied !== null && Number.isFinite(implied) ? implied : v.priceUsd;
    if (p !== null) price.set(`${v.chainId}:${v.address.toLowerCase()}`, p);
  }
  const byVault = Map.groupBy(r, (x) => `${x.chain_id}:${x.vault}`);
  const series: DayPoint[][] = [];
  for (const [key, list] of byVault) {
    const p = price.get(key);
    if (p === undefined) continue;
    series.push(list.map((x) => ({ day: Number(x.d) * DAY, usd: Number(x.units) * p })));
  }
  const points = sumSteps(series);
  const live = vaults.reduce((a, v) => a + (v.tvlUsd ?? 0), 0);
  return {
    points: points.length === 0 ? points : withToday(points, dayOf(u.now), live),
    vaults: series.length,
  };
}

/**
 * Savings tokens read on-chain, per provider. Shares of one held by another are left out of the
 * holder on each day they were read (config `heldBy`); a pure wrapper (config `holds`) adds nothing.
 */
export function onchainDaily(u: Pick<Universe, 'onchain'>): Record<string, DayPoint[]> {
  const readings = u.onchain?.snapshot.products ?? [];
  const byProvider = new Map<string, DayPoint[][]>();
  for (const r of readings) {
    const p = onchainProduct(r.key);
    // A product whose price is already in USD (USYC) has no separate asset price.
    const price = r.assetUsd?.price ?? (p?.asset.usd.kind === 'usd' ? 1 : undefined);
    if (!p || price === undefined || p.holds?.length) continue;
    const heldUsd = new Map<number, number>();
    for (const o of readings) {
      const oPrice = o.assetUsd?.price;
      if (o.key === r.key || oPrice === undefined) continue;
      for (const h of o.history) {
        const shares = h.held?.[r.key];
        if (!shares) continue;
        const day = h.day ?? dayOf(h.t);
        heldUsd.set(day, shares * h.nav * oPrice);
      }
    }
    const points = onchainTvlHistory(r, p).map(({ day, asset }) => ({
      day,
      usd: Math.max(0, asset * price - (heldUsd.get(day) ?? 0)),
    }));
    if (points.length) byProvider.set(p.provider, [...(byProvider.get(p.provider) ?? []), points]);
  }
  return Object.fromEntries([...byProvider].map(([k, s]) => [k, sumSteps(s)]));
}

/** Nest: the snapshot's daily TVL per vault, less today's share held in other listed vaults. */
function nestDaily(u: Universe): { points: DayPoint[]; vaults: number } {
  const series: DayPoint[][] = [];
  for (const v of u.vaults) {
    if (!v.nest || v.nest.tvlHistory.length === 0) continue;
    const keep = v.tvlUsd ? 1 - (v.tvlHeldInListedUsd ?? 0) / v.tvlUsd : 1;
    series.push(v.nest.tvlHistory.map(([day, usd]) => ({ day: dayOf(day), usd: usd * keep })));
  }
  return { points: sumSteps(series), vaults: series.length };
}

/** Ember: as Nest, from the snapshot's daily TVL per vault and today's share held in other vaults. */
function emberDaily(u: Universe): { points: DayPoint[]; vaults: number } {
  const series: DayPoint[][] = [];
  for (const v of u.vaults) {
    if (!v.ember || v.ember.tvlHistory.length === 0) continue;
    const keep = v.tvlUsd ? 1 - (v.tvlHeldInListedUsd ?? 0) / v.tvlUsd : 1;
    series.push(v.ember.tvlHistory.map(([day, usd]) => ({ day: dayOf(day), usd: usd * keep })));
  }
  return { points: sumSteps(series), vaults: series.length };
}

/** Pareto: the snapshot's daily TVL per vault in USD, from `getContractValue()` at each day's last block. */
function paretoDaily(
  u: Universe,
  provider: 'pareto' | 'blockhouse' = 'pareto',
): { points: DayPoint[]; vaults: number } {
  const series: DayPoint[][] = [];
  for (const v of u.vaults) {
    // Blockhouse's Bedrock vault is a Pareto vault too: each provider sums its own.
    if (v.provider !== provider || !v.pareto || v.pareto.tvlHistory.length === 0) continue;
    series.push(v.pareto.tvlHistory.map(([day, usd]) => ({ day: dayOf(day), usd })));
  }
  return { points: sumSteps(series), vaults: series.length };
}

/** Concrete: daily total assets per vault (asset units, on-chain) at today's USD price; unpriced vaults are left out. */
function concreteDaily(u: Universe): { points: DayPoint[]; vaults: number } {
  const series: DayPoint[][] = [];
  for (const v of u.vaults) {
    const c = v.concrete;
    if (!c || !c.assetUsd || c.tvlHistory.length === 0) continue;
    series.push(
      c.tvlHistory.map(([day, units]) => ({ day: dayOf(day), usd: units * c.assetUsd!.price })),
    );
  }
  return { points: sumSteps(series), vaults: series.length };
}

/**
 * Kamino: daily `tvlUsd` of every vault in the universe from the stored 90-day history, summed per
 * day. Empty while the history snapshot is missing.
 */
async function kaminoSeries(u: Universe): Promise<{ points: DayPoint[]; vaults: number }> {
  const listed = new Set((u.kamino?.snapshot.vaults ?? []).map((v) => v.address));
  if (listed.size === 0) return { points: [], vaults: 0 };
  const h = await loadKaminoHistory();
  if (!h) return { points: [], vaults: 0 };
  const points = sumDailyTvl(h.snapshot.vaults, (k) => listed.has(k));
  return { points, vaults: Object.keys(h.snapshot.vaults).filter((k) => listed.has(k)).length };
}

/**
 * Upshift: the vaults of the universe, one USD figure per UTC day. Preferred source is
 * `upshift:tvl-history` (Upshift's own daily readings, written once a day by the `upshift-history`
 * pipeline). Until that has a row, the last hourly `upshift:vaults` snapshot of each UTC day is
 * used: the series then starts on the day we first stored one, and the Method note says so.
 */
async function upshiftSeries(
  u: Universe,
): Promise<{ points: DayPoint[]; vaults: number; from: TvlHistory['upshiftFrom'] }> {
  const listed = new Set(
    (u.upshift?.snapshot.vaults ?? []).map((v) => upshiftHistoryKey(v.chainId, v.address)),
  );
  if (listed.size === 0) return { points: [], vaults: 0, from: 'none' };
  const r = await rows<{ payload: unknown }>(sql`
    select payload from api_snapshots where source = ${UPSHIFT_HISTORY_SOURCE}
    order by fetched_at desc limit 1`);
  const parsed = upshiftHistorySnapshotSchema.safeParse(r[0]?.payload);
  if (parsed.success) {
    const keys = Object.keys(parsed.data.vaults).filter((k) => listed.has(k));
    if (keys.length > 0)
      return {
        points: sumDailyTvl(parsed.data.vaults, (k) => listed.has(k)),
        vaults: keys.length,
        from: 'history',
      };
  }
  // One row a day, picked in SQL; the 0.6 MB payload is summed inside Postgres, not loaded here.
  const hourly = await rows<{ d: string; usd: string | null }>(sql`
    with last as (
      select distinct on ((fetched_at at time zone 'utc')::date)
        (fetched_at at time zone 'utc')::date as d, payload
      from api_snapshots where source = ${UPSHIFT_VAULTS_SOURCE}
      order by (fetched_at at time zone 'utc')::date, fetched_at desc)
    select (extract(epoch from d::timestamp) / 86400)::bigint as d,
      (select sum((x->>'tvlUsd')::float8) from jsonb_array_elements(payload->'vaults') x) as usd
    from last order by d`);
  const points = hourly.flatMap((x): DayPoint[] =>
    x.usd === null ? [] : [{ day: Number(x.d) * DAY, usd: Number(x.usd) }],
  );
  return { points, vaults: listed.size, from: points.length ? 'hourly' : 'none' };
}

let cached: { at: number; value: TvlHistory } | null = null;

/** Memoised like getUniverse: the settled value is shared, never a pending promise. */
export async function getTvlHistory(u: Universe): Promise<TvlHistory> {
  await connection();
  if (cached && Date.now() - cached.at < 60_000) return cached.value;
  return oncePerRequest('getTvlHistory', async () => {
    const [morpho, accountable, avant, tydro, atoma, lagoon, euler, kamino, upshift] =
      await Promise.all([
        morphoSeries(u),
        accountableSeries(u),
        avantSeries(u),
        tydroSeries(u),
        atomaSeries(u),
        lagoonSeries(u),
        eulerSeries(u),
        kaminoSeries(u),
        upshiftSeries(u),
      ]);
    const nest = nestDaily(u);
    const ember = emberDaily(u);
    const pareto = paretoDaily(u);
    const concrete = concreteDaily(u);
    const blockhouse = paretoDaily(u, 'blockhouse');
    const onchain = onchainDaily(u);
    // A bad read (a NAV posted at the wrong scale, say) must not flatten the chart: spikes are
    // rejected per provider before the series are stacked.
    const clean = {
      midas: rejectSpikes(u.tvlHistory),
      morpho: rejectSpikes(morpho.points),
      accountable: rejectSpikes(accountable.points),
      avant: rejectSpikes(avant),
      atoma: rejectSpikes(atoma),
      tydro: rejectSpikes(tydro),
      lagoon: rejectSpikes(lagoon.points),
      euler: rejectSpikes(euler.points),
      kamino: rejectSpikes(kamino.points),
      upshift: rejectSpikes(upshift.points),
      nest: rejectSpikes(nest.points),
      ember: rejectSpikes(ember.points),
      pareto: rejectSpikes(pareto.points),
      concrete: rejectSpikes(concrete.points),
      blockhouse: rejectSpikes(blockhouse.points),
      sky: rejectSpikes(onchain.sky ?? []),
      ethena: rejectSpikes(onchain.ethena ?? []),
      spark: rejectSpikes(onchain.spark ?? []),
      maple: rejectSpikes(onchain.maple ?? []),
      fluid: rejectSpikes(onchain.fluid ?? []),
      circle: rejectSpikes(onchain.circle ?? []),
      centrifuge: rejectSpikes(onchain.centrifuge ?? []),
      curvance: rejectSpikes(onchain.curvance ?? []),
    };
    // Today's point of every series is that provider's live figure, the one the headline sums, so
    // the stack ends at the headline. Tydro is not in the headline and keeps its own live point.
    const live = liveByProvider(u);
    const anchored = (key: keyof typeof clean) =>
      anchorLive(clean[key].points, dayOf(u.now), live[key]);
    const value: TvlHistory = {
      midas: anchored('midas'),
      morpho: anchored('morpho'),
      accountable: anchored('accountable'),
      avant: anchored('avant'),
      atoma: anchored('atoma'),
      tydro: clean.tydro.points,
      kamino: anchored('kamino'),
      upshift: anchored('upshift'),
      nest: anchored('nest'),
      ember: anchored('ember'),
      pareto: anchored('pareto'),
      concrete: anchored('concrete'),
      blockhouse: anchored('blockhouse'),
      sky: anchored('sky'),
      ethena: anchored('ethena'),
      spark: anchored('spark'),
      maple: anchored('maple'),
      fluid: anchored('fluid'),
      circle: anchored('circle'),
      centrifuge: anchored('centrifuge'),
      curvance: anchored('curvance'),
      lagoon: anchored('lagoon'),
      euler: anchored('euler'),
      rejected: Object.fromEntries(
        Object.entries(clean)
          .filter(([, c]) => c.rejected > 0)
          .map(([k, c]) => [k, c.rejected]),
      ),
      counts: {
        morpho: u.morphoSeries.length,
        accountable: accountable.vaults,
        lagoon: lagoon.vaults,
        lagoonListed: u.lagoon?.snapshot.vaults.length ?? 0,
        euler: euler.vaults,
        eulerListed: u.euler?.snapshot.vaults.length ?? 0,
        kamino: kamino.vaults,
        upshift: upshift.vaults,
        nest: nest.vaults,
        ember: ember.vaults,
        pareto: pareto.vaults,
        concrete: concrete.vaults,
        blockhouse: blockhouse.vaults,
      },
      upshiftFrom: upshift.from,
      morphoWithoutLongHistory: morpho.withoutLong,
    };
    cached = { at: Date.now(), value };
    return value;
  });
}

/* ------------------------------------------------------------------------------------------ *
 * One vault's total assets over time, for the vault page. Same stored data as the Overview chart,
 * but not summed and not valued in USD: the line is in the vault's own unit (asset units, or NAV
 * units for Midas), so a price move of the asset never shows up as inflow or outflow.
 * ------------------------------------------------------------------------------------------ */

export interface VaultTvlReady {
  status: 'ready';
  points: { day: number; v: number }[];
  /** 'usd' for a dollar product (one unit counted as $1), else asset units named by `unit`. */
  kind: 'usd' | 'units';
  /** Symbol of the unit: USDC, kBTC, BTC... */
  unit: string;
  /** Where the numbers come from, one phrase. */
  source: string;
  /** How a day's value is built, one sentence, including any limit (today's share price, sampling). */
  method: string;
  /** Last day with a stored value, epoch ms. */
  asOf: number;
  /** Set when the provider states the USD value itself, so no unit is counted as $1. */
  statedUsd?: string;
}
export type VaultTvlResult = VaultTvlReady | { status: 'none'; reason: string };

const none = (reason: string): VaultTvlResult => ({ status: 'none', reason });

/** Stitch long (monthly, weekly) points before the first daily one: no overlap, no duplicate day. */
function stitched(
  long: {
    weekly: [number, number, number | null][];
    monthly: [number, number, number | null][];
  } | null,
  daily: [number, number][],
): { day: number; v: number }[] {
  const dailyFrom = daily[0]?.[0] ?? Infinity;
  const weeklyFrom = long?.weekly[0]?.[0] ?? Infinity;
  const monthly = (long?.monthly ?? []).filter((p) => p[0] < Math.min(weeklyFrom, dailyFrom));
  const weekly = (long?.weekly ?? []).filter((p) => p[0] < dailyFrom);
  return [...monthly, ...weekly, ...daily.map((p): [number, number] => [p[0], p[1]])].map((p) => ({
    day: p[0],
    v: p[1],
  }));
}

function lastPerDay(points: { day: number; v: number }[]): { day: number; v: number }[] {
  const byDay = new Map<number, number>();
  for (const p of points.toSorted((a, b) => a.day - b.day)) byDay.set(dayOf(p.day), p.v);
  return [...byDay].map(([day, v]) => ({ day, v }));
}

export async function getVaultTvl(d: VaultDetail, u: Universe): Promise<VaultTvlResult> {
  const v = d.summary;
  const usdProduct = v.denomination === 'USD';
  const finish = (
    points: { day: number; v: number }[],
    unit: string,
    source: string,
    method: string,
  ): VaultTvlResult => {
    const pts = lastPerDay(points.filter((p) => Number.isFinite(p.v)));
    if (pts.length < 2) return none('Fewer than two stored days of total assets so far.');
    return {
      status: 'ready',
      points: pts,
      kind: usdProduct ? 'usd' : 'units',
      unit,
      source,
      method,
      asOf: pts.at(-1)!.day,
    };
  };

  try {
    if (v.morpho) {
      const m = v.morpho;
      const long = await getMorphoLongHistory(m.chainId, m.address);
      return finish(
        stitched(long, m.tvlHistory),
        m.asset.symbol,
        'Morpho Read API until 4 Dec 2026 (daily long history), on-chain since',
        `Total assets of the vault in ${m.asset.symbol}: one point a month since inception, a week for the last year, a day for the last 90 days.`,
      );
    }
    if (v.lagoon || v.euler) {
      const x = v.lagoon ?? v.euler!;
      const provider = v.lagoon ? 'lagoon' : 'euler';
      const r = await rows<{ d: string; units: string }>(sql`
        select (extract(epoch from day) / 86400)::bigint as d,
          (total_assets / power(10::numeric, asset_decimals))::text as units
        from vault_tvl_daily
        where provider = ${provider} and chain_id = ${x.chainId} and vault = ${x.address.toLowerCase()}
        order by 1`).catch((e: unknown) => {
        if (isMissingRelation(e)) return [];
        throw e;
      });
      return finish(
        r.map((q) => ({ day: Number(q.d) * DAY, v: Number(q.units) })),
        x.asset.symbol,
        'vault totalAssets(), read on-chain once a day at 00:00 UTC (vault_tvl_daily)',
        `Total assets in ${x.asset.symbol} as the vault contract reports them, from the day BearingInsider started reading it.`,
      );
    }
    if (v.atoma) {
      if (!v.coverage.complete) return none('The contract history is not complete yet.');
      return finish(
        d.assetSeries,
        v.atoma.asset.symbol,
        'TotalAssetsUpdated posts of the operator (newTotal), last of each day, on-chain',
        'Total assets in USDC as Atoma’s operator posts them, not a balance BearingInsider checks.',
      );
    }
    if (v.earn) {
      const e = v.earn;
      if (!v.coverage.complete) return none('The contract history is not complete yet.');
      const r = await rows<{ d: string; supply: string }>(sql`
        select (extract(epoch from day) / 86400)::bigint as d, supply
        from daily_supply where chain_id = ${INK_CHAIN_ID} and address = ${e.address.toLowerCase()}
        order by 1`);
      const dec = 18;
      return finish(
        r.map((q) => ({
          day: Number(q.d) * DAY,
          v: (Number(q.supply) / 10 ** dec) * e.sharePrice,
        })),
        e.assetSymbol,
        'token supply per day (indexed mints and burns, on-chain) × today’s share price',
        `Share supply at the end of each day × today’s share price in ${e.assetSymbol}. BearingInsider has no stored share-price history for this token, so earlier days omit the yield earned since.`,
      );
    }
    if (v.accountable) {
      const sh = sharesAddress(v.slug);
      if (!sh) return none('No share token address on record.');
      const a = v.accountable;
      const r = await rows<{ d: string; ts: string | null; sp: string | null }>(sql`
        select (extract(epoch from hour) / 86400)::bigint as d,
          (array_agg(total_supply order by hour desc))[1] as ts,
          (array_agg(share_price order by hour desc))[1] as sp
        from state_samples where chain_id = ${sh.chainId} and address = ${sh.address}
        group by 1 order by 1`);
      return finish(
        r.flatMap((q) =>
          q.ts === null || q.sp === null
            ? []
            : [
                {
                  day: Number(q.d) * DAY,
                  v:
                    (Number(q.ts) / 10 ** a.assetDecimals) * (Number(q.sp) / 10 ** a.assetDecimals),
                },
              ],
        ),
        a.assetSymbol,
        'share token totalSupply and convertToAssets, read on-chain once a day (state_samples)',
        `Total supply × assets per share, in ${a.assetSymbol}.`,
      );
    }
    if (v.onchain) {
      const p = v.onchain.product;
      return finish(
        onchainTvlHistory(v.onchain, p).map((x) => ({ day: x.day, v: x.asset })),
        p.asset.symbol,
        'share supply and share price, read on-chain at 00:00 UTC each day (onchain:vaults)',
        `Share supply × share price, in ${p.asset.symbol}, from the first day BearingInsider read it.`,
      );
    }
    if (v.ember && v.ember.tvlHistory.length >= 2)
      return {
        status: 'ready',
        points: v.ember.tvlHistory.map(([day, usd]) => ({ day, v: usd })),
        kind: 'usd',
        unit: 'USD',
        source: 'Ember API, daily TVL in USD, last 120 days',
        method: 'TVL as Ember states it, shares held by other Ember vaults included.',
        asOf: v.ember.tvlHistory.at(-1)![0],
        statedUsd: 'In USD, as Ember’s API states it each day.',
      };
    if (v.pareto && v.pareto.tvlHistory.length >= 2)
      return {
        status: 'ready',
        points: v.pareto.tvlHistory.map(([day, usd]) => ({ day, v: usd })),
        kind: 'usd',
        unit: 'USD',
        source: 'vault contract, getContractValue at the last block of each UTC day, last 120 days',
        method: `Value of the vault in ${v.pareto.asset.symbol}, net of unclaimed fees, at the Chainlink ${v.pareto.asset.symbol === 'WBTC' ? 'BTC' : v.pareto.asset.symbol} / USD price of that block.`,
        asOf: v.pareto.tvlHistory.at(-1)![0],
        statedUsd: 'In USD at the Chainlink price read at each block.',
      };
    if (v.royco && v.royco.tvlHistory.length >= 2)
      return {
        status: 'ready',
        points: v.royco.tvlHistory.map(([day, usd]) => ({ day, v: usd })),
        kind: 'usd',
        unit: 'USD',
        source:
          'tranche contract, totalAssets (NAV in USDC) at the last block of each UTC day, since the market was deployed',
        method:
          'NAV of the tranche in USDC at the Chainlink USDC / USD price of that block. It is Bedrock shares held through the Royco market, already in the Bedrock vault’s TVL.',
        asOf: v.royco.tvlHistory.at(-1)![0],
        statedUsd: 'In USD at the Chainlink price read at each block.',
      };
    if (v.concrete && v.concrete.tvlHistory.length >= 2)
      return {
        status: 'ready',
        points: v.concrete.tvlHistory.map(([day, units]) => ({ day, v: units })),
        kind: 'units',
        unit: v.concrete.asset.symbol,
        source: `vault contract, totalAssets at the last block of each UTC day${v.concrete.historyKind === 'recorded' ? ', recorded from the first run of BearingInsider' : ', last 120 days'}`,
        method: `Total assets in ${v.concrete.asset.symbol}, strategy-reported value included.`,
        asOf: v.concrete.tvlHistory.at(-1)![0],
      };
    if (v.provider === 'midas') return await midasTvl(d, u, finish);
  } catch {
    return none('The stored history could not be read just now.');
  }
  return none('No total-assets history is stored for this product.');
}

async function midasTvl(
  d: VaultDetail,
  u: Universe,
  finish: (
    p: { day: number; v: number }[],
    unit: string,
    source: string,
    method: string,
  ) => VaultTvlResult,
): Promise<VaultTvlResult> {
  const v = d.summary;
  if (!v.coverage.complete) return none('The contract history is not complete yet.');
  const dep = (d.product?.deployments ?? []).flatMap((x) => {
    const token = x.contracts.find((c) => c.role === 'midas.token');
    const feed = x.contracts.find((c) => c.role === 'midas.feed');
    return token && feed
      ? [
          {
            chainId: x.chainId as number,
            token: token.address.toLowerCase(),
            feed: feed.address.toLowerCase(),
          },
        ]
      : [];
  });
  if (dep.length === 0) return none('No token and feed on record.');
  const supply = await rows<{ chain_id: number; address: string; d: string; supply: string }>(sql`
    select chain_id, address, (extract(epoch from day) / 86400)::bigint as d, supply
    from daily_supply where address in ${sql.raw(inList(dep.map((x) => x.token)))}
    order by 3`);
  // One feed: the page's own NAV series (outliers already out). Several: each feed on its own.
  let navByFeed: Map<string, { day: number; v: number }[]>;
  if (dep.length === 1) navByFeed = new Map([[dep[0]!.feed, d.priceSeries]]);
  else {
    const nav = await rows<{ address: string; d: string; v: string }>(sql`
      select address, (extract(epoch from date_trunc('day', block_time)) / 86400)::bigint as d,
        (array_agg((args->>'data')::numeric order by block_number desc, log_index desc))[1] / 1e8 as v
      from raw_logs where event = 'AnswerUpdated' and address in ${sql.raw(inList(dep.map((x) => x.feed)))}
      group by 1, 2 order by 2`);
    navByFeed = new Map(
      [...Map.groupBy(nav, (n) => n.address.toLowerCase())].map(([k, list]) => [
        k,
        dropNavOutliers(
          list.map((n) => ({ day: Number(n.d) * DAY, v: Number(n.v) })),
          (p) => p.v,
        ).kept,
      ]),
    );
  }
  const today = dayOf(u.now);
  const total = new Map<number, number>();
  for (const x of dep) {
    const rowsOf = supply.filter(
      (s) => s.chain_id === x.chainId && s.address.toLowerCase() === x.token,
    );
    const navs = navByFeed.get(x.feed) ?? [];
    if (rowsOf.length === 0 || navs.length === 0) continue;
    let si = 0;
    let ni = 0;
    let cum = 0;
    let nav = navs[0]!.v;
    for (let day = Number(rowsOf[0]!.d) * DAY; day <= today; day += DAY) {
      while (ni < navs.length && navs[ni]!.day <= day) nav = navs[ni++]!.v;
      while (si < rowsOf.length && Number(rowsOf[si]!.d) * DAY <= day)
        cum = Number(rowsOf[si++]!.supply) / 1e18;
      total.set(day, (total.get(day) ?? 0) + cum * nav);
    }
  }
  const unit = v.denomination === 'USD' ? 'USD' : v.denomination;
  return finish(
    [...total].map(([day, val]) => ({ day, v: val })),
    unit,
    'token supply per day (indexed mints and burns) × NAV feed answer, both on-chain',
    `End-of-day token supply × the day’s last NAV, in ${unit} (the NAV’s own unit).`,
  );
}
