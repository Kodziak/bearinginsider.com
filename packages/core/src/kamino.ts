import { z } from 'zod';

/**
 * Kamino (Solana). Written by the indexer pipeline `kamino-vaults` into api_snapshots (sources
 * KAMINO_VAULTS_SOURCE and KAMINO_HISTORY_SOURCE), read by the web universe.
 *
 * Source: Kamino's public API (api.kamino.finance, no key). The vault list carries each Earn vault's
 * on-chain state (deposit token, fees, admin, the reserves it may lend into); /kvaults/{address}/metrics
 * carries APY windows, TVL parts, holders and the share price; /kvaults/{address}/metrics/history
 * carries daily points (TVL, tokens per share, allocation per reserve); the reserve metrics of each
 * Kamino Lend market name the reserves a vault lends into.
 *
 * Units in the API: every number is a decimal string. APYs are ratios (0.0642 is 6.42%), fees are
 * basis points, token amounts in the vault list are integers in base units, metrics amounts are
 * already decimal-adjusted.
 *
 * Solana is not an EVM chain: it gets the pseudo chain id SOLANA_CHAIN_ID (501, Solana's SLIP-44
 * coin type; none of the chains we index uses it) so the same `chains: number[]` fields work.
 * Addresses are base58 and case-sensitive: never lowercase them.
 */

export const KAMINO_VAULTS_SOURCE = 'kamino:vaults';
export const KAMINO_HISTORY_SOURCE = 'kamino:vault-history';
export const KAMINO_API = 'https://api.kamino.finance';
export const SOLANA_CHAIN_ID = 501;

export const kaminoListUrl = `${KAMINO_API}/kvaults/vaults`;
export const kaminoMetricsUrl = (address: string) => `${KAMINO_API}/kvaults/${address}/metrics`;
export const kaminoHistoryUrl = (address: string, start: string, end: string) =>
  `${KAMINO_API}/kvaults/${address}/metrics/history?start=${start}&end=${end}`;
export const kaminoMarketsUrl = `${KAMINO_API}/v2/kamino-market`;
export const kaminoReservesUrl = (market: string) =>
  `${KAMINO_API}/kamino-market/${market}/reserves/metrics?env=mainnet-beta`;
/** kamino.com/earn/<address> is where app.kamino.finance/earn/<address> redirects to (checked 2026-12-06). */
export const kaminoAppUrl = (address: string) => `https://kamino.com/earn/${address}`;
export const kaminoVaultSlug = (address: string) => `kamino-${address.toLowerCase()}`;

/**
 * Deposit tokens we treat as USD stablecoins, by mint. A vault whose deposit token is not here is
 * counted in the snapshot (`excluded`) and not listed. Mints are the Solana mainnet mints.
 */
export const KAMINO_USD_MINTS: Record<string, string> = {
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'USDC',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT',
  USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA: 'USDS',
  '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo': 'PYUSD',
  '2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH': 'USDG',
  USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB: 'USD1',
  AUSD1jCcCyPLybk1YnvPWsHQSrZ46dxwoMniN4N2UEB9: 'AUSD',
  CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH: 'CASH',
};
export const kaminoUsdSymbol = (mint: string) => KAMINO_USD_MINTS[mint] ?? null;

// --- raw API -------------------------------------------------------------------------------

/** Kamino sends numbers as decimal strings; accept both. */
const dec = z.union([z.string(), z.number()]).nullish();

export const kaminoListItemSchema = z.looseObject({
  address: z.string(),
  state: z.looseObject({
    name: z.string().nullish(),
    tokenMint: z.string(),
    tokenMintDecimals: z.number(),
    sharesMint: z.string().nullish(),
    performanceFeeBps: z.number().nullish(),
    managementFeeBps: z.number().nullish(),
    vaultAdminAuthority: z.string().nullish(),
    allocationAdmin: z.string().nullish(),
    creationTimestamp: z.number().nullish(),
    vaultAllocationStrategy: z.array(z.looseObject({ reserve: z.string() })).nullish(),
  }),
});
export type KaminoListItem = z.infer<typeof kaminoListItemSchema>;

export const kaminoMetricsSchema = z.looseObject({
  apy: dec,
  apy24h: dec,
  apy7d: dec,
  apy14d: dec,
  apy30d: dec,
  apy90d: dec,
  apy180d: dec,
  apy365d: dec,
  apyActual: dec,
  apyTheoretical: dec,
  apyIncentives: dec,
  apyFarmRewards: dec,
  apyReservesIncentives: dec,
  tokenPrice: dec,
  sharePrice: dec,
  tokensPerShare: dec,
  tokensInvested: dec,
  tokensInvestedUsd: dec,
  tokensAvailable: dec,
  tokensAvailableUsd: dec,
  numberOfHolders: z.number().nullish(),
  cumulativeInterestEarnedUsd: dec,
});
export type KaminoMetrics = z.infer<typeof kaminoMetricsSchema>;

export const kaminoHistoryPointSchema = z.looseObject({
  timestamp: z.string(),
  tvl: dec,
  tokensPerShare: dec,
  sharePrice: dec,
  reserves: z
    .array(
      z.looseObject({
        pubkey: z.string(),
        supplyApy: dec,
        rewardsApy: dec,
        allocationRatio: dec,
      }),
    )
    .nullish(),
});
export type KaminoHistoryPoint = z.infer<typeof kaminoHistoryPointSchema>;

export const kaminoMarketSchema = z.looseObject({
  name: z.string(),
  lendingMarket: z.string(),
});
export type KaminoMarket = z.infer<typeof kaminoMarketSchema>;

export const kaminoReserveSchema = z.looseObject({
  reserve: z.string(),
  liquidityToken: z.string().nullish(),
  liquidityTokenMint: z.string().nullish(),
  maxLtv: dec,
  borrowApy: dec,
  supplyApy: dec,
  totalSupplyUsd: dec,
  totalBorrowUsd: dec,
});
export type KaminoReserve = z.infer<typeof kaminoReserveSchema>;

// --- snapshot ------------------------------------------------------------------------------

export const kaminoAllocationSchema = z.object({
  reserve: z.string(),
  /** Kamino Lend market name ("Main Market"); null when the reserve is not in the markets we read. */
  market: z.string().nullable(),
  token: z.string().nullable(),
  /** Share of the vault's assets in this reserve, ratio. */
  ratio: z.number(),
  supplyApy: z.number().nullable(),
  /** Reserve-level reward APY, ratio. */
  rewardsApy: z.number().nullable(),
  borrowApy: z.number().nullable(),
  totalSupplyUsd: z.number().nullable(),
  utilization: z.number().nullable(),
  maxLtv: z.number().nullable(),
});
export type KaminoAllocation = z.infer<typeof kaminoAllocationSchema>;

export const kaminoVaultSchema = z.object({
  address: z.string(),
  name: z.string(),
  asset: z.object({ mint: z.string(), symbol: z.string(), decimals: z.number() }),
  sharesMint: z.string().nullable(),
  admin: z.string().nullable(),
  allocationAdmin: z.string().nullable(),
  tvlUsd: z.number().nullable(),
  investedUsd: z.number().nullable(),
  /** Held by the vault and not lent: withdrawable at once. */
  availableUsd: z.number().nullable(),
  holders: z.number().nullable(),
  /** Ratios (0.0642). */
  apy: z.object({
    now: z.number().nullable(),
    d1: z.number().nullable(),
    d7: z.number().nullable(),
    d14: z.number().nullable(),
    d30: z.number().nullable(),
    d90: z.number().nullable(),
    d180: z.number().nullable(),
    d365: z.number().nullable(),
  }),
  /** Realised: tokens-per-share growth over the stored daily history, annualised and compounded. */
  realised: z.object({ apy: z.number(), days: z.number() }).nullable(),
  /** Spot incentive APYs, ratios. */
  incentives: z.object({
    incentives: z.number(),
    farm: z.number(),
    reserves: z.number(),
  }),
  /** Tokens (deposit asset) per vault share. */
  tokensPerShare: z.number().nullable(),
  performanceFee: z.number().nullable(),
  managementFee: z.number().nullable(),
  cumulativeInterestUsd: z.number().nullable(),
  allocations: z.array(kaminoAllocationSchema),
  /** Daily tokens per share, last 30 days, oldest first. */
  spark: z.array(z.number()),
  createdAt: z.string().nullable(),
  allocationsAt: z.string().nullable(),
  appUrl: z.string(),
  detailUrl: z.string(),
});
export type KaminoVault = z.infer<typeof kaminoVaultSchema>;

export const kaminoSnapshotSchema = z.object({
  fetchedAt: z.string(),
  floorUsd: z.number(),
  vaults: z.array(kaminoVaultSchema),
  /** Vaults Kamino lists that are not listed here, with the reason. */
  excluded: z.object({
    nonUsd: z.object({ vaults: z.number(), mints: z.record(z.string(), z.number()) }),
    belowFloor: z.object({ vaults: z.number(), tvlUsd: z.number() }),
    unpriced: z.number(),
    /** Metrics call failed: vault left out of this snapshot. */
    failed: z.number(),
  }),
  listed: z.number(),
  marketsOk: z.boolean(),
  historyOk: z.boolean(),
});
export type KaminoSnapshot = z.infer<typeof kaminoSnapshotSchema>;

export const kaminoDailyPointSchema = z.object({
  /** UTC date, YYYY-MM-DD. */
  day: z.string(),
  tokensPerShare: z.number(),
  tvlUsd: z.number().nullable(),
});
export type KaminoDailyPoint = z.infer<typeof kaminoDailyPointSchema>;

/** Daily points per listed vault. Only the newest row is read (older ones are redundant). */
export const kaminoHistorySnapshotSchema = z.object({
  fetchedAt: z.string(),
  vaults: z.record(z.string(), z.array(kaminoDailyPointSchema)),
});
export type KaminoHistorySnapshot = z.infer<typeof kaminoHistorySnapshotSchema>;

// --- pure helpers --------------------------------------------------------------------------

const DAY_MS = 86_400_000;
export const KAMINO_HISTORY_DAYS = 90;

export const kaminoNum = (v: string | number | null | undefined) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Vault TVL in USD: lent plus held. */
export function kaminoTvlUsd(m: Pick<KaminoMetrics, 'tokensInvestedUsd' | 'tokensAvailableUsd'>) {
  const a = kaminoNum(m.tokensInvestedUsd);
  const b = kaminoNum(m.tokensAvailableUsd);
  return a === null && b === null ? null : (a ?? 0) + (b ?? 0);
}

/** One point per UTC day (the first of the day), oldest first. Hourly and daily responses both work. */
export function kaminoDailyPoints(points: KaminoHistoryPoint[]): KaminoDailyPoint[] {
  const byDay = new Map<string, KaminoDailyPoint>();
  for (const p of points.toSorted((a, b) => a.timestamp.localeCompare(b.timestamp))) {
    const day = p.timestamp.slice(0, 10);
    const tps = kaminoNum(p.tokensPerShare);
    if (tps === null || tps <= 0 || byDay.has(day)) continue;
    byDay.set(day, { day, tokensPerShare: tps, tvlUsd: kaminoNum(p.tvl) });
  }
  return [...byDay.values()];
}

/** Merge fresh daily points over stored ones (fresh wins) and keep the last KAMINO_HISTORY_DAYS + 30. */
export function kaminoMergeDaily(
  prev: KaminoDailyPoint[],
  fresh: KaminoDailyPoint[],
): KaminoDailyPoint[] {
  const m = new Map(prev.map((p) => [p.day, p]));
  for (const p of fresh) m.set(p.day, p);
  return [...m.values()]
    .toSorted((a, b) => a.day.localeCompare(b.day))
    .slice(-(KAMINO_HISTORY_DAYS + 30));
}

/** First day to request: the day before the newest stored one, or a full window when none. */
export function kaminoHistoryStart(prev: KaminoDailyPoint[] | undefined, now: number): string {
  const last = prev?.at(-1)?.day;
  const from = last ? Date.parse(last) - 3 * DAY_MS : now - KAMINO_HISTORY_DAYS * DAY_MS;
  return new Date(from).toISOString().slice(0, 10);
}

/**
 * Realised APY: tokens-per-share growth between the newest point and the point closest to 30 days
 * before it, annualised and compounded. Needs a span of at least 7 days. Tokens per share is what a
 * holder redeems for one share, so fees (taken as shares or from interest) are already out of it.
 */
export function kaminoRealisedApy(days: KaminoDailyPoint[], windowDays = 30) {
  const last = days.at(-1);
  if (!last) return null;
  const target = Date.parse(last.day) - windowDays * DAY_MS;
  const first = days.find((d) => Date.parse(d.day) >= target) ?? null;
  if (!first) return null;
  const span = (Date.parse(last.day) - Date.parse(first.day)) / DAY_MS;
  if (span < 7 || first.tokensPerShare <= 0) return null;
  const apy = (last.tokensPerShare / first.tokensPerShare) ** (365 / span) - 1;
  return Number.isFinite(apy) ? { apy, days: span } : null;
}

export interface KaminoReserveInfo {
  market: string;
  reserve: KaminoReserve;
}

export interface KaminoExtras {
  reserves?: Map<string, KaminoReserveInfo>;
  /** Stored daily points of this vault, oldest first. */
  days?: KaminoDailyPoint[];
  /** Reserve rows of the newest history point. */
  reserveRows?: KaminoHistoryPoint['reserves'];
  latestPointAt?: string | null;
}

/** Allocations at the newest history point, largest first; rows under 0.01% are dropped. */
export function kaminoAllocations(
  rows: KaminoHistoryPoint['reserves'],
  reserves: Map<string, KaminoReserveInfo> | undefined,
): KaminoAllocation[] {
  return (rows ?? [])
    .map((r) => {
      const info = reserves?.get(r.pubkey);
      const supply = kaminoNum(info?.reserve.totalSupplyUsd);
      const borrow = kaminoNum(info?.reserve.totalBorrowUsd);
      return {
        reserve: r.pubkey,
        market: info?.market ?? null,
        token: info?.reserve.liquidityToken ?? null,
        ratio: kaminoNum(r.allocationRatio) ?? 0,
        supplyApy: kaminoNum(r.supplyApy),
        rewardsApy: kaminoNum(r.rewardsApy),
        borrowApy: kaminoNum(info?.reserve.borrowApy),
        totalSupplyUsd: supply,
        utilization: supply && borrow !== null ? borrow / supply : null,
        maxLtv: kaminoNum(info?.reserve.maxLtv),
      };
    })
    .filter((a) => a.ratio >= 0.0001)
    .toSorted((a, b) => b.ratio - a.ratio);
}

const bps = (v: number | null | undefined) => (v === null || v === undefined ? null : v / 10_000);

/** One list entry plus its metrics (and history, reserves) to a snapshot row. */
export function toKaminoVault(
  item: KaminoListItem,
  m: KaminoMetrics,
  x: KaminoExtras = {},
): KaminoVault {
  const s = item.state;
  const days = x.days ?? [];
  return {
    address: item.address,
    name: s.name?.trim() || `Kamino vault ${item.address.slice(0, 4)}`,
    asset: {
      mint: s.tokenMint,
      symbol: kaminoUsdSymbol(s.tokenMint) ?? s.tokenMint.slice(0, 4),
      decimals: s.tokenMintDecimals,
    },
    sharesMint: s.sharesMint ?? null,
    admin: s.vaultAdminAuthority ?? null,
    allocationAdmin: s.allocationAdmin ?? null,
    tvlUsd: kaminoTvlUsd(m),
    investedUsd: kaminoNum(m.tokensInvestedUsd),
    availableUsd: kaminoNum(m.tokensAvailableUsd),
    holders: m.numberOfHolders ?? null,
    apy: {
      now: kaminoNum(m.apy),
      d1: kaminoNum(m.apy24h),
      d7: kaminoNum(m.apy7d),
      d14: kaminoNum(m.apy14d),
      d30: kaminoNum(m.apy30d),
      d90: kaminoNum(m.apy90d),
      d180: kaminoNum(m.apy180d),
      d365: kaminoNum(m.apy365d),
    },
    realised: kaminoRealisedApy(days),
    incentives: {
      incentives: Math.max(0, kaminoNum(m.apyIncentives) ?? 0),
      farm: Math.max(0, kaminoNum(m.apyFarmRewards) ?? 0),
      reserves: Math.max(0, kaminoNum(m.apyReservesIncentives) ?? 0),
    },
    tokensPerShare: kaminoNum(m.tokensPerShare),
    performanceFee: bps(s.performanceFeeBps),
    managementFee: bps(s.managementFeeBps),
    cumulativeInterestUsd: kaminoNum(m.cumulativeInterestEarnedUsd),
    allocations: kaminoAllocations(x.reserveRows, x.reserves),
    spark: days.slice(-30).map((d) => d.tokensPerShare),
    createdAt: s.creationTimestamp ? new Date(s.creationTimestamp * 1000).toISOString() : null,
    allocationsAt: x.latestPointAt ?? null,
    appUrl: kaminoAppUrl(item.address),
    detailUrl: kaminoMetricsUrl(item.address),
  };
}
