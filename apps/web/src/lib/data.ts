import 'server-only';
import { CHAINS } from '@bearing/chains';
import {
  ACCOUNTABLE_VAULTS_SOURCE,
  accountableVaultsSnapshotSchema,
  type AccountableOnchain,
  afterLastRebase,
  apy as trailingApy,
  type Apy,
  aaveSnapshotSchema,
  dropNavOutliers,
  navBelowHigh,
  returnSinceFirst,
  type BelowHigh,
  type NavSample,
  AAVE_MARKETS_SOURCE,
  atomaSnapshotSchema,
  atomaVenueLabel,
  ATOMA_VAULTS_SOURCE,
  kaminoHistorySnapshotSchema,
  kaminoSnapshotSchema,
  kaminoVaultSlug,
  KAMINO_HISTORY_SOURCE,
  KAMINO_VAULTS_SOURCE,
  SOLANA_CHAIN_ID,
  upshiftSnapshotSchema,
  nestSnapshotSchema,
  EMBER_VAULTS_SOURCE,
  WILDCAT_MARKETS_SOURCE,
  wildcatAprToApy,
  wildcatCapacityUsed,
  wildcatSeries,
  wildcatSlug,
  wildcatSnapshotSchema,
  emberPriceMoved,
  emberCapUsed,
  onchainSeriesCovers,
  upshiftOnchainUsable,
  upshiftTidyPrice,
  emberSnapshotSchema,
  emberVaultSlug,
  PARETO_VAULTS_SOURCE,
  paretoPriceMoved,
  paretoSnapshotSchema,
  CONCRETE_VAULTS_SOURCE,
  BLOCKHOUSE_VAULTS_SOURCE,
  blockhouseSnapshotSchema,
  blockhousePriceMoved,
  concretePriceMoved,
  concreteSnapshotSchema,
  ONCHAIN_VAULTS_SOURCE,
  onchainProduct,
  onchainSnapshotSchema,
  type OnchainProduct,
  type OnchainReading,
  type OnchainSnapshot,
  nestVaultSlug,
  nestWindowOnchain,
  NEST_VAULTS_SOURCE,
  nestClosedDays,
  PLUME_CHAIN_ID,
  upshiftVaultSlug,
  UPSHIFT_VAULTS_SOURCE,
  eulerSnapshotSchema,
  eulerVaultSlug,
  EULER_VAULTS_SOURCE,
  lagoonSnapshotSchema,
  lagoonVaultSlug,
  LAGOON_VAULTS_SOURCE,
  merklKey,
  merklRewardsSnapshotSchema,
  MERKL_REWARDS_SOURCE,
  morphoVaultSlug,
  morphoVaultsSnapshotSchema,
  MORPHO_VAULTS_SOURCE,
  yieldBreakdown,
  type AaveEarnProduct,
  type AaveSnapshot,
  type AtomaSnapshot,
  type AtomaVault,
  type EulerSnapshot,
  type EulerVault,
  type KaminoHistorySnapshot,
  type KaminoSnapshot,
  type KaminoVault,
  type LagoonSnapshot,
  type LagoonVault,
  type MerklPoints,
  type MerklRewardItem,
  type MorphoVault,
  type UpshiftSnapshot,
  type UpshiftVault,
  type EmberSnapshot,
  type WildcatMarket,
  type WildcatSnapshot,
  type EmberVault,
  type ParetoSnapshot,
  type ParetoVault,
  type ConcreteSnapshot,
  type BlockhouseSnapshot,
  type RoycoTranche,
  type RoycoMarket,
  type ConcreteVault,
  type NestSnapshot,
  type NestVault,
  type YieldBreakdown,
  type YieldIncentive,
} from '@bearing/core';
import { pipelineState, sources } from '@bearing/db';
import {
  EULER_CATEGORY,
  KAMINO_CATEGORY,
  curatorsInName,
  lagoonCategory,
  PRODUCT_CATEGORY,
  PRODUCTS,
  resolveCurator,
  upshiftCategory,
  emberCategory,
  paretoCategory,
  WILDCAT_CATEGORY,
  concreteCategory,
  BLOCKHOUSE_CATEGORY,
  nestCategory,
  uniqueCurators,
  curatorById,
  type Curator,
  type Category,
  type Product,
  type Provider,
} from '@bearing/registry';
import { sql } from 'drizzle-orm';
import type { z } from 'zod';
import { connection } from 'next/server';
import type { SourceKey } from '@bearing/core/api';
import { oldest } from './as-of';
import { getDb } from './db';
import { TVL_FLOOR_USD } from './floor';
import {
  houseFromSeries,
  houseFromSpan,
  houseFromStated,
  HOUSE_MAX_AGE_MS,
  HOUSE_MIN_DAYS,
  type HouseApy,
  type NetApyMethod,
} from './house-apy';
import { NYSA_PRIME } from './nysa';
import { isPublicLoan, isPublicProduct } from './public-products';
import { memoized } from './request-memo';

/** v0 chains. Accountable also lists BSC, Base, Citrea and Robinhood vaults; those are out of scope. */
export const V0_CHAINS = [1, 42161, 143] as const;
/** Ink: Tydro reserves and the Avant products come from the aave:markets snapshot, not from V0_CHAINS. */
export const INK_CHAIN = 57073;
/** Lagoon vaults are listed on every chain we index (the pipeline drops the others). */
export const LAGOON_CHAINS = [...V0_CHAINS, INK_CHAIN] as const;
/** Euler v2 is deployed on three of the chains we index; it has no Ink deployment. */
export const EULER_CHAINS = V0_CHAINS;
export { TVL_FLOOR_USD };
const MIDAS_FEED_DECIMALS = 8;
const DAY = 86_400_000;

/** OTHER: an asset we have no USD price or benchmark for (for example WMON, WBNB). */
export type Denomination = 'USD' | 'BTC' | 'ETH' | 'XAU' | 'EUR' | 'OTHER';

export interface Coverage {
  /** 0..1, the least-synced contract of the product. */
  progress: number;
  complete: boolean;
}

export interface VaultSummary {
  slug: string;
  provider: Provider;
  name: string;
  /** Curator or manager (Accountable company_name). Midas is its own issuer. */
  curator: string | null;
  category: Category;
  chains: number[];
  denomination: Denomination;
  tvlUsd: number | null;
  /** Net APY as a ratio (0.0642). Midas: annualised 30d NAV change. Accountable: net_apy as reported. */
  netApy: number | null;
  apySource: ApySource | null;
  /**
   * The house APY (see house-apy.ts): realised ~30-day change of the product's own share price or
   * NAV, compounded, after fees, base yield only. The one figure rankings, medians and the tables'
   * APY column use. Null when we hold no such series for the product; netApy then stays the
   * provider-reported figure, shown apart with its method (netApyMethod).
   */
  houseApy?: HouseApy | null;
  /** How netApy is measured, for the method badge. Absent when netApy is null. */
  netApyMethod?: NetApyMethod;
  /**
   * Trailing APY over 1, 7 and 30 days from the same share price or NAV as netApy, where the
   * product has them. The headline stays netApy; these show what a shorter window says. Absent for
   * products whose source gives one rate only (Euler's current rate, Accountable, Upshift).
   */
  apyWindows?: ApyWindows;
  /**
   * Midas only, when NAV data exists but netApy is null: 'stale-nav' = the newest NAV update is
   * over 30 days old; 'no-30d-observation' = no NAV update within 3 days of the window start;
   * 'price-unchanged' = the manager has not changed the share price within the window (Ember).
   */
  apyMissing?: 'stale-nav' | 'no-30d-observation' | 'price-unchanged';
  /** Base yield and incentives behind netApy. Null when there is no APY. */
  yield: VaultYield | null;
  capacityUsed: number | null;
  /**
   * Why tvlUsd is null: 'backfill' (history still being indexed, it will appear), 'no-nav' (no
   * NAV feed or no NAV update on record, it will not appear by waiting), 'no-price' (no USD price
   * for the quote unit). Absent when TVL is known.
   */
  tvlGap?: 'backfill' | 'no-nav' | 'no-price';
  /** Daily NAV or share price, last 30 days, for sparklines. */
  spark: number[];
  netFlows30dUsd: number | null;
  coverage: Coverage;
  /** Where the headline numbers come from. */
  dataSource:
    | 'on-chain'
    | 'accountable-api'
    | 'morpho-api'
    | 'lagoon-api'
    | 'euler-api'
    | 'kamino-api'
    | 'upshift-api'
    | 'nest-api'
    | 'ember-api'
    | 'wildcat-onchain';
  accountable?: AccountableFacts;
  /** Morpho vaults only: the full snapshot entry (allocations, fees, APY windows, history). */
  morpho?: MorphoVault;
  /** Avant products on Ink only: tranche, cooldown, share price and the APY cross-check. */
  earn?: EarnFacts;
  /** Atoma vaults on Arbitrum only: on-chain reads at one block plus Atoma's API cross-check. */
  atoma?: AtomaFacts;
  /** Lagoon vaults only: the snapshot entry (contract reads in `onchain`, list fields from Lagoon's API). */
  lagoon?: LagoonFacts;
  /** Euler v2 lending vaults only: the snapshot entry from Euler's Data API. */
  euler?: EulerFacts;
  /** Kamino Earn vaults (Solana) only: the snapshot entry (chain reads plus Kamino API fields). */
  kamino?: KaminoFacts;
  /** Upshift vaults only: the snapshot entry from Upshift's REST API. */
  upshift?: UpshiftFacts;
  /** Nest (Plume) vaults only: the snapshot entry, read on Plume with Nest's Core API fields. */
  nest?: NestFacts;
  /** Ember vaults only: the snapshot entry from Ember's Vaults API. */
  ember?: EmberFacts;
  /** Pareto credit vaults only: contract reads at one block plus the daily share price. */
  pareto?: ParetoFacts;
  /** Wildcat markets only: the market's contract reads from the wildcat:markets snapshot. */
  wildcat?: WildcatFacts;
  /** Concrete vaults only: contract reads at one block plus the daily share price. */
  concrete?: ConcreteFacts;
  /**
   * Blockhouse's Senior and Junior tranches only: the Royco tranche and its market, read at one
   * block. (Blockhouse's Bedrock vault is a Pareto vault and carries `pareto`.)
   */
  royco?: RoycoFacts;
  /** Savings tokens read on-chain by the onchain-vaults pipeline only. */
  onchain?: OnchainFacts;
  /**
   * USD of tvlUsd that is shares of other products in the universe (nALPHA holds nOPAL): totals
   * leave it out so the same dollars are not counted twice. Absent when none.
   */
  tvlHeldInListedUsd?: number;
  /**
   * Why the product is kept out of rankings (top lists, medians, league table) while it still has
   * its own page: 'no-data' = neither TVL nor APY is known. Absent when the product ranks normally.
   */
  excluded?: 'no-data';
  /** APY outside 0 to 25%, or positive while the return since launch is negative: shown, but flagged for review. */
  apyOutlier?: boolean;
  /**
   * Set when net APY is a trailing NAV or share-price change and the latest value is more than 1%
   * below its 90-day high (a fact, not a verdict). `pct` is a ratio of the high (0.097 = 9.7%
   * below). Products with it stay in TVL rankings and medians but are left out of APY rankings
   * (apyRankable in rankable.ts).
   */
  belowHigh?: BelowHigh;
  /** Every curator credited for the product, normalised via the curator registry. curator is the first. */
  curators?: string[];
  /**
   * Per-figure sources where a provider's rows mix contract reads and API figures (Upshift and
   * Ember: on-chain for EVM vaults on chains we read, the API elsewhere or until the on-chain
   * series covers the window). The licence rules use these before the provider's default.
   */
  fieldSources?: FieldSources;
  /**
   * Time of the read behind tvlUsd and netApy: the provider snapshot's fetch time, or for
   * on-chain products the oldest indexer head among its chains. Morpho: the older of the on-chain
   * read and the snapshot's USD prices (priceAsOf). Absent when unknown.
   */
  asOf?: string;
}

export interface FieldSources {
  /** Every source behind tvlUsd: the amount and its USD price. */
  tvl: SourceKey[];
  /** Source of the daily share-price series (price block, returns, sparkline). */
  price: SourceKey;
  /** Source of capacityUsed. */
  capacity?: SourceKey;
  /** Source of tvlHeldInListedUsd (Ember: the capital report). */
  held?: SourceKey;
}

export interface ApyWindows {
  d1: number | null;
  d7: number | null;
  d30: number | null;
  /**
   * The observations behind d7 and d30 when we computed them from the product's own series (core
   * apy). The returns card shows these instead of recomputing, so it and the headline are one
   * number. Absent when the windows come from a provider API.
   */
  spans?: { d7?: Apy | null; d30?: Apy | null };
}

/**
 * How netApy is measured.
 * - 'morpho-onchain': realized 30-day share-price APY of a Morpho vault, read on-chain by our indexer.
 * - 'share-price-30d': realized 30-day change of an on-chain share price, compounded (Atoma, Lagoon,
 *   Accountable).
 * - 'lagoon-api': Lagoon's 30-day share-price performance rate, compounded by us (rows whose
 *   contract read failed).
 * - 'euler-api': the supply rate an Euler vault pays now, from its interest rate model, as
 *   Euler's API stated it (snapshots before 2026-12-18, or a chain whose read failed).
 * - 'euler-onchain': the same rate computed from the vault contract read on-chain (interestRate,
 *   interestFee, cash and total borrows).
 * - 'upshift-api': Upshift's realised APY over its default window (7 or 30 days), as the API states it.
 * - 'nest-api': realised 30-day APY from the daily share price Nest's API reports, compounded by us
 *   (Nest vaults whose 30-day window is not all read on Plume; the rest are 'share-price-30d').
 * - 'ember-api': the same from the daily share price Ember's API reports, in the deposit coin.
 * - 'wildcat-onchain': the annual rate the borrower set, read from the market contract, converted to a yearly rate.
 * - 'kamino-share-price': realised 30-day growth of a Kamino vault's tokens per share from the stored
 *   daily series: our chain reads, and before 2026-12-18 the points Kamino's API reported.
 * - 'kamino-api': Kamino's own 30-day APY less the rewards it states (a vault under 7 days of series).
 */
export type ApySource =
  | 'nav-30d'
  | 'accountable-api'
  | 'morpho-api'
  | 'morpho-onchain'
  | 'share-price-7d'
  | 'share-price-30d'
  | 'lagoon-api'
  | 'euler-api'
  | 'euler-onchain'
  | 'kamino-api'
  | 'kamino-share-price'
  | 'upshift-api'
  | 'nest-api'
  | 'ember-api'
  | 'wildcat-onchain';

export type AtomaFacts = AtomaVault & {
  /** Block the on-chain values were read at. */
  block: number;
  blockAt: string;
  fetchedAt: string;
};

export type LagoonFacts = LagoonVault & { fetchedAt: string };

export type UpshiftFacts = UpshiftVault & { fetchedAt: string };

/**
 * `apiFetchedAt`: when the fields only Nest's API has (holders, targets, composition, schedule, its
 * APY windows) were read; older than fetchedAt when the API failed and they were carried.
 */
export type NestFacts = NestVault & { fetchedAt: string; apiFetchedAt: string | null };

export type EmberFacts = EmberVault & { fetchedAt: string };

export type ParetoFacts = ParetoVault & { fetchedAt: string };

export type WildcatFacts = WildcatMarket & { fetchedAt: string };

export type ConcreteFacts = ConcreteVault & { fetchedAt: string };

export type RoycoFacts = RoycoTranche & {
  market: RoycoMarket | null;
  /** The Bedrock vault's epoch plus buffer in seconds: what a redemption still waits for. */
  bedrockCycleSec: number | null;
  fetchedAt: string;
};

/** A savings token read on-chain (Sky, Ethena, Spark, Maple, Fluid, Circle, Centrifuge). */
export type OnchainFacts = OnchainReading & {
  /** The reviewed config entry: sources, supply rule, category basis. */
  product: OnchainProduct;
  /** Deposit asset withdrawable now where a view gives it, the number lib terms read. */
  liquidityAssets: number | null;
  /** Products whose shares this one holds, with their USD, both listed here. */
  holdsListed: { slug: string; name: string; usd: number }[];
  fetchedAt: string;
};

export type EulerFacts = EulerVault & {
  fetchedAt: string;
  /** False when the rewards call failed at this snapshot: no total then. */
  rewardsOk: boolean;
};

export type KaminoFacts = KaminoVault & {
  fetchedAt: string;
  /** 'share-price': our 30-day tokens-per-share growth; 'api-30d': Kamino's own apy30d less its stated rewards. */
  apyBasis: 'share-price' | 'api-30d' | null;
  marketsOk: boolean;
};

export interface EarnFacts {
  tranche: 'senior' | 'junior';
  /** Where the product is listed, for example 'tydro'. */
  via: string;
  address: string;
  symbol: string;
  assetSymbol: string;
  assetAddress: string;
  cooldownSeconds: number | null;
  sharePrice: number;
  sharePrice7dAgo: number | null;
  /** Window the on-chain APY was measured over, whole-day rounded (7). */
  apyWindowDays: number | null;
  apyDerivation: string;
  /** The APY Avant's app shows, reproduced on-chain over `apyReportedWindowDays` (older rows: Avant's API value). */
  apyReported: number | null;
  apyReportedWindowDays: number | null;
  apyReportedSource: string;
  totalAssets: number;
  totalSupply: number;
  /** Block the on-chain values were read at (the market read of the same snapshot run). */
  block: number | null;
  /** Time of that block, ISO, when known. */
  blockAt: string | null;
  fetchedAt: string;
}

export type VaultIncentive = YieldIncentive & {
  /** 'apr' for Merkl rewards (simple, not compounded); absent means an APY-equivalent. */
  unit?: 'apr';
  /** Names what the row is where its form (points, token) alone would mislead, for example 'native yield'. */
  via?: string;
  /** Where the number comes from, for example the Merkl opportunity page. */
  url?: string;
  /** Shown instead of an APY when the reward has none, e.g. "357 a day" for points. */
  amount?: string;
  /** Points campaign figures, for the valuation calculator. */
  points?: { perDay: number; tvlUsd: number | null };
};

/** The Merkl campaigns behind a product's rewards. */
export interface MerklRewards {
  /** Sum of the reward APR over the live campaigns, ratio. */
  apr: number;
  /** Latest end of the live campaigns, unix ms. */
  endsAt: number | null;
  /** Merkl opportunity page of the largest campaign. */
  url: string;
  /**
   * Merkl's own estimate of the yield of the underlying position (its `nativeApr`), ratio, null
   * when Merkl reports none. A second source: never added to the total or to `apr`.
   */
  nativeApr: number | null;
  /** Time of the Merkl snapshot. */
  fetchedAt: string;
}

export type VaultYield = Omit<YieldBreakdown, 'incentives'> & {
  incentives: VaultIncentive[];
  /**
   * False when no incentive source covers the product (Midas without a Merkl campaign, or Morpho
   * when the Merkl snapshot is stale): the base is shown without a total.
   */
  incentivesTracked: boolean;
  /** Where the numbers come from. */
  source: ApySource;
  /** Set when Merkl rewards are part of this yield (counted or listed). */
  merkl?: MerklRewards;
};

export interface AccountableFacts {
  id: number;
  implementation: string;
  assetSymbol: string;
  assetDecimals: number;
  apy7d: number | null;
  apy30d: number | null;
  performanceFee: number | null;
  totalReturn: number | null;
  capacity: number | null;
  tvlAsset: number | null;
  permissionLevel: number | null;
  canDeposit: boolean | null;
  isPaused: boolean | null;
  maturesAt: string | null;
  depositClosesAt: string | null;
  verificationLevel: string | null;
  fetchedAt: string;
  /** The share contract's reads (accountable:vaults), null when there are none. */
  onchain?: (AccountableOnchain & { fetchedAt: string }) | null;
  /** Fields above read from the share vault, the loan or its FeeManager rather than the API. */
  onchainFields?: AccountableOnchainField[];
}

export type AccountableOnchainField =
  'capacity' | 'performanceFee' | 'permissionLevel' | 'isPaused' | 'maturesAt' | 'depositClosesAt';

export interface Universe {
  vaults: VaultSummary[];
  /** Midas on-chain TVL by UTC day, full history. */
  tvlHistory: { day: number; usd: number }[];
  /** Slugs of products the issuer does not show publicly: never listed, ranked or counted. */
  hidden: string[];
  /**
   * Morpho vaults with a USD price, with their 90-day daily total assets (asset units) from the
   * hourly snapshot. The Overview chart extends these with the long history.
   */
  morphoSeries: {
    chainId: number;
    address: string;
    priceUsd: number;
    totalAssets: number;
    daily: [number, number][];
  }[];
  /** Time of the Merkl rewards snapshot, null when there is none. */
  rewardsFetchedAt: string | null;
  /** True when the Merkl snapshot is fresh enough to count rewards. */
  rewardsFresh: boolean;
  prices: Record<string, number>;
  heads: Record<number, { finalized: number; at: string }>;
  accountableFetchedAt: string | null;
  /** Time of the Accountable share-contract reads (accountable:vaults), null when there are none. */
  accountableOnchainAt: string | null;
  /** Time of the Morpho vaults snapshot, null when there is none. */
  morphoFetchedAt: string | null;
  /** Latest aave:markets snapshot (Tydro reserves and Avant products), null when there is none. */
  aave: { snapshot: AaveSnapshot; fetchedAt: string } | null;
  /** Latest atoma:vaults snapshot, null when there is none (provider then hidden). */
  atoma: { snapshot: AtomaSnapshot; fetchedAt: string } | null;
  /** Latest lagoon:vaults snapshot, null when there is none (provider then hidden). */
  lagoon: { snapshot: LagoonSnapshot; fetchedAt: string } | null;
  /** Latest euler:vaults snapshot, null when there is none (provider then hidden). */
  euler: { snapshot: EulerSnapshot; fetchedAt: string } | null;
  /** Latest kamino:vaults snapshot, null when there is none (provider then hidden). */
  kamino: { snapshot: KaminoSnapshot; fetchedAt: string } | null;
  /** Latest upshift:vaults snapshot, null when there is none (provider then hidden). */
  upshift: { snapshot: UpshiftSnapshot; fetchedAt: string } | null;
  /** Latest nest:vaults snapshot, null when there is none (provider then hidden). */
  nest: { snapshot: NestSnapshot; fetchedAt: string } | null;
  /** Latest ember:vaults snapshot, null when there is none (provider then hidden). */
  ember: { snapshot: EmberSnapshot; fetchedAt: string } | null;
  /** Latest pareto:vaults snapshot, null when there is none (provider then hidden). */
  pareto: { snapshot: ParetoSnapshot; fetchedAt: string } | null;
  /** Latest wildcat:markets snapshot, null when there is none (provider then hidden). */
  wildcat: { snapshot: WildcatSnapshot; fetchedAt: string } | null;
  /** Latest concrete:vaults snapshot, null when there is none (provider then hidden). */
  concrete: { snapshot: ConcreteSnapshot; fetchedAt: string } | null;
  /** Latest blockhouse:vaults snapshot, null when there is none (provider then hidden). */
  blockhouse: { snapshot: BlockhouseSnapshot; fetchedAt: string } | null;
  /** Latest onchain:vaults snapshot, null when there is none (its providers are then hidden). */
  onchain: { snapshot: OnchainSnapshot; fetchedAt: string } | null;
  updatedAt: string;
  /** Epoch ms the universe was computed at. Render code uses this instead of Date.now(). */
  now: number;
}

/** Curated rule: Midas products quote NAV in their underlying. Name is the signal. */
export function denominationOf(name: string): Denomination {
  if (/gold/i.test(name)) return 'XAU';
  if (/euro/i.test(name)) return 'EUR';
  if (/BTC/.test(name)) return 'BTC';
  if (/ETH/.test(name)) return 'ETH';
  return 'USD';
}

/** Unit an Accountable vault earns its yield in, from the asset it is denominated in. */
export function denominationOfAsset(symbol: string): Denomination {
  // USD₮0 as its contract names it (Morpho rows read on-chain), USDT0 elsewhere.
  const s = symbol.trim().replaceAll('₮', 'T');
  if (/^(a?usd|usd[a-z0-9]*)$/i.test(s)) return 'USD';
  // Dollar stablecoins whose symbol does not start with USD. Yield-bearing or synthetic dollars
  // (sUSDe, apxUSD…) are left out on purpose: they are a strategy, not the unit.
  if (/^(pyusd|rlusd|frxusd|dai|gho|crvusd|lusd|eusd|frax)$/i.test(s)) return 'USD';
  // BTCvc, Vishwa's wrapped bitcoin, is priced as BTC by Ember.
  if (/btc(vc)?$/i.test(s)) return 'BTC';
  if (/eth$/i.test(s)) return 'ETH';
  if (/^(tgld|xau[a-z]*|paxg)$/i.test(s)) return 'XAU';
  if (/^eur/i.test(s)) return 'EUR';
  return 'OTHER';
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

type Row = Record<string, unknown>;
async function rows<T extends Row>(query: ReturnType<typeof sql>): Promise<T[]> {
  return (await getDb().execute(query)) as unknown as T[];
}

function contractsOf(product: Product, role: string) {
  return product.deployments.flatMap((d) =>
    d.contracts
      .filter((c) => c.role === role)
      .map((c) => ({ chainId: d.chainId as number, address: c.address.toLowerCase() })),
  );
}

/**
 * Latest Morpho vaults snapshot, parsed. Missing or invalid means Morpho contributes nothing;
 * this never throws.
 *
 * DEV ONLY: when NODE_ENV is 'development' and MORPHO_VAULTS_FIXTURE points to a JSON file
 * (a MorphoVaultsSnapshot), that file is read instead of the database. It is never active in
 * production builds or on Workers, where NODE_ENV is 'production'.
 */
async function loadMorphoSnapshot() {
  try {
    let payload: unknown;
    let fetchedAt: string | null = null;
    const fixture = process.env.MORPHO_VAULTS_FIXTURE;
    if (process.env.NODE_ENV === 'development' && fixture) {
      const { readFile } = await import('node:fs/promises');
      payload = JSON.parse(await readFile(fixture, 'utf8'));
    } else {
      const r = await rows<{ payload: unknown; fetched_at: Date }>(sql`
        select payload, fetched_at from api_snapshots where source = ${MORPHO_VAULTS_SOURCE}
        order by fetched_at desc limit 1`);
      if (!r[0]) return null;
      payload = r[0].payload;
      fetchedAt = new Date(r[0].fetched_at).toISOString();
    }
    const parsed = morphoVaultsSnapshotSchema.safeParse(payload);
    if (!parsed.success) return null;
    return { snapshot: parsed.data, fetchedAt: fetchedAt ?? parsed.data.fetchedAt };
  } catch {
    return null;
  }
}

/**
 * Latest aave:markets snapshot (Tydro on Ink plus the Avant products), parsed. Missing or invalid
 * is null; this never throws.
 *
 * DEV ONLY: like MORPHO_VAULTS_FIXTURE, AAVE_MARKETS_FIXTURE (a JSON AaveSnapshot) is read instead
 * of the database when NODE_ENV is 'development'. Never active in production or on Workers.
 */
async function loadAaveSnapshot() {
  try {
    let payload: unknown;
    let fetchedAt: string | null = null;
    const fixture = process.env.AAVE_MARKETS_FIXTURE;
    if (process.env.NODE_ENV === 'development' && fixture) {
      const { readFile } = await import('node:fs/promises');
      payload = JSON.parse(await readFile(fixture, 'utf8'));
    } else {
      const r = await rows<{ payload: unknown; fetched_at: Date }>(sql`
        select payload, fetched_at from api_snapshots where source = ${AAVE_MARKETS_SOURCE}
        order by fetched_at desc limit 1`);
      if (!r[0]) return null;
      payload = r[0].payload;
      fetchedAt = new Date(r[0].fetched_at).toISOString();
    }
    const parsed = aaveSnapshotSchema.safeParse(payload);
    if (!parsed.success) return null;
    return { snapshot: parsed.data, fetchedAt: fetchedAt ?? parsed.data.fetchedAt };
  } catch {
    return null;
  }
}

/**
 * Latest api_snapshots row of `source`, parsed with `schema`. Missing or invalid is null; this never
 * throws.
 *
 * DEV ONLY: when NODE_ENV is 'development' and the env var `fixtureEnv` points to a JSON file (the
 * snapshot payload), that file is read instead of the database, like MORPHO_VAULTS_FIXTURE. Never
 * active in production builds or on Workers.
 */
async function loadSnapshot<S extends z.ZodType<{ fetchedAt: string }>>(
  source: string,
  schema: S,
  fixtureEnv: string,
): Promise<{ snapshot: z.infer<S>; fetchedAt: string } | null> {
  try {
    let payload: unknown;
    let fetchedAt: string | null = null;
    const fixture = process.env[fixtureEnv];
    if (process.env.NODE_ENV === 'development' && fixture) {
      const { readFile } = await import('node:fs/promises');
      payload = JSON.parse(await readFile(fixture, 'utf8'));
    } else {
      const r = await rows<{ payload: unknown; fetched_at: Date }>(sql`
        select payload, fetched_at from api_snapshots where source = ${source}
        order by fetched_at desc limit 1`);
      if (!r[0]) return null;
      payload = r[0].payload;
      fetchedAt = new Date(r[0].fetched_at).toISOString();
    }
    const parsed = schema.safeParse(payload);
    if (!parsed.success) return null;
    return { snapshot: parsed.data, fetchedAt: fetchedAt ?? parsed.data.fetchedAt };
  } catch {
    return null;
  }
}

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Merkl points campaigns as listed incentives. Points have no APR, so never in the total. */
export function pointsIncentives(points: MerklPoints[], holders: string): VaultIncentive[] {
  return points.map((pt) => ({
    name: pt.name,
    form: 'points' as const,
    apy: null,
    inTotal: false,
    amount: `${Math.round(pt.perDay).toLocaleString('en-US')} a day`,
    note: `Merkl points campaign, ${Math.round(pt.perDay).toLocaleString('en-US')} ${pt.symbol} a day shared by all ${holders}${pt.endsAt ? `, campaign ends ${isoDay(pt.endsAt)}` : ''}. Points have no market price, so no APR`,
    url: pt.url,
    points: { perDay: pt.perDay, tvlUsd: pt.tvlUsd },
  }));
}

function avantYield(
  p: AaveEarnProduct,
  netApy: number,
  windowDays: number | null,
  fetchedAt: string,
): VaultYield {
  const base = `Base is the realized ${windowDays ?? 7}d change of the share price, compounded to a year, in ${p.asset.symbol} terms.`;
  const apr = p.incentivesApr ?? 0;
  const incentives: VaultIncentive[] = [
    ...(apr > 0
      ? [
          {
            name: 'Merkl rewards',
            form: 'token' as const,
            apy: apr,
            unit: 'apr' as const,
            inTotal: true,
            note: 'Merkl reward APR, simple, not compounded',
          },
        ]
      : []),
    ...pointsIncentives(p.points, `${p.symbol} holders`),
  ];
  if (incentives.length === 0)
    return {
      base: netApy,
      incentives: [],
      total: null,
      incentivesTracked: false,
      basis: `${base} No live Merkl campaign seen, and other rewards are not tracked, so this is not a total.`,
      source: 'share-price-7d',
    };
  const url = p.points[0]?.url ?? `https://app.merkl.xyz/?search=${p.symbol}`;
  return {
    base: netApy,
    incentives,
    total: netApy + apr,
    incentivesTracked: true,
    basis: `${base} Live Merkl campaigns are listed separately. Points have no APR, so they are not added to the total.`,
    source: 'share-price-7d',
    merkl: {
      apr,
      endsAt: Math.max(0, ...p.points.map((x) => x.endsAt ?? 0)) || null,
      url,
      nativeApr: null,
      fetchedAt,
    },
  };
}

/** Avant product from the snapshot. Net APY is the on-chain share-price APY; null stays null. */
function avantSummary(p: AaveEarnProduct, snap: AaveSnapshot, fetchedAt: string): VaultSummary {
  const market = snap.markets.find((m) => m.chainId === p.chainId);
  const netApy = p.apy !== null && Number.isFinite(p.apy) ? p.apy : null;
  const windowDays = p.apyWindowDays === null ? null : Math.round(p.apyWindowDays);
  return {
    slug: `avant-${p.symbol.toLowerCase()}`,
    provider: 'avant',
    name: p.symbol,
    curator: null,
    category:
      PRODUCTS.find((x) => x.slug === `avant-${p.symbol.toLowerCase()}`)?.category ?? 'other',
    chains: [p.chainId],
    denomination: denominationOfAsset(p.asset.symbol === 'avkBTC' ? 'BTC' : p.asset.symbol),
    tvlUsd: Number.isFinite(p.tvlUsd) ? p.tvlUsd : null,
    netApy,
    apySource: netApy === null ? null : 'share-price-7d',
    ...(netApy === null || p.sharePrice7dAgo === null || p.apyWindowDays === null
      ? {}
      : {
          // The card's 7-day figure is the headline's two share-price reads.
          apyWindows: {
            d1: null,
            d7: netApy,
            d30: null,
            spans: {
              d7: {
                apy: netApy,
                cumulative: p.sharePrice / p.sharePrice7dAgo - 1,
                actualDays: p.apyWindowDays,
                fromT: Date.parse(fetchedAt) - p.apyWindowDays * DAY,
                toT: Date.parse(fetchedAt),
              },
            },
          },
        }),
    yield: netApy === null ? null : avantYield(p, netApy, windowDays, fetchedAt),
    capacityUsed: null,
    spark: [],
    netFlows30dUsd: null,
    coverage: { progress: 1, complete: true },
    dataSource: 'on-chain',
    earn: {
      tranche: p.tranche,
      via: p.via,
      address: p.address,
      symbol: p.symbol,
      assetSymbol: p.asset.symbol,
      assetAddress: p.asset.address,
      cooldownSeconds: p.cooldownSeconds,
      sharePrice: p.sharePrice,
      sharePrice7dAgo: p.sharePrice7dAgo,
      apyWindowDays: windowDays,
      apyDerivation: p.apyDerivation,
      apyReported: p.apyReported,
      apyReportedWindowDays: p.apyReportedWindowDays,
      apyReportedSource: p.apyReportedSource,
      totalAssets: p.totalAssets,
      totalSupply: p.totalSupply,
      block: market?.blockNumber ?? null,
      blockAt: market ? new Date(market.blockTimestamp * 1000).toISOString() : null,
      fetchedAt,
    },
  };
}

const ATOMA_BASE =
  'Base is the realized 30d change of the vault’s on-chain share price (NAV per share posted by Atoma’s operator), compounded to a year, after the performance fee. The 0.5% withdrawal fee is not deducted.';

const finiteOrNull = (x: number | null | undefined) =>
  x !== null && x !== undefined && Number.isFinite(x) ? x : null;

/** An Atoma window as the returns card shows it: the two block reads behind the headline. */
function atomaSpan(
  apy: number | null,
  now: number,
  then: number | null,
  days: number | null,
  snap: AtomaSnapshot,
): Apy | null {
  if (apy === null || !Number.isFinite(apy) || then === null || !(then > 0) || days === null)
    return null;
  const toT = snap.blockTimestamp * 1000;
  return { apy, cumulative: now / then - 1, actualDays: days, fromT: toT - days * DAY, toT };
}

/** Lagoon's 7-day share-price change compounded to a year, like its 30d headline. */
function lagoonApy7d(v: LagoonVault): number | null {
  if (v.return7d === null || v.return7d <= -1) return null;
  return finiteOrNull((1 + v.return7d) ** (365 / 7) - 1);
}

/** Atoma vault from the snapshot. Net APY is the on-chain 30-day share-price APY; null stays null. */
function atomaSummary(
  v: AtomaVault,
  snap: AtomaSnapshot,
  fetchedAt: string,
  extra: { spark: number[]; flows: number | null },
): VaultSummary {
  const netApy = v.apy30d !== null && Number.isFinite(v.apy30d) ? v.apy30d : null;
  const i = v.issuer;
  const pointsList = (i?.points ?? [])
    .filter((p) => p.usdPerPoint !== null)
    .map((p) => `${atomaVenueLabel(p.venue)} $${p.usdPerPoint}`)
    .join(', ');
  const incentives: VaultIncentive[] = !i
    ? [
        {
          name: 'Points APY',
          form: 'points',
          via: 'Atoma valuation',
          apy: null,
          inTotal: false,
          note: 'Atoma’s API was unavailable when this snapshot was taken, so its points value is not known. Not added to the total',
        },
      ]
    : i.pointsApr !== null && i.pointsApr > 0
      ? [
          {
            name: 'Points APY',
            form: 'points',
            via: 'Atoma valuation',
            apy: i.pointsApr,
            inTotal: false,
            note: `Atoma’s own estimate (points_apr in its API), valuing points at its USD-per-point figures${pointsList ? ` (${pointsList})` : ''}. Points have no market price, so this is not added to the total`,
            url: i.statsUrl,
          },
        ]
      : [];
  const product = PRODUCTS.find((p) => p.slug === v.slug);
  return {
    slug: v.slug,
    provider: 'atoma',
    name: v.name,
    curator: null,
    category: product?.category ?? 'basis',
    chains: [v.chainId],
    denomination: 'USD',
    tvlUsd: Number.isFinite(v.totalAssets) ? v.totalAssets : null,
    netApy,
    apySource: netApy === null ? null : 'share-price-30d',
    ...(netApy === null
      ? {}
      : {
          apyWindows: {
            d1: null,
            d7: finiteOrNull(v.apy7d),
            d30: netApy,
            spans: {
              d7: atomaSpan(v.apy7d, v.sharePrice, v.sharePrice7dAgo, v.window7dDays, snap),
              d30: atomaSpan(v.apy30d, v.sharePrice, v.sharePrice30dAgo, v.window30dDays, snap),
            },
          },
        }),
    yield:
      netApy === null
        ? null
        : {
            base: netApy,
            incentives,
            total: netApy,
            incentivesTracked: true,
            basis: incentives.length
              ? `${ATOMA_BASE} Venue points are listed at Atoma’s own valuation and are not added to the total.`
              : i
                ? `${ATOMA_BASE} Atoma reports no points value for this vault.`
                : `${ATOMA_BASE} Atoma’s API was unavailable at the snapshot, so any venue points value is unknown.`,
            source: 'share-price-30d',
          },
    capacityUsed:
      v.maxTotalAssets && v.maxTotalAssets > 0 ? v.totalAssets / v.maxTotalAssets : null,
    spark: extra.spark,
    netFlows30dUsd: extra.flows,
    coverage: { progress: 1, complete: true },
    dataSource: 'on-chain',
    atoma: {
      ...v,
      block: snap.blockNumber,
      blockAt: new Date(snap.blockTimestamp * 1000).toISOString(),
      fetchedAt,
    },
  };
}

/** Lagoon's asset class to our unit; unknown classes fall back to the symbol rule. */
function lagoonDenomination(v: LagoonVault): Denomination {
  const byClass: Record<string, Denomination> = { usd: 'USD', eth: 'ETH', btc: 'BTC', eur: 'EUR' };
  return byClass[v.asset.category ?? ''] ?? denominationOfAsset(v.asset.symbol);
}

const LAGOON_BASE =
  'Base is Lagoon’s 30-day share-price performance rate, compounded to a year over its real window, after the vault’s fees.';
const LAGOON_ONCHAIN_BASE =
  'Base is the change of the vault’s share price from the valuation at or before 30 days before its latest valuation to that latest valuation, read from the vault contract (convertToAssets and the valuation time), compounded to a year over the days between the two, after the vault’s fees. The share price moves only when a valuation settles, so the window is never shorter than 30 days and a markdown inside it is never skipped.';

function lagoonYield(v: LagoonVault, base: number): VaultYield {
  const young = v.window30dDays !== null && v.window30dDays < 29.5;
  // Measured on-chain only when the two valuations are at least seven days apart.
  const onchain = !!v.onchain && v.onchain.apy30d != null;
  const basis = onchain
    ? young
      ? `${LAGOON_ONCHAIN_BASE} The vault is younger than that, so the window starts at its first valuation, ${Math.round(v.window30dDays!)} days before the latest.`
      : LAGOON_ONCHAIN_BASE
    : young
      ? `${LAGOON_BASE} The vault is younger than 30 days, so the window is the ${Math.round(v.window30dDays!)} days Lagoon measures over.`
      : LAGOON_BASE;
  const incentives: VaultIncentive[] = v.extras.map((e) => {
    // Native yield of the deposit asset (for example rETH staking) is not in the share price but
    // is earned by holders, and Lagoon counts it in its net APR: added. Airdrops and incentives are
    // Lagoon's estimates of unpriced rewards: listed, never added.
    // No `unit: 'apr'`: the yield card labels that unit as a Merkl reward.
    const native = e.kind === 'native';
    const priced = e.apr !== null && e.apr > 0;
    const form: VaultIncentive['form'] = e.type === 'point' ? 'points' : 'token';
    return {
      name: e.name,
      form,
      via: native
        ? 'native yield'
        : `${e.kind === 'airdrop' ? 'airdrop' : form === 'points' ? 'points' : 'incentive'}, Lagoon estimate`,
      apy: priced ? e.apr : null,
      inTotal: native && priced,
      note: native
        ? 'Yield of the deposit asset itself, as Lagoon states it (APR, simple). Not in the share price, so added'
        : `${e.kind === 'airdrop' ? 'Airdrop' : 'Incentive'} listed by Lagoon${priced ? ', APR is Lagoon’s estimate' : ', no APR given'}${e.description ? `: ${e.description}` : ''}. Not added to the total`,
      url: v.appUrl,
    };
  });
  const added = incentives.filter((i) => i.inTotal).reduce((a, i) => a + (i.apy ?? 0), 0);
  return {
    base,
    incentives,
    total: base + added,
    incentivesTracked: true,
    basis: added
      ? `${basis} Total adds the deposit asset’s native yield as Lagoon states it, a simple sum of an APY and an APR.`
      : `${basis} Incentives Lagoon lists are shown apart and not added.`,
    source: onchain ? 'share-price-30d' : 'lagoon-api',
  };
}

/** A Lagoon window read on-chain, as the returns card shows it: between two valuations. */
function lagoonSpan(
  apy: number | null,
  ret: number | null,
  days: number | null,
  oc: NonNullable<LagoonVault['onchain']>,
): Apy | null {
  if (apy === null || ret === null || days === null || !Number.isFinite(apy)) return null;
  const toT = (oc.lastValuationAt ?? oc.blockTime) * 1000;
  return { apy, cumulative: ret, actualDays: days, fromT: toT - days * DAY, toT };
}

/**
 * Lagoon vault from the snapshot. Net APY is the 30-day share-price change compounded: read from
 * the vault contract when the snapshot has its reads (`onchain`), else Lagoon's performance rate.
 */
function lagoonSummary(v: LagoonVault, fetchedAt: string): VaultSummary {
  const netApy = v.apy30d !== null && Number.isFinite(v.apy30d) ? v.apy30d : null;
  const curator = v.curators[0]?.name ?? null;
  // On-chain when the snapshot has its reads and the two valuations are at least seven days apart;
  // otherwise the 30-day figure is Lagoon's own.
  const oc = v.onchain && v.onchain.apy30d != null ? v.onchain : null;
  return {
    slug: lagoonVaultSlug(v.chainId, v.address),
    provider: 'lagoon',
    name: v.name,
    curator,
    category: lagoonCategory(v.strategyCategory?.key, v.strategyCategory?.label).category,
    chains: [v.chainId],
    denomination: lagoonDenomination(v),
    tvlUsd: v.tvlUsd,
    netApy,
    apySource: netApy === null ? null : oc ? 'share-price-30d' : 'lagoon-api',
    ...(netApy === null
      ? {}
      : oc
        ? {
            apyWindows: {
              d1: null,
              d7: oc.apy7d,
              d30: netApy,
              spans: {
                d7: lagoonSpan(oc.apy7d, v.return7d, oc.window7dDays, oc),
                d30: lagoonSpan(netApy, v.return30d, v.window30dDays, oc),
              },
            },
          }
        : { apyWindows: { d1: null, d7: lagoonApy7d(v), d30: netApy } }),
    yield: netApy === null ? null : lagoonYield(v, netApy),
    // v0.6 vaults state a deposit cap (maxCap); v0.5 vaults have none.
    capacityUsed:
      v.onchain?.maxCap && v.onchain.maxCap > 0 ? v.onchain.totalAssets / v.onchain.maxCap : null,
    ...(v.tvlUsd === null ? { tvlGap: 'no-price' as const } : {}),
    spark: [],
    netFlows30dUsd: null,
    coverage: { progress: 1, complete: true },
    dataSource: v.onchain ? 'on-chain' : 'lagoon-api',
    lagoon: { ...v, fetchedAt },
  };
}

/**
 * Unit of an Upshift vault. Solana, Sui and Stellar vaults state their deposit token; EVM rows
 * state none, so the vault name decides only where it names the unit (USD, BTC, ETH), and
 * everything else (XRP, HYPE, RWA…) is OTHER rather than a guess.
 */
function upshiftDenomination(v: UpshiftVault): Denomination {
  if (v.depositSymbol) return denominationOfAsset(v.depositSymbol);
  if (/usd/i.test(v.name)) return 'USD';
  if (/btc/i.test(v.name)) return 'BTC';
  if (/\beth\b/i.test(v.name)) return 'ETH';
  return 'OTHER';
}

function upshiftBase(v: UpshiftVault): string {
  const form = v.netApyBasis === 'compound' ? 'compounded' : 'simple';
  const stated = v.netApyWindowStated
    ? ''
    : ' Upshift states no default window for this vault, so this is its 30-day figure.';
  return `Base is Upshift’s realised APY over ${v.netApyWindowDays} days (${form}), from the vault’s share price as its API states it. The API does not say whether fees are deducted.${stated}`;
}

function upshiftYield(
  v: UpshiftVault,
  base: number,
  fetchedAt: string,
  onchain: { days: 7 | 30 } | null = null,
): VaultYield {
  const now = Date.parse(fetchedAt);
  const incentives: VaultIncentive[] = [];
  if (v.campaignTopUpApy !== null)
    incentives.push({
      name: 'Campaign APY',
      form: 'unknown',
      via: 'top-up to target',
      apy: v.campaignTopUpApy,
      inTotal: false,
      note: 'Upshift flags this vault as topping up to a target APY, and campaign_apy is the gap between that target and the realised APY, not a measured reward. Not added to the total',
    });
  for (const r of v.rewards) {
    const live =
      (!r.startAt || Date.parse(r.startAt) <= now) && (!r.endAt || Date.parse(r.endAt) > now);
    if (!live) continue;
    incentives.push({
      name: r.name,
      form: /points|nuts|cores/i.test(r.name) ? 'points' : 'unknown',
      via: 'listed by Upshift',
      apy: null,
      inTotal: false,
      ...(r.multiplier !== null ? { amount: `${r.multiplier}x multiplier` } : {}),
      note: 'Reward Upshift lists on the vault. It states no APR, so it is shown and never added',
    });
  }
  return {
    base,
    incentives,
    total: base,
    incentivesTracked: true,
    basis: `${onchain ? upshiftOnchainBase(v, onchain.days) : upshiftBase(v)} Incentives Upshift lists are shown apart and not added.`,
    source: onchain ? (onchain.days === 7 ? 'share-price-7d' : 'share-price-30d') : 'upshift-api',
  };
}

function upshiftOnchainBase(v: UpshiftVault, days: 7 | 30): string {
  const getter =
    v.onchain?.family === 'lending-pool' ? 'convertToAssets' : 'total assets over share supply';
  const stated = v.netApyWindowStated
    ? `Upshift’s default window for this vault is ${days} days.`
    : 'Upshift states no default window for this vault, so this is the 30-day figure.';
  return `Base is the realised ${days}-day change of the vault’s share price (${getter}), read on-chain once a day, annualised and compounded by us. Fees the vault has charged are already out of the share price; a withdrawal fee is not. ${stated}`;
}

/** USD price of an on-chain read came from CoinGecko (a source that may not be passed on). */
const viaCoingecko = (u: { source: string } | null | undefined) =>
  /coingecko/i.test(u?.source ?? '');

/**
 * Share price read on-chain at the last block of each UTC day: what windows, chart and returns
 * use. The head read is left out: most vaults post their NAV once a day, so a window ending at the
 * head adds hours with no step and reads low through the day. It is the share-price fact.
 */
export function upshiftSeries(u: UpshiftVault): [number, number][] {
  return (u.onchain?.history ?? []).map(([t, p]) => [t, upshiftTidyPrice(p)]);
}

/** Windows from an on-chain series in which a window the price did not move has no figure. */
function movedWindows(series: [number, number][], fetchedAt: string): ApyWindows {
  const points = series.map(([t, nav]) => ({ t, nav }));
  const fresh = (points.at(-1)?.t ?? 0) > Date.parse(fetchedAt) - NEST_STALE_MS;
  const all = fresh ? seriesWindows(points) : { d1: null, d7: null, d30: null };
  const moved = (days: number) => emberPriceMoved(series, days);
  return {
    d1: moved(1) && emberPriceMoved(series.slice(0, -1), 1) ? all.d1 : null,
    d7: moved(7) ? all.d7 : null,
    d30: moved(30) ? all.d30 : null,
    ...(all.spans
      ? {
          spans: {
            d7: moved(7) ? all.spans.d7 : null,
            d30: moved(30) ? all.spans.d30 : null,
          },
        }
      : {}),
  };
}

/**
 * Upshift vault from the snapshot. An EVM vault on a chain we read carries contract reads: its TVL
 * is total assets times the asset's USD price, and once the stored on-chain series covers
 * Upshift's default window (7 or 30 days, 30 when none is stated) its net APY is that window of the
 * share price read on-chain. Until then, and for every other vault, the API's figures stand.
 */
export function upshiftSummary(v: UpshiftVault, fetchedAt: string): VaultSummary {
  const o = upshiftOnchainUsable(v.onchain) ? v.onchain : null;
  const days: 7 | 30 = v.defaultHorizonDays === 7 ? 7 : 30;
  const series = o ? upshiftSeries(v) : [];
  const head = o ? Date.parse(o.blockAt) : NaN;
  const chainApy = o !== null && onchainSeriesCovers(o, days, head);
  const windows = chainApy ? movedWindows(series, fetchedAt) : null;
  const netApy = windows ? (days === 7 ? windows.d7 : windows.d30) : v.netApy;
  const chainTvl = o?.tvlUsd ?? null;
  const tvlUsd = chainTvl ?? v.tvlUsd;
  const tvl: SourceKey[] =
    chainTvl !== null
      ? viaCoingecko(o?.assetUsd)
        ? ['on-chain', 'coingecko']
        : ['on-chain']
      : ['upshift-api'];
  const apySource: ApySource | null =
    netApy === null
      ? null
      : windows
        ? days === 7
          ? 'share-price-7d'
          : 'share-price-30d'
        : 'upshift-api';
  return {
    slug: upshiftVaultSlug(v.chainId, v.address),
    provider: 'upshift',
    name: v.name,
    curator: v.strategists[0] ?? null,
    category: upshiftCategory(v.publicType).category,
    chains: [v.chainId],
    denomination: upshiftDenomination(v),
    tvlUsd,
    netApy,
    apySource,
    ...(windows ? { apyWindows: windows } : {}),
    yield: netApy === null ? null : upshiftYield(v, netApy, fetchedAt, windows ? { days } : null),
    capacityUsed: null,
    ...(tvlUsd === null ? { tvlGap: 'no-price' as const } : {}),
    spark: series.slice(-30).map(([, p]) => p),
    netFlows30dUsd: null,
    coverage: { progress: 1, complete: true },
    dataSource:
      chainTvl !== null && tvl.length === 1 && (windows || netApy === null)
        ? 'on-chain'
        : 'upshift-api',
    fieldSources: { tvl, price: series.length > 1 ? 'on-chain' : 'upshift-api' },
    upshift: { ...v, fetchedAt },
  };
}

const NEST_BASE =
  'Base is the realised 30-day change of the daily share price on Plume, compounded by us, after fees taken in the share price. Nest’s app shows its own navApy (sec30d) instead.';
const NEST_BASE_ONCHAIN =
  'Base is the realised 30-day change of the share price the vault’s accountant on Plume sets (the rate in effect at the end of each UTC day, from its rate updates read on chain), compounded by us, after fees taken in the share price. Nest’s app shows its own navApy (sec30d) instead.';
/** Newest Nest share price older than this: the windows would describe the past, so none. */
const NEST_STALE_MS = 3 * DAY;

/**
 * Nest vault from the snapshot. Net APY is our 30-day APY from the daily share price: read on Plume
 * (`share-price-30d`) when the whole window was read on chain, else Nest's API figures
 * (`nest-api`). TVL is the share count posted on Plume × rate when fresh, else Nest's API (`tvlSource`).
 */
export function nestSummary(
  v: NestVault,
  fetchedAt: string,
  listed: Set<string>,
  apiFetchedAt: string | null = fetchedAt,
): VaultSummary {
  const points = v.history.map(([t, nav]) => ({ t, nav }));
  const fresh = (points.at(-1)?.t ?? 0) > Date.parse(fetchedAt) - NEST_STALE_MS;
  const windows = fresh ? seriesWindows(points) : { d1: null, d7: null, d30: null };
  const netApy = windows.d30;
  const onchainApy = nestWindowOnchain(v, 33);
  const source = onchainApy ? ('share-price-30d' as const) : ('nest-api' as const);
  const held = v.heldInNest.filter((h) => listed.has(h.slug)).reduce((s, h) => s + h.usd, 0);
  return {
    slug: nestVaultSlug(v.slug),
    provider: 'nest',
    name: v.name,
    curator: null,
    category: nestCategory(v.slug).category,
    chains: [PLUME_CHAIN_ID],
    denomination: 'USD',
    tvlUsd: v.tvlUsd,
    netApy,
    apySource: netApy === null ? null : source,
    apyWindows: windows,
    yield:
      netApy === null
        ? null
        : {
            base: netApy,
            incentives: [],
            total: netApy,
            incentivesTracked: false,
            basis: onchainApy ? NEST_BASE_ONCHAIN : NEST_BASE,
            source,
          },
    capacityUsed: null,
    ...(v.tvlUsd === null ? { tvlGap: 'no-price' as const } : {}),
    ...(held > 0 ? { tvlHeldInListedUsd: Math.min(held, v.tvlUsd ?? held) } : {}),
    spark: v.history.slice(-30).map(([, p]) => p),
    netFlows30dUsd: null,
    coverage: { progress: 1, complete: true },
    dataSource: onchainApy && v.tvlSource === 'on-chain' ? 'on-chain' : 'nest-api',
    nest: { ...v, fetchedAt, apiFetchedAt },
  };
}

const EMBER_BASE =
  'Base is the realised 30-day change of the daily share price in the deposit coin that Ember’s API reports, annualised and compounded by us, after fees taken in the share price. Ember’s target APY and its reported APY (before the performance fee) are not used.';
const EMBER_ONCHAIN_BASE =
  'Base is the realised 30-day change of the vault’s share price in the deposit coin, read on-chain once a day from the rate its manager sets (one share is 1e18 / rate), annualised and compounded by us, after fees taken in the share price. Ember’s target APY and its reported APY (before the performance fee) are not used.';

/**
 * The vault's share price read on-chain at the last block of each UTC day. As in upshiftSeries the
 * head read is left out: a price set after 00:00 would end the window mid-day and read high.
 */
export function emberOnchainSeries(e: EmberVault): [number, number][] {
  return e.onchain?.history ?? [];
}

/** True when the vault's APY and price series are its on-chain ones (they cover 30 days). */
export function emberUsesOnchain(e: EmberVault): boolean {
  const series = emberOnchainSeries(e);
  return series.length > 1 && onchainSeriesCovers(e.onchain, 30, series.at(-1)![0]);
}

/**
 * Ember vault from the snapshot. Net APY is our 30-day APY from its daily share price: read
 * on-chain when the vault has an EVM chain we read and 30 days of it are stored, else the series
 * Ember's API reports. Managers reprice daily to quarterly: a window in which the price did not
 * move says when it was last set, not what the vault earned, so that window has no figure.
 * TVL is the sum of contract reads when every chain the vault lives on is one we read, else Ember's.
 * `listed`: receipt symbols of the vaults in the snapshot, to count cross-holdings once.
 */
export function emberSummary(v: EmberVault, fetchedAt: string, listed: Set<string>): VaultSummary {
  const onchain = emberUsesOnchain(v);
  const history = onchain ? emberOnchainSeries(v) : v.history;
  const windows: ApyWindows = movedWindows(history, fetchedAt);
  const netApy = windows.d30;
  // A null symbol is an amount the capital report puts in Ember without naming the vault.
  const held = v.heldInEmber
    .filter((h) => h.symbol === null || listed.has(h.symbol))
    .reduce((s, h) => s + h.usd, 0);
  // A chain the vault was closed on and emptied is not a place it lives.
  const chains = v.chains.filter((c) => c.status === 'active' || c.tvlUsd > 0);
  const open = chains.filter((c) => c.status === 'active');
  const lives = chains.length ? chains : v.chains;
  const chainTvl = lives.every((c) => c.onchain?.tvlUsd != null)
    ? lives.reduce((s, c) => s + c.onchain!.tvlUsd!, 0)
    : null;
  const tvlUsd = chainTvl ?? v.tvlUsd;
  const tvl: SourceKey[] =
    chainTvl !== null
      ? lives.some((c) => viaCoingecko(c.onchain?.assetUsd))
        ? ['on-chain', 'coingecko']
        : ['on-chain']
      : ['ember-api'];
  const chainCap =
    open.length > 0 &&
    open.every((c) => c.onchain?.cap != null && emberCapUsed(c.onchain) !== null);
  const cap = chainCap
    ? open.reduce((s, c) => s + c.onchain!.cap!, 0)
    : open.reduce((s, c) => s + (c.cap ?? Number.NaN), 0);
  const used = chainCap
    ? open.reduce((s, c) => s + emberCapUsed(c.onchain!)!, 0)
    : open.reduce((s, c) => s + (c.totalAssets ?? Number.NaN), 0);
  const apySource: ApySource = onchain ? 'share-price-30d' : 'ember-api';
  return {
    slug: emberVaultSlug(v.symbol),
    provider: 'ember',
    name: v.name,
    curator: v.managers[0] ?? null,
    category: emberCategory(v.symbol, v.strategy).category,
    chains: lives.map((c) => c.chainId),
    denomination: denominationOfAsset(v.deposit.symbol),
    tvlUsd,
    netApy,
    apySource: netApy === null ? null : apySource,
    apyWindows: windows,
    ...(netApy === null && history.length > 1 && !emberPriceMoved(history, 30)
      ? { apyMissing: 'price-unchanged' as const }
      : {}),
    yield:
      netApy === null
        ? null
        : {
            base: netApy,
            incentives: [],
            total: netApy,
            incentivesTracked: false,
            basis: onchain ? EMBER_ONCHAIN_BASE : EMBER_BASE,
            source: apySource,
          },
    capacityUsed: cap > 0 && Number.isFinite(used) ? used / cap : null,
    ...(tvlUsd === null ? { tvlGap: 'no-price' as const } : {}),
    ...(held > 0 ? { tvlHeldInListedUsd: Math.min(held, tvlUsd ?? held) } : {}),
    spark: history.slice(-30).map(([, p]) => p),
    netFlows30dUsd: null,
    coverage: { progress: 1, complete: true },
    dataSource: chainTvl !== null && tvl.length === 1 && onchain ? 'on-chain' : 'ember-api',
    fieldSources: {
      tvl,
      price: onchain ? 'on-chain' : 'ember-api',
      capacity: chainCap ? 'on-chain' : 'ember-api',
      held: 'ember-api',
    },
    ember: { ...v, fetchedAt },
  };
}

const PARETO_BASE =
  'Base is the realised 30-day change of the vault’s share price (tranchePrice), read on-chain once a day, annualised and compounded by us. The performance and management fees are already taken out of it. The stated rate for the epoch is not used.';

/**
 * Pareto vault from the snapshot. The share price steps when an epoch settles, so a window in
 * which it did not move says when it was last set, not what the vault earned: that window has no
 * figure (the rule Ember uses). The head read is the newest point of the series.
 */
export function paretoSummary(
  v: ParetoVault,
  fetchedAt: string,
  /** Blockhouse's Bedrock vault is a Pareto vault listed under Blockhouse. */
  provider: 'pareto' | 'blockhouse' = 'pareto',
): VaultSummary {
  const head = Date.parse(v.blockAt);
  const last = v.history.at(-1)?.[0] ?? 0;
  const series: [number, number][] =
    v.sharePrice !== null && Number.isFinite(head) && head > last
      ? [...v.history, [head, v.sharePrice]]
      : v.history;
  const points = series.map(([t, nav]) => ({ t, nav }));
  const fresh = (points.at(-1)?.t ?? 0) > Date.parse(fetchedAt) - NEST_STALE_MS;
  const all = fresh ? seriesWindows(points) : { d1: null, d7: null, d30: null };
  const moved = (days: number) => paretoPriceMoved(series, days);
  const windows: ApyWindows = {
    d1: moved(1) && paretoPriceMoved(series.slice(0, -1), 1) ? all.d1 : null,
    d7: moved(7) ? all.d7 : null,
    d30: moved(30) ? all.d30 : null,
    ...(all.spans
      ? {
          spans: {
            d7: moved(7) ? all.spans.d7 : null,
            d30: moved(30) ? all.spans.d30 : null,
          },
        }
      : {}),
  };
  const netApy = windows.d30;
  return {
    slug: v.slug,
    provider,
    name: v.name,
    curator: v.curator,
    category:
      provider === 'blockhouse'
        ? BLOCKHOUSE_CATEGORY.category
        : paretoCategory(v.vertical).category,
    chains: [v.chainId],
    denomination: denominationOfAsset(v.asset.symbol),
    tvlUsd: v.tvlUsd,
    netApy,
    apySource: netApy === null ? null : 'share-price-30d',
    apyWindows: windows,
    ...(netApy === null && points.length > 1 && !moved(30)
      ? { apyMissing: 'price-unchanged' as const }
      : {}),
    yield:
      netApy === null
        ? null
        : {
            base: netApy,
            incentives: [],
            total: netApy,
            incentivesTracked: false,
            basis: PARETO_BASE,
            source: 'share-price-30d',
          },
    capacityUsed: v.limit && v.tvlAsset !== null ? Math.min(1, v.tvlAsset / v.limit) : null,
    ...(v.tvlUsd === null ? { tvlGap: 'no-price' as const } : {}),
    spark: points.slice(-30).map((x) => x.nav),
    netFlows30dUsd: null,
    coverage: { progress: 1, complete: true },
    dataSource: 'on-chain',
    pareto: { ...v, fetchedAt },
  };
}

const WILDCAT_BASE =
  'Base is the annual rate the borrower set on the market, read from the contract and compounded per second. It is a stated rate, not a return earned: lenders earn it while the borrower pays, and the market’s scale factor is the realised figure.';

/**
 * Wildcat market from the snapshot. Size is lender supply (what the borrower owes lenders); the
 * reserves the market holds are kept in the facts and never added. A closed or delinquent market
 * has no APY: the rate it states is listed in its terms.
 */
export function wildcatSummary(m: WildcatMarket, fetchedAt: string): VaultSummary {
  const live = !m.isClosed && !m.isDelinquent;
  const netApy = live ? wildcatAprToApy(m.apr) : null;
  return {
    slug: wildcatSlug(m.chainId, m.address),
    provider: 'wildcat',
    name: m.name,
    curator: null,
    category: WILDCAT_CATEGORY.category,
    chains: [m.chainId],
    denomination: denominationOfAsset(m.asset.symbol),
    tvlUsd: m.supplyUsd,
    netApy,
    apySource: netApy === null ? null : 'wildcat-onchain',
    yield:
      netApy === null
        ? null
        : {
            base: netApy,
            incentives: [],
            total: netApy,
            incentivesTracked: false,
            basis: WILDCAT_BASE,
            source: 'wildcat-onchain',
          },
    capacityUsed: wildcatCapacityUsed(m),
    ...(m.supplyUsd === null ? { tvlGap: 'no-price' as const } : {}),
    spark: m.history.slice(-30).map(([, f]) => f),
    netFlows30dUsd: null,
    coverage: { progress: 1, complete: true },
    dataSource: 'wildcat-onchain',
    wildcat: { ...m, fetchedAt },
  };
}

const CONCRETE_BASE =
  'Base is the realised 30-day change of the vault’s share price (convertToAssets), read on-chain once a day, annualised and compounded by us. The management and performance fees are paid in shares and are already taken out of it. No forward or stated rate is used.';

/**
 * Concrete vault from the snapshot. A vault's price moves when its strategies' value does, which
 * for some vaults is in steps or not at all: a window in which it did not change says when it was
 * last set, not what the vault earned, so that window has no figure (the rule Ember uses). A
 * price fixed at exactly 1 is never turned into a 0% return.
 */
export function concreteSummary(v: ConcreteVault, fetchedAt: string): VaultSummary {
  const head = Date.parse(v.blockAt);
  const last = v.history.at(-1)?.[0] ?? 0;
  const series: [number, number][] =
    v.sharePrice !== null && Number.isFinite(head) && head > last
      ? [...v.history, [head, v.sharePrice]]
      : v.history;
  const points = series.map(([t, nav]) => ({ t, nav }));
  const fresh = (points.at(-1)?.t ?? 0) > Date.parse(fetchedAt) - NEST_STALE_MS;
  const all = fresh ? seriesWindows(points) : { d1: null, d7: null, d30: null };
  const moved = (days: number) => concretePriceMoved(series, days);
  const windows: ApyWindows = {
    d1: moved(1) && concretePriceMoved(series.slice(0, -1), 1) ? all.d1 : null,
    d7: moved(7) ? all.d7 : null,
    d30: moved(30) ? all.d30 : null,
    ...(all.spans
      ? {
          spans: {
            d7: moved(7) ? all.spans.d7 : null,
            d30: moved(30) ? all.spans.d30 : null,
          },
        }
      : {}),
  };
  const netApy = windows.d30;
  const total = v.totalAssets ?? v.cachedAssets;
  return {
    slug: v.slug,
    provider: 'concrete',
    name: v.name,
    curator: null,
    category: concreteCategory().category,
    chains: [v.chainId],
    denomination: denominationOfAsset(v.asset.symbol),
    tvlUsd: v.tvlUsd,
    netApy,
    apySource: netApy === null ? null : 'share-price-30d',
    apyWindows: windows,
    ...(netApy === null && points.length > 1 && !moved(30)
      ? { apyMissing: 'price-unchanged' as const }
      : {}),
    yield:
      netApy === null
        ? null
        : {
            base: netApy,
            incentives: [],
            total: netApy,
            incentivesTracked: false,
            basis: CONCRETE_BASE,
            source: 'share-price-30d',
          },
    capacityUsed:
      v.limits.depositMax !== null && v.limits.depositMax > 0 && total !== null
        ? Math.min(1, total / v.limits.depositMax)
        : null,
    ...(v.tvlUsd === null ? { tvlGap: 'no-price' as const } : {}),
    spark: points.slice(-30).map((x) => x.nav),
    netFlows30dUsd: null,
    coverage: { progress: 1, complete: true },
    dataSource: 'on-chain',
    concrete: { ...v, fetchedAt },
  };
}

const ROYCO_BASE =
  'Base is the realised 30-day change of the tranche’s NAV per share in USDC (convertToAssets), read on-chain once a day, annualised and compounded by us. It follows the Bedrock vault’s share price after the market’s split between Senior and Junior. Blockhouse’s stated APYs are not used.';

/**
 * A Royco tranche of Blockhouse's vault. It holds Bedrock shares and nothing else, so its whole TVL
 * is marked as held in a listed product: totals count the Bedrock vault only. The price follows
 * the Bedrock price, which steps when a cycle settles: Pareto's no-step rule applies.
 */
export function roycoSummary(
  t: RoycoTranche,
  market: RoycoMarket | null,
  bedrockCycleSec: number | null,
  fetchedAt: string,
): VaultSummary {
  const head = Date.parse(t.blockAt);
  const last = t.history.at(-1)?.[0] ?? 0;
  const series: [number, number][] =
    t.sharePrice !== null && Number.isFinite(head) && head > last
      ? [...t.history, [head, t.sharePrice]]
      : t.history;
  const points = series.map(([at, nav]) => ({ t: at, nav }));
  const fresh = (points.at(-1)?.t ?? 0) > Date.parse(fetchedAt) - NEST_STALE_MS;
  const all = fresh ? seriesWindows(points) : { d1: null, d7: null, d30: null };
  const moved = (days: number) => blockhousePriceMoved(series, days);
  const windows: ApyWindows = {
    d1: moved(1) && blockhousePriceMoved(series.slice(0, -1), 1) ? all.d1 : null,
    d7: moved(7) ? all.d7 : null,
    d30: moved(30) ? all.d30 : null,
    ...(all.spans
      ? {
          spans: {
            d7: moved(7) ? all.spans.d7 : null,
            d30: moved(30) ? all.spans.d30 : null,
          },
        }
      : {}),
  };
  const netApy = windows.d30;
  return {
    slug: t.slug,
    provider: 'blockhouse',
    name: t.name,
    curator: 'Royco',
    category: BLOCKHOUSE_CATEGORY.category,
    chains: [t.chainId],
    denomination: 'USD',
    tvlUsd: t.tvlUsd,
    netApy,
    apySource: netApy === null ? null : 'share-price-30d',
    apyWindows: windows,
    ...(netApy === null && points.length > 1 && !moved(30)
      ? { apyMissing: 'price-unchanged' as const }
      : {}),
    yield:
      netApy === null
        ? null
        : {
            base: netApy,
            incentives: [],
            total: netApy,
            incentivesTracked: false,
            basis: ROYCO_BASE,
            source: 'share-price-30d',
          },
    capacityUsed: null,
    ...(t.tvlUsd === null
      ? { tvlGap: t.navUsdc === null ? ('no-nav' as const) : ('no-price' as const) }
      : {}),
    ...(t.tvlUsd !== null && t.tvlUsd > 0 ? { tvlHeldInListedUsd: t.tvlUsd } : {}),
    spark: points.slice(-30).map((x) => x.nav),
    netFlows30dUsd: null,
    coverage: { progress: 1, complete: true },
    dataSource: 'on-chain',
    royco: { ...t, market, bedrockCycleSec, fetchedAt },
  };
}

const ONCHAIN_BASE =
  'Base is the realised 30-day change of the share price, read on-chain once a day, annualised and compounded by us. Fees taken in the price are already deducted.';

/** One savings token of the onchain:vaults snapshot. `all`: every reading of the same run. */
export function onchainSummary(
  r: OnchainReading,
  p: OnchainProduct,
  all: OnchainReading[],
  fetchedAt: string,
): VaultSummary {
  const points = r.history.map((h) => ({ t: h.t, nav: h.nav }));
  const windows = seriesWindows(points);
  const netApy = windows.d30;
  // Shares of other products read here that sit inside this one's TVL: a wrapper holds nothing
  // else (config `holds`), the others are balances read on-chain (`heldBy` of the held token).
  const holdsListed = all.flatMap((o) => {
    const q = onchainProduct(o.key);
    if (!q || o.key === r.key) return [];
    if (p.holds?.includes(o.key))
      return r.tvlUsd === null ? [] : [{ slug: q.key, name: q.name, usd: r.tvlUsd }];
    const h = o.heldBy?.find((x) => x.key === r.key);
    return h?.usd ? [{ slug: q.key, name: q.name, usd: h.usd }] : [];
  });
  const held = holdsListed.reduce((s, h) => s + h.usd, 0);
  return {
    slug: p.key,
    provider: p.provider,
    name: p.name,
    curator: null,
    category: p.category.value,
    chains: [p.chainId],
    denomination: denominationOfAsset(p.asset.symbol),
    tvlUsd: r.tvlUsd,
    netApy,
    apySource: netApy === null ? null : 'share-price-30d',
    apyWindows: windows,
    yield:
      netApy === null
        ? null
        : {
            base: netApy,
            incentives: [],
            total: netApy,
            incentivesTracked: false,
            basis: p.rewardsInPrice
              ? `${ONCHAIN_BASE} The share price also carries any reward programme the protocol pays into it.`
              : ONCHAIN_BASE,
            source: 'share-price-30d',
          },
    capacityUsed: null,
    ...(r.tvlUsd === null ? { tvlGap: 'no-price' as const } : {}),
    ...(held > 0 && r.tvlUsd !== null ? { tvlHeldInListedUsd: Math.min(held, r.tvlUsd) } : {}),
    spark: points.slice(-30).map((x) => x.nav),
    netFlows30dUsd: null,
    coverage: { progress: 1, complete: true },
    dataSource: 'on-chain',
    onchain: {
      ...r,
      product: p,
      liquidityAssets: r.liquidity?.assets ?? null,
      holdsListed,
      fetchedAt,
    },
  };
}

/**
 * True when a product's price series starts at our first reading (or the provider's oldest one),
 * not at the product's launch: its longest return is "since first reading", never "since launch".
 */
export const recordOnly = (v: VaultSummary) =>
  Boolean(
    v.onchain ||
    v.nest ||
    v.ember ||
    v.pareto ||
    v.wildcat ||
    v.concrete ||
    v.royco ||
    v.euler ||
    v.lagoon ||
    v.upshift ||
    v.kamino,
  );

/** TVL a product adds to a total: its own, less what is shares of other listed products. */
export const countedTvl = (v: Pick<VaultSummary, 'tvlUsd' | 'tvlHeldInListedUsd'>) =>
  v.tvlUsd === null ? null : v.tvlUsd - (v.tvlHeldInListedUsd ?? 0);

const EULER_BASE =
  'Base is the supply rate the vault pays now, from its interest rate model at current utilization, after the interest fee. It is a spot rate, not a 30-day average.';

const isoDate = (s: string | null) => (s ? s.slice(0, 10) : null);

function eulerYield(v: EulerVault, base: number, rewardsOk: boolean): VaultYield {
  const source: ApySource = v.onchainAt ? 'euler-onchain' : 'euler-api';
  const incentives: VaultIncentive[] = v.rewards.map((r) =>
    r.form === 'points'
      ? {
          name: r.token,
          form: 'points' as const,
          via: `${r.provider ?? 'campaign'}, points`,
          apy: null,
          inTotal: false,
          note: `Points campaign Euler lists for this vault${r.endsAt ? `, ends ${isoDate(r.endsAt)}` : ''}. Points have no market price, so no APR and not added to the total`,
          ...(r.url ? { url: r.url } : {}),
        }
      : {
          name: r.token,
          form: 'token' as const,
          via: `${r.provider === 'merkl' ? 'Merkl' : (r.provider ?? 'reward')} reward`,
          apy: r.apr,
          unit: 'apr' as const,
          inTotal: true,
          note: `Lend-side reward APR as Euler’s API states it, simple, not compounded${r.endsAt ? `, campaign ends ${isoDate(r.endsAt)}` : ''}`,
          ...(r.url ? { url: r.url } : {}),
        },
  );
  if (v.intrinsic)
    incentives.push({
      name: v.asset.symbol,
      form: 'token',
      via: 'native yield',
      apy: v.intrinsic.apy,
      inTotal: true,
      note: `Yield of the deposit asset itself as Euler’s API states it (${[v.intrinsic.provider, v.intrinsic.description].filter(Boolean).join(', ') || 'source not named'}). Earned by holding the asset, not paid by borrowers, so added`,
      ...(v.intrinsic.source?.startsWith('http') ? { url: v.intrinsic.source } : {}),
    });
  if (!rewardsOk)
    return {
      base,
      incentives: v.intrinsic ? incentives : [],
      total: null,
      incentivesTracked: false,
      basis: `${EULER_BASE} Euler’s rewards data failed at this snapshot, so this is not a total.`,
      source,
    };
  const added = incentives.filter((i) => i.inTotal).reduce((a, i) => a + (i.apy ?? 0), 0);
  return {
    base,
    incentives,
    total: base + added,
    incentivesTracked: true,
    basis: added
      ? `${EULER_BASE} Total adds the live reward APR and the deposit asset’s own yield as Euler states them, a simple sum.`
      : `${EULER_BASE} No live lend-side reward on this vault, so rewards count as 0.`,
    source,
  };
}

/** Euler lending vault from the snapshot. Net APY is the current supply rate. */
function eulerSummary(v: EulerVault, snap: EulerSnapshot, fetchedAt: string): VaultSummary {
  const netApy = v.supplyApy !== null && Number.isFinite(v.supplyApy) ? v.supplyApy : null;
  return {
    slug: eulerVaultSlug(v.chainId, v.address),
    provider: 'euler',
    name: v.name,
    curator: v.entity?.name ?? null,
    category: EULER_CATEGORY.category,
    chains: [v.chainId],
    denomination: denominationOfAsset(v.asset.symbol),
    tvlUsd: v.tvlUsd,
    netApy,
    apySource: netApy === null ? null : v.onchainAt ? 'euler-onchain' : 'euler-api',
    yield: netApy === null ? null : eulerYield(v, netApy, snap.rewardsOk),
    capacityUsed:
      v.supplyCap !== null && v.supplyCap > 0 && v.totalAssets !== null
        ? v.totalAssets / v.supplyCap
        : null,
    ...(v.tvlUsd === null ? { tvlGap: 'no-price' as const } : {}),
    spark: [],
    netFlows30dUsd: null,
    coverage: { progress: 1, complete: true },
    dataSource: v.onchainAt ? 'on-chain' : 'euler-api',
    euler: { ...v, fetchedAt, rewardsOk: snap.rewardsOk },
  };
}

const KAMINO_BASE =
  'Base is the growth of the tokens one vault share redeems for over about the last 30 days, annualised and compounded; it is after the vault’s fees. It is realised, not a current rate.';
const KAMINO_SERIES_CHAIN = ' Both ends of the window are our own reads of the vault on Solana.';
const kaminoSeriesMixed = (v: KaminoVault) =>
  v.series?.chainFrom
    ? ` The daily points are our own reads of the vault on Solana from ${v.series.chainFrom}; earlier days are the points Kamino’s API reported.`
    : ' The daily points so far are the ones Kamino’s API reported; our own daily reads of the vault on Solana are added from the next UTC day.';

/** ApySource of a Kamino row. */
export const kaminoApySource = (basis: KaminoFacts['apyBasis']): ApySource | null =>
  basis === 'share-price' ? 'kamino-share-price' : basis === 'api-30d' ? 'kamino-api' : null;

/**
 * Kamino's base APY: realised share growth, else its own 30-day figure less the farm and incentive
 * rewards (the farm figure is our chain read on snapshots since 2026-12-18 evening; see kaminoYield).
 */
export function kaminoBase(v: KaminoVault): {
  base: number | null;
  basis: KaminoFacts['apyBasis'];
} {
  if (v.realised) return { base: v.realised.apy, basis: 'share-price' };
  const d30 = v.apy.d30 ?? v.apy.now;
  if (d30 === null) return { base: null, basis: null };
  return { base: Math.max(0, d30 - v.incentives.farm - v.incentives.incentives), basis: 'api-30d' };
}

/** True when the farm APY in the row is our read of the farm account on Solana. */
const kaminoFarmOnchain = (v: KaminoVault) => v.farmRewards?.src === 'chain';

function kaminoYield(v: KaminoVault, base: number, apyBasis: KaminoFacts['apyBasis']): VaultYield {
  // The farm APY is read on Solana; the vault incentive APY is Kamino's API figure, so a vault the
  // API has never answered for has no complete reward figures.
  const rewardsKnown = v.api === undefined || v.api.at !== null;
  const farmChain = kaminoFarmOnchain(v);
  const incentives: VaultIncentive[] = [];
  if (v.incentives.farm > 0)
    incentives.push({
      name: 'Farm rewards',
      form: 'token',
      via: 'Kamino farm',
      apy: v.incentives.farm,
      unit: 'apr',
      inTotal: true,
      note: farmChain
        ? 'Reward APY of the vault’s farm, read on Solana: the farm’s current reward rate a year, at the reward token’s price stored on a Kamino Lend reserve, over the value of the shares staked in it; now, not a trailing average'
        : 'Reward APY on the vault’s farm as Kamino’s API states it now (apyFarmRewards), not a trailing average',
    });
  if (v.incentives.incentives > 0)
    incentives.push({
      name: 'Vault incentives',
      form: 'token',
      via: 'Kamino incentives',
      apy: v.incentives.incentives,
      unit: 'apr',
      inTotal: true,
      note: 'Incentive APY on the vault as Kamino’s API states it now (apyIncentives), not a trailing average',
    });
  const added = incentives.reduce((a, i) => a + (i.apy ?? 0), 0);
  const basis =
    apyBasis === 'api-30d'
      ? farmChain
        ? 'Under 7 days of stored history, so base is Kamino’s own 30-day APY less the farm reward APY read on Solana and the incentive APY Kamino’s API states.'
        : 'Under 7 days of stored history, so base is Kamino’s own 30-day APY less the farm and incentive rewards it states.'
      : KAMINO_BASE + (v.realised?.onchain ? KAMINO_SERIES_CHAIN : kaminoSeriesMixed(v));
  const stated = farmChain
    ? 'the farm reward APY read on Solana and the incentive APY Kamino’s API states'
    : 'the farm and incentive APY Kamino’s API states';
  return {
    base,
    incentives,
    total: base + added,
    incentivesTracked: rewardsKnown,
    basis: !rewardsKnown
      ? `${basis} Kamino’s API has not answered for this vault, so its rewards are unknown.`
      : added
        ? `${basis} Total adds ${stated} now, a simple sum.`
        : farmChain
          ? `${basis} The vault’s farm issues nothing now and Kamino’s API states no incentive, so rewards count as 0.`
          : `${basis} Kamino’s API states no farm or incentive reward for this vault now, so rewards count as 0.`,
    source: kaminoApySource(apyBasis) ?? 'kamino-api',
  };
}

/**
 * 1d and 7d tokens-per-share growth, annualised, from the vault's daily series: dated in the
 * snapshot (realised.d1/d7, null across a missing day); on older snapshots from the spark (the last
 * 30 daily points, oldest first). 30d is the headline base.
 */
function kaminoWindows(v: KaminoVault, d30: number): ApyWindows {
  if (v.realised && v.realised.d1 !== undefined && v.realised.d7 !== undefined)
    return { d1: v.realised.d1, d7: v.realised.d7, d30 };
  const spark = v.spark;
  const back = (days: number) => {
    const last = spark.at(-1);
    const first = spark.at(-1 - days);
    if (last === undefined || first === undefined || !(first > 0)) return null;
    return finiteOrNull((last / first) ** (365 / days) - 1);
  };
  return { d1: back(1), d7: back(7), d30 };
}

/**
 * Kamino Earn vault from the snapshot. Net APY is the realised 30-day APY, rewards apart. TVL is
 * the vault's AUM read on-chain at the reserve-stored oracle price (API figures on older snapshots).
 */
function kaminoSummary(v: KaminoVault, snap: KaminoSnapshot, fetchedAt: string): VaultSummary {
  const { base, basis } = kaminoBase(v);
  return {
    slug: kaminoVaultSlug(v.address),
    provider: 'kamino',
    name: v.name,
    curator: v.address === NYSA_PRIME ? 'Nysa' : null,
    category: KAMINO_CATEGORY.category,
    chains: [SOLANA_CHAIN_ID],
    denomination: 'USD',
    tvlUsd: v.tvlUsd,
    netApy: base,
    apySource: base === null ? null : kaminoApySource(basis),
    ...(base === null || basis !== 'share-price' ? {} : { apyWindows: kaminoWindows(v, base) }),
    yield: base === null ? null : kaminoYield(v, base, basis),
    capacityUsed: null,
    ...(v.tvlUsd === null ? { tvlGap: 'no-price' as const } : {}),
    spark: v.spark,
    netFlows30dUsd: null,
    coverage: { progress: 1, complete: true },
    // TVL, fees and the series are chain reads on snapshots since 2026-12-18.
    dataSource: v.chain ? 'on-chain' : 'kamino-api',
    kamino: { ...v, fetchedAt, apyBasis: basis, marketsOk: snap.marketsOk },
  };
}

/** Latest stored daily history of every listed Kamino vault. Missing or invalid is null. */
export async function loadKaminoHistory(): Promise<{
  snapshot: KaminoHistorySnapshot;
  fetchedAt: string;
} | null> {
  return loadSnapshot(KAMINO_HISTORY_SOURCE, kaminoHistorySnapshotSchema, 'KAMINO_HISTORY_FIXTURE');
}

const REWARDS_FRESH_MS = 3 * 3_600_000;

/** Latest Merkl rewards snapshot, parsed. Missing or invalid is null; this never throws. */
async function loadMerklSnapshot() {
  try {
    const r = await rows<{ payload: unknown; fetched_at: Date }>(sql`
      select payload, fetched_at from api_snapshots where source = ${MERKL_REWARDS_SOURCE}
      order by fetched_at desc limit 1`);
    if (!r[0]) return null;
    const parsed = merklRewardsSnapshotSchema.safeParse(r[0].payload);
    if (!parsed.success) return null;
    return { snapshot: parsed.data, fetchedAt: new Date(r[0].fetched_at).toISOString() };
  } catch {
    return null;
  }
}

/** Live Merkl campaigns by `${chainId}:${address}`. */
type RewardsIndex = Map<string, MerklRewardItem[]>;

function indexRewards(items: MerklRewardItem[]): RewardsIndex {
  const out: RewardsIndex = new Map();
  for (const i of items) {
    const k = merklKey(i.chainId, i.address);
    out.set(k, [...(out.get(k) ?? []), i]);
  }
  return out;
}

interface MerklMatch {
  rewards: MerklRewards;
  /** Reward APR per token, largest first, merged over campaigns. */
  byToken: { symbol: string; apr: number }[];
}

/** Several opportunities can exist for one address: their APRs add up. */
function mergeRewards(items: MerklRewardItem[], fetchedAt: string): MerklMatch | null {
  if (items.length === 0) return null;
  const top = items.toSorted((a, b) => b.aprTotal - a.aprTotal)[0]!;
  const tokens = new Map<string, { symbol: string; apr: number }>();
  for (const i of items)
    for (const t of i.byToken) {
      const prev = tokens.get(t.address);
      tokens.set(t.address, { symbol: t.symbol, apr: (prev?.apr ?? 0) + t.apr });
    }
  const ends = items.map((i) => i.endsAt).filter((e): e is number => e !== null);
  return {
    rewards: {
      apr: items.reduce((a, i) => a + i.aprTotal, 0),
      endsAt: ends.length ? Math.max(...ends) : null,
      url: top.url,
      // Native APR belongs to the underlying position, so it is not summed over opportunities.
      nativeApr: items.find((i) => i.nativeApr !== null)?.nativeApr ?? null,
      fetchedAt,
    },
    byToken: [...tokens.values()].toSorted((a, b) => b.apr - a.apr),
  };
}

const endsNote = (endsAt: number | null) =>
  endsAt ? `, campaign ends ${new Date(endsAt).toISOString().slice(0, 10)}` : '';

function merklIncentives(m: MerklMatch): VaultIncentive[] {
  const note = `Merkl reward APR, simple, not compounded${endsNote(m.rewards.endsAt)}`;
  const parts = m.byToken.length
    ? m.byToken
    : m.rewards.apr > 0
      ? [{ symbol: 'Merkl rewards', apr: m.rewards.apr }]
      : [];
  return parts
    .filter((t) => t.apr > 0)
    .map((t) => ({
      name: t.symbol,
      form: 'token' as const,
      apy: t.apr,
      unit: 'apr' as const,
      inTotal: true,
      note,
      url: m.rewards.url,
    }));
}

/**
 * The API gives each market's share of the *allocated* assets. A V2 vault can hold most of its
 * assets unallocated (Sentora x Spark RLUSD: 35M of 500M lent), so shares are restated against
 * total assets and the remainder is shown as an explicit "In vault, not lent" row.
 */
export const UNALLOCATED_ID = 'unallocated';
function withVaultShares(m: MorphoVault): MorphoVault {
  if (m.totalAssets <= 0) return m;
  const lent = m.allocations.reduce((s, a) => s + a.supplyAssets, 0);
  const allocations = m.allocations.map((a) => ({ ...a, share: a.supplyAssets / m.totalAssets }));
  const rest = m.totalAssets - lent;
  if (rest / m.totalAssets > 0.005)
    allocations.push({
      marketId: UNALLOCATED_ID,
      loanSymbol: null,
      collateralSymbol: null,
      supplyAssets: rest,
      share: rest / m.totalAssets,
      supplyCap: null,
    });
  return { ...m, allocations };
}

const MORPHO_BASE_BASIS = 'Base is the realized 30d APY from share price, after fees.';

/**
 * Share price series of a Morpho vault: the stored daily history plus the latest on-chain read,
 * which the history only takes once a day. The vault page's chart and returns card use the same.
 */
export function morphoSeries(m: MorphoVault): { t: number; nav: number }[] {
  const out = m.history.map(([t, nav]) => ({ t, nav }));
  const at = m.onchainAt ? Date.parse(m.onchainAt) : NaN;
  if (m.sharePrice !== null && Number.isFinite(at) && at > (out.at(-1)?.t ?? 0))
    out.push({ t: at, nav: m.sharePrice });
  return out;
}

/** APY windows from one series with one rule (core apy), the rule the returns card uses. */
function seriesWindows(points: { t: number; nav: number }[]): ApyWindows {
  const win = (days: number, toleranceDays?: number) => {
    const a = trailingApy(points, days, { toleranceDays });
    return a && Number.isFinite(a.apy) ? a : null;
  };
  const d1 = win(1, 0);
  const d7 = win(7);
  const d30 = win(30);
  return { d1: d1?.apy ?? null, d7: d7?.apy ?? null, d30: d30?.apy ?? null, spans: { d7, d30 } };
}

/**
 * A Morpho row read on-chain gets its windows from its share price series, like the returns card.
 * An API row keeps the API's averages.
 */
function morphoWindows(m: MorphoVault): ApyWindows {
  if (!m.onchainAt) return { d1: m.apy.d1, d7: m.apy.d7, d30: m.apy.d30 };
  return seriesWindows(morphoSeries(m));
}

/** d1, d7, d30 (and d90 from the same series) for the vault entry, on-chain rows only. */
function morphoApyFields(m: MorphoVault, w: ApyWindows): Partial<MorphoVault['apy']> {
  if (!m.onchainAt) return {};
  const d90 = trailingApy(morphoSeries(m), 90);
  return {
    d1: w.d1,
    d7: w.d7,
    d30: w.d30,
    d90: d90 && Number.isFinite(d90.apy) ? d90.apy : null,
  };
}

/** Morpho rows refreshed on-chain carry APY windows we computed; the rest carry the API's averages. */
const morphoApySource = (m: MorphoVault): ApySource =>
  m.onchainAt ? 'morpho-onchain' : 'morpho-api';

function morphoYield(
  netApy: number,
  merkl: { index: RewardsIndex; fetchedAt: string } | null,
  m: MorphoVault,
): VaultYield {
  // Merkl is where Morpho vault rewards are distributed. A stale or missing snapshot cannot tell
  // "no campaign" from "not seen", so then the total stays unmeasured.
  if (!merkl)
    return {
      base: netApy,
      incentives: [],
      total: null,
      incentivesTracked: false,
      basis: `${MORPHO_BASE_BASIS} Merkl reward data is not current, so this is not a total.`,
      source: morphoApySource(m),
    };
  const match = mergeRewards(
    merkl.index.get(merklKey(m.chainId, m.address)) ?? [],
    merkl.fetchedAt,
  );
  const incentives = match ? merklIncentives(match) : [];
  const apr = incentives.reduce((a, i) => a + (i.apy ?? 0), 0);
  return {
    base: netApy,
    incentives,
    total: netApy + apr,
    incentivesTracked: true,
    basis: match
      ? `${MORPHO_BASE_BASIS} Total adds the live Merkl reward APR, a simple sum of an APY and an APR.`
      : `${MORPHO_BASE_BASIS} No live Merkl campaign on this vault, so rewards count as 0.`,
    source: morphoApySource(m),
    ...(match ? { merkl: match.rewards } : {}),
  };
}

function morphoSummary(
  m: MorphoVault,
  merkl: { index: RewardsIndex; fetchedAt: string } | null,
): VaultSummary | null {
  // Without a USD price there is no TVL, so the $100K floor cannot be applied: not listed.
  if (m.tvlUsd === null) return null;
  const windows = morphoWindows(m);
  const netApy = windows.d30 ?? windows.d7;
  return {
    slug: morphoVaultSlug(m.chainId, m.address),
    provider: 'morpho',
    name: m.name,
    curator: m.curator.name,
    // Morpho vaults supply to over-collateralised Morpho markets.
    category: 'lending',
    chains: [m.chainId],
    denomination: denominationOfAsset(m.asset.symbol),
    tvlUsd: m.tvlUsd,
    netApy,
    apySource: netApy === null ? null : morphoApySource(m),
    apyWindows: windows,
    yield: netApy === null ? null : morphoYield(netApy, merkl, m),
    capacityUsed: null,
    spark: m.history.slice(-30).map(([, price]) => price),
    netFlows30dUsd: null,
    coverage: { progress: 1, complete: true },
    // Rows of the on-chain pipeline (see morpho-vaults-onchain).
    dataSource: m.onchainAt ? 'on-chain' : 'morpho-api',
    // The windows on the entry are the ones the headline uses, so every page reads one set.
    morpho: { ...withVaultShares(m), apy: { ...m.apy, ...morphoApyFields(m, windows) } },
  };
}

/**
 * Category of an Accountable loan with no registry entry yet, from the loan's own fields:
 * loan_implementation LOOPING, the loan_label (CREDIT or YIELD) otherwise. Accountable gives no
 * finer strategy field.
 */
function accountableFallbackCategory(l: AccountableLoan): Category {
  if (l.loan_implementation === 'LOOPING') return 'leveraged-yield';
  if (l.loan_label === 'YIELD') return 'strategy';
  return 'private-credit';
}

/** Curators credited for a vault: provider data first, then the other registry curators its name states. */
function curatorsOfVault(v: VaultSummary): Curator[] {
  const list: Curator[] = [];
  if (v.provider === 'midas') {
    for (const id of PRODUCT_CATEGORY[v.slug]?.managedBy ?? []) {
      const c = curatorById(id);
      if (c) list.push(c);
    }
  } else if (v.provider === 'lagoon') {
    for (const c of v.lagoon?.curators ?? []) list.push(resolveCurator(c.name));
  } else if (v.provider === 'upshift') {
    // Only the strategists the API names; a name in the vault title is not read.
    for (const n of v.upshift?.strategists ?? []) list.push(resolveCurator(n));
  } else if (v.provider === 'ember') {
    for (const n of v.ember?.managers ?? []) list.push(resolveCurator(n));
  } else if (v.provider === 'atoma' || v.provider === 'avant') {
    const c = curatorById(v.provider);
    if (c) list.push(c);
  } else if (v.curator) {
    list.push(resolveCurator(v.curator));
  }
  if (v.provider === 'kamino') list.push(...curatorsInName(v.name, { leading: true }));
  else if (v.provider === 'morpho' || v.provider === 'accountable')
    list.push(...curatorsInName(v.name));
  return uniqueCurators(list);
}

/** Fills curators, excluded and apyOutlier. Rankings skip excluded products; the pages keep them. */
function annotate(v: VaultSummary, nav?: NavSeries) {
  const cs = curatorsOfVault(v);
  v.curators = cs.map((c) => c.name);
  v.curator = cs[0]?.name ?? null;
  if (v.tvlUsd === null && v.netApy === null) v.excluded = 'no-data';
  if (v.netApy !== null && (v.netApy < 0 || v.netApy > 0.25)) v.apyOutlier = true;
  if (v.netApy === null) return;
  // Return since launch: the issuer's own figure where it gives one (Lagoon), else the series.
  const sinceLaunch =
    v.lagoon?.returnSinceInception ?? (nav?.fromLaunch ? returnSinceFirst(nav.points) : null);
  if (v.netApy > 0 && sinceLaunch !== null && sinceLaunch < 0) v.apyOutlier = true;
  if (nav) {
    const below = navBelowHigh(nav.points);
    if (below) v.belowHigh = below;
  }
}

const isoOrNull = (t: string | null | undefined) => {
  const ms = t ? Date.parse(t) : Number.NaN;
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
};

/** As-of of a summary's headline figures; see VaultSummary.asOf. */
function summaryAsOf(
  v: VaultSummary,
  heads: Record<number, { at: string }>,
  morphoFetchedAt: string | null,
  /** Morpho snapshot: time of the asset USD prices behind tvlUsd (not re-priced on-chain). */
  morphoPriceAsOf?: string,
  /** Time of the Chainlink USD prices that value non-USD Midas products. */
  usdPriceAt?: string | null,
): string | null {
  // Accountable read on-chain: the time of the contract reads, not of the API list.
  if (v.accountable?.onchain) return isoOrNull(v.accountable.onchain.fetchedAt);
  const facts =
    v.nest ??
    v.ember ??
    v.pareto ??
    v.wildcat ??
    v.concrete ??
    v.royco ??
    v.kamino ??
    v.lagoon ??
    v.euler ??
    v.upshift ??
    v.accountable ??
    v.atoma ??
    v.earn;
  if (facts) return isoOrNull(facts.fetchedAt);
  // As old as the price itself (a fund's valuation can be days older than the block) or the USD
  // price of the deposit asset, whichever is older.
  if (v.onchain)
    return oldest(v.onchain.priceAt ?? v.onchain.blockTime, v.onchain.assetUsd?.at) ?? null;
  // TVL is on-chain amounts times the API's USD price: as old as the older of the two.
  if (v.morpho) return oldest(v.morpho.onchainAt ?? morphoFetchedAt, morphoPriceAsOf);
  const ts = v.chains
    .map((c) => heads[c]?.at)
    .filter((t): t is string => !!t)
    .toSorted();
  // Midas TVL in BTC, ETH, XAU or EUR is priced with the Chainlink snapshot: as old as that too.
  return v.denomination !== 'USD' && v.tvlUsd !== null
    ? oldest(ts[0], usdPriceAt)
    : isoOrNull(ts[0]);
}

/** A product's daily NAV or share-price series. `fromLaunch`: its first point is the product's first. */
interface NavSeries {
  points: NavSample[];
  fromLaunch: boolean;
}

/**
 * True when a feed's answers jump by a power of ten (1,000x or more) and stay there: at least
 * `minSide` answers on both sides of the jump. Which side is the real scale cannot be told from
 * the data (mWIN: 1.0 until 2026-07-16, 1.3e5 from 2026-07-29, and 1.3 would be a 30% rise), so
 * the feed is not used. A short bad run at either end (mGLOeuro, 2 and 2) is left to dropNavOutliers.
 */
export function hasScaleShift(values: number[], minSide = 5): boolean {
  let run = 1;
  const runs: number[] = [];
  for (let i = 1; i < values.length; i++) {
    const r = values[i]! / values[i - 1]!;
    if (r >= 1e3 || r <= 1e-3) {
      runs.push(run);
      run = 1;
    } else run++;
  }
  runs.push(run);
  return runs.some((n, i) => i > 0 && n >= minSide && runs[i - 1]! >= minSide);
}

/** Chain and address of a vault whose daily share price the indexer reads into vault_tvl_daily. */
function dailyPriceKey(v: VaultSummary): string | null {
  const f = v.lagoon ?? v.euler ?? v.upshift;
  return f ? `${f.chainId}:${f.address.toLowerCase()}` : null;
}

/**
 * Daily share price of every vault the indexer reads into vault_tvl_daily (Lagoon and Euler today,
 * any provider whose rows appear later, such as Upshift) over the last 100 days, by slug. Keyed by
 * chain and address, never by provider, so a new provider's rows are picked up without a change
 * here. One query. A missing column or table gives no series rather than an error.
 */
async function loadDailySharePrices(vaults: VaultSummary[]): Promise<Map<string, NavSample[]>> {
  const out = new Map<string, NavSample[]>();
  const wanted = new Map(
    vaults.flatMap((v) => {
      const k = dailyPriceKey(v);
      return k ? [[k, v.slug] as const] : [];
    }),
  );
  if (wanted.size === 0) return out;
  try {
    const found = await rows<{
      chain_id: number;
      vault: string;
      day: string;
      share_price: string;
      decimals: number;
    }>(sql`
      select chain_id, vault, day::text as day, share_price::text as share_price,
        asset_decimals as decimals
      from vault_tvl_daily
      where share_price is not null and day >= current_date - 100
        and vault in ${sql.raw(inList([...new Set([...wanted.keys()].map((k) => k.split(':')[1]!))]))}
      order by day`);
    for (const r of found) {
      const slug = wanted.get(`${r.chain_id}:${r.vault.toLowerCase()}`);
      const v = Number(r.share_price) / 10 ** Number(r.decimals);
      if (!slug || !Number.isFinite(v) || v <= 0) continue;
      const list = out.get(slug) ?? [];
      list.push({ t: Date.parse(`${r.day}T00:00:00Z`), v });
      out.set(slug, list);
    }
  } catch {
    out.clear();
  }
  return out;
}

/**
 * Daily share price of each Accountable vault over the last 100 days: the last convertToAssets
 * sample of each UTC day (state_samples, read on-chain by the indexer), in asset units. ERC-4626
 * shares carry the asset's decimals. One query; an error gives no series.
 */
async function loadAccountableSharePrices(
  vaults: VaultSummary[],
): Promise<Map<string, NavSample[]>> {
  const out = new Map<string, NavSample[]>();
  const wanted = new Map<string, { slug: string; decimals: number }>();
  for (const v of vaults) {
    if (!v.accountable) continue;
    const p = PRODUCTS.find((x) => x.slug === v.slug);
    const c = p?.deployments
      .flatMap((d) => d.contracts.map((x) => ({ chainId: d.chainId, ...x })))
      .find((x) => x.role === 'accountable.shares');
    if (c)
      wanted.set(`${c.chainId}:${c.address.toLowerCase()}`, {
        slug: v.slug,
        decimals: v.accountable.assetDecimals,
      });
  }
  if (wanted.size === 0) return out;
  try {
    const found = await rows<{ chain_id: number; address: string; day: Date; sp: string }>(sql`
      select chain_id, address, date_trunc('day', hour) as day,
        (array_agg(share_price order by hour desc))[1]::text as sp
      from state_samples
      where share_price is not null and hour >= current_date - 100
        and address in ${sql.raw(inList([...new Set([...wanted.keys()].map((k) => k.split(':')[1]!))]))}
      group by 1, 2, 3 order by 3`);
    for (const r of found) {
      const w = wanted.get(`${r.chain_id}:${r.address.toLowerCase()}`);
      const v = w ? Number(r.sp) / 10 ** w.decimals : Number.NaN;
      if (!w || !Number.isFinite(v) || v <= 0) continue;
      const list = out.get(w.slug) ?? [];
      list.push({ t: new Date(r.day).getTime(), v });
      out.set(w.slug, list);
    }
  } catch {
    out.clear();
  }
  return out;
}

/** Sources whose netApy is itself a realised ~30-day share-price or NAV window we can check. */
const SPAN_SOURCES = new Set<ApySource>([
  'nav-30d',
  'share-price-30d',
  'nest-api',
  'ember-api',
  'morpho-onchain',
]);

/**
 * The house APY of a summary (see house-apy.ts). `series`: the daily share price we read for a
 * product whose netApy is not a realised window (Euler, Accountable, and Upshift once the indexer
 * stores its prices).
 */
function houseApyFor(v: VaultSummary, now: number, series?: NavSample[]): HouseApy | null {
  // Wildcat: the realised change of the scale factor, only for a market that is open and not
  // delinquent, and only once about 30 days of our own readings exist.
  if (v.wildcat) return v.netApy === null ? null : houseFromSeries(wildcatSeries(v.wildcat), now);
  if (v.apySource && SPAN_SOURCES.has(v.apySource))
    return houseFromSpan(v.apyWindows?.spans?.d30, now);
  if (v.apySource === 'lagoon-api' && v.lagoon)
    return houseFromStated(v.netApy, v.lagoon.window30dDays, Date.parse(v.lagoon.fetchedAt), now);
  if (v.kamino?.apyBasis === 'share-price' && v.kamino.realised)
    return houseFromStated(
      v.kamino.realised.apy,
      v.kamino.realised.days,
      Date.parse(v.kamino.fetchedAt),
      now,
    );
  // Only where netApy is not itself a share-price window: a Lagoon vault without one (too young,
  // or annualisation turned off by the issuer) gets none from our series either.
  if (v.lagoon) return null;
  if (series && series.length > 1)
    return houseFromSeries(
      series.map((p) => ({ t: p.t, nav: p.v })),
      now,
    );
  return null;
}

/** How netApy is measured, for the badge beside a provider-reported figure. */
function netApyMethodOf(v: VaultSummary, now: number): NetApyMethod | undefined {
  if (v.netApy === null) return undefined;
  const sameSource =
    (v.apySource !== null && SPAN_SOURCES.has(v.apySource)) ||
    v.apySource === 'lagoon-api' ||
    v.kamino?.apyBasis === 'share-price';
  if (sameSource && v.houseApy && v.houseApy.apy === v.netApy) return 'house';
  const d30 = v.apyWindows?.spans?.d30;
  if (sameSource && d30 && d30.apy === v.netApy && now - d30.toT > HOUSE_MAX_AGE_MS)
    return 'old-window';
  if (
    v.apySource === 'euler-api' ||
    v.apySource === 'euler-onchain' ||
    v.apySource === 'wildcat-onchain'
  )
    return 'spot';
  if (v.apySource === 'share-price-7d') return 'window-7d';
  if (v.morpho && v.apyWindows?.d30 === null) return 'window-7d';
  if (v.lagoon && (v.lagoon.window30dDays ?? 30) < HOUSE_MIN_DAYS) return 'short-window';
  if (
    v.apySource === 'share-price-30d' &&
    (v.accountable?.onchain?.window30dDays ?? 30) < HOUSE_MIN_DAYS
  )
    return 'short-window';
  return 'reported';
}

const key = (chainId: number, address: string) => `${chainId}:${address}`;

/**
 * The universe, memoised per isolate (memoized: fresh 60 s, then served stale while one
 * background load refreshes it).
 */
export async function getUniverse(): Promise<Universe> {
  await connection();
  // Data changes every few minutes at most (hourly snapshots, indexer heads): fresh for 2 min,
  // served stale while refreshing for up to 30, shared between isolates.
  return memoized('getUniverse', loadUniverse, 2 * 60_000, 30 * 60_000, { shared: true });
}

async function loadUniverse(): Promise<Universe> {
  const db = getDb();
  // Only products Midas lists on midas.app: white-label and retired ones are not public (see public-products.ts).
  const midas = PRODUCTS.filter((p) => p.provider === 'midas' && isPublicProduct(p.slug));
  const tokens = midas.flatMap((p) => contractsOf(p, 'midas.token'));
  const feeds = midas.flatMap((p) => contractsOf(p, 'midas.feed'));
  const tokenAddrs = tokens.map((t) => t.address);
  const feedAddrs = feeds.map((f) => f.address);
  const atomaProducts = PRODUCTS.filter((p) => p.provider === 'atoma');
  const atomaAddrs = atomaProducts
    .flatMap((p) => contractsOf(p, 'atoma.shares'))
    .map((c) => c.address);

  const [
    supplyRows,
    navDaily,
    sourceRows,
    stateRows,
    snapRows,
    priceRows,
    merklSnap,
    aaveSnap,
    atomaSnap,
    lagoonSnap,
    eulerSnap,
    kaminoSnap,
    upshiftSnap,
    nestSnap,
    emberSnap,
    paretoSnap,
    wildcatSnap,
    concreteSnap,
    blockhouseSnap,
    onchainSnap,
    accountableSnap,
    atomaNav,
    atomaFlows,
  ] = await Promise.all([
    // End-of-UTC-day supply written by the indexer: one row per day since the first mint, so a
    // dense range scan on the primary key instead of summing raw_logs on every request.
    rows<{
      chain_id: number;
      address: string;
      day: Date;
      supply: string;
      minted: string;
      burned: string;
    }>(sql`
        select chain_id, address, day, supply, minted, burned
        from daily_supply
        where address in ${sql.raw(inList(tokenAddrs))}
        order by day`),
    rows<{ chain_id: number; address: string; day: Date; nav: string }>(sql`
        select chain_id, address, date_trunc('day', block_time) as day,
          (array_agg((args->>'data')::numeric order by block_number desc, log_index desc))[1] as nav
        from raw_logs
        where event = 'AnswerUpdated' and address in ${sql.raw(inList(feedAddrs))}
        group by 1, 2, 3 order by 3`),
    db.select().from(sources),
    db.select().from(pipelineState),
    rows<{
      payload: { items: AccountableLoan[]; private_items?: AccountableLoan[] };
      fetched_at: Date;
    }>(sql`
        select payload, fetched_at from api_snapshots where source = 'accountable'
        order by fetched_at desc limit 1`),
    rows<{ payload: Record<string, { usd: number }>; fetched_at: Date }>(sql`
        select payload, fetched_at from api_snapshots where source = 'chainlink' order by fetched_at desc limit 1`),
    loadMerklSnapshot(),
    loadAaveSnapshot(),
    loadSnapshot(ATOMA_VAULTS_SOURCE, atomaSnapshotSchema, 'ATOMA_VAULTS_FIXTURE'),
    loadSnapshot(LAGOON_VAULTS_SOURCE, lagoonSnapshotSchema, 'LAGOON_VAULTS_FIXTURE'),
    loadSnapshot(EULER_VAULTS_SOURCE, eulerSnapshotSchema, 'EULER_VAULTS_FIXTURE'),
    loadSnapshot(KAMINO_VAULTS_SOURCE, kaminoSnapshotSchema, 'KAMINO_VAULTS_FIXTURE'),
    loadSnapshot(UPSHIFT_VAULTS_SOURCE, upshiftSnapshotSchema, 'UPSHIFT_VAULTS_FIXTURE'),
    loadSnapshot(NEST_VAULTS_SOURCE, nestSnapshotSchema, 'NEST_VAULTS_FIXTURE'),
    loadSnapshot(EMBER_VAULTS_SOURCE, emberSnapshotSchema, 'EMBER_VAULTS_FIXTURE'),
    loadSnapshot(PARETO_VAULTS_SOURCE, paretoSnapshotSchema, 'PARETO_VAULTS_FIXTURE'),
    loadSnapshot(WILDCAT_MARKETS_SOURCE, wildcatSnapshotSchema, 'WILDCAT_MARKETS_FIXTURE'),
    loadSnapshot(CONCRETE_VAULTS_SOURCE, concreteSnapshotSchema, 'CONCRETE_VAULTS_FIXTURE'),
    loadSnapshot(BLOCKHOUSE_VAULTS_SOURCE, blockhouseSnapshotSchema, 'BLOCKHOUSE_VAULTS_FIXTURE'),
    loadSnapshot(ONCHAIN_VAULTS_SOURCE, onchainSnapshotSchema, 'ONCHAIN_VAULTS_FIXTURE'),
    loadSnapshot(
      ACCOUNTABLE_VAULTS_SOURCE,
      accountableVaultsSnapshotSchema,
      'ACCOUNTABLE_VAULTS_FIXTURE',
    ),
    // Atoma NAV per share as posted on-chain (TotalAssetsUpdated, 1e12 = 1 USDC), last per day.
    rows<{ address: string; day: Date; nav: string }>(sql`
        select address, date_trunc('day', block_time) as day,
          (array_agg((args->>'navPerShare')::numeric order by block_number desc, log_index desc))[1] as nav
        from raw_logs
        where event = 'TotalAssetsUpdated' and address in ${sql.raw(inList(atomaAddrs))}
        group by 1, 2 order by 2`).catch(() => []),
    // Atoma net share mints over 30 days (12-decimal shares), from derive's daily supply.
    rows<{ address: string; net: string }>(sql`
        select address, sum(minted::numeric - burned::numeric) as net
        from daily_supply
        where address in ${sql.raw(inList(atomaAddrs))} and day > now() - interval '30 days'
        group by 1`).catch(() => []),
  ]);

  const heads: Universe['heads'] = {};
  for (const s of stateRows) {
    const m = s.metadata as { finalized?: number; at?: string };
    if (s.name.startsWith('chain:') && m.finalized) {
      heads[Number(s.name.slice(6))] = { finalized: m.finalized, at: m.at ?? '' };
    }
  }

  const prices: Record<string, number> = { USD: 1 };
  for (const [sym, v] of Object.entries(priceRows[0]?.payload ?? {})) prices[sym] = v.usd;

  // Coverage per contract.
  const progressOf = new Map<string, number>();
  for (const s of sourceRows) {
    const head = heads[s.chainId]?.finalized;
    const p = head ? (s.syncedTo - s.startBlock + 1) / Math.max(1, head - s.startBlock + 1) : 0;
    progressOf.set(key(s.chainId, s.address), Math.max(0, Math.min(1, p)));
  }
  const coverageOf = (product: Product): Coverage => {
    const ps = product.deployments.flatMap((d) =>
      d.contracts.map((c) => progressOf.get(key(d.chainId, c.address.toLowerCase())) ?? 0),
    );
    const progress = ps.length ? Math.min(...ps) : 0;
    return { progress, complete: progress >= 0.9999 };
  };

  // Daily series keyed by contract.
  const supplyByToken = new Map<string, { day: number; supply: number; net: number }[]>();
  for (const r of supplyRows) {
    const k = key(r.chain_id, r.address);
    const list = supplyByToken.get(k) ?? [];
    list.push({
      day: new Date(r.day).getTime(),
      supply: Number(r.supply) / 1e18,
      net: (Number(r.minted) - Number(r.burned)) / 1e18,
    });
    supplyByToken.set(k, list);
  }
  const navByFeed = new Map(
    [...groupDaily(navDaily, (r) => Number(r.nav) / 10 ** MIDAS_FEED_DECIMALS)].map(
      ([k, series]) => [
        k,
        // A sustained power-of-ten jump has no knowable right scale: no NAV, so no TVL or APY.
        hasScaleShift(series.map((p) => p.v)) ? [] : dropNavOutliers(series, (p) => p.v).kept,
      ],
    ),
  );

  const now = Date.now();
  const historyByDay = new Map<number, number>();
  const vaults: VaultSummary[] = [];
  const navSeriesOf = new Map<string, NavSeries>();

  for (const p of midas) {
    const denomination = denominationOf(p.name);
    const price = prices[denomination] ?? null;
    let tvl = 0;
    let flows = 0;
    let hasData = false;
    let navSeries: { day: number; v: number }[] = [];

    for (const d of p.deployments) {
      const token = contractsOf({ ...p, deployments: [d] }, 'midas.token')[0];
      const feed = contractsOf({ ...p, deployments: [d] }, 'midas.feed')[0];
      if (!token || !feed) continue;
      const supply = supplyByToken.get(key(d.chainId, token.address)) ?? [];
      const nav = navByFeed.get(key(d.chainId, feed.address)) ?? [];
      if (nav.length === 0) continue;
      if (navSeries.length === 0 || d.chainId === 1) navSeries = nav;
      hasData = true;

      // Walk days: end-of-day supply × last known NAV. Days before the first mint hold 0; a day
      // after the last stored row keeps the last supply.
      let cum = 0;
      let ni = 0;
      let si = 0;
      let lastNav = nav[0]!.v;
      const start = Math.min(supply[0]?.day ?? now, nav[0]!.day);
      for (let day = start; day <= now; day += DAY) {
        while (ni < nav.length && nav[ni]!.day <= day) lastNav = nav[ni++]!.v;
        let net = 0;
        while (si < supply.length && supply[si]!.day <= day) {
          cum = supply[si]!.supply;
          if (supply[si]!.day === day) net = supply[si]!.net;
          si++;
        }
        if (price !== null && cum > 0) {
          historyByDay.set(day, (historyByDay.get(day) ?? 0) + cum * lastNav * price);
        }
        if (day > now - 30 * DAY) flows += net * lastNav * (price ?? 0);
      }
      tvl += cum * lastNav * (price ?? 0);
    }

    const coverage = coverageOf(p);
    if (coverage.complete && navSeries.length > 1)
      navSeriesOf.set(p.slug, {
        points: navSeries.map((n) => ({ t: n.day, v: n.v })),
        fromLaunch: true,
      });
    const latest = navSeries.at(-1);
    // Same windows as the returns card (core apy, 3-day tolerance at the window start), so the
    // headline and "30-day APY" there are one number. A sparse feed with no NAV update near 30 days
    // back gets no APY rather than a longer window labelled 30d. A feed whose newest update is
    // older than 30 days is stale: no APY either.
    const fresh = latest !== undefined && latest.day > now - 30 * DAY;
    const midasWindows = fresh
      ? seriesWindows(afterLastRebase(navSeries.map((n) => ({ t: n.day, nav: n.v }))).series)
      : null;
    const netApy = midasWindows?.d30 ?? null;

    vaults.push({
      slug: p.slug,
      provider: 'midas',
      name: p.name,
      curator: null,
      category: p.category,
      chains: p.deployments.map((d) => d.chainId),
      denomination,
      tvlUsd: hasData && price !== null && coverage.complete ? tvl : null,
      netApy: coverage.complete ? netApy : null,
      apySource: coverage.complete && netApy !== null ? 'nav-30d' : null,
      ...(coverage.complete && hasData
        ? midasWindows
          ? {
              apyWindows: midasWindows,
              ...(netApy === null ? { apyMissing: 'no-30d-observation' as const } : {}),
            }
          : {
              // Stale feed: the card shows no window either, so it and the headline agree.
              apyWindows: { d1: null, d7: null, d30: null, spans: { d7: null, d30: null } },
              apyMissing: 'stale-nav' as const,
            }
        : {}),
      yield:
        coverage.complete && netApy !== null
          ? {
              base: netApy,
              incentives: [],
              total: null,
              basis:
                'Base yield is the 30d NAV change. Incentives are not tracked for Midas, so this is not a total.',
              incentivesTracked: false,
              source: 'nav-30d',
            }
          : null,
      capacityUsed: null,
      ...(hasData && price !== null && coverage.complete
        ? {}
        : {
            tvlGap: !coverage.complete
              ? ('backfill' as const)
              : !hasData
                ? ('no-nav' as const)
                : ('no-price' as const),
          }),
      spark: coverage.complete ? lastDays(navSeries, 30) : [],
      netFlows30dUsd: hasData && coverage.complete ? flows : null,
      coverage,
      dataSource: 'on-chain',
    });
  }

  const snapshot = snapRows[0];
  // Only what Accountable's app shows: private_items and rows flagged not visible are dropped.
  const loans = snapshot ? snapshot.payload.items.filter(isPublicLoan) : [];
  const hidden = [
    ...PRODUCTS.filter((p) => !isPublicProduct(p.slug)).map((p) => p.slug),
    ...[
      ...(snapshot?.payload.items ?? []).filter((l) => !isPublicLoan(l)),
      ...(snapshot?.payload.private_items ?? []),
    ].map((l) => `accountable-${l.id}`),
  ];
  for (const l of loans.filter((x) => (V0_CHAINS as readonly number[]).includes(x.chain_id))) {
    const product = PRODUCTS.find((p) => p.slug === `accountable-${l.id}`);
    const tvlAsset = l.tvl;
    // The share vault's reads, by its address (a discovered vault carries the API id too).
    const shares = (l as { shares_address?: string | null }).shares_address?.toLowerCase();
    const oc =
      accountableSnap?.snapshot.items.find(
        (x) => x.chainId === l.chain_id && (x.shares === shares || x.id === l.id),
      ) ?? null;
    if (oc) {
      vaults.push(
        accountableOnchainSummary(
          l,
          oc,
          product,
          product ? coverageOf(product) : { progress: 0, complete: false },
          snapshot!.fetched_at,
          accountableSnap!.fetchedAt,
        ),
      );
      continue;
    }
    vaults.push({
      slug: `accountable-${l.id}`,
      provider: 'accountable',
      name: l.loan_name.trim(),
      curator: l.company_name,
      category: product?.category ?? accountableFallbackCategory(l),
      chains: [l.chain_id],
      denomination: denominationOfAsset(l.asset_symbol),
      tvlUsd: num(l.tvl_in_usd),
      netApy: l.net_apy === null ? null : l.net_apy / 100,
      apySource: 'accountable-api',
      yield:
        l.net_apy === null
          ? null
          : { ...yieldBreakdown(l), incentivesTracked: true, source: 'accountable-api' },
      capacityUsed: l.capacity && tvlAsset !== null ? tvlAsset / l.capacity : null,
      ...(num(l.tvl_in_usd) === null ? { tvlGap: 'no-price' as const } : {}),
      spark: [],
      netFlows30dUsd: null,
      coverage: product ? coverageOf(product) : { progress: 0, complete: false },
      dataSource: 'accountable-api',
      accountable: accountableFacts(l, snapshot!.fetched_at, null),
    });
  }

  const morphoSnap = await loadMorphoSnapshot();
  const rewardsFresh =
    merklSnap !== null && now - new Date(merklSnap.fetchedAt).getTime() < REWARDS_FRESH_MS;
  const rewards = merklSnap ? indexRewards(merklSnap.snapshot.items) : null;
  const merkl =
    merklSnap && rewards && rewardsFresh
      ? { index: rewards, fetchedAt: merklSnap.fetchedAt }
      : null;
  const morphoSeries: Universe['morphoSeries'] = [];
  for (const m of morphoSnap?.snapshot.vaults ?? []) {
    if (!(V0_CHAINS as readonly number[]).includes(m.chainId)) continue;
    const summary = morphoSummary(m, merkl);
    if (summary) {
      vaults.push(summary);
      // The snapshot carries 90 daily points; they start at launch only for a younger vault.
      if (m.history.length > 1)
        navSeriesOf.set(summary.slug, {
          points: m.history.map(([t, v]) => ({ t, v })),
          fromLaunch: m.createdAt !== null && m.history[0]![0] - m.createdAt <= 2 * DAY,
        });
    }
    if (summary) {
      if ((m.asset.priceUsd ?? 0) > 0)
        morphoSeries.push({
          chainId: m.chainId,
          address: m.address.toLowerCase(),
          priceUsd: m.asset.priceUsd!,
          totalAssets: m.totalAssets,
          daily: m.tvlHistory,
        });
    }
  }
  if (merkl) applyMerklToTokens(vaults, merkl);
  for (const e of aaveSnap?.snapshot.earn ?? []) {
    if (e.protocol === 'avant')
      vaults.push(avantSummary(e, aaveSnap!.snapshot, aaveSnap!.fetchedAt));
  }
  for (const a of atomaSnap?.snapshot.vaults ?? []) {
    const addr = a.address.toLowerCase();
    const product = atomaProducts.find((p) => p.slug === a.slug);
    // Spark and flows come from the own indexer, and only once its backfill is complete.
    const indexed = product ? coverageOf(product).complete : false;
    const net = atomaFlows.find((r) => r.address === addr)?.net;
    if (indexed)
      navSeriesOf.set(a.slug, {
        points: atomaNav
          .filter((r) => r.address === addr)
          .map((r) => ({ t: new Date(r.day).getTime(), v: Number(r.nav) / 1e12 })),
        fromLaunch: true,
      });
    vaults.push(
      atomaSummary(a, atomaSnap!.snapshot, atomaSnap!.fetchedAt, {
        spark: indexed
          ? atomaNav
              .filter((r) => r.address === addr && new Date(r.day).getTime() > now - 31 * DAY)
              .map((r) => Number(r.nav) / 1e12)
          : [],
        flows: indexed && net !== undefined ? (Number(net) / 1e12) * a.sharePrice : null,
      }),
    );
  }
  for (const l of lagoonSnap?.snapshot.vaults ?? []) {
    if (!(LAGOON_CHAINS as readonly number[]).includes(l.chainId)) continue;
    vaults.push(lagoonSummary(l, lagoonSnap!.fetchedAt));
  }
  for (const e of eulerSnap?.snapshot.vaults ?? []) {
    if (!(EULER_CHAINS as readonly number[]).includes(e.chainId)) continue;
    vaults.push(eulerSummary(e, eulerSnap!.snapshot, eulerSnap!.fetchedAt));
  }

  for (const k of kaminoSnap?.snapshot.vaults ?? []) {
    vaults.push(kaminoSummary(k, kaminoSnap!.snapshot, kaminoSnap!.fetchedAt));
  }

  for (const u of upshiftSnap?.snapshot.vaults ?? []) {
    const v = upshiftSummary(u, upshiftSnap!.fetchedAt);
    vaults.push(v);
    const series = upshiftSeries(u);
    if (series.length > 1)
      navSeriesOf.set(v.slug, {
        points: series.map(([t, nav]) => ({ t, v: nav })),
        fromLaunch: false,
      });
  }

  const nestListed = new Set((nestSnap?.snapshot.vaults ?? []).map((n) => n.slug));
  for (const raw of nestSnap?.snapshot.vaults ?? []) {
    const n = { ...raw, history: nestClosedDays(raw.history, nestSnap!.fetchedAt) };
    const v = nestSummary(
      n,
      nestSnap!.fetchedAt,
      nestListed,
      nestSnap!.snapshot.apiFetchedAt === undefined
        ? nestSnap!.fetchedAt
        : nestSnap!.snapshot.apiFetchedAt,
    );
    vaults.push(v);
    navSeriesOf.set(v.slug, {
      points: n.history.map(([t, nav]) => ({ t, v: nav })),
      fromLaunch: false,
    });
  }

  const emberListed = new Set((emberSnap?.snapshot.vaults ?? []).map((e) => e.symbol));
  for (const e of emberSnap?.snapshot.vaults ?? []) {
    const v = emberSummary(e, emberSnap!.fetchedAt, emberListed);
    vaults.push(v);
    navSeriesOf.set(v.slug, {
      points: (emberUsesOnchain(e) ? emberOnchainSeries(e) : e.history).map(([t, nav]) => ({
        t,
        v: nav,
      })),
      fromLaunch: false,
    });
  }

  for (const e of paretoSnap?.snapshot.vaults ?? []) {
    const v = paretoSummary(e, paretoSnap!.fetchedAt);
    vaults.push(v);
    navSeriesOf.set(v.slug, {
      points: e.history.map(([t, nav]) => ({ t, v: nav })),
      fromLaunch: false,
    });
  }

  for (const m of wildcatSnap?.snapshot.markets ?? []) {
    const v = wildcatSummary(m, wildcatSnap!.fetchedAt);
    vaults.push(v);
    navSeriesOf.set(v.slug, {
      points: m.history.map(([t, f]) => ({ t, v: f })),
      fromLaunch: false,
    });
  }

  for (const e of concreteSnap?.snapshot.vaults ?? []) {
    const v = concreteSummary(e, concreteSnap!.fetchedAt);
    vaults.push(v);
    navSeriesOf.set(v.slug, {
      points: e.history.map(([t, nav]) => ({ t, v: nav })),
      fromLaunch: false,
    });
  }

  // Blockhouse: the Bedrock vault (a Pareto vault) and the two Royco tranches over its shares.
  if (blockhouseSnap?.snapshot.base) {
    const b = blockhouseSnap.snapshot.base;
    vaults.push(paretoSummary(b, blockhouseSnap.fetchedAt, 'blockhouse'));
    navSeriesOf.set(b.slug, {
      points: b.history.map(([t, nav]) => ({ t, v: nav })),
      fromLaunch: false,
    });
  }
  const bedrockEpoch = blockhouseSnap?.snapshot.base?.epoch;
  const bedrockCycleSec =
    bedrockEpoch?.durationSec != null
      ? bedrockEpoch.durationSec + (bedrockEpoch.bufferSec ?? 0)
      : null;
  for (const t of blockhouseSnap?.snapshot.tranches ?? []) {
    vaults.push(
      roycoSummary(t, blockhouseSnap!.snapshot.market, bedrockCycleSec, blockhouseSnap!.fetchedAt),
    );
    navSeriesOf.set(t.slug, {
      points: t.history.map(([at, nav]) => ({ t: at, v: nav })),
      fromLaunch: false,
    });
  }

  for (const r of onchainSnap?.snapshot.products ?? []) {
    const p = onchainProduct(r.key);
    // A failed read leaves no supply or price: nothing to show.
    if (!p || r.tvlAsset === null) continue;
    vaults.push(onchainSummary(r, p, onchainSnap!.snapshot.products, onchainSnap!.fetchedAt));
    navSeriesOf.set(p.key, {
      points: r.history.map((h) => ({ t: h.t, v: h.nav })),
      fromLaunch: false,
    });
  }

  // Daily share prices read on-chain (Lagoon, Euler and any provider the indexer adds to
  // vault_tvl_daily; Accountable from state_samples): NAV facts, the 30d sparkline where the
  // provider gives none, and the house APY where netApy is not a realised window.
  const [dailyPrices, accountablePrices] = await Promise.all([
    loadDailySharePrices(vaults),
    loadAccountableSharePrices(vaults),
  ]);
  const sharePrices = new Map([...dailyPrices, ...accountablePrices]);
  // A series the provider's own snapshot carries (Upshift's on-chain reads) stays: its netApy is
  // measured on it, and the returns card must use the same one.
  for (const [slug, points] of sharePrices)
    if (!navSeriesOf.has(slug)) navSeriesOf.set(slug, { points, fromLaunch: false });

  for (const v of vaults) {
    // Upshift: the on-chain series in its snapshot when there is one (vault_tvl_daily otherwise).
    const series =
      (v.upshift ? navSeriesOf.get(v.slug)?.points : undefined) ?? sharePrices.get(v.slug);
    if (series && v.spark.length === 0)
      v.spark = series
        .filter((p) => p.t > now - 31 * DAY)
        .slice(-30)
        .map((p) => p.v);
    v.houseApy = houseApyFor(v, now, series);
    const method = netApyMethodOf(v, now);
    if (method) v.netApyMethod = method;
    annotate(v, navSeriesOf.get(v.slug));
    const at = summaryAsOf(
      v,
      heads,
      morphoSnap?.fetchedAt ?? null,
      morphoSnap?.snapshot.priceAsOf,
      priceRows[0] ? new Date(priceRows[0].fetched_at).toISOString() : null,
    );
    if (at) v.asOf = at;
  }

  const tvlHistory = [...historyByDay.entries()]
    .map(([day, usd]) => ({ day, usd }))
    .toSorted((a, b) => a.day - b.day);

  return {
    // Largest first; products still backfilling (TVL unknown) sort last.
    vaults: vaults.toSorted((a, b) => (b.tvlUsd ?? -1) - (a.tvlUsd ?? -1)),
    tvlHistory,
    hidden,
    morphoSeries,
    rewardsFetchedAt: merklSnap?.fetchedAt ?? null,
    rewardsFresh,
    prices,
    heads,
    accountableFetchedAt: snapshot ? new Date(snapshot.fetched_at).toISOString() : null,
    accountableOnchainAt: accountableSnap?.fetchedAt ?? null,
    morphoFetchedAt: morphoSnap?.fetchedAt ?? null,
    aave: aaveSnap,
    atoma: atomaSnap,
    lagoon: lagoonSnap,
    euler: eulerSnap,
    kamino: kaminoSnap,
    upshift: upshiftSnap,
    nest: nestSnap,
    ember: emberSnap,
    pareto: paretoSnap,
    wildcat: wildcatSnap,
    concrete: concreteSnap,
    blockhouse: blockhouseSnap,
    onchain: onchainSnap,
    updatedAt: new Date(now).toISOString(),
    now,
  };
}

/**
 * Merkl rewards on Midas and Accountable tokens.
 *
 * Accountable: its API already lists the same Merkl rewards (rewards_apy_boost, source MERKL) and
 * decides per vault whether net_apy contains them (is_rewards_included, excluded_from_apy). A
 * Merkl match is therefore not added to the total; only a token Accountable does not list is
 * added, as a line outside the total.
 * Midas: no other incentive source, so a match is counted: base plus the Merkl reward APR.
 */
function applyMerklToTokens(
  vaults: VaultSummary[],
  merkl: { index: RewardsIndex; fetchedAt: string },
) {
  for (const v of vaults) {
    if (v.provider === 'morpho' || !v.yield) continue;
    const product = PRODUCTS.find((p) => p.slug === v.slug);
    if (!product) continue;
    const roles =
      v.provider === 'midas' ? ['midas.token'] : ['accountable.shares', 'accountable.loan'];
    const matches = roles
      .flatMap((r) => contractsOf(product, r))
      .map((c) => mergeRewards(merkl.index.get(key(c.chainId, c.address)) ?? [], merkl.fetchedAt))
      .filter((m): m is MerklMatch => m !== null && m.rewards.apr > 0)
      .toSorted((a, b) => b.rewards.apr - a.rewards.apr);
    const match = matches[0];
    if (!match) continue;

    if (v.provider === 'midas') {
      const incentives = merklIncentives(match);
      const base = v.yield.base;
      v.yield = {
        ...v.yield,
        incentives,
        total: base === null ? null : base + match.rewards.apr,
        incentivesTracked: true,
        basis:
          'Base is the 30d NAV change, annualised. Total adds the live Merkl reward APR, a simple sum of an APY and an APR. Midas programmes outside Merkl are not tracked.',
        merkl: match.rewards,
      };
      continue;
    }

    const listed = new Set(v.yield.incentives.map((i) => i.name.toLowerCase()));
    const extra: VaultIncentive[] = match.byToken
      .filter((t) => t.apr > 0 && !listed.has(t.symbol.toLowerCase()))
      .map((t) => ({
        name: t.symbol,
        form: 'token',
        apy: t.apr,
        unit: 'apr',
        inTotal: false,
        note: v.accountable?.onchain
          ? 'Merkl reward APR, paid outside the share price, not added'
          : 'Merkl reward APR, not in Accountable net APY',
        url: match.rewards.url,
      }));
    v.yield = {
      ...v.yield,
      incentives: [...v.yield.incentives, ...extra],
      basis: v.accountable?.onchain
        ? `${v.yield.basis} Merkl lists a campaign on this vault; its rewards are listed with Accountable’s.`
        : `${v.yield.basis} Merkl lists a campaign on this vault; Accountable already reports its rewards, so Merkl is not added a second time.`,
      merkl: match.rewards,
    };
  }
}

/**
 * Accountable's facts of one loan. Where the share vault, the loan or its FeeManager was read
 * (accountable:vaults), capacity, performance fee, permission level, pause and the term dates are
 * those reads; the rest (name, borrower, verification level, the deposit flag) is the API's.
 */
function accountableFacts(
  l: AccountableLoan,
  fetchedAt: Date,
  onchain: AccountableFacts['onchain'],
): AccountableFacts {
  const fields: AccountableOnchainField[] = [];
  const pick = <T>(field: AccountableOnchainField, chain: T | null | undefined, api: T | null) => {
    if (chain === null || chain === undefined) return api;
    fields.push(field);
    return chain;
  };
  const terms = onchain?.terms ?? null;
  const iso = (t: number | null) => (t === null ? null : new Date(t * 1000).toISOString());
  // The API states these times as unix seconds (numbers), though typed as strings.
  const apiTime = (t: string | number | null) => (typeof t === 'number' ? iso(t) : t);
  if (terms) fields.push('maturesAt', 'depositClosesAt');
  return {
    id: l.id,
    implementation: l.loan_implementation,
    assetSymbol: l.asset_symbol,
    assetDecimals: l.asset_decimals,
    apy7d: l.apy_7d === null ? null : l.apy_7d / 100,
    apy30d: l.apy_30d === null ? null : l.apy_30d / 100,
    performanceFee: pick(
      'performanceFee',
      onchain?.fees?.performance,
      l.performance_fee === null ? null : l.performance_fee / 1_000_000,
    ),
    totalReturn: l.total_return_all === null ? null : l.total_return_all / 100,
    capacity: pick(
      'capacity',
      onchain?.capacity,
      l.capacity === null ? null : l.capacity / 10 ** l.asset_decimals,
    ),
    tvlAsset: onchain ? onchain.tvlAsset : l.tvl === null ? null : l.tvl / 10 ** l.asset_decimals,
    permissionLevel: pick('permissionLevel', onchain?.permissionLevel, l.permissionLevel),
    canDeposit: l.can_deposit,
    isPaused: pick('isPaused', terms?.paused, l.is_paused),
    // A loan whose terms were read: its dates are the contract's, none when it sets none.
    maturesAt: terms ? iso(terms.maturityAt) : apiTime(l.matures_at),
    depositClosesAt: terms ? iso(terms.depositClosesAt) : apiTime(l.deposit_closes_at),
    verificationLevel: l.verification_level,
    fetchedAt: new Date(fetchedAt).toISOString(),
    onchain,
    onchainFields: fields,
  };
}

const ACCOUNTABLE_ONCHAIN_BASE =
  'Base is the change of the vault’s share price over about 30 days, read from the share contract (convertToAssets) against our daily on-chain reading, compounded to a year over the real window, after the vault’s fees.';

/**
 * Yield of an Accountable vault read on-chain: the realised share-price change. Points and token
 * rewards Accountable lists are paid outside the share price: listed, never added, so the total
 * is the headline.
 */
function accountableOnchainYield(l: AccountableLoan, oc: AccountableOnchain, base: number) {
  const days = oc.window30dDays;
  const young = days !== null && days < 29.5;
  const incentives: VaultIncentive[] = yieldBreakdown(l).incentives.map((i) => ({
    ...i,
    inTotal: false,
    note: `${i.note ?? (i.form === 'points' ? 'Points programme' : 'Token reward')}. Paid outside the share price, not added`,
  }));
  return {
    base,
    incentives,
    total: base,
    incentivesTracked: true,
    basis: `${ACCOUNTABLE_ONCHAIN_BASE}${young ? ` The vault is younger than 30 days, so the window starts at its first daily reading, ${Math.round(days)} days ago.` : ''} Incentives Accountable lists are paid outside the share price, so they are shown apart and not added.`,
    source: 'share-price-30d' as const,
  } satisfies VaultYield;
}

/**
 * Accountable vault with its share contract read (accountable:vaults). TVL is supply times share
 * price at our USD price of the asset; without one, the API's USD figure stays. Net APY is the
 * realised 30-day share-price change; without a window of at least seven days (a new vault, or
 * none of our daily readings yet) Accountable's net APY stays, with its own source.
 */
function accountableOnchainSummary(
  l: AccountableLoan,
  oc: AccountableOnchain,
  product: (typeof PRODUCTS)[number] | undefined,
  coverage: Coverage,
  apiFetchedAt: Date,
  fetchedAt: string,
): VaultSummary {
  const realised = oc.apy30d !== null && Number.isFinite(oc.apy30d) ? oc.apy30d : null;
  const apiNet = l.net_apy === null ? null : l.net_apy / 100;
  const tvlUsd = oc.tvlUsd ?? num(l.tvl_in_usd);
  const capacity =
    oc.capacity ?? (l.capacity === null ? null : l.capacity / 10 ** l.asset_decimals);
  const toT = oc.blockTime * 1000;
  const span = (apy: number | null, ret: number | null, d: number | null): Apy | null =>
    apy === null || ret === null || d === null
      ? null
      : { apy, cumulative: ret, actualDays: d, fromT: toT - d * DAY, toT };
  return {
    slug: `accountable-${l.id}`,
    provider: 'accountable',
    name: l.loan_name.trim(),
    curator: l.company_name,
    category: product?.category ?? accountableFallbackCategory(l),
    chains: [l.chain_id],
    denomination: denominationOfAsset(l.asset_symbol),
    tvlUsd,
    netApy: realised ?? apiNet,
    apySource: realised !== null ? 'share-price-30d' : 'accountable-api',
    ...(realised !== null
      ? {
          apyWindows: {
            d1: null,
            d7: oc.apy7d,
            d30: realised,
            spans: {
              d7: span(oc.apy7d, oc.return7d, oc.window7dDays),
              d30: span(realised, oc.return30d, oc.window30dDays),
            },
          },
        }
      : {}),
    yield:
      realised !== null
        ? accountableOnchainYield(l, oc, realised)
        : apiNet === null
          ? null
          : { ...yieldBreakdown(l), incentivesTracked: true, source: 'accountable-api' },
    capacityUsed: capacity ? oc.tvlAsset / capacity : null,
    ...(tvlUsd === null ? { tvlGap: 'no-price' as const } : {}),
    spark: [],
    netFlows30dUsd: null,
    coverage,
    dataSource: 'on-chain',
    accountable: accountableFacts(l, apiFetchedAt, { ...oc, fetchedAt }),
  };
}

interface AccountableLoan {
  id: number;
  loan_name: string;
  loan_implementation: string;
  loan_label?: string | null;
  chain_id: number;
  company_name: string | null;
  asset_symbol: string;
  asset_decimals: number;
  tvl: number | null;
  tvl_in_usd: number | null;
  capacity: number | null;
  net_apy: number | null;
  apy_7d: number | null;
  apy_30d: number | null;
  performance_fee: number | null;
  apy?: number | null;
  is_rewards_included?: boolean | null;
  all_points_apy_boost?: Parameters<typeof yieldBreakdown>[0]['all_points_apy_boost'];
  rewards_apy_boost?: Parameters<typeof yieldBreakdown>[0]['rewards_apy_boost'];
  total_return_all: number | null;
  permissionLevel: number | null;
  can_deposit: boolean | null;
  is_paused: boolean | null;
  matures_at: string | number | null;
  deposit_closes_at: string | number | null;
  verification_level: string | null;
  visible?: boolean | null;
  opportunities_public?: boolean | null;
}

function inList(values: string[]): string {
  if (values.length === 0) return `('')`;
  return `(${values.map((v) => `'${v.replace(/[^0-9a-fx]/gi, '')}'`).join(',')})`;
}

function groupDaily<T extends { chain_id: number; address: string; day: Date }>(
  input: T[],
  value: (r: T) => number,
): Map<string, { day: number; v: number }[]> {
  const out = new Map<string, { day: number; v: number }[]>();
  for (const r of input) {
    const k = key(r.chain_id, r.address);
    const list = out.get(k) ?? [];
    list.push({ day: new Date(r.day).getTime(), v: value(r) });
    out.set(k, list);
  }
  return out;
}

function lastDays(series: { day: number; v: number }[], days: number): number[] {
  const cutoff = Date.now() - days * DAY;
  return series.filter((s) => s.day >= cutoff).map((s) => s.v);
}

export function chainName(id: number): string {
  return (CHAINS as Record<number, { name: string }>)[id]?.name ?? `Chain ${id}`;
}
