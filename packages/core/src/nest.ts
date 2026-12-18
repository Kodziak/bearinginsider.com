import { z } from 'zod';
import { DAY_MS, utcDayStart } from './history';
import { SOLANA_CHAIN_ID } from './kamino';

/**
 * Nest (Plume): RWA vaults on the Plume chain (98866), whose shares are also bridged to Ethereum,
 * BNB Chain, Arc, Base and others. Accounting (the share price) lives on Plume, the hub accountant.
 * Written by the indexer pipeline `nest-vaults` into api_snapshots (source NEST_VAULTS_SOURCE).
 *
 * On chain (Plume, read by our indexer since 2026-12-18; `onchain` on each vault): the share token's
 * name, symbol, decimals and supply on Plume; the accountant's share rate, base asset, last update,
 * pause flag and fees; the teller's pause flag; and the daily share price, rebuilt from the
 * accountant's ExchangeRateUpdated events. Two accountant families:
 * - `boring` (Nest's 'boringNest': Veda BoringVault + AccountantWithRateProviders + LayerZero
 *   teller). Bridging burns shares on the source chain and mints them on the destination, so the
 *   vault's totalSupply on Plume counts only shares held on Plume (nOPAL on 2026-12-18: 10.6M on
 *   Plume, 31.0M on Ethereum, 75.9M on BNB Chain, more on Avalanche, Arc, Robinhood and Solana).
 *   Its TVL stays from Nest's API: we read no RPC for most of those chains.
 * - `hub` (Nest's 'nest': NestShareOFT, a burn-and-mint LayerZero OFT, + NestHubAccountant). The
 *   updater posts the global share count across all chains with each rate update
 *   (`totalSharesLastUpdate`); TVL is that count times the rate, in USD.
 * Still from the API (no chain path): the vault list and its slugs and names, holders, target APY,
 * target composition and the USD held in other Nest vaults (positions), deposit assets, the chains
 * a share is on, the liquidity schedule, Nest's own navApy and compositionApy, the TVL history and
 * the TVL of `boring` vaults. Daily prices from before the on-chain window are kept from the API.
 *
 * API source: Nest's public Core API, no key (https://api.nest.credit/v1, OpenAPI at /v1/docs, checked
 * 2026-12-11). No rate limit is documented and none was signalled in response headers.
 * - `GET /vaults`: every vault with contracts, composition targets, deposit assets, holders.
 * - `GET /vaults/apy`: per vault `navApy` (from the share price) and `compositionApy` (value-weighted
 *   APY of the current holdings), each over rolling 7 and 30 days and `sec30d` ("the applicable
 *   30-day month-end window"). docs.nest.credit/about/apy-fields recommends navApy.rolling30d as the
 *   headline; app.plume.org shows navApy.sec30d. We compute our own 1, 7 and 30-day APY from the
 *   daily share price (same rule as every other product) and keep theirs as a cross-check.
 * - `GET /vaults/tvl`: TVL in USD per vault, one reading per UTC day.
 * - `GET /vaults/{slug}/tvl-history`: one point per UTC day. `/price-history` (same shape) is read
 *   only for a vault whose accountant could not be read on chain.
 * - `GET /vaults/{slug}/positions`: holdings. Read only for vaults whose target composition names
 *   another Nest vault (nALPHA holds nOPAL, nTBILL, …), so totals can leave out the dollars already
 *   counted in the held vault.
 * - `GET /vaults/liquidity-schedule`: redemptions Plume commits to fulfil by each date, in USD.
 */

export const NEST_VAULTS_SOURCE = 'nest:vaults';
export const NEST_API = 'https://api.nest.credit/v1';
export const PLUME_CHAIN_ID = 98866;
export const nestVaultSlug = (slug: string) => `nest-${slug.replace(/^nest-/, '')}`;
export const nestAppUrl = (slug: string) => `https://app.plume.org/vaults/${slug}`;

/**
 * Chains a Nest vault names as deployments, by the key its API uses. 4663 (Robinhood Chain) is the
 * id Nest's own compliance config pairs with it; no public chain list was checked for it.
 */
export const NEST_CHAIN_KEYS: Record<string, number> = {
  plume: PLUME_CHAIN_ID,
  mainnet: 1,
  bsc: 56,
  base: 8453,
  arc: 5042,
  plasma: 9745,
  monad: 143,
  avalanche: 43114,
  robinhood: 4663,
};

// --- raw API -------------------------------------------------------------------------------

const num = z.number().nullish();
const windowsRaw = z.looseObject({ rolling7d: num, rolling30d: num, sec30d: num }).nullish();

export const nestVaultRawSchema = z.looseObject({
  slug: z.string(),
  name: z.string().nullish(),
  symbol: z.string().nullish(),
  vaultAddress: z.string(),
  accountantAddress: z.string().nullish(),
  tellerContractAddress: z.string().nullish(),
  vaultType: z.string().nullish(),
  decimals: num,
  numHolders: num,
  targetApy: num,
  tvl: num,
  chain: z.record(z.string(), z.unknown()).nullish(),
  solana: z.looseObject({ mintAddress: z.string().nullish() }).nullish(),
  nestVaults: z.array(z.looseObject({ asset: z.string().nullish() })).nullish(),
  targetComposition: z
    .array(z.looseObject({ slug: z.string().nullish(), name: z.string().nullish() }))
    .nullish(),
});
export type NestVaultRaw = z.infer<typeof nestVaultRawSchema>;
export const nestListSchema = z.object({ data: z.array(z.unknown()) });

export const nestApyRowSchema = z.looseObject({
  vaultAddress: z.string(),
  navApy: windowsRaw,
  compositionApy: windowsRaw,
});
export const nestTvlRowSchema = z.looseObject({ vaultAddress: z.string(), tvl: num, day: num });
export const nestApyListSchema = z.object({ data: z.array(nestApyRowSchema) });
export const nestTvlListSchema = z.object({ data: z.array(nestTvlRowSchema) });
export const nestHistorySchema = z.object({
  data: z.looseObject({
    history: z.array(z.looseObject({ day: z.number(), price: num, tvl: num })),
  }),
});
export const nestPositionsSchema = z.object({
  data: z.looseObject({
    positions: z.looseObject({
      yieldAssets: z
        .array(
          z.looseObject({
            slug: z.string().nullish(),
            tokens: z
              .array(z.looseObject({ position: z.looseObject({ value: num }).nullish() }))
              .nullish(),
          }),
        )
        .nullish(),
    }),
  }),
});
export const nestScheduleSchema = z.record(
  z.string(),
  z.array(z.looseObject({ date: z.string(), businessDays: num, liquidityUsd: num })),
);

// --- snapshot ------------------------------------------------------------------------------

const apyWindows = z.object({
  d7: z.number().nullable(),
  d30: z.number().nullable(),
  sec30d: z.number().nullable(),
});

/** What the indexer reads on Plume for one vault, at one block. Fees are fractions. */
export const nestOnchainSchema = z.object({
  block: z.number(),
  /** Time of the read (the block's time is within seconds of it). */
  readAt: z.string(),
  /** `boring`: Veda BoringVault and accountant; `hub`: NestShareOFT and NestHubAccountant. */
  family: z.enum(['boring', 'hub']),
  shareName: z.string().nullable(),
  shareSymbol: z.string().nullable(),
  decimals: z.number(),
  /** Shares on Plume (totalSupply). Bridged shares are burned here and minted on the other chain. */
  plumeSupply: z.number(),
  /** Hub accountants only: the share count across all chains the updater posted with the last rate. */
  globalShares: z.number().nullable(),
  /** Share price in the base asset, as the accountant states it (getRate). */
  rate: z.number(),
  base: z.object({ address: z.string(), symbol: z.string().nullable(), decimals: z.number() }),
  /** USD price of the base asset used for TVL; null when none was available. */
  baseUsd: z.object({ price: z.number(), at: z.string(), source: z.string() }).nullable(),
  /** Time of the accountant's last rate update. */
  lastRateUpdate: z.string().nullable(),
  accountantPaused: z.boolean().nullable(),
  /** Teller (deposits and bridging) of `boring` vaults; null for hub vaults or when unread. */
  tellerPaused: z.boolean().nullable(),
  /** Annual management (platform) fee the accountant takes from the rate. */
  managementFee: z.number().nullable(),
  /** Hub accountants only: fee on gains above the high-water mark, and the hurdle rate. */
  performanceFee: z.number().nullable(),
  hurdleRate: z.number().nullable(),
});
export type NestOnchain = z.infer<typeof nestOnchainSchema>;

export const nestVaultSchema = z.object({
  /** Nest's slug (nest-alpha-vault); our page slug is nestVaultSlug(slug). */
  slug: z.string(),
  name: z.string(),
  symbol: z.string().nullable(),
  /** Share token, the same address on every EVM chain; lowercased. */
  address: z.string(),
  accountant: z.string().nullable(),
  teller: z.string().nullable(),
  /** 'boringNest' or 'nest': Nest's own contract family label. */
  vaultType: z.string().nullable(),
  /** Chains the share token is deployed on, Plume first; Solana as 501. */
  chains: z.array(z.number()),
  depositAssets: z.array(z.string()),
  holders: z.number().nullable(),
  /** Target APY Nest states for the vault, a ratio; null on most. */
  targetApy: z.number().nullable(),
  tvlUsd: z.number().nullable(),
  /** UTC day (ms) of the TVL reading. */
  tvlDay: z.number().nullable(),
  /**
   * Where tvlUsd comes from: 'on-chain' (hub vaults: global shares × rate × base USD) or 'nest-api'.
   * Absent on snapshots before 2026-12-18 (all API).
   */
  tvlSource: z.enum(['on-chain', 'nest-api']).optional(),
  /** USD of this vault's holdings that are shares of other Nest vaults, by held slug. */
  heldInNest: z.array(z.object({ slug: z.string(), usd: z.number() })),
  /** Nest's own APY figures, ratios, kept as a cross-check. */
  navApy: apyWindows,
  compositionApy: apyWindows,
  /**
   * Daily share price on Plume, [day ms, price], oldest first: the rate in effect at the end of each
   * UTC day (the newest rate for today). Days from `historyOnchainFrom` on are read on chain; older
   * days are Nest's API figures carried from earlier snapshots.
   */
  history: z.array(z.tuple([z.number(), z.number()])),
  /** First day (ms) of `history` read on chain; null or absent when all of it is from the API. */
  historyOnchainFrom: z.number().nullable().optional(),
  /** Plume reads; null or absent when the accountant could not be read (then all API). */
  onchain: nestOnchainSchema.nullable().optional(),
  /** Daily TVL in USD, [day ms, usd], oldest first. */
  tvlHistory: z.array(z.tuple([z.number(), z.number()])),
  composition: z.array(z.object({ slug: z.string(), name: z.string() })),
  /** Redemptions Plume commits to fulfil by each date (cumulative USD). Empty when none stated. */
  liquiditySchedule: z.array(
    z.object({ date: z.string(), businessDays: z.number().nullable(), usd: z.number() }),
  ),
});
export type NestVault = z.infer<typeof nestVaultSchema>;

export const nestSnapshotSchema = z.object({
  fetchedAt: z.string(),
  /** Vaults the list returned. */
  listed: z.number(),
  floorUsd: z.number(),
  vaults: z.array(nestVaultSchema),
  /** Listed vaults under the TVL floor or without a TVL: count and TVL. */
  belowFloor: z.object({ vaults: z.number(), tvlUsd: z.number() }),
});
export type NestSnapshot = z.infer<typeof nestSnapshotSchema>;

// --- pure helpers --------------------------------------------------------------------------

const finite = (v: number | null | undefined): number | null =>
  v === null || v === undefined || !Number.isFinite(v) ? null : v;
const clean = (s: string | null | undefined) => s?.trim() || null;
const toWindows = (w: z.infer<typeof windowsRaw>) => ({
  d7: finite(w?.rolling7d),
  d30: finite(w?.rolling30d),
  sec30d: finite(w?.sec30d),
});

/** Deployment chains of a row, Plume first, then the API's order; Solana when it has a mint. */
export function nestChains(raw: Pick<NestVaultRaw, 'chain' | 'solana'>): number[] {
  const ids = Object.keys(raw.chain ?? {})
    .map((k) => NEST_CHAIN_KEYS[k])
    .filter((id): id is number => id !== undefined);
  const out = [PLUME_CHAIN_ID, ...ids.filter((id) => id !== PLUME_CHAIN_ID)];
  if (raw.solana?.mintAddress) out.push(SOLANA_CHAIN_ID);
  return [...new Set(out)];
}

/** Slugs of other Nest vaults a row's target composition names. */
export function nestHeldSlugs(raw: Pick<NestVaultRaw, 'targetComposition'>, listed: Set<string>) {
  return [
    ...new Set(
      (raw.targetComposition ?? [])
        .map((c) => c.slug)
        .filter((s): s is string => !!s && listed.has(s)),
    ),
  ];
}

/** Daily [day ms, value] pairs from a history response, oldest first, finite and positive only. */
export function nestSeries(
  history: { day: number; price?: number | null; tvl?: number | null }[],
  field: 'price' | 'tvl',
): [number, number][] {
  const byDay = new Map<number, number>();
  for (const p of history) {
    const v = finite(p[field]);
    if (v !== null && v > 0) byDay.set(p.day * 1000, v);
  }
  return [...byDay].sort((a, b) => a[0] - b[0]);
}

/** USD a positions response holds in each of the given Nest vault slugs. */
export function nestHeldUsd(
  positions: z.infer<typeof nestPositionsSchema>,
  slugs: Set<string>,
): { slug: string; usd: number }[] {
  const out = new Map<string, number>();
  for (const a of positions.data.positions.yieldAssets ?? []) {
    if (!a.slug || !slugs.has(a.slug)) continue;
    const usd = (a.tokens ?? []).reduce((s, t) => s + (finite(t.position?.value) ?? 0), 0);
    if (usd > 0) out.set(a.slug, (out.get(a.slug) ?? 0) + usd);
  }
  return [...out].map(([slug, usd]) => ({ slug, usd }));
}

export interface NestExtras {
  apy?: z.infer<typeof nestApyRowSchema>;
  tvl?: z.infer<typeof nestTvlRowSchema>;
  history: [number, number][];
  tvlHistory: [number, number][];
  heldInNest: { slug: string; usd: number }[];
  schedule: z.infer<typeof nestScheduleSchema>[string] | undefined;
}

/** One listed row plus what the per-vault calls returned, to a snapshot vault (all API figures). */
export function toNestVault(raw: NestVaultRaw, x: NestExtras): NestVault {
  const tvl = finite(x.tvl?.tvl) ?? finite(raw.tvl);
  const day = finite(x.tvl?.day);
  return {
    slug: raw.slug,
    name: clean(raw.name) ?? clean(raw.symbol) ?? raw.slug,
    symbol: clean(raw.symbol),
    address: raw.vaultAddress.toLowerCase(),
    accountant: raw.accountantAddress?.toLowerCase() ?? null,
    teller: raw.tellerContractAddress?.toLowerCase() ?? null,
    vaultType: clean(raw.vaultType),
    chains: nestChains(raw),
    depositAssets: [
      ...new Set((raw.nestVaults ?? []).map((v) => clean(v.asset)).filter((s): s is string => !!s)),
    ],
    holders: finite(raw.numHolders),
    targetApy: finite(raw.targetApy),
    tvlUsd: tvl,
    tvlDay: day === null ? null : day * 1000,
    tvlSource: 'nest-api',
    heldInNest: x.heldInNest,
    navApy: toWindows(x.apy?.navApy),
    compositionApy: toWindows(x.apy?.compositionApy),
    history: x.history,
    tvlHistory: x.tvlHistory,
    composition: (raw.targetComposition ?? [])
      .filter((c) => clean(c.slug) && clean(c.name))
      .map((c) => ({ slug: c.slug!.trim(), name: c.name!.trim() })),
    liquiditySchedule: (x.schedule ?? [])
      .filter((s) => finite(s.liquidityUsd) !== null)
      .map((s) => ({
        date: s.date,
        businessDays: finite(s.businessDays),
        usd: s.liquidityUsd!,
      })),
  };
}

/** Part of a vault's TVL that is shares of other vaults in the same snapshot. */
export function nestHeldTotal(v: Pick<NestVault, 'heldInNest'>): number {
  return v.heldInNest.reduce((s, h) => s + h.usd, 0);
}

/**
 * The daily price series without the point for the UTC day of the read: Nest stamps a still-open
 * day with the newest price, which moves until the day closes (nALPHA read on 2026-12-11 showed
 * 1.141257 for that day against 1.141258 for the day before). Nest's own APY windows end at the
 * last closed day, and so do ours.
 */
export function nestClosedDays(
  history: readonly [number, number][],
  fetchedAt: string,
): [number, number][] {
  const at = Date.parse(fetchedAt);
  if (!Number.isFinite(at)) return [...history];
  const dayStart = at - (at % 86_400_000);
  return history.filter(([t]) => t < dayStart);
}

// --- on-chain (Plume) ----------------------------------------------------------------------

const USDC_ETHEREUM = '1:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';

/**
 * Base assets of Nest accountants on Plume, by lowercase address, to the fallback-price key they are
 * priced at (Chainlink USDC/USD on Ethereum). Checked on explorer.plume.org on 2026-12-18.
 */
export const NEST_BASE_ASSETS: Readonly<Record<string, { key: string; note: string }>> = {
  '0x222365ef19f7947e5484218551b56bb3965aa7af': { key: USDC_ETHEREUM, note: 'USDC on Plume' },
  '0x78add880a697070c1e765ac44d65323a0dcce913': {
    key: USDC_ETHEREUM,
    note: 'USDC.e, USDC bridged by Stargate',
  },
  '0x54fd4da2fa19cf0f63d8f93a6ea5bed3f9c042c6': {
    key: USDC_ETHEREUM,
    note: 'USDC through the Plume bridge',
  },
  '0xdddd73f5df1f0dc31373357beac77545dc5a6f3f': {
    key: USDC_ETHEREUM,
    note: 'pUSD, Plume’s USDC wrapper, counted as one USDC',
  },
};

/** Fee scales: Veda's accountant states fees in basis points, Nest's hub accountant in 1e6. */
const BORING_FEE_SCALE = 10_000;
const HUB_FEE_SCALE = 1_000_000;

/** Raw contract reads of one vault, as the pipeline decodes them (bigints as numbers of units). */
export interface NestReads {
  block: number;
  readAt: string;
  family: 'boring' | 'hub';
  shareName: string | null;
  shareSymbol: string | null;
  decimals: number;
  totalSupply: bigint;
  rate: bigint;
  /** Decimals of the rate: the accountant's (Veda) or its base decimals (hub). */
  rateDecimals: number;
  base: string;
  baseSymbol: string | null;
  baseDecimals: number;
  /** totalSharesLastUpdate from the accountant state. */
  sharesLastUpdate: bigint;
  lastUpdate: number;
  paused: boolean;
  tellerPaused: boolean | null;
  managementFee: number;
  performanceFee: number | null;
  hurdleRate: number | null;
}

const units = (v: bigint, decimals: number) => Number(v) / 10 ** decimals;

/** Reads of one vault to its `onchain` block, with the base asset's USD price when known. */
export function toNestOnchain(
  r: NestReads,
  usd: { price: number; at: string; source: string } | null,
): NestOnchain {
  const scale = r.family === 'hub' ? HUB_FEE_SCALE : BORING_FEE_SCALE;
  return {
    block: r.block,
    readAt: r.readAt,
    family: r.family,
    shareName: clean(r.shareName),
    shareSymbol: clean(r.shareSymbol),
    decimals: r.decimals,
    plumeSupply: units(r.totalSupply, r.decimals),
    globalShares: r.family === 'hub' ? units(r.sharesLastUpdate, r.decimals) : null,
    rate: units(r.rate, r.rateDecimals),
    base: { address: r.base.toLowerCase(), symbol: clean(r.baseSymbol), decimals: r.baseDecimals },
    baseUsd: usd,
    lastRateUpdate: r.lastUpdate > 0 ? new Date(r.lastUpdate * 1000).toISOString() : null,
    accountantPaused: r.paused,
    tellerPaused: r.tellerPaused,
    managementFee: r.managementFee / scale,
    performanceFee: r.performanceFee === null ? null : r.performanceFee / scale,
    hurdleRate: r.hurdleRate === null ? null : r.hurdleRate / scale,
  };
}

/**
 * TVL in USD read on chain: hub vaults only (global shares × rate × base USD). Null for `boring`
 * vaults, whose shares on other chains we do not read, and when the base has no USD price.
 */
export function nestOnchainTvl(o: NestOnchain): number | null {
  if (o.globalShares === null || !o.baseUsd) return null;
  const v = o.globalShares * o.rate * o.baseUsd.price;
  return Number.isFinite(v) && v >= 0 ? v : null;
}

/** One ExchangeRateUpdated event: the new rate (in units) and the accountant's time (seconds). */
export interface NestRateEvent {
  time: number;
  rate: number;
}

/**
 * Daily closes from an accountant's rate updates: for each UTC day from `from` (ms) to the day of
 * `now`, the rate in effect at the end of that day; for today, the newest rate. Pass every update
 * read, also those before `from`: they set the rate the window opens with. Without one before
 * `from`, the series starts on the day of the first update (the rate before it is not known).
 */
export function nestRateCloses(
  events: readonly NestRateEvent[],
  o: { from: number; now: number },
): [number, number][] {
  const sorted = events.filter((e) => e.rate > 0).toSorted((a, b) => a.time - b.time);
  const first = sorted[0];
  if (!first) return [];
  const today = utcDayStart(o.now);
  const out: [number, number][] = [];
  let rate: number | null = null;
  let i = 0;
  for (
    let day = Math.max(utcDayStart(o.from), utcDayStart(first.time * 1000));
    day <= today;
    day += DAY_MS
  ) {
    const end = Math.min(day + DAY_MS, o.now + 1);
    while (i < sorted.length && sorted[i]!.time * 1000 < end) rate = sorted[i++]!.rate;
    if (rate !== null) out.push([day, rate]);
  }
  return out;
}

/**
 * The stored daily series with on-chain closes laid over it: on-chain days win, older days (from the
 * API, or earlier runs) are kept, nothing before `keepFrom` (ms).
 */
export function mergeNestHistory(
  stored: readonly [number, number][],
  onchain: readonly [number, number][],
  keepFrom: number,
): [number, number][] {
  const firstOnchain = onchain[0]?.[0] ?? Number.POSITIVE_INFINITY;
  const byDay = new Map<number, number>();
  for (const [t, p] of stored) if (t >= keepFrom && t < firstOnchain) byDay.set(utcDayStart(t), p);
  for (const [t, p] of onchain) if (t >= keepFrom) byDay.set(t, p);
  return [...byDay].sort((a, b) => a[0] - b[0]);
}

/** True when every stored daily price was read on chain. */
export function nestHistoryOnchain(v: Pick<NestVault, 'history' | 'historyOnchainFrom'>): boolean {
  const first = v.history[0]?.[0];
  const from = v.historyOnchainFrom;
  return first !== undefined && from !== null && from !== undefined && first >= from;
}

/** True when every point a window of `days` back from the newest point uses was read on chain. */
export function nestWindowOnchain(
  v: Pick<NestVault, 'history' | 'historyOnchainFrom'>,
  days: number,
): boolean {
  const last = v.history.at(-1)?.[0];
  const from = v.historyOnchainFrom;
  return last !== undefined && from !== null && from !== undefined && last - days * DAY_MS >= from;
}
