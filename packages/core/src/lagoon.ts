import { z } from 'zod';

/**
 * Lagoon (lagoon.finance): an ERC-7540 vault platform. Each vault is run by its own curator.
 * Written by the indexer pipeline `lagoon-vaults` into api_snapshots (source LAGOON_VAULTS_SOURCE),
 * read by the web universe.
 *
 * Source: Lagoon's public app API, the same one app.lagoon.finance renders from. The list
 * (`/api/vaults`) carries TVL, curator and category; the per-vault endpoint (`/api/vault`) adds
 * share price, fees and the period returns. Lagoon states returns two ways: a period performance
 * rate (share-price change over the last 7 or 30 days, in percent) and a linear APR derived from
 * it. We keep both and compound the 30-day performance rate ourselves, the same way share-price
 * APYs are computed for other providers.
 */

export const LAGOON_VAULTS_SOURCE = 'lagoon:vaults';
export const LAGOON_API = 'https://app.lagoon.finance/api';
export const lagoonListUrl = (pageIndex: number, pageSize = 100) =>
  `${LAGOON_API}/vaults?pageSize=${pageSize}&pageIndex=${pageIndex}`;
export const lagoonVaultUrl = (chainId: number, address: string) =>
  `${LAGOON_API}/vault?chainId=${chainId}&address=${address.toLowerCase()}`;
export const lagoonAppUrl = (chainId: number, address: string) =>
  `https://app.lagoon.finance/vault/${chainId}/${address.toLowerCase()}`;
export const lagoonVaultSlug = (chainId: number, address: string) =>
  `lagoon-${chainId}-${address.toLowerCase()}`;

const SECONDS_PER_YEAR = 31_536_000;

// --- raw API -------------------------------------------------------------------------------

const num = z.number().nullish();
const extra = z.looseObject({
  name: z.string(),
  apr: num,
  incentiveType: z.string().nullish(),
  description: z.string().nullish(),
});
const aprWindow = z
  .looseObject({
    linearNetApr: num,
    linearNetAprWithoutExtraYields: num,
    airdrops: z.array(extra).nullish(),
    nativeYields: z.array(extra).nullish(),
    incentives: z.array(extra).nullish(),
  })
  .nullish();

const curatorSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  url: z.string().nullish(),
});

export const lagoonListItemSchema = z.looseObject({
  address: z.string(),
  name: z.string(),
  symbol: z.string(),
  decimals: z.number(),
  isVisible: z.boolean().nullish(),
  asset: z.looseObject({
    address: z.string(),
    symbol: z.string(),
    decimals: z.number(),
    priceUsd: num,
    category: z.string().nullish(),
  }),
  curators: z.array(curatorSchema).nullish(),
  chain: z.looseObject({ id: z.union([z.string(), z.number()]), name: z.string() }),
  strategyCategory: z.looseObject({ key: z.string(), label: z.string() }).nullish(),
  // Amounts above 2^53 arrive as strings.
  state: z
    .looseObject({ totalAssets: z.union([z.number(), z.string()]).nullish(), totalAssetsUsd: num })
    .nullish(),
});
export const lagoonListSchema = z.looseObject({
  vaults: z.array(z.unknown()),
  totalCount: z.number().nullish(),
  hasNextPage: z.boolean().nullish(),
});
export type LagoonListItem = z.infer<typeof lagoonListItemSchema>;

export const lagoonDetailSchema = z.looseObject({
  address: z.string(),
  shortDescription: z.string().nullish(),
  inception: num,
  averageSettlement: num,
  disableAnnualization: z.boolean().nullish(),
  bundle: z.looseObject({ id: z.string(), name: z.string() }).nullish(),
  state: z.looseObject({
    state: z.string().nullish(),
    totalAssets: z.union([z.number(), z.string()]).nullish(),
    totalAssetsUsd: num,
    totalSupply: z.union([z.number(), z.string()]).nullish(),
    pricePerShare: z.union([z.number(), z.string()]).nullish(),
    pricePerShareUsd: num,
    highWaterMark: z.union([z.number(), z.string()]).nullish(),
    weeklyApr: aprWindow,
    monthlyApr: aprWindow,
    inceptionApr: aprWindow,
    weeklyPerformanceRate: num,
    monthlyPerformanceRate: num,
    inceptionPerformanceRate: num,
    managementFee: num,
    performanceFee: num,
    protocolFee: num,
    entryRate: num,
    exitRate: num,
    isPaused: z.boolean().nullish(),
    isAsyncOnly: z.boolean().nullish(),
    isWhitelistActivated: z.boolean().nullish(),
    version: z.string().nullish(),
  }),
});
export type LagoonDetail = z.infer<typeof lagoonDetailSchema>;

// --- snapshot ------------------------------------------------------------------------------

const extraOut = z.object({
  name: z.string(),
  kind: z.enum(['native', 'airdrop', 'incentive']),
  /** Lagoon's estimate as a ratio, null when it gives none. */
  apr: z.number().nullable(),
  /** 'point' or 'token' for incentives, as Lagoon types them. */
  type: z.string().nullable(),
  description: z.string().nullable(),
});

export const lagoonVaultSchema = z.object({
  chainId: z.number(),
  address: z.string(),
  name: z.string(),
  symbol: z.string(),
  asset: z.object({
    address: z.string(),
    symbol: z.string(),
    decimals: z.number(),
    priceUsd: z.number().nullable(),
    /** Lagoon's asset class: usd, eth, btc, eur… */
    category: z.string().nullable(),
  }),
  curators: z.array(z.object({ id: z.string(), name: z.string(), url: z.string().nullable() })),
  strategyCategory: z.object({ key: z.string(), label: z.string() }).nullable(),
  description: z.string().nullable(),
  tvlUsd: z.number().nullable(),
  /** Asset units, decimal-adjusted. */
  totalAssets: z.number().nullable(),
  /** Assets per share (asset units), null when the detail call failed. */
  sharePrice: z.number().nullable(),
  highWaterMark: z.number().nullable(),
  /** Share-price change over the window, ratio (0.0058 = 0.58%). */
  return7d: z.number().nullable(),
  return30d: z.number().nullable(),
  returnSinceInception: z.number().nullable(),
  /** Lagoon's linear net APR over the window, ratio, including native yields and priced extras. */
  apr7d: z.number().nullable(),
  apr30d: z.number().nullable(),
  /** Same, without native yields, airdrops and incentives. */
  apr30dBase: z.number().nullable(),
  /**
   * 30-day performance rate compounded to a year over its real window (shorter for a vault younger
   * than 30 days). Null when Lagoon disables annualization or the window is under 7 days.
   */
  apy30d: z.number().nullable(),
  /** Days the 30-day performance rate covers: 30, or less for a younger vault (lagoonWindowDays). */
  window30dDays: z.number().nullable(),
  extras: z.array(extraOut),
  fees: z.object({
    management: z.number().nullable(),
    performance: z.number().nullable(),
    protocol: z.number().nullable(),
    entry: z.number().nullable(),
    exit: z.number().nullable(),
  }),
  disableAnnualization: z.boolean(),
  state: z.string().nullable(),
  paused: z.boolean().nullable(),
  asyncOnly: z.boolean().nullable(),
  whitelist: z.boolean().nullable(),
  inceptionAt: z.number().nullable(),
  settlementSec: z.number().nullable(),
  version: z.string().nullable(),
  /** Share-class bundle (segregated vaults shown together by Lagoon), when any. */
  bundle: z.object({ id: z.string(), name: z.string() }).nullable(),
  detailOk: z.boolean(),
  detailUrl: z.string(),
  appUrl: z.string(),
});
export type LagoonVault = z.infer<typeof lagoonVaultSchema>;

export const lagoonSnapshotSchema = z.object({
  fetchedAt: z.string(),
  /** Vaults Lagoon lists in total, all chains. */
  listed: z.number(),
  floorUsd: z.number(),
  vaults: z.array(lagoonVaultSchema),
  /** What was left out because the chain is not indexed: per chain, count and TVL. */
  otherChains: z.array(
    z.object({ chainId: z.number(), name: z.string(), vaults: z.number(), tvlUsd: z.number() }),
  ),
});
export type LagoonSnapshot = z.infer<typeof lagoonSnapshotSchema>;

// --- pure helpers --------------------------------------------------------------------------

const pctToRatio = (v: number | null | undefined) =>
  v === null || v === undefined || !Number.isFinite(v) ? null : v / 100;
const bpsToRatio = (v: number | null | undefined) =>
  v === null || v === undefined || !Number.isFinite(v) ? null : v / 10_000;

/** Raw integer (number or numeric string) in token units to a decimal number. */
export function lagoonUnits(raw: number | string | null | undefined, decimals: number) {
  if (raw === null || raw === undefined || raw === '') return null;
  // JSON numbers above 2^53 already lost their low digits; plain division is as exact as it gets.
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw / 10 ** decimals : null;
  try {
    const v = BigInt(raw);
    const base = 10n ** BigInt(decimals);
    return Number(v / base) + Number(v % base) / Number(base);
  } catch {
    return null;
  }
}

/** A period return (ratio) over `days` compounded to a year. */
export function compoundPeriodReturn(ret: number | null, days: number): number | null {
  if (ret === null || !Number.isFinite(ret) || ret <= -1 || days <= 0) return null;
  return Math.expm1((SECONDS_PER_YEAR / 86_400 / days) * Math.log1p(ret));
}

/** Shortest window we annualise: below a week one NAV update dominates the figure. */
const MIN_WINDOW_DAYS = 7;

/**
 * Days the "monthly" performance rate covers. 30 for a vault older than 30 days. A younger vault's
 * rate covers only part of its life (Lagoon measures from its first valuation, not from deployment),
 * so the window is the one Lagoon's own linear APR implies: rate × 365 ÷ APR without extra yields.
 * Without a usable APR, the vault's age.
 */
export function lagoonWindowDays(
  return30d: number | null,
  aprBase: number | null,
  ageDays: number | null,
): number | null {
  if (return30d === null) return null;
  if (ageDays === null || ageDays >= 30) return 30;
  if (
    aprBase !== null &&
    aprBase !== 0 &&
    return30d !== 0 &&
    Math.sign(aprBase) === Math.sign(return30d)
  ) {
    const implied = (return30d * 365) / aprBase;
    if (implied > 0 && implied <= ageDays + 1) return implied;
  }
  return Math.max(0, ageDays);
}

/** One list item plus its detail payload (or null) to a snapshot row. `nowSec` is the fetch time. */
export function toLagoonVault(
  item: LagoonListItem,
  detail: LagoonDetail | null,
  nowSec: number = Date.now() / 1000,
): LagoonVault {
  const chainId = Number(item.chain.id);
  const s = detail?.state;
  const monthly = s?.monthlyApr;
  const return30d = pctToRatio(s?.monthlyPerformanceRate);
  const noAnn = detail?.disableAnnualization === true;
  const inception = detail?.inception ?? null;
  const window30 = lagoonWindowDays(
    return30d,
    pctToRatio(monthly?.linearNetAprWithoutExtraYields),
    inception ? (nowSec - inception) / 86_400 : null,
  );
  type Extra = z.infer<typeof extra>;
  const toExtra = (kind: LagoonVault['extras'][number]['kind']) => (e: Extra) => ({
    name: e.name,
    kind,
    apr: pctToRatio(e.apr),
    type: e.incentiveType ?? null,
    description: e.description?.trim() || null,
  });
  const extras: LagoonVault['extras'] = [
    ...(monthly?.nativeYields ?? []).map(toExtra('native')),
    ...(monthly?.airdrops ?? []).map(toExtra('airdrop')),
    ...(monthly?.incentives ?? []).map(toExtra('incentive')),
  ];
  return {
    chainId,
    address: item.address.toLowerCase(),
    name: item.name.trim(),
    symbol: item.symbol,
    asset: {
      address: item.asset.address.toLowerCase(),
      symbol: item.asset.symbol,
      decimals: item.asset.decimals,
      priceUsd: item.asset.priceUsd ?? null,
      category: item.asset.category ?? null,
    },
    curators: (item.curators ?? []).map((c) => ({ id: c.id, name: c.name, url: c.url ?? null })),
    strategyCategory: item.strategyCategory
      ? { key: item.strategyCategory.key, label: item.strategyCategory.label }
      : null,
    description: detail?.shortDescription?.trim() || null,
    tvlUsd: s?.totalAssetsUsd ?? item.state?.totalAssetsUsd ?? null,
    totalAssets: lagoonUnits(s?.totalAssets ?? item.state?.totalAssets, item.asset.decimals),
    sharePrice: lagoonUnits(s?.pricePerShare, item.asset.decimals),
    highWaterMark: lagoonUnits(s?.highWaterMark, item.asset.decimals),
    return7d: pctToRatio(s?.weeklyPerformanceRate),
    return30d,
    returnSinceInception: pctToRatio(s?.inceptionPerformanceRate),
    apr7d: pctToRatio(s?.weeklyApr?.linearNetApr),
    apr30d: pctToRatio(monthly?.linearNetApr),
    apr30dBase: pctToRatio(monthly?.linearNetAprWithoutExtraYields),
    apy30d:
      noAnn || window30 === null || window30 < MIN_WINDOW_DAYS
        ? null
        : compoundPeriodReturn(return30d, window30),
    window30dDays: window30,
    extras,
    fees: {
      management: bpsToRatio(s?.managementFee),
      performance: bpsToRatio(s?.performanceFee),
      protocol: bpsToRatio(s?.protocolFee),
      entry: bpsToRatio(s?.entryRate),
      exit: bpsToRatio(s?.exitRate),
    },
    disableAnnualization: noAnn,
    state: s?.state ?? null,
    paused: s?.isPaused ?? null,
    asyncOnly: s?.isAsyncOnly ?? null,
    whitelist: s?.isWhitelistActivated ?? null,
    inceptionAt: detail?.inception ?? null,
    settlementSec: detail?.averageSettlement ?? null,
    version: s?.version ?? null,
    bundle: detail?.bundle ? { id: detail.bundle.id, name: detail.bundle.name } : null,
    detailOk: detail !== null,
    detailUrl: lagoonVaultUrl(chainId, item.address),
    appUrl: lagoonAppUrl(chainId, item.address),
  };
}
