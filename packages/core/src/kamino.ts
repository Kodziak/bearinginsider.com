import { z } from 'zod';
import {
  capTokens,
  KVAULT_PROGRAM,
  reserveFacts,
  reserveRates,
  type KlendReserve,
  type KvaultHoldings,
  type KvaultState,
  type MintPrice,
} from './kamino-chain';
import { KFARMS_PROGRAM, type FarmApy } from './kamino-farms';

/**
 * Kamino (Solana). Written by the indexer pipeline `kamino-vaults` into api_snapshots (sources
 * KAMINO_VAULTS_SOURCE and KAMINO_HISTORY_SOURCE), read by the web universe.
 *
 * Sources, per field (since 2026-12-18; see kamino-chain.ts for the layouts and arithmetic):
 * - On-chain (Solana, kvault and klend program accounts): which vaults exist, name, deposit token
 *   and decimals, shares mint and supply, admin, allocation admin, fees, creation time, deposit cap,
 *   AUM (held plus lent, each reserve's cTokens at its exchange rate), pending fees, tokens per
 *   share, interest earned to date, allocation per reserve with its target weight and cap, the
 *   reserve's market name, token, total supply, utilization, max LTV, and supply and borrow APY from
 *   its rate curve (TrueApr reserves). USD: the oracle price klend stored on a reserve of the same
 *   token, from the reserve that refreshed it last (mintPrices), dated by that reserve's price time.
 * - On-chain too (Kamino farms and SPL token accounts; see kamino-farms.ts): holders (owners of a
 *   non-zero shares balance plus owners staking in the vault's farm, from two getProgramAccounts
 *   scans per vault), and the vault farm's reward APY (`incentives.farm`: the farm's current reward
 *   rate, priced with a Kamino Lend reserve's stored oracle price, over the staked shares' value).
 *   A vault whose scan or farm could not be read this run keeps its previous chain count
 *   (`holdersRead.carried`), else takes Kamino's figure, tagged (`holdersRead.src`,
 *   `farmRewards.src`).
 * - Kamino API (api.kamino.finance, no key): Kamino's own APY windows (`apy`), the vault incentive
 *   APY (`incentives.incentives`: a delegated farm Kamino finds through its own list, not linked
 *   from the vault account), the reserve reward APYs (`incentives.reserves` and each allocation's
 *   `rewardsApy`: paid off-chain; the reserves' collateral farms and reward drips hold no rate for
 *   them), and the daily history of a vault on its first appearance (90 days).
 * - Daily tokens per share: our own chain read, first of each UTC day, appended to the series. The
 *   days stored before (and a new vault's first 90 days) are Kamino API points, kept so no APY that
 *   was shown disappears: public Solana RPCs serve no account state from the past, so there is no
 *   practical archive backfill. Each point says which it is (`src`).
 *
 * Units: APYs are ratios (0.0642 is 6.42%), fees ratios of 1, token amounts whole tokens.
 *
 * Solana is not an EVM chain: it gets the pseudo chain id SOLANA_CHAIN_ID (501, Solana's SLIP-44
 * coin type; none of the chains we index uses it) so the same `chains: number[]` fields work.
 * Addresses are base58 and case-sensitive: never lowercase them.
 */

export const KAMINO_VAULTS_SOURCE = 'kamino:vaults';
export const KAMINO_HISTORY_SOURCE = 'kamino:vault-history';
export const KAMINO_API = 'https://api.kamino.finance';
export const SOLANA_CHAIN_ID = 501;

export const kaminoMetricsUrl = (address: string) => `${KAMINO_API}/kvaults/${address}/metrics`;
export const kaminoHistoryUrl = (address: string, start: string, end: string) =>
  `${KAMINO_API}/kvaults/${address}/metrics/history?start=${start}&end=${end}`;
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

// --- snapshot ------------------------------------------------------------------------------

export const kaminoAllocationSchema = z.object({
  reserve: z.string(),
  /** Kamino Lend market name as its account states it ("Main Market"); null when blank or unread. */
  market: z.string().nullable(),
  /** The market account (on-chain snapshots only). */
  marketAddress: z.string().nullable().optional(),
  token: z.string().nullable(),
  /**
   * Share of the vault's assets (held plus lent) in this reserve, ratio. On chain snapshots it is
   * what the vault holds there now; on API snapshots it was Kamino's allocationRatio, which is the
   * target weight (`weight`).
   */
  ratio: z.number(),
  /** Whole deposit tokens the vault holds in the reserve (on-chain snapshots only). */
  tokens: z.number().optional(),
  /**
   * Target weight the allocation admin set, as a share of the reserves' weights (Kamino's
   * allocationRatio; the vault's unallocated weight is left out) (on-chain snapshots only).
   */
  weight: z.number().optional(),
  /** Most the vault may hold in the reserve, whole tokens; null = no cap (on-chain snapshots only). */
  capTokens: z.number().nullable().optional(),
  supplyApy: z.number().nullable(),
  /** Reserve-level reward APY, ratio (Kamino API). */
  rewardsApy: z.number().nullable(),
  borrowApy: z.number().nullable(),
  totalSupplyUsd: z.number().nullable(),
  utilization: z.number().nullable(),
  maxLtv: z.number().nullable(),
  /** Where supplyApy and borrowApy come from: the reserve's rate curve, or Kamino's API. */
  ratesFrom: z.enum(['chain', 'api']).optional(),
});
export type KaminoAllocation = z.infer<typeof kaminoAllocationSchema>;

export const kaminoChainSchema = z.object({
  /** Slot of the vault accounts read. */
  slot: z.number(),
  /** Block time of that slot. */
  readAt: z.string(),
  /** Whole deposit tokens. */
  tokenAvailable: z.number(),
  invested: z.number(),
  /** tokenAvailable + invested (fees not yet charged included), the vault's "tokens". */
  aum: z.number(),
  pendingFees: z.number(),
  /** Shares the program counts (it prices shares with these). */
  sharesIssued: z.number(),
  /** Supply of the shares mint; the program keeps a few shares unminted. Null when unread. */
  sharesSupply: z.number().nullable(),
  /** Interest earned since launch as of the vault's last fee charge, whole tokens. */
  cumulativeInterest: z.number(),
  /** Most the vault accepts in all, whole tokens; null = no cap. */
  depositCap: z.number().nullable(),
  /** Target weight and cap of the part kept unallocated in the vault. */
  unallocated: z.object({ weight: z.number(), capTokens: z.number().nullable() }),
  price: z.object({ usd: z.number(), reserve: z.string(), asOf: z.string() }).nullable(),
  /** Oldest last refresh of a reserve the vault lends into (interest after it is estimated). */
  reservesAsOf: z.string().nullable(),
  /** Kamino farm of the vault's shares, if any. */
  farm: z.string().nullable(),
});
export type KaminoChain = z.infer<typeof kaminoChainSchema>;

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
  /** Holders of the vault's shares (see holdersRead for how it was read). */
  holders: z.number().nullable(),
  /** Kamino's own APY windows (Kamino API), ratios (0.0642). */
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
  /**
   * Realised: tokens-per-share growth over the stored daily history, annualised and compounded.
   * `onchain`: both ends of the window are our chain reads. `d1`/`d7`: the same over the last 1
   * and 7 days, null without a point exactly that many days before the newest.
   */
  realised: z
    .object({
      apy: z.number(),
      days: z.number(),
      onchain: z.boolean().optional(),
      d1: z.number().nullable().optional(),
      d7: z.number().nullable().optional(),
    })
    .nullable(),
  /**
   * Spot incentive APYs, ratios: `farm` read on-chain (farmRewards says when it is Kamino's
   * figure), `incentives` and `reserves` from Kamino's API.
   */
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
  /** As-of of the allocation split: the chain read, or (API snapshots) the last daily point. */
  allocationsAt: z.string().nullable(),
  appUrl: z.string(),
  detailUrl: z.string(),
  /** The chain read behind the figures above (absent on snapshots from before 2026-12-18). */
  chain: kaminoChainSchema.optional(),
  /**
   * When the API's fields (Kamino's APY windows, the vault and reserve incentive APYs; before
   * 2026-12-18 evening also holders and the farm APY) were read. `carried`: this run's call failed
   * and the previous snapshot's values were kept; `at` null: never read.
   */
  api: z.object({ at: z.string().nullable(), carried: z.boolean() }).optional(),
  /**
   * How `holders` was read: 'chain' our scan of the shares' token accounts and the farm's stakers,
   * 'api' Kamino's figure. `carried`: this run's read failed and the earlier value (as of `at`) is
   * kept. Absent on snapshots from before 2026-12-18 evening (holders were Kamino's then).
   */
  holdersRead: z
    .object({ src: z.enum(['chain', 'api']), at: z.string().nullable(), carried: z.boolean() })
    .optional(),
  /**
   * The vault farm's reward APY as read on-chain, null when the vault has no farm. `src` 'api':
   * the chain figure could not be computed (`reason`) and incentives.farm is Kamino's. `api` is
   * Kamino's own figure this run, kept for comparison.
   */
  farmRewards: z
    .object({
      farm: z.string(),
      src: z.enum(['chain', 'api']),
      at: z.string(),
      reason: z.string().nullable(),
      apy: z.number().nullable(),
      /** Whole shares staked in the farm and their USD value. */
      staked: z.number().nullable(),
      stakedUsd: z.number().nullable(),
      rewards: z.array(
        z.object({
          mint: z.string(),
          /** Whole reward tokens a year at the farm's current rate (0: nothing left to issue). */
          perYear: z.number(),
          usd: z.number().nullable(),
          /** Kamino Lend reserve whose stored oracle price `usd` is, and its time. */
          priceReserve: z.string().nullable(),
          priceAsOf: z.string().nullable(),
          apy: z.number().nullable(),
        }),
      ),
      api: z.number().nullable(),
    })
    .nullable()
    .optional(),
  /** First stored day read on-chain and last stored day from Kamino's API, in the daily series. */
  series: z
    .object({ chainFrom: z.string().nullable(), apiUntil: z.string().nullable() })
    .optional(),
});
export type KaminoVault = z.infer<typeof kaminoVaultSchema>;

export const kaminoSnapshotSchema = z.object({
  fetchedAt: z.string(),
  floorUsd: z.number(),
  vaults: z.array(kaminoVaultSchema),
  /** Vaults that are not listed here, with the reason. */
  excluded: z.object({
    nonUsd: z.object({ vaults: z.number(), mints: z.record(z.string(), z.number()) }),
    belowFloor: z.object({ vaults: z.number(), tvlUsd: z.number() }),
    unpriced: z.number(),
    /** Holdings not computable (a reserve read failed): vault left out of this snapshot. */
    failed: z.number(),
  }),
  /** Vault accounts found (on-chain), or vaults in Kamino's list (API snapshots). */
  listed: z.number(),
  marketsOk: z.boolean(),
  historyOk: z.boolean(),
  /** How the snapshot was read (on-chain snapshots only). */
  source: z.string().optional(),
  slot: z.number().optional(),
  /** Every API call for holders and incentives worked. */
  apiOk: z.boolean().optional(),
});
export type KaminoSnapshot = z.infer<typeof kaminoSnapshotSchema>;

export const kaminoDailyPointSchema = z.object({
  /** UTC date, YYYY-MM-DD. */
  day: z.string(),
  tokensPerShare: z.number(),
  tvlUsd: z.number().nullable(),
  /** 'chain': our read; 'api' or absent: as Kamino's API reported it. */
  src: z.enum(['chain', 'api']).optional(),
  /** Time of the chain read (its slot's block time); API points are at 00:00 UTC of `day`. */
  at: z.string().optional(),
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

/** One point per UTC day (the first of the day), oldest first. Hourly and daily responses both work. */
export function kaminoDailyPoints(points: KaminoHistoryPoint[]): KaminoDailyPoint[] {
  const byDay = new Map<string, KaminoDailyPoint>();
  for (const p of points.toSorted((a, b) => a.timestamp.localeCompare(b.timestamp))) {
    const day = p.timestamp.slice(0, 10);
    const tps = kaminoNum(p.tokensPerShare);
    if (tps === null || tps <= 0 || byDay.has(day)) continue;
    byDay.set(day, { day, tokensPerShare: tps, tvlUsd: kaminoNum(p.tvl), src: 'api' });
  }
  return [...byDay.values()];
}

const trim = (days: KaminoDailyPoint[]) =>
  days.toSorted((a, b) => a.day.localeCompare(b.day)).slice(-(KAMINO_HISTORY_DAYS + 30));

/** Merge fresh daily points over stored ones (fresh wins) and keep the last KAMINO_HISTORY_DAYS + 30. */
export function kaminoMergeDaily(
  prev: KaminoDailyPoint[],
  fresh: KaminoDailyPoint[],
): KaminoDailyPoint[] {
  const m = new Map(prev.map((p) => [p.day, p]));
  for (const p of fresh) m.set(p.day, p);
  return trim([...m.values()]);
}

/**
 * Add the chain read as the point of its UTC day, unless that day is stored already: the first read
 * of a day stands, and a stored API day is never overwritten.
 */
export function kaminoAppendDaily(
  prev: KaminoDailyPoint[],
  point: Omit<KaminoDailyPoint, 'src'>,
): KaminoDailyPoint[] {
  if (!(point.tokensPerShare > 0) || prev.some((p) => p.day === point.day)) return prev;
  return trim([...prev, { ...point, src: 'chain' }]);
}

/** First day to request: the day before the newest stored one, or a full window when none. */
export function kaminoHistoryStart(prev: KaminoDailyPoint[] | undefined, now: number): string {
  const last = prev?.at(-1)?.day;
  const from = last ? Date.parse(last) - 3 * DAY_MS : now - KAMINO_HISTORY_DAYS * DAY_MS;
  return new Date(from).toISOString().slice(0, 10);
}

/** When a daily point was taken: the chain read's time, else 00:00 UTC of its day. */
const pointTime = (d: KaminoDailyPoint) => (d.at ? Date.parse(d.at) : Date.parse(d.day));

/** Growth between two points over the time actually between them, annualised and compounded. */
function grown(first: KaminoDailyPoint, last: KaminoDailyPoint): number | null {
  const days = (pointTime(last) - pointTime(first)) / DAY_MS;
  if (!(days > 0) || !(first.tokensPerShare > 0)) return null;
  const apy = (last.tokensPerShare / first.tokensPerShare) ** (365 / days) - 1;
  return Number.isFinite(apy) ? apy : null;
}

/** Growth from the point of the day exactly `n` days before the newest; null without one. */
function exactWindow(days: KaminoDailyPoint[], n: number): number | null {
  const last = days.at(-1);
  if (!last) return null;
  const want = new Date(Date.parse(last.day) - n * DAY_MS).toISOString().slice(0, 10);
  const first = days.find((d) => d.day === want);
  return first ? grown(first, last) : null;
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
  // Span over the reads' own times (a chain read is taken in the first hour of its day, or later
  // after downtime); at least 7 days of calendar span as before.
  if ((Date.parse(last.day) - Date.parse(first.day)) / DAY_MS < 7) return null;
  const span = (pointTime(last) - pointTime(first)) / DAY_MS;
  const apy = grown(first, last);
  if (apy === null) return null;
  return {
    apy,
    days: span,
    onchain: first.src === 'chain' && last.src === 'chain',
    d1: exactWindow(days, 1),
    d7: exactWindow(days, 7),
  };
}

/** First chain day and last API day of a stored series. */
export function kaminoSeriesSources(days: KaminoDailyPoint[]) {
  return {
    chainFrom: days.find((d) => d.src === 'chain')?.day ?? null,
    apiUntil: days.findLast((d) => d.src !== 'chain')?.day ?? null,
  };
}

const bps = (v: number) => v / 10_000;

/** The chain reads of one vault, as the pipeline gathered them. */
export interface KaminoChainRead {
  state: KvaultState;
  holdings: KvaultHoldings;
  reserves: ReadonlyMap<string, KlendReserve>;
  /** Market address to its name (null when blank or unread). */
  marketNames: ReadonlyMap<string, string | null>;
  price: MintPrice | null;
  sharesSupply: bigint | null;
  slot: number;
  /** Unix seconds of the slot. */
  readAt: number;
  /** Holders from this run's scan (kamino-farms countHolders); null when it failed or did not run. */
  holders?: number | null;
  /** The vault's farm as read this run; absent when the vault names no farm. */
  farm?: KaminoFarmRead;
}

/**
 * A vault farm read: 'missing' when the account the vault names does not exist or is not a farm
 * (it issues nothing then), 'failed' when the read itself failed.
 */
export interface KaminoFarmRead {
  address: string;
  read: 'ok' | 'missing' | 'failed';
  /** farmApy of the account, when read. */
  apy: FarmApy | null;
  /** Unix seconds of the read. */
  at: number;
}

/** What this run got from Kamino's API for the vault. */
export interface KaminoApiRead {
  metrics: KaminoMetrics | null;
  /** Fetch time of `metrics`. */
  at: string;
  /** Reserve rows (reward APY per reserve) of the vault's newest daily point. */
  reserveRows?: KaminoHistoryPoint['reserves'];
}

const iso = (unix: number) => new Date(unix * 1000).toISOString();

/** Allocations from the chain, largest first; rows under 0.01% are dropped. */
export function kaminoChainAllocations(
  c: KaminoChainRead,
  reserveRows: KaminoHistoryPoint['reserves'] | undefined,
): KaminoAllocation[] {
  const { state, holdings, reserves, marketNames, price } = c;
  const weights = state.allocations.reduce((a, x) => a + Number(x.weight), 0);
  const rows = new Map((reserveRows ?? []).map((r) => [r.pubkey, r]));
  return state.allocations
    .map((a, i): KaminoAllocation => {
      const r = reserves.get(a.reserve);
      const tokens = holdings.perReserve[i]?.tokens ?? 0;
      const facts = r ? reserveFacts(r) : null;
      const rates = r ? reserveRates(r) : null;
      const api = rows.get(a.reserve);
      return {
        reserve: a.reserve,
        market: r ? (marketNames.get(r.lendingMarket) ?? null) : null,
        marketAddress: r?.lendingMarket ?? null,
        token: r?.symbol || kaminoUsdSymbol(state.tokenMint),
        ratio: holdings.aum > 0 ? tokens / holdings.aum : 0,
        tokens,
        weight: weights > 0 ? Number(a.weight) / weights : 0,
        capTokens: capTokens(a.tokenCap, state.tokenDecimals),
        supplyApy: rates ? rates.supplyApy : kaminoNum(api?.supplyApy),
        rewardsApy: kaminoNum(api?.rewardsApy),
        borrowApy: rates?.borrowApy ?? null,
        totalSupplyUsd: facts && price ? facts.totalSupply * price.usd : null,
        utilization: facts?.utilization ?? null,
        maxLtv: r ? r.loanToValuePct / 100 : null,
        ratesFrom: rates ? 'chain' : 'api',
      };
    })
    .filter((a) => a.ratio >= 0.0001)
    .toSorted((a, b) => b.ratio - a.ratio);
}

const apyWindows = (m: KaminoMetrics): KaminoVault['apy'] => ({
  now: kaminoNum(m.apy),
  d1: kaminoNum(m.apy24h),
  d7: kaminoNum(m.apy7d),
  d14: kaminoNum(m.apy14d),
  d30: kaminoNum(m.apy30d),
  d90: kaminoNum(m.apy90d),
  d180: kaminoNum(m.apy180d),
  d365: kaminoNum(m.apy365d),
});
const NO_APY: KaminoVault['apy'] = {
  now: null,
  d1: null,
  d7: null,
  d14: null,
  d30: null,
  d90: null,
  d180: null,
  d365: null,
};

/**
 * One vault row: figures from the chain read, holders / rewards / Kamino's APY windows from the
 * API. When this run's API call failed, those come from `prev` (the vault's row in the previous
 * snapshot) and `api.carried` says so; with no previous row they are unknown (`api.at` null).
 */
export function toKaminoVault(
  c: KaminoChainRead,
  api: KaminoApiRead,
  days: KaminoDailyPoint[],
  prev?: { vault: KaminoVault; fetchedAt: string },
): KaminoVault {
  const { state: s, holdings: h, price } = c;
  const usd = (tokens: number) => (price ? tokens * price.usd : null);
  const m = api.metrics;
  const apiPart = m
    ? {
        holders: m.numberOfHolders ?? null,
        apy: apyWindows(m),
        incentives: {
          incentives: Math.max(0, kaminoNum(m.apyIncentives) ?? 0),
          farm: Math.max(0, kaminoNum(m.apyFarmRewards) ?? 0),
          reserves: Math.max(0, kaminoNum(m.apyReservesIncentives) ?? 0),
        },
        api: { at: api.at, carried: false },
      }
    : {
        holders: prev?.vault.holders ?? null,
        apy: prev?.vault.apy ?? NO_APY,
        incentives: prev?.vault.incentives ?? { incentives: 0, farm: 0, reserves: 0 },
        // A row from an API-era snapshot was read at that snapshot's fetch time.
        api: { at: prev ? (prev.vault.api?.at ?? prev.fetchedAt) : null, carried: true },
      };
  const allocationsAt = iso(c.readAt);
  const holders = kaminoHolders(c, m, api.at, prev);
  const farm = kaminoFarm(s.farm, c.farm, m, apiPart.incentives.farm, prev?.vault);
  return {
    address: s.address,
    name: s.name || `Kamino vault ${s.address.slice(0, 4)}`,
    asset: {
      mint: s.tokenMint,
      symbol: kaminoUsdSymbol(s.tokenMint) ?? s.tokenMint.slice(0, 4),
      decimals: s.tokenDecimals,
    },
    sharesMint: s.sharesMint,
    admin: s.admin,
    allocationAdmin: s.allocationAdmin,
    tvlUsd: usd(h.aum),
    investedUsd: usd(h.invested),
    availableUsd: usd(h.available),
    holders: holders.count,
    apy: apiPart.apy,
    realised: kaminoRealisedApy(days),
    incentives: { ...apiPart.incentives, farm: farm.apy },
    tokensPerShare: h.tokensPerShare,
    performanceFee: bps(s.performanceFeeBps),
    managementFee: bps(s.managementFeeBps),
    cumulativeInterestUsd: usd(
      Number(s.cumulativeEarnedInterestSf) / 2 ** 60 / 10 ** s.tokenDecimals,
    ),
    allocations: kaminoChainAllocations(c, api.reserveRows),
    spark: days.slice(-30).map((d) => d.tokensPerShare),
    createdAt: s.creationTs ? iso(s.creationTs) : null,
    allocationsAt,
    appUrl: kaminoAppUrl(s.address),
    detailUrl: kaminoMetricsUrl(s.address),
    chain: {
      slot: c.slot,
      readAt: allocationsAt,
      tokenAvailable: h.available,
      invested: h.invested,
      aum: h.aum,
      pendingFees: h.pendingFees,
      sharesIssued: Number(s.sharesIssued) / 10 ** s.sharesDecimals,
      sharesSupply:
        c.sharesSupply === null ? null : Number(c.sharesSupply) / 10 ** s.sharesDecimals,
      cumulativeInterest: Number(s.cumulativeEarnedInterestSf) / 2 ** 60 / 10 ** s.tokenDecimals,
      depositCap: s.depositCap === 0n ? null : Number(s.depositCap) / 10 ** s.tokenDecimals,
      unallocated: {
        weight: Number(s.unallocatedWeight),
        capTokens: capTokens(s.unallocatedTokensCap, s.tokenDecimals),
      },
      price: price ? { usd: price.usd, reserve: price.reserve, asOf: iso(price.asOf) } : null,
      reservesAsOf: h.oldestReserveTs === null ? null : iso(h.oldestReserveTs),
      farm: s.farm,
    },
    api: apiPart.api,
    holdersRead: holders.read,
    farmRewards: farm.facts,
    series: kaminoSeriesSources(days),
  };
}

/** A chain holder count older than this is not carried; Kamino's figure is used instead. */
const HOLDERS_CARRY_MS = 24 * 3_600_000;

/**
 * Holders: this run's chain count; else the previous chain count (up to a day old), carried with
 * its time; else Kamino's figure (this run's, or carried with the API fields).
 */
function kaminoHolders(
  c: KaminoChainRead,
  m: KaminoMetrics | null,
  apiAt: string,
  prev?: { vault: KaminoVault; fetchedAt: string },
): { count: number | null; read: NonNullable<KaminoVault['holdersRead']> } {
  if (c.holders !== undefined && c.holders !== null)
    return { count: c.holders, read: { src: 'chain', at: iso(c.readAt), carried: false } };
  const p = prev?.vault;
  const readAt = p?.holdersRead?.at ? Date.parse(p.holdersRead.at) : Number.NaN;
  if (
    p?.holdersRead?.src === 'chain' &&
    p.holders !== null &&
    c.readAt * 1000 - readAt <= HOLDERS_CARRY_MS
  )
    return { count: p.holders, read: { ...p.holdersRead, carried: true } };
  if (m && m.numberOfHolders !== null && m.numberOfHolders !== undefined)
    return { count: m.numberOfHolders, read: { src: 'api', at: apiAt, carried: false } };
  return {
    count: p?.holders ?? null,
    read: { src: 'api', at: p ? (p.api?.at ?? prev!.fetchedAt) : null, carried: true },
  };
}

/**
 * Farm reward APY: computed from the farm account when it could be (a missing farm account issues
 * nothing: 0); else Kamino's figure (`apiFarm`: this run's, or carried with the API fields),
 * tagged with the reason.
 */
function kaminoFarm(
  farmKey: string | null,
  read: KaminoFarmRead | undefined,
  m: KaminoMetrics | null,
  apiFarm: number,
  prev?: KaminoVault,
): { apy: number; facts: KaminoVault['farmRewards'] } {
  if (!farmKey) return { apy: 0, facts: null };
  const api = m ? Math.max(0, kaminoNum(m.apyFarmRewards) ?? 0) : null;
  const base = { farm: farmKey, api, at: iso(read?.at ?? 0) };
  const empty = { staked: null, stakedUsd: null, rewards: [] };
  if (read?.read === 'missing')
    return {
      apy: 0,
      facts: { ...base, src: 'chain', reason: 'no farm account', apy: 0, ...empty },
    };
  const a = read?.apy;
  if (read?.read === 'ok' && a?.ok && a.apy !== null)
    return {
      apy: a.apy,
      facts: {
        ...base,
        src: 'chain',
        reason: null,
        apy: a.apy,
        staked: a.staked,
        stakedUsd: a.stakedUsd,
        rewards: a.rewards.map((r) => ({
          mint: r.mint,
          perYear: r.perYear,
          usd: r.usd,
          priceReserve: r.priceReserve,
          priceAsOf: r.priceAsOf === null ? null : iso(r.priceAsOf),
          apy: r.apy,
        })),
      },
    };
  const reason = !read
    ? 'farm not read'
    : read.read === 'failed'
      ? 'farm read failed'
      : a && !a.ok
        ? `farm ${a.unsupported}, not computed`
        : 'a reward token has no on-chain price';
  // Kamino's figure this run; when the API did not answer either, the previous row's figure.
  if (api !== null)
    return { apy: api, facts: { ...base, src: 'api', reason, apy: null, ...empty } };
  const p = prev?.farmRewards;
  if (p) return { apy: apiFarm, facts: { ...p, reason: `${reason}; earlier figure kept` } };
  return {
    apy: apiFarm,
    facts: { ...base, src: 'api', reason: `${reason}; earlier figure kept`, apy: null, ...empty },
  };
}

/** The snapshot's `source` line. */
export const kaminoSourceLine = (rpc: string) =>
  `On-chain: Kamino kvault program ${KVAULT_PROGRAM} (VaultState accounts), the Kamino Lend reserves and markets they lend into, the vault farms of the Kamino farms program ${KFARMS_PROGRAM} (reward APY) and the shares' token accounts and farm stakers (holders), via ${rpc}. Kamino API (${KAMINO_API}): Kamino's own APY windows, the vault incentive APY and the reserve reward APYs.`;
