import { z } from 'zod';
import { SOLANA_CHAIN_ID } from './kamino';

/**
 * Nest (Plume): RWA vaults on the Plume chain (98866), whose shares are also bridged to Ethereum,
 * BNB Chain, Arc, Base and others. Accounting (the share price) lives on Plume, the hub accountant.
 * Written by the indexer pipeline `nest-vaults` into api_snapshots (source NEST_VAULTS_SOURCE).
 *
 * Source: Nest's public Core API, no key (https://api.nest.credit/v1, OpenAPI at /v1/docs, checked
 * 2026-12-11). No rate limit is documented and none was signalled in response headers.
 * - `GET /vaults`: every vault with contracts, composition targets, deposit assets, holders.
 * - `GET /vaults/apy`: per vault `navApy` (from the share price) and `compositionApy` (value-weighted
 *   APY of the current holdings), each over rolling 7 and 30 days and `sec30d` ("the applicable
 *   30-day month-end window"). docs.nest.credit/about/apy-fields recommends navApy.rolling30d as the
 *   headline; app.plume.org shows navApy.sec30d. We compute our own 1, 7 and 30-day APY from the
 *   daily share price (same rule as every other product) and keep theirs as a cross-check.
 * - `GET /vaults/tvl`: TVL in USD per vault, one reading per UTC day.
 * - `GET /vaults/{slug}/price-history` and `/tvl-history`: one point per UTC day (Plume chain).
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
  /** USD of this vault's holdings that are shares of other Nest vaults, by held slug. */
  heldInNest: z.array(z.object({ slug: z.string(), usd: z.number() })),
  /** Nest's own APY figures, ratios, kept as a cross-check. */
  navApy: apyWindows,
  compositionApy: apyWindows,
  /** Daily share price on Plume, [day ms, price], oldest first. */
  history: z.array(z.tuple([z.number(), z.number()])),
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

/** One listed row plus what the per-vault calls returned, to a snapshot vault. */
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
