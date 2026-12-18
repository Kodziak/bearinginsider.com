import { INK_CHAIN_ID } from '@bearing/core';
import type { Universe, VaultSummary } from './data';
import { TVL_FLOOR_USD, countedTvl } from './data';
import { oldest } from './as-of';
import { CATEGORY_LABEL, chainLabel } from './format';
import { houseApyOf } from './house-apy';
import { CATEGORY_COLOR, CHAIN_COLOR, OTHER_COLOR, PROVIDER_COLOR, SERIES_COLORS } from './palette';
import { PROVIDERS } from './providers';
import { rankable } from './rankable';
import { onHeadline } from './vault-position';
import type { TvlHistory } from './tvl-history';

export type Dimension = 'curators' | 'categories' | 'chains' | 'providers';

export interface Group {
  key: string;
  label: string;
  color: string;
  products: number;
  /** Measured TVL only. */
  tvl: number;
  /** Products in the group with unknown TVL. */
  unmeasured: number;
  medianApy: number | null;
  /** Products behind `medianApy`: above the floor, with a rankable net APY. */
  apyCount?: number;
  /** Median house APY (house-apy.ts) of the group's products above the floor. What the UI shows. */
  houseMedianApy?: number | null;
  /** Products behind `houseMedianApy`. */
  houseApyCount?: number;
  logoKind: 'curator' | 'provider' | 'chain' | 'none';
  logoKey: string;
  /** USD supplied to the Tydro lending market counted in `tvl` (it is not a product). */
  lending?: number;
  /** Where the row's name links: the provider page, or the vault list filtered to the group. */
  href?: string;
}

export const isMeasured = (v: VaultSummary): v is VaultSummary & { tvlUsd: number } =>
  v.tvlUsd !== null;

export function median(values: (number | null)[]): number | null {
  const xs = values.filter((x): x is number => x !== null).toSorted((a, b) => a - b);
  if (!xs.length) return null;
  const m = Math.floor(xs.length / 2);
  return xs.length % 2 ? xs[m]! : (xs[m - 1]! + xs[m]!) / 2;
}

/** Products shown on the Overview: unknown TVL stays visible, measured TVL must clear the floor. */
export const listedOf = (u: Universe) =>
  u.vaults.filter((v) => v.tvlUsd === null || v.tvlUsd >= TVL_FLOOR_USD);

export interface Totals {
  tvl: number;
  measured: number;
  unmeasured: number;
  /** Unmeasured products by reason, see VaultSummary.tvlGap. */
  unmeasuredBy: { backfill: number; noNav: number; noPrice: number };
  products: number;
  listed: number;
  medianApy: number | null;
  /** Net APY weighted by TVL over the same products as the median. */
  weightedApy: number | null;
  apyCount: number;
  /**
   * The same three over the house APY (house-apy.ts), the figures the Overview shows. medianApy,
   * weightedApy and apyCount stay on the provider-reported netApy for the public API.
   */
  houseMedianApy: number | null;
  houseWeightedApy: number | null;
  houseApyCount: number;
  /** Oldest end reading behind the house median (ISO), null when there is none. */
  houseAsOf: string | null;
  /** Measured products at or above the floor; apyCount of them report a net APY. */
  aboveFloor: number;
  curators: number;
  chains: number[];
}

export function totals(u: Universe): Totals {
  const measured = u.vaults.filter(isMeasured);
  const aboveFloor = measured.filter((v) => v.tvlUsd >= TVL_FLOOR_USD);
  const ranked = aboveFloor.filter(rankable);
  const apys = ranked.map((v) => v.netApy).filter((a): a is number => a !== null);
  const withApy = ranked.filter((v) => v.netApy !== null);
  const weight = withApy.reduce((a, v) => a + v.tvlUsd, 0);
  const withHouse = ranked.filter((v) => houseApyOf(v) !== null);
  const houseWeight = withHouse.reduce((a, v) => a + v.tvlUsd, 0);
  return {
    // Shares one listed vault holds of another (nALPHA in nOPAL) are counted once: countedTvl.
    tvl: measured.reduce((a, v) => a + countedTvl(v)!, 0),
    measured: measured.length,
    unmeasured: u.vaults.length - measured.length,
    unmeasuredBy: {
      backfill: u.vaults.filter((v) => v.tvlGap === 'backfill').length,
      noNav: u.vaults.filter((v) => v.tvlGap === 'no-nav').length,
      noPrice: u.vaults.filter((v) => v.tvlGap === 'no-price').length,
    },
    products: u.vaults.length,
    listed: listedOf(u).length,
    medianApy: median(apys),
    weightedApy: weight > 0 ? withApy.reduce((a, v) => a + v.tvlUsd * v.netApy!, 0) / weight : null,
    apyCount: apys.length,
    houseMedianApy: median(withHouse.map(houseApyOf)),
    houseWeightedApy:
      houseWeight > 0
        ? withHouse.reduce((a, v) => a + v.tvlUsd * houseApyOf(v)!, 0) / houseWeight
        : null,
    houseApyCount: withHouse.length,
    houseAsOf: oldest(...withHouse.map((v) => v.houseApy!.toT)),
    aboveFloor: ranked.length,
    curators: new Set(u.vaults.map((v) => v.curator).filter(Boolean)).size,
    chains: [...new Set(u.vaults.flatMap((v) => v.chains))].toSorted((a, b) => a - b),
  };
}

function build(
  vaults: VaultSummary[],
  keyOf: (v: VaultSummary) => string,
  meta: (k: string) => Pick<Group, 'label' | 'color' | 'logoKind' | 'logoKey'>,
): Group[] {
  const map = new Map<string, VaultSummary[]>();
  for (const v of vaults) {
    const k = keyOf(v);
    map.set(k, [...(map.get(k) ?? []), v]);
  }
  return [...map.entries()]
    .map(([key, vs]) => ({
      key,
      label: meta(key).label,
      color: meta(key).color,
      logoKind: meta(key).logoKind,
      logoKey: meta(key).logoKey,
      products: vs.length,
      tvl: vs.filter(isMeasured).reduce((a, v) => a + countedTvl(v)!, 0),
      unmeasured: vs.filter((v) => v.tvlUsd === null).length,
      medianApy: median(
        vs.filter((v) => (v.tvlUsd ?? 0) >= TVL_FLOOR_USD && rankable(v)).map((v) => v.netApy),
      ),
      apyCount: vs.filter(
        (v) => (v.tvlUsd ?? 0) >= TVL_FLOOR_USD && rankable(v) && v.netApy !== null,
      ).length,
      houseMedianApy: median(
        vs.filter((v) => (v.tvlUsd ?? 0) >= TVL_FLOOR_USD && rankable(v)).map(houseApyOf),
      ),
      houseApyCount: vs.filter(
        (v) => (v.tvlUsd ?? 0) >= TVL_FLOOR_USD && rankable(v) && houseApyOf(v) !== null,
      ).length,
    }))
    .toSorted((a, b) => b.tvl - a.tvl || b.products - a.products);
}

/**
 * Groups across the whole universe. By default the Tydro lending market is added where it has a
 * place (chain Ink, provider Tydro, category lending market) so the rows add up to the API's
 * tracked TVL; the Overview passes `lending: false` so the rows add up to vault TVL. Curators have
 * no Tydro row: nobody curates the market.
 */
export function groupsBy(u: Universe, dim: Dimension, opts: { lending?: boolean } = {}): Group[] {
  const groups = productGroupsBy(u.vaults, dim);
  const tydro = trackedTvl(u).tydro;
  if (opts.lending === false || dim === 'curators' || tydro <= 0) return groups;
  const ink = dim === 'chains' ? groups.find((g) => g.key === String(INK_CHAIN_ID)) : undefined;
  if (ink) {
    ink.tvl += tydro;
    ink.lending = tydro;
  } else {
    groups.push({
      key:
        dim === 'chains' ? String(INK_CHAIN_ID) : dim === 'providers' ? 'tydro' : 'lending-market',
      label:
        dim === 'chains'
          ? chainLabel(INK_CHAIN_ID)
          : dim === 'providers'
            ? 'Tydro'
            : 'Lending market',
      color:
        dim === 'chains'
          ? (CHAIN_COLOR[INK_CHAIN_ID] ?? OTHER_COLOR)
          : (PROVIDER_COLOR.tydro ?? OTHER_COLOR),
      products: 0,
      tvl: tydro,
      unmeasured: 0,
      medianApy: null,
      logoKind: dim === 'providers' ? 'provider' : 'none',
      logoKey: dim === 'providers' ? 'tydro' : 'lending-market',
      lending: tydro,
    });
  }
  return groups.toSorted((a, b) => b.tvl - a.tvl || b.products - a.products);
}

/**
 * Groups of listed products only (listedOf), the population of the Overview header. Rows then add
 * up to the listed count; products under the floor are reported beside them (see breakdown).
 */
export function listedGroupsBy(u: Universe, dim: Dimension): Group[] {
  return productGroupsBy(listedOf(u), dim);
}

/** Product groups only. Midas rows without a curator are grouped under Midas. */
function productGroupsBy(vs: VaultSummary[], dim: Dimension): Group[] {
  if (dim === 'categories')
    return build(
      vs,
      (v) => v.category,
      (k) => ({
        label: CATEGORY_LABEL[k] ?? k,
        color: CATEGORY_COLOR[k] ?? OTHER_COLOR,
        logoKind: 'none',
        logoKey: k,
      }),
    );
  if (dim === 'providers')
    return build(
      vs,
      (v) => v.provider,
      (k) => ({
        label: PROVIDERS[k as keyof typeof PROVIDERS]?.name ?? k,
        color: PROVIDER_COLOR[k] ?? OTHER_COLOR,
        logoKind: 'provider',
        logoKey: k,
      }),
    );
  if (dim === 'chains')
    // A product deployed on several chains has one TVL figure, so it gets its own bucket.
    return build(
      vs,
      (v) => (v.chains.length === 1 ? String(v.chains[0]) : 'multi'),
      (k) => ({
        label: k === 'multi' ? 'Multi-chain' : chainLabel(Number(k)),
        color: CHAIN_COLOR[k === 'multi' ? 'multi' : Number(k)] ?? OTHER_COLOR,
        logoKind: k === 'multi' ? 'none' : 'chain',
        logoKey: k,
      }),
    );
  const named = build(
    vs.filter((v) => v.curator),
    (v) => v.curator!,
    (k) => ({ label: k, color: OTHER_COLOR, logoKind: 'curator', logoKey: k }),
  );
  // Products without a curator are their own issuer: one group per provider.
  const issuers = [...new Set(vs.filter((v) => !v.curator).map((v) => v.provider))].flatMap((p) =>
    build(
      vs.filter((v) => !v.curator && v.provider === p),
      () => p,
      () => ({
        label: `${PROVIDERS[p].name} (issuer)`,
        color: OTHER_COLOR,
        logoKind: 'provider' as const,
        logoKey: p,
      }),
    ),
  );
  const rows = issuers.length ? [...named, ...issuers].toSorted((a, b) => b.tvl - a.tvl) : named;
  rows.forEach((g, i) => {
    g.color = SERIES_COLORS[Math.min(i, 4)]!;
  });
  return rows;
}

export interface Slice {
  key: string;
  label: string;
  color: string;
  tvl: number;
  share: number;
}

/** Top `max - 1` groups by measured TVL plus an "Other" remainder. Zero-TVL groups are dropped. */
export function slices(groups: Group[], max = 6): Slice[] {
  const withTvl = groups.filter((g) => g.tvl > 0);
  const total = withTvl.reduce((a, g) => a + g.tvl, 0);
  if (!total) return [];
  const head = withTvl.length > max ? withTvl.slice(0, max - 1) : withTvl;
  const rest = withTvl.slice(head.length);
  const out: Slice[] = head.map((g) => ({
    key: g.key,
    label: g.label,
    color: g.color,
    tvl: g.tvl,
    share: g.tvl / total,
  }));
  if (rest.length) {
    const tvl = rest.reduce((a, g) => a + g.tvl, 0);
    out.push({
      // 'other' can also be a real category key; the rollup needs its own.
      key: '__rest',
      label: `Other (${rest.length})`,
      color: OTHER_COLOR,
      tvl,
      share: tvl / total,
    });
  }
  return out;
}

/**
 * The Overview's breakdown by provider, chain or category, built so its rows add up to the header:
 * `groups` hold the listed products (listedOf: unknown TVL, or measured TVL at or above the floor),
 * and `floor` the measured products under it, so groups plus floor give every tracked product and
 * the whole vault TVL (totals().tvl). The Tydro lending market is not a product and is never a row.
 */
export interface Breakdown {
  groups: Group[];
  /** Measured products under the $100K floor: not listed, but in vault TVL. */
  floor: { products: number; tvl: number };
  /** Listed products, and of them the ones with no measured TVL. */
  listed: number;
  unmeasured: number;
  /** Every tracked product and the vault TVL: groups plus floor. */
  products: number;
  tvl: number;
}

export function breakdown(u: Universe, dim: Exclude<Dimension, 'curators'>): Breakdown {
  const listed = listedOf(u);
  const under = u.vaults.filter((v) => v.tvlUsd !== null && v.tvlUsd < TVL_FLOOR_USD);
  const groups = productGroupsBy(listed, dim);
  const floorTvl = under.reduce((a, v) => a + countedTvl(v)!, 0);
  return {
    groups,
    floor: { products: under.length, tvl: floorTvl },
    listed: listed.length,
    unmeasured: listed.filter((v) => v.tvlUsd === null).length,
    products: listed.length + under.length,
    tvl: groups.reduce((a, g) => a + g.tvl, 0) + floorTvl,
  };
}

/** A breakdown row on the Overview: a group, the rollup of the smallest groups, or the floor. */
export interface Part {
  key: string;
  label: string;
  color: string;
  tvl: number;
  /** Of the whole vault TVL. */
  share: number;
  products: number;
  /** Products in the row with no measured TVL. */
  unmeasured: number;
  /** For the rollup row: the groups it holds. */
  holds?: string[];
}

/** Rollup key; 'other' is a real category. */
export const REST_KEY = '__rest';
export const FLOOR_KEY = '__floor';

/**
 * The rows the composition card draws: the `max - 1` largest groups, the rest rolled into one row
 * that names what it holds, then the products under the floor. TVL and products add up to the
 * breakdown's totals, so to the header.
 */
export function breakdownParts(b: Breakdown, max = 6): Part[] {
  const sorted = b.groups.toSorted((a, c) => c.tvl - a.tvl || c.products - a.products);
  const head = sorted.length > max ? sorted.slice(0, max - 1) : sorted;
  const rest = sorted.slice(head.length);
  const part = (g: Group): Part => ({
    key: g.key,
    label: g.label,
    color: g.color,
    tvl: g.tvl,
    share: b.tvl ? g.tvl / b.tvl : 0,
    products: g.products,
    unmeasured: g.unmeasured,
  });
  const out = head.map(part);
  if (rest.length) {
    const tvl = rest.reduce((a, g) => a + g.tvl, 0);
    out.push({
      key: REST_KEY,
      label: `${rest.length} smaller`,
      color: OTHER_COLOR,
      tvl,
      share: b.tvl ? tvl / b.tvl : 0,
      products: rest.reduce((a, g) => a + g.products, 0),
      unmeasured: rest.reduce((a, g) => a + g.unmeasured, 0),
      holds: rest.map((g) => g.label),
    });
  }
  if (b.floor.products)
    out.push({
      key: FLOOR_KEY,
      label: `Under ${usdShort(TVL_FLOOR_USD)}, not listed`,
      color: OTHER_COLOR,
      tvl: b.floor.tvl,
      share: b.tvl ? b.floor.tvl / b.tvl : 0,
      products: b.floor.products,
      unmeasured: 0,
    });
  return out;
}

const usdShort = (v: number) => `$${v >= 1e6 ? `${v / 1e6}M` : `${v / 1e3}K`}`;

export interface Dot {
  slug: string;
  name: string;
  category: string;
  tvl: number;
  apy: number;
}

/** Products with measured TVL above the floor and a house APY (house-apy.ts). */
export function scatterDots(u: Universe): {
  dots: Dot[];
  missingApy: number;
  unmeasured: number;
  unmeasuredBy: Totals['unmeasuredBy'];
} {
  const above = u.vaults.filter(isMeasured).filter((v) => v.tvlUsd >= TVL_FLOOR_USD && rankable(v));
  const dots = above
    .filter((v) => houseApyOf(v) !== null)
    .map((v) => ({
      slug: v.slug,
      name: v.name,
      category: v.category,
      tvl: v.tvlUsd,
      apy: houseApyOf(v)!,
    }));
  return {
    dots,
    missingApy: above.length - dots.length,
    unmeasured: u.vaults.length - u.vaults.filter(isMeasured).length,
    unmeasuredBy: totals(u).unmeasuredBy,
  };
}

/** "2 still backfilling, 2 without a NAV feed": why products have no TVL, in plain words. */
export function unmeasuredReasons(by: Totals['unmeasuredBy']): string {
  return [
    by.backfill ? `${by.backfill} still backfilling` : null,
    by.noNav ? `${by.noNav} without a NAV feed` : null,
    by.noPrice ? `${by.noPrice} without a USD price` : null,
  ]
    .filter(Boolean)
    .join(', ');
}

// --- Stacked TVL history ------------------------------------------------------------------

export type StackRange = '90D' | '1Y' | 'All';
export interface StackSeries {
  key: string;
  label: string;
  color: string;
  /** USD at each grid time, null before the provider's first observation. */
  v: (number | null)[];
  /** First observation, epoch ms. */
  from: number;
}
export interface StackData {
  t: number[];
  series: StackSeries[];
}

const DAY_MS = 86_400_000;

/** Last observation at or before `t` (a step, never interpolated), null before the first. */
function valueAt(points: { day: number; usd: number }[], t: number): number | null {
  let lo = 0;
  let hi = points.length - 1;
  let hit = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid]!.day <= t) {
      hit = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return hit < 0 ? null : points[hit]!.usd;
}

const dayStart = (t: number) => Math.floor(t / DAY_MS) * DAY_MS;

/**
 * Grid shared by every provider: daily for 90D, weekly (anchored on today) for 1Y, calendar-month
 * starts for All, always ending today. Each provider is read at the same instants.
 */
function gridOf(range: StackRange, first: number, now: number): number[] {
  const today = dayStart(now);
  if (range === '90D') return Array.from({ length: 91 }, (_, i) => today - (90 - i) * DAY_MS);
  if (range === '1Y') return Array.from({ length: 53 }, (_, i) => today - (52 - i) * 7 * DAY_MS);
  const out: number[] = [];
  const d = new Date(first);
  let y = d.getUTCFullYear();
  let m = d.getUTCMonth();
  for (;;) {
    const t = Date.UTC(y, m, 1);
    if (t > today) break;
    out.push(t);
    if (++m > 11) {
      m = 0;
      y++;
    }
  }
  if (out.at(-1) !== today) out.push(today);
  return out;
}

/** A point further above the median of its neighbours than this is treated as a bad read. */
export const SPIKE_FACTOR = 10;
/** Neighbours are the points within this many days on either side. */
export const SPIKE_WINDOW_DAYS = 45;

/**
 * Rejects impossible spikes from a daily series: a point more than SPIKE_FACTOR times the median
 * of the points within SPIKE_WINDOW_DAYS either side of it (itself left out) is a bad read, not a
 * level that TVL really reached. Judging against a window, not the next day only, also catches a
 * bad value that lasts a few weeks. Rejected points are replaced by a straight line between the
 * nearest good points (dropped when there is no earlier good point), so other days keep their
 * place and the chart never shows a gap. Only upward spikes are tested: a collapse to near zero
 * can be real (a product redeemed in full).
 */
export function rejectSpikes(points: { day: number; usd: number }[]): {
  points: { day: number; usd: number }[];
  rejected: number;
} {
  if (points.length < 5) return { points, rejected: 0 };
  const w = SPIKE_WINDOW_DAYS * DAY_MS;
  const bad = points.map((p, i) => {
    const near: number[] = [];
    for (let j = i - 1; j >= 0 && p.day - points[j]!.day <= w; j--) near.push(points[j]!.usd);
    for (let j = i + 1; j < points.length && points[j]!.day - p.day <= w; j++)
      near.push(points[j]!.usd);
    const m = median(near);
    return m !== null && m > 0 && p.usd > SPIKE_FACTOR * m;
  });
  const rejected = bad.filter(Boolean).length;
  if (rejected === 0) return { points, rejected: 0 };
  const out: { day: number; usd: number }[] = [];
  points.forEach((p, i) => {
    if (!bad[i]) {
      out.push(p);
      return;
    }
    let lo = i - 1;
    while (lo >= 0 && bad[lo]) lo--;
    let hi = i + 1;
    while (hi < points.length && bad[hi]) hi++;
    if (lo < 0) return;
    const a = points[lo]!;
    const b = hi < points.length ? points[hi]! : null;
    const usd = b ? a.usd + ((b.usd - a.usd) * (p.day - a.day)) / (b.day - a.day) : a.usd;
    out.push({ day: p.day, usd });
  });
  return { points: out, rejected };
}

/** Providers in the chart, bottom to top. Tydro is the total supplied to the lending market. */
const STACK: {
  key: keyof Omit<TvlHistory, 'counts' | 'morphoWithoutLongHistory' | 'rejected' | 'upshiftFrom'>;
  label: string;
}[] = [
  { key: 'midas', label: 'Midas' },
  { key: 'morpho', label: 'Morpho' },
  { key: 'accountable', label: 'Accountable' },
  { key: 'avant', label: 'Avant' },
  { key: 'atoma', label: 'Atoma' },
  { key: 'lagoon', label: 'Lagoon' },
  { key: 'euler', label: 'Euler' },
  { key: 'kamino', label: 'Kamino' },
  { key: 'upshift', label: 'Upshift' },
  { key: 'nest', label: 'Nest (Plume)' },
  { key: 'ember', label: 'Ember' },
  { key: 'pareto', label: 'Pareto' },
  { key: 'concrete', label: 'Concrete' },
  { key: 'blockhouse', label: 'Blockhouse' },
  { key: 'sky', label: 'Sky' },
  { key: 'ethena', label: 'Ethena' },
  { key: 'spark', label: 'Spark' },
  { key: 'maple', label: 'Maple' },
  { key: 'fluid', label: 'Fluid' },
  { key: 'circle', label: 'Circle' },
  { key: 'centrifuge', label: 'Centrifuge' },
  { key: 'curvance', label: 'Curvance' },
  { key: 'tydro', label: 'Tydro' },
];

/** Live measured TVL per provider: the figures `trackedTvl(u).products` sums. */
export function liveByProvider(u: Universe): Record<string, number> {
  const out: Record<string, number> = {};
  for (const v of u.vaults)
    if (v.tvlUsd !== null) out[v.provider] = (out[v.provider] ?? 0) + countedTvl(v)!;
  return out;
}

/**
 * A daily series with its point for `today` set to the provider's live figure. Earlier points are
 * kept, a sample already on `today` is replaced. An empty series stays empty (a provider with no
 * history is left out of the chart, never drawn as a one-day bar), and so does one with no live
 * figure.
 */
export function anchorLive(
  points: { day: number; usd: number }[],
  today: number,
  live: number | undefined,
): { day: number; usd: number }[] {
  if (points.length === 0 || live === undefined) return points;
  return [...points.filter((p) => p.day < today), { day: today, usd: live }];
}

/** First day a provider has a value above zero, epoch ms. */
export const firstDay = (points: { day: number; usd: number }[]) =>
  points.find((p) => p.usd > 0)?.day;

/**
 * Per-provider series on a shared grid. `lending: false` leaves out the Tydro lending-market
 * supply, so the chart adds up to vault TVL; the API keeps the default (included).
 */
export function tvlStack(
  h: TvlHistory,
  range: StackRange,
  now: number,
  opts: { lending?: boolean } = {},
): StackData {
  const defs = STACK.filter((d) => opts.lending !== false || d.key !== 'tydro')
    .map((d) => ({ key: d.key, label: d.label, points: h[d.key] }))
    .filter((d) => d.points.length > 0);
  const first = Math.min(...defs.map((d) => firstDay(d.points) ?? Infinity));
  const t = gridOf(range, Number.isFinite(first) ? first : now, now);
  return {
    t,
    series: defs.map((d) => {
      const from = firstDay(d.points) ?? d.points[0]!.day;
      return {
        key: d.key,
        label: d.label,
        color: PROVIDER_COLOR[d.key] ?? OTHER_COLOR,
        from,
        // Before a provider's first non-zero day it is absent, not zero.
        v: t.map((x) => (x < from ? null : valueAt(d.points, x))),
      };
    }),
  };
}

/**
 * 30-day change over the providers that have a value at both ends, so a provider that starts
 * inside the window cannot show up as growth. Null when no provider qualifies.
 */
export function tvlChange30d(
  h: TvlHistory,
  now: number,
  opts: { lending?: boolean } = {},
): { change: number; providers: string[] } | null {
  const d = tvlStack(h, '90D', now, opts);
  const end = d.t.length - 1;
  const start = end - 30;
  let a = 0;
  let b = 0;
  const providers: string[] = [];
  for (const s of d.series) {
    const x = s.v[start];
    const y = s.v[end];
    if (x == null || y == null) continue;
    a += x;
    b += y;
    providers.push(s.label);
  }
  return a > 0 ? { change: b / a - 1, providers } : null;
}

/**
 * Headline tracked TVL: measured TVL of every product plus what is supplied to the Tydro lending
 * market. Avant products are not Tydro reserves, so nothing is counted twice.
 */
export function trackedTvl(u: Universe): { total: number; products: number; tydro: number } {
  // `products` is vault TVL; `tydro` is lending-market supply. The Overview shows them apart.
  const products = totals(u).tvl;
  const tydro = (u.aave?.snapshot.markets ?? [])
    .filter((m) => m.protocol === 'tydro')
    .reduce((n, m) => n + m.totalSuppliedUsd, 0);
  return { total: products + tydro, products, tydro };
}

/** One lending market (an Aave v3 style pool or a Compound chain) behind lending supply. */
export interface LendingPart {
  name: string;
  chainId: number;
  suppliedUsd: number;
  /** As of: the snapshot fetch for Tydro (as before), the block time for the others. */
  asOf: string;
}

/**
 * Total supplied to the lending markets we read: every Aave v3 style pool in the aave:markets
 * snapshot (Tydro, the Aave v3 pools on Ethereum, SparkLend) and, when given, the Compound v3
 * markets per chain. Lending supply, never vault TVL: trackedTvl() and the league rows keep
 * Tydro alone, as the public API defines tracked TVL. Dated by the oldest part.
 */
export function lendingSupply(
  u: Universe,
  compound?: {
    markets: { chainId: number; totalSuppliedUsd: number | null; blockTimestamp: number }[];
  } | null,
  /** Curvance (getCurvance()): lend-token deposits in markets that are not paused, one block. */
  curvance?: { chainId: number; suppliedUsd: number; blockTimestamp: number } | null,
): { total: number; parts: LendingPart[]; asOf: string | null } {
  const parts: LendingPart[] = [];
  for (const m of u.aave?.snapshot.markets ?? []) {
    const tydro = m.protocol === 'tydro';
    parts.push({
      name: m.name ?? (tydro ? 'Tydro' : m.protocol),
      chainId: m.chainId,
      suppliedUsd: m.totalSuppliedUsd,
      asOf: tydro ? u.aave!.fetchedAt : new Date(m.blockTimestamp * 1000).toISOString(),
    });
  }
  const byChain = new Map<number, { usd: number; ts: number }>();
  for (const m of compound?.markets ?? []) {
    const c = byChain.get(m.chainId) ?? { usd: 0, ts: Infinity };
    byChain.set(m.chainId, {
      usd: c.usd + (m.totalSuppliedUsd ?? 0),
      ts: Math.min(c.ts, m.blockTimestamp),
    });
  }
  for (const [chainId, c] of byChain) {
    parts.push({
      name: 'Compound v3',
      chainId,
      suppliedUsd: c.usd,
      asOf: new Date(c.ts * 1000).toISOString(),
    });
  }
  if (curvance) {
    parts.push({
      name: 'Curvance',
      chainId: curvance.chainId,
      suppliedUsd: curvance.suppliedUsd,
      asOf: new Date(curvance.blockTimestamp * 1000).toISOString(),
    });
  }
  const live = parts.filter((p) => p.suppliedUsd > 0);
  return {
    total: live.reduce((a, p) => a + p.suppliedUsd, 0),
    parts: live,
    asOf: live.length ? live.map((p) => p.asOf).reduce((a, b) => (b < a ? b : a)) : null,
  };
}

// --- Yield scale and landing -------------------------------------------------------------

export interface CategoryStat {
  key: string;
  label: string;
  /** Median house APY (ratio, house-apy.ts) of the category's products above the TVL floor that have one. */
  median: number;
  /** Products behind the median. */
  count: number;
  /** Measured TVL of the category's products above the floor. */
  tvl: number;
  /** Lowest and highest house APY behind the median (ratios). */
  min: number;
  max: number;
  /** The product with the highest house APY. */
  top: { slug: string; name: string };
  /** Ranked products above the floor in the category, with or without a house APY. */
  products: number;
}

/** A category the medians leave out, and why. */
export interface SkippedCategory {
  key: string;
  label: string;
  /** Products with a house APY. */
  count: number;
  /** Ranked products above the floor in the category. */
  products: number;
  tvl: number;
  /** 'mixed': Other mixes kinds of yield; 'few': fewer than MIN_CATEGORY_PRODUCTS with a house APY. */
  reason: 'mixed' | 'few';
}

/** Fewest products with an APY a category needs before its median is drawn. */
export const MIN_CATEGORY_PRODUCTS = 3;

/**
 * Median house APY per category, with the same filters as the Overview median: measured TVL at or
 * above the floor, rankable, and a house APY. Other (a mixed bucket) and categories with fewer than
 * MIN_CATEGORY_PRODUCTS such products come back in `skipped` with the reason, never dropped
 * silently. Ordered by median, lowest first.
 */
/** Short names where the full category label won't fit beside a pin. */
const SCALE_LABEL: Record<string, string> = { basis: 'Basis' };

export function categoryStats(u: Universe): {
  stats: CategoryStat[];
  skipped: SkippedCategory[];
  /** Products behind all the medians together. */
  products: number;
  /** Ranked products above the floor with a house APY, drawn or not: products plus the skipped counts. */
  withApy: number;
  /** Ranked products above the floor, with or without a house APY. */
  aboveFloor: number;
} {
  const above = u.vaults.filter(isMeasured).filter((v) => v.tvlUsd >= TVL_FLOOR_USD && rankable(v));
  const by = new Map<string, typeof above>();
  for (const v of above) by.set(v.category, [...(by.get(v.category) ?? []), v]);
  const stats: CategoryStat[] = [];
  const skipped: SkippedCategory[] = [];
  for (const [key, vs] of by) {
    const apys = vs.map(houseApyOf).filter((a): a is number => a !== null);
    const label = SCALE_LABEL[key] ?? CATEGORY_LABEL[key] ?? key;
    const tvl = vs.reduce((a, v) => a + countedTvl(v)!, 0);
    // "Other" is a mixed bucket: its median describes no kind of yield, so it is not drawn.
    if (key === 'other' || apys.length < MIN_CATEGORY_PRODUCTS) {
      skipped.push({
        key,
        // The landing prints `label (count)`: Other keeps the word that says why.
        label: key === 'other' ? 'Other, mixed' : label,
        count: apys.length,
        products: vs.length,
        tvl,
        reason: key === 'other' ? 'mixed' : 'few',
      });
      continue;
    }
    const withApy = vs
      .filter((v) => houseApyOf(v) !== null)
      .toSorted((a, b) => houseApyOf(b)! - houseApyOf(a)!);
    stats.push({
      key,
      label,
      median: median(apys)!,
      count: apys.length,
      tvl,
      min: Math.min(...apys),
      max: Math.max(...apys),
      top: { slug: withApy[0]!.slug, name: withApy[0]!.name },
      products: vs.length,
    });
  }
  const products = stats.reduce((a, s) => a + s.count, 0);
  return {
    stats: stats.toSorted((a, b) => a.median - b.median),
    skipped: skipped.toSorted((a, b) => b.tvl - a.tvl),
    products,
    withApy: products + skipped.reduce((a, s) => a + s.count, 0),
    aboveFloor: above.length,
  };
}

/**
 * Landing factsheet product: the largest-TVL product above the floor whose house APY is above the
 * T-bill and that has a full 30-day share-price series. Null when none qualifies.
 */
export function featuredProduct(u: Universe, tbillApy: number): VaultSummary | null {
  return (
    u.vaults
      .filter(isMeasured)
      .filter(
        (v) =>
          v.tvlUsd >= TVL_FLOOR_USD &&
          rankable(v) &&
          houseApyOf(v) !== null &&
          houseApyOf(v)! > tbillApy &&
          v.spark.length >= 25,
      )
      .toSorted((a, b) => b.tvlUsd - a.tvlUsd)[0] ?? null
  );
}

/**
 * The landing deck: the largest product above the T-bill in each category, largest first, so the
 * deck shows the range of what pays more than the risk-free rate. The first card is
 * featuredProduct().
 */
export function featuredDeck(u: Universe, tbillApy: number, limit = 5): VaultSummary[] {
  const seen = new Set<string>();
  const out: VaultSummary[] = [];
  for (const v of u.vaults
    .filter(isMeasured)
    .filter(
      (v) =>
        v.tvlUsd >= TVL_FLOOR_USD &&
        rankable(v) &&
        houseApyOf(v) !== null &&
        houseApyOf(v)! > tbillApy &&
        v.category !== 'other' &&
        v.spark.length >= 7,
    )
    .toSorted((a, b) => b.tvlUsd - a.tvlUsd)) {
    if (seen.has(v.category)) continue;
    seen.add(v.category);
    out.push(v);
    if (out.length === limit) break;
  }
  return out;
}

export type TopKind = 'largest' | 'apy' | 'inflows';

/** Top listed products by TVL, house APY (house-apy.ts) or 30-day net flows (positive flows only). */
export function topProducts(u: Universe, kind: TopKind, limit = 6): VaultSummary[] {
  const listed = u.vaults
    .filter(isMeasured)
    .filter((v) => v.tvlUsd >= TVL_FLOOR_USD && rankable(v));
  if (kind === 'largest') return listed.toSorted((a, b) => b.tvlUsd - a.tvlUsd).slice(0, limit);
  if (kind === 'apy')
    return listed
      .filter((v) => houseApyOf(v) !== null)
      .toSorted((a, b) => houseApyOf(b)! - houseApyOf(a)!)
      .slice(0, limit);
  return listed
    .filter((v) => (v.netFlows30dUsd ?? 0) > 0)
    .toSorted((a, b) => b.netFlows30dUsd! - a.netFlows30dUsd!)
    .slice(0, limit);
}

/** Providers whose products report a 30-day net flow, and the sum. Midas, in practice. */
export function netFlows(u: Universe): { total: number; products: number; providers: string[] } {
  const flows = u.vaults.filter((v) => v.netFlows30dUsd !== null);
  return {
    total: flows.reduce((a, v) => a + (v.netFlows30dUsd ?? 0), 0),
    products: flows.length,
    providers: [...new Set(flows.map((v) => PROVIDERS[v.provider].name))],
  };
}

/**
 * Median trailing 30-day APY per category, once a week, for the categories given. A week's median
 * needs MIN_CATEGORY_PRODUCTS products with a value that week, otherwise it is null.
 */
export function categoryHistory(
  weekly: { category: string; points: (number | null)[] }[],
  weeks: number,
  keys: string[],
): { key: string; points: (number | null)[]; products: number }[] {
  return keys.map((key) => {
    const rows = weekly.filter((w) => w.category === key);
    const points = Array.from({ length: weeks }, (_, i) => {
      const xs = rows.map((r) => r.points[i] ?? null).filter((x): x is number => x !== null);
      return xs.length >= MIN_CATEGORY_PRODUCTS ? median(xs) : null;
    });
    return { key, points, products: rows.length };
  });
}

/** Category words that say where a yield comes from, for the "why" tag. */
export const DRIVER_LABEL: Partial<Record<string, string>> = {
  basis: 'Basis trade',
  'private-credit': 'Private credit',
  strategy: 'DeFi strategy',
  lending: 'Lending',
  'leveraged-yield': 'Leverage',
  tbill: 'T-bills',
  'fixed-income': 'Fixed income',
};

/**
 * Up to two short, factual tags on where a product's net APY comes from: a junior tranche, the
 * incentives share when incentives are tracked, and the category's kind of yield.
 */
export function yieldDrivers(v: VaultSummary): string[] {
  const out: string[] = [];
  if (v.earn?.tranche === 'junior') out.push('Junior tranche');
  // On the headline APY, so the share matches the one the vault page shows.
  const y = onHeadline(v);
  if (y?.incentivesTracked && v.netApy) {
    const inc = y.incentives.filter((i) => i.inTotal).reduce((a, i) => a + (i.apy ?? 0), 0);
    if (inc > 0) {
      // Share of the whole yield: net APY is the base alone at most sources.
      const share = inc / (y.total && y.total > 0 ? y.total : v.netApy);
      if (share >= 0.5) out.push('Mostly incentives');
      else if (share >= 0.005) out.push(`${Math.round(share * 100)}% from incentives`);
    }
  }
  const kind = DRIVER_LABEL[v.category];
  if (kind && out.length < 2) out.push(kind);
  return out;
}
