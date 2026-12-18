import { z } from 'zod';

/**
 * Lagoon (lagoon.finance): an ERC-7540 vault platform. Each vault is run by its own curator.
 * Written by the indexer pipeline `lagoon-vaults` into api_snapshots (source LAGOON_VAULTS_SOURCE),
 * read by the web universe.
 *
 * The vault list is on-chain: every vault Lagoon's factories created (pipeline lagoon-discovery,
 * see vault-discovery.ts) on the chains we read, listed when our registry knows it
 * (packages/registry/src/lagoon.ts: the vaults Lagoon's app showed on 2026-12-18, with their
 * curators, strategy category and display name). Discovered vaults the registry does not know, at
 * or above the $100K floor, are counted in the snapshot (`lists`) and not listed.
 *
 * Every figure is read from the vault contract at one block by the same pipeline (`onchain`):
 * total assets and supply, share price, fees, deposit cap (v0.6), high-water mark, pending
 * deposits and redemptions, the last settled valuation, the role addresses (valuation manager,
 * whitelist manager…), state, pause and whitelist. The 7- and 30-day returns are the change of
 * that share price against the daily on-chain share price in vault_tvl_daily (pipeline
 * vault-tvl-history), compounded to a year like every share-price APY.
 *
 * Lagoon's app API stays for what no contract holds: the incentives, airdrops and native yields it
 * lists (with its APR estimates), the vault description, its observed settlement time, share-class
 * bundles, the curator's choice to turn annualisation off, Lagoon's own APRs (the fallback when two
 * valuations are under seven days apart) and its count of vaults on chains we do not read. When it
 * fails, the previous snapshot's API fields are carried forward.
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

const addr = z.string().nullable();

/** Contract reads of one vault at one block (pipeline lagoon-vaults). Amounts are decimal-adjusted. */
const lagoonValuationPointSchema = z.object({
  day: z.string(),
  sharePrice: z.number(),
  at: z.number().optional(),
  block: z.number().optional(),
});

export const lagoonOnchainSchema = z.object({
  blockNumber: z.number(),
  /** Unix seconds of that block. */
  blockTime: z.number(),
  name: z.string().nullable(),
  symbol: z.string().nullable(),
  /** Share token decimals. */
  decimals: z.number(),
  asset: z.object({ address: z.string(), symbol: z.string().nullable(), decimals: z.number() }),
  /** totalAssets(), asset units: the last valuation the curator settled. */
  totalAssets: z.number(),
  /** totalSupply(), shares. */
  totalSupply: z.number(),
  /** convertToAssets(10^decimals): assets per whole share. */
  sharePrice: z.number().nullable(),
  /** FeeManager storage: the share price above which the performance fee is charged. */
  highWaterMark: z.number().nullable(),
  /** maxCap(), asset units: the deposit cap (v0.6 only; null before, or when uncapped). */
  maxCap: z.number().nullable().optional(),
  /** feeRates(), ratios. Entry and exit exist from v0.6 only (null before). */
  fees: z.object({
    management: z.number().nullable(),
    performance: z.number().nullable(),
    entry: z.number().nullable(),
    exit: z.number().nullable(),
    /** FeeRegistry.protocolRate(vault): Lagoon's share of the curator's fees. */
    protocol: z.number().nullable(),
  }),
  /** Assets waiting in the pending silo for the next deposit settlement. */
  pendingDeposits: z.number().nullable(),
  /** Shares waiting in the pending silo for the next redemption settlement. */
  pendingRedemptions: z.number().nullable(),
  /** Unix seconds of the last settled valuation (lastFeeTime, set when fees are taken at settlement). */
  lastValuationAt: z.number().nullable(),
  owner: addr,
  safe: addr,
  valuationManager: addr,
  whitelistManager: addr,
  feeReceiver: addr,
  feeRegistry: addr,
  silo: addr,
  state: z.enum(['Open', 'Closing', 'Closed']).nullable(),
  paused: z.boolean().nullable(),
  whitelist: z.boolean().nullable(),
  asyncOnly: z.boolean().nullable(),
  version: z.string().nullable(),
  /** USD price of the deposit asset used for tvlUsd, its source and time. */
  priceUsd: z.number().nullable(),
  priceSource: z.string().nullable(),
  priceAt: z.string().nullable(),
  /** The daily on-chain share price each window starts from (vault_tvl_daily), null when none. */
  /**
   * The valuation a window starts from: its time (`at`, lastFeeTime read at `block`), and the share
   * price then, from the daily reading (`day`) at that block. The window ends at lastValuationAt.
   */
  from7d: lagoonValuationPointSchema.nullable(),
  from30d: lagoonValuationPointSchema.nullable(),
  window7dDays: z.number().nullable(),
  apy7d: z.number().nullable(),
  /** The 30-day window measured on-chain; null when under seven days (Lagoon's figure stays). */
  window30dDays: z.number().nullable().optional(),
  apy30d: z.number().nullable().optional(),
  /** lastFeeTime read at past blocks, kept so the next run does not read them again. */
  valuationReads: z.array(z.object({ block: z.number(), at: z.number() })).optional(),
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
  /**
   * Contract reads; when set, tvlUsd, totalAssets, sharePrice, highWaterMark, the returns and
   * apy30d, fees, state, paused, whitelist, asyncOnly and version above are these reads, not the
   * API's. Absent on snapshots stored before the reads existed, null when the read failed.
   */
  onchain: lagoonOnchainSchema.nullable().optional(),
});
export type LagoonVault = z.infer<typeof lagoonVaultSchema>;
export type LagoonOnchain = z.infer<typeof lagoonOnchainSchema>;

export const lagoonSnapshotSchema = z.object({
  fetchedAt: z.string(),
  /** Vaults Lagoon lists in total, all chains. */
  listed: z.number(),
  floorUsd: z.number(),
  vaults: z.array(lagoonVaultSchema),
  /** Time of the API list and details the API-only fields come from (older when the API failed). */
  apiFetchedAt: z.string().optional(),
  /** Blocks the contract reads were taken at, per chain. */
  chains: z
    .array(z.object({ chainId: z.number(), blockNumber: z.number(), blockTime: z.number() }))
    .optional(),
  /**
   * Where each chain's vault list came from: `factory-logs` once the discovery scan reached the
   * head, else `previous` (the last snapshot's list, kept while the scan catches up). Absent on
   * snapshots from when the list was Lagoon's API.
   */
  lists: z
    .array(
      z.object({
        chainId: z.number(),
        source: z.enum(['factory-logs', 'previous']),
        /** Vaults the factories created (and seeds), all of them. */
        discovered: z.number(),
        /** Of those, listed: the ones our registry knows (packages/registry, LAGOON_VAULTS). */
        listed: z.number(),
        /**
         * Discovered vaults our registry does not know, at or above the $100K floor: stored and
         * counted, not listed, until a registry entry names them.
         */
        unlisted: z.number().optional(),
        unlistedVaults: z.array(z.object({ address: z.string(), tvlUsd: z.number() })).optional(),
      }),
    )
    .optional(),
  /** What was left out because the chain is not indexed: per chain, count and TVL (Lagoon's API). */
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

/** Registry facts of one vault (packages/registry/src/lagoon.ts), curators resolved. */
export interface LagoonRegistryFacts {
  name: string;
  curators: { id: string; name: string; url: string | null }[];
  category: { key: string; label: string } | null;
  assetClass: string | null;
}

/**
 * A listed vault's row before its contract reads are laid over. Name, curators, strategy category
 * and asset class are the registry's; a vault the registry does not know carries its contract name
 * and none of the others. Lagoon's list item and detail, when Lagoon lists the vault, give the
 * API-only fields (description, extras, settlement time, bundle, its own APRs).
 */
export function lagoonBaseRow(input: {
  chainId: number;
  address: string;
  contract: {
    name: string | null;
    symbol: string | null;
    decimals: number;
    asset: { address: string; symbol: string | null; decimals: number };
  };
  registry: LagoonRegistryFacts | null;
  item: LagoonListItem | null;
  detail: LagoonDetail | null;
  nowSec?: number;
}): LagoonVault {
  const c = input.contract;
  const item: LagoonListItem = input.item ?? {
    address: input.address,
    name: c.name?.trim() || input.address,
    symbol: c.symbol ?? '',
    decimals: c.decimals,
    asset: {
      address: c.asset.address,
      symbol: c.asset.symbol ?? '',
      decimals: c.asset.decimals,
      priceUsd: null,
      category: null,
    },
    curators: [],
    chain: { id: input.chainId, name: '' },
    strategyCategory: null,
    state: null,
  };
  const row = toLagoonVault(item, input.detail, input.nowSec);
  const r = input.registry;
  return {
    ...row,
    name: r?.name ?? (c.name?.trim() || row.name),
    symbol: c.symbol ?? row.symbol,
    curators: r?.curators ?? [],
    strategyCategory: r?.category ?? null,
    asset: { ...row.asset, category: r?.assetClass ?? null },
  };
}

// --- on-chain ------------------------------------------------------------------------------

/**
 * ERC-7201 storage of Lagoon v0.5 and v0.6 vaults, from the verified sources of the logic
 * contracts (Sourcify: v0.5.0 0xe505…3dedf, v0.6.0 0x6c77…2249f on Ethereum; both versions share
 * these layouts). The values below have no getter in either version, so they are read with
 * eth_getStorageAt. Checked 2026-12-18 against getRolesStorage() on a v0.5 vault and against the
 * API's high-water mark on a v0.6 vault.
 */
const ERC7540 = 0x5c74d456014b1c0eb4368d944667a568313858a3029a650ff0cb7b56f8b57a00n;
const FEE_MANAGER = 0xa5292f7ccd85acc1b3080c01f5da9af7799f2c26826bd4d79081d6511780bd00n;
const ROLES = 0x7c302ed2c673c3d6b4551cf74a01ee649f887e14fd20d13dbca1b6099534d900n;
const VAULT = 0x0e6b3200a60a991c539f47dddaca04a18eb4bcf2b53906fb44751d827f001400n;
/** hopper.storage.Whitelistable: v0.5 `bool isActivated`, v0.6 `AccessMode accessMode` (1 = whitelist). */
const ACCESS = 0x083cc98ab296d1a1f01854b5f7a2f47df4425a56ba7b35f7faa3a336067e4800n;

const slotHex = (n: bigint) => `0x${n.toString(16).padStart(64, '0')}` as const;
/** Storage slots read per vault, by field. */
export const LAGOON_SLOTS = {
  /** ERC7540Storage.pendingSilo (9th member; the uint40 counters share one slot). */
  silo: slotHex(ERC7540 + 8n),
  /** FeeManagerStorage.lastFeeTime. */
  lastFeeTime: slotHex(FEE_MANAGER + 2n),
  /** FeeManagerStorage.highWaterMark, assets per whole share in asset units. */
  highWaterMark: slotHex(FEE_MANAGER + 3n),
  whitelistManager: slotHex(ROLES),
  feeReceiver: slotHex(ROLES + 1n),
  feeRegistry: slotHex(ROLES + 3n),
  valuationManager: slotHex(ROLES + 4n),
  state: slotHex(VAULT),
  access: slotHex(ACCESS + 1n),
} as const;
export type LagoonSlot = keyof typeof LAGOON_SLOTS;

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
/** A 32-byte storage word holding an address, lowercase; null for zero or unreadable. */
export function slotAddress(word: string | null | undefined): string | null {
  if (!word || !/^0x[0-9a-fA-F]{1,64}$/.test(word)) return null;
  const a = `0x${word.slice(2).padStart(64, '0').slice(-40)}`.toLowerCase();
  return a === ZERO_ADDRESS ? null : a;
}
export function slotUint(word: string | null | undefined): bigint | null {
  if (!word || !/^0x[0-9a-fA-F]*$/.test(word)) return null;
  return word === '0x' ? 0n : BigInt(word);
}
const STATES = ['Open', 'Closing', 'Closed'] as const;
export function slotState(word: string | null | undefined): LagoonOnchain['state'] {
  const v = slotUint(word);
  return v === null ? null : (STATES[Number(v & 0xffn)] ?? null);
}

/** Raw integer to a decimal number in units of 10^decimals. */
export function units(raw: bigint, decimals: number): number {
  const base = 10n ** BigInt(decimals);
  return Number(raw / base) + Number(raw % base) / Number(base);
}

/** One daily on-chain share price (vault_tvl_daily): day (YYYY-MM-DD, read at 00:00 UTC), asset units. */
export interface LagoonDailyPrice {
  day: string;
  sharePrice: number;
  /** Block of the reading. */
  block?: number;
}

/** A valuation: its time (lastFeeTime) and the share price it set. */
export interface LagoonValuation extends LagoonDailyPrice {
  at: number;
}

const dayStart = (day: string) => Date.parse(`${day}T00:00:00Z`) / 1000;

/**
 * The daily reading a window ending at the valuation `endAt` starts from: the newest one at or
 * before `endAt - days`. The valuation in effect then (lastFeeTime at its block) is at or before the
 * cutoff, so the window is never shorter than `days` and a markdown inside it is never skipped. A
 * vault younger than the window starts from its first reading.
 */
export function lagoonStartReading(
  history: readonly LagoonDailyPrice[],
  endAt: number,
  days: number,
): LagoonDailyPrice | null {
  const cutoff = endAt - days * 86_400;
  const rows = history
    .filter((p) => p.sharePrice > 0 && p.block !== undefined && dayStart(p.day) <= endAt)
    .toSorted((a, b) => (a.day < b.day ? -1 : 1));
  return rows.filter((p) => dayStart(p.day) <= cutoff).at(-1) ?? rows[0] ?? null;
}

/**
 * Return between two valuations and the return compounded over the days between them:
 * (price at the latest valuation / price at the start valuation) ^ (365 / days) - 1. The share
 * price only moves at a valuation, so the current price is the latest valuation's. No APY under
 * MIN_WINDOW_DAYS or when the curator turned annualisation off in Lagoon.
 */
export function lagoonValuationSpan(
  sharePrice: number | null,
  from: { sharePrice: number; at?: number } | null,
  endAt: number | null,
  annualise: boolean,
): { ret: number | null; days: number | null; apy: number | null } {
  if (sharePrice === null || !(sharePrice > 0) || !from || from.at === undefined || endAt === null)
    return { ret: null, days: null, apy: null };
  const days = (endAt - from.at) / 86_400;
  if (!(days > 0)) return { ret: null, days: null, apy: null };
  const ret = sharePrice / from.sharePrice - 1;
  const apy = annualise && days >= MIN_WINDOW_DAYS ? compoundPeriodReturn(ret, days) : null;
  return { ret, days, apy };
}

/**
 * The daily price a window of `days` starts from: the newest one at least `days` before `nowSec`.
 * With `orFirst`, a vault younger than the window starts from its first daily price instead.
 */
export function lagoonWindowStart(
  history: readonly LagoonDailyPrice[],
  nowSec: number,
  days: number,
  orFirst = false,
): LagoonDailyPrice | null {
  const cutoff = nowSec - days * 86_400;
  let best: LagoonDailyPrice | null = null;
  for (const p of history) {
    if (!(p.sharePrice > 0)) continue;
    const t = Date.parse(`${p.day}T00:00:00Z`) / 1000;
    if (t <= cutoff && (!best || p.day > best.day)) best = p;
  }
  if (best || !orFirst) return best;
  return (
    history.filter((p) => p.sharePrice > 0).toSorted((a, b) => (a.day < b.day ? -1 : 1))[0] ?? null
  );
}

const dayAge = (day: string, nowSec: number) =>
  (nowSec - Date.parse(`${day}T00:00:00Z`) / 1000) / 86_400;

/**
 * Return and window of the share price since `from`, and the return compounded to a year. No APY
 * below MIN_WINDOW_DAYS or when the curator turned annualisation off in Lagoon. No return at all
 * when no valuation was settled inside the window (`lastValuationAt` before its start): the share
 * price only moves at settlement, so an unchanged price would read as a 0% return that nobody
 * measured. Lagoon's own API leaves those windows empty too.
 */
export function lagoonSpan(
  sharePrice: number | null,
  from: LagoonDailyPrice | null,
  nowSec: number,
  annualise: boolean,
  lastValuationAt: number | null = null,
): { ret: number | null; days: number | null; apy: number | null } {
  if (sharePrice === null || !(sharePrice > 0) || !from)
    return { ret: null, days: null, apy: null };
  if (lastValuationAt !== null && lastValuationAt < Date.parse(`${from.day}T00:00:00Z`) / 1000)
    return { ret: null, days: null, apy: null };
  const ret = sharePrice / from.sharePrice - 1;
  const days = dayAge(from.day, nowSec);
  const apy = annualise && days >= MIN_WINDOW_DAYS ? compoundPeriodReturn(ret, days) : null;
  return { ret, days, apy };
}

/**
 * A vault row with its contract reads laid over the API's figures. The API-only fields (curators,
 * category, description, extras, Lagoon's own APRs, settlement time, bundle, inception) stay.
 */
export function withLagoonOnchain(v: LagoonVault, oc: LagoonOnchain | null): LagoonVault {
  if (!oc) return { ...v, onchain: null };
  const annualise = !v.disableAnnualization;
  // Between valuations: the latest one (lastFeeTime now) and the one nearest 30 or 7 days earlier.
  const w30 = lagoonValuationSpan(oc.sharePrice, oc.from30d, oc.lastValuationAt, annualise);
  const w7 = lagoonValuationSpan(oc.sharePrice, oc.from7d, oc.lastValuationAt, annualise);
  // Under seven days between the two valuations (or none read): Lagoon's own 30-day figure stays.
  const own30 = w30.apy !== null;
  return {
    ...v,
    // Name and symbol stay Lagoon's display names (several contracts carry an older or working
    // name, e.g. "Sandbox"); the contract's own are in `onchain`.
    asset: {
      ...v.asset,
      address: oc.asset.address,
      symbol: oc.asset.symbol ?? v.asset.symbol,
      decimals: oc.asset.decimals,
      priceUsd: oc.priceUsd,
    },
    tvlUsd: oc.priceUsd === null ? null : oc.totalAssets * oc.priceUsd,
    totalAssets: oc.totalAssets,
    sharePrice: oc.sharePrice,
    highWaterMark: oc.highWaterMark,
    return7d: w7.ret,
    return30d: own30 ? w30.ret : v.return30d,
    // Lagoon vaults start at one asset per share (the ERC-4626 virtual offset), so the change
    // since inception is the share price minus one.
    returnSinceInception: oc.sharePrice === null ? null : oc.sharePrice - 1,
    apy30d: own30 ? w30.apy : v.apy30d,
    window30dDays: own30 ? w30.days : v.window30dDays,
    fees: {
      management: oc.fees.management,
      performance: oc.fees.performance,
      protocol: oc.fees.protocol,
      entry: oc.fees.entry,
      exit: oc.fees.exit,
    },
    state: oc.state,
    paused: oc.paused,
    whitelist: oc.whitelist,
    asyncOnly: oc.asyncOnly,
    version: oc.version,
    onchain: {
      ...oc,
      window7dDays: w7.days,
      apy7d: w7.apy,
      window30dDays: own30 ? w30.days : null,
      apy30d: own30 ? w30.apy : null,
    },
  };
}
