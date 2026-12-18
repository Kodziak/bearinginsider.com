import { z } from 'zod';
import { toUnits } from './onchain-vaults';
import {
  PARETO_USD_FEEDS,
  paretoPriceMoved,
  paretoVaultSchema,
  type ParetoVaultConfig,
} from './pareto';

/**
 * Blockhouse (Blockhouse Labs, Inc., crypto.blockhouse.app): a trading platform whose one on-chain
 * product taking deposits is the "Systematic Trading" credit vault on Ethereum. Written by the
 * indexer pipeline `blockhouse-vaults` into api_snapshots (source BLOCKHOUSE_VAULTS_SOURCE).
 *
 * Three positions, all contracts of other protocols that Blockhouse's app routes deposits to:
 * - "Base": the Bedrock vault, a Pareto credit vault (IdleCDOEpochVariant) whose AA tranche token
 *   is pBedrockStrategies. It lends USDC for cycles (Pareto's epochs) to one borrower's facility.
 *   It is not on Pareto's published address list (docs.pareto.credit, checked 2026-12-18), so it
 *   is listed here and not under Pareto; the two lists share no address (blockhouse.test.ts).
 * - "Senior" and "Junior": the two risk tranches of a Royco Day market whose collateral is
 *   pBedrockStrategies. They hold Bedrock shares and nothing else, so their value is already inside
 *   the Bedrock vault's: each is listed with its whole TVL marked as held in a listed product
 *   (tvlHeldInListedUsd), and only the Bedrock vault counts towards totals.
 * The market's third tranche (liquidity provider) is not offered by Blockhouse and holds dust: not
 * listed. Blockhouse's two other on-chain strategies (HFT Market Making, VIP only; Funding Rate
 * Arbitrage, closed) and its exchange-connected (CeFi) strategies publish no contract: not listed.
 *
 * Addresses. The vault page (crypto.blockhouse.app/strategies/bedrock-royco-pareto-basis-arbitrage,
 * "Technical specifications", fetched 2026-12-18) lists the vault, share token, withdrawal receipts
 * (the Pareto strategy), USDC and the Royco market. The senior and junior tranches are read from
 * the market (`seniorTranche()`, `juniorTranche()`); their beacon implementations, the market's
 * and the EntryPoint are the ones on Royco's Key Addresses page (docs.royco.org, 2026-12-18).
 *
 * Reads, at one pinned block:
 * - Bedrock: the same reads as every Pareto vault (pareto.ts). The live implementation is a newer
 *   IdleCDOEpochVariant (0xbebf…3422, Sourcify exact match) than the one behind Pareto's listed
 *   vaults: getContractValue, tranchePrice and getApr mean the same; the performance fee is
 *   booked when an epoch settles instead of at every accounting.
 * - Royco tranches: `totalAssets()` and `convertToAssets(1e18)` return the tranche's claim on the
 *   market's collateral (pBedrockStrategies) and its NAV in the quote asset (USDC, 18 decimals),
 *   after the junior tranche's cover and the yield share between them. The share price is NAV per
 *   share; TVL is NAV times Chainlink USDC/USD.
 * - The market (kernel): `previewSyncTrancheAccountingFor(0)` gives coverage (junior NAV over the
 *   whole) against the minimum and the liquidation level; the EntryPoint's `getTrancheConfig`
 *   gives the request delays. The accountant's yield-share settings are not verified source
 *   anywhere we looked, so the premium senior pays junior is not read.
 */

export const BLOCKHOUSE_VAULTS_SOURCE = 'blockhouse:vaults';
export const BLOCKHOUSE_CHECKED_AT = '2026-12-18';
export const BLOCKHOUSE_ETHEREUM = 1;
export const BLOCKHOUSE_SITE = 'https://crypto.blockhouse.app';
export const BLOCKHOUSE_STRATEGIES = `${BLOCKHOUSE_SITE}/strategies`;
export const BLOCKHOUSE_VAULT_PAGE = `${BLOCKHOUSE_STRATEGIES}/bedrock-royco-pareto-basis-arbitrage`;
export const BLOCKHOUSE_DOCS = 'https://docs.blockhouse.app';
export const BLOCKHOUSE_VAULT_DOC = `${BLOCKHOUSE_DOCS}/vaults`;
export const BLOCKHOUSE_WITHDRAW_DOC = `${BLOCKHOUSE_DOCS}/vaults/withdraw-and-claim`;
export const BLOCKHOUSE_TRANCHES_DOC = `${BLOCKHOUSE_DOCS}/vaults/senior-and-junior`;
export const BLOCKHOUSE_KEYRING_DOC = `${BLOCKHOUSE_DOCS}/vaults/verify-with-keyring`;
export const BLOCKHOUSE_REGIONS_DOC = `${BLOCKHOUSE_DOCS}/reference/regional-availability`;
export const ROYCO_DOCS = 'https://docs.royco.org';
export const ROYCO_KEY_ADDRESSES = `${ROYCO_DOCS}/key-addresses`;
export const ROYCO_ENTRYPOINT_DOC = `${ROYCO_DOCS}/roycoentrypoint`;
/** Verified source of the Bedrock vault's live implementation (Sourcify exact match). */
export const BLOCKHOUSE_BEDROCK_IMPLEMENTATION_SOURCE =
  'https://repo.sourcify.dev/contracts/full_match/1/0xbebfc61f871555f846d1f9adeffb9f9d80d13422/';
/** Verified source of the Royco senior tranche implementation (Sourcify exact match). */
export const ROYCO_SENIOR_IMPLEMENTATION_SOURCE =
  'https://repo.sourcify.dev/contracts/full_match/1/0x029b8117Fd9BE010E32B19D7d9E35dCa9e44AE6e/';

type Hex = `0x${string}`;

export const blockhouseSlug = (key: string) => `blockhouse-${key}`;

/**
 * The Bedrock vault as a Pareto vault config. Name, rate and strategy wording are Blockhouse's
 * (vault page and docs, 2026-12-18); Blockhouse does not name the borrower and says it is not a
 * party to the facility, so the borrower is the address `borrower()` returns and nothing more.
 */
export const BLOCKHOUSE_BEDROCK: ParetoVaultConfig = {
  key: 'bedrock',
  name: 'Systematic Trading (Bedrock)',
  borrower: 'Not named',
  curator: 'Pareto',
  vertical: 'Systematic market making',
  rate: 'Fixed rate per cycle',
  chainId: BLOCKHOUSE_ETHEREUM,
  vault: '0xA4e8d9cf663bdBD1B45FEaB6DB1811268Be8bB79',
  aa: '0x4ab3ff2Cd2451Bb7831B874e8327DD2C1f9552b5',
  bb: '0x6d836eCc7E111eD063f7BaDB0e65082Ea88057d4',
  strategy: '0xDC7EFe2Add13469c2b26657C85454223bF7799FE',
  queue: null,
  asset: {
    symbol: 'USDC',
    address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    decimals: 6,
    feed: 'USDC',
  },
  anchor: 'bedrock',
};

export const BLOCKHOUSE_USDC_FEED = PARETO_USD_FEEDS.USDC;

/** The Royco Day market over pBedrockStrategies, read 2026-12-18. */
export const BLOCKHOUSE_ROYCO = {
  chainId: BLOCKHOUSE_ETHEREUM,
  /** The kernel: Blockhouse's page calls it the Royco market. */
  kernel: '0xE8C3068253077F3C27C6dDdaEAA0f0Cae921f89F' as Hex,
  entryPoint: '0xaF55a0c251690d9322b5F94b7e50EE895750262c' as Hex,
  accountant: '0x088eBff68Ca30E910e82316330CcF011267945E6' as Hex,
  /** The liquidity provider tranche: not offered by Blockhouse, not listed. */
  liquidityTranche: '0x64b3dA8aDdDe5b9235AcB8Dba6446e8AD948d2fA' as Hex,
  oracle: '0xf02425669Dda3f058d79A819B71cA2707372F309' as Hex,
  tranches: [
    {
      key: 'senior',
      kind: 'senior',
      name: 'Systematic Trading, Senior',
      address: '0x9E271739A529A338239940998cE9A7D54871cA7d' as Hex,
    },
    {
      key: 'junior',
      kind: 'junior',
      name: 'Systematic Trading, Junior',
      address: '0xD05D5B71911C710AB6587cd4eFC8dFB980F471AC' as Hex,
    },
  ],
} as const;
export type BlockhouseTrancheConfig = (typeof BLOCKHOUSE_ROYCO.tranches)[number];

/** Every contract address this provider lists, lowercased: the CDO, its tokens and the market. */
export const BLOCKHOUSE_ADDRESSES = [
  BLOCKHOUSE_BEDROCK.vault,
  BLOCKHOUSE_BEDROCK.aa,
  BLOCKHOUSE_BEDROCK.bb,
  BLOCKHOUSE_BEDROCK.strategy,
  BLOCKHOUSE_ROYCO.kernel,
  ...BLOCKHOUSE_ROYCO.tranches.map((t) => t.address),
].map((a) => a.toLowerCase());

/**
 * Stated on Blockhouse's pages and docs (2026-12-18): what the contracts do not say. Shown as
 * stated, with the page, never as a figure.
 */
export const BLOCKHOUSE_STATED = {
  checkedAt: BLOCKHOUSE_CHECKED_AT,
  notUs:
    'Not offered to US persons: no new vault deposits from the United States or its territories; withdrawals and claims stay open',
  kyc: 'Pareto requires KYC or KYB through Keyring before a deposit or a withdrawal request, once per wallet',
  custody: 'Blockhouse is not a party to the credit facility and does not take custody of deposits',
  capacity: 'Capacity $10M (the vault page)',
  coverageTarget: 'Junior coverage targeted at 20% of the vault (the vault page)',
} as const;

// --- snapshot ------------------------------------------------------------------------------

const point = z.tuple([z.number(), z.number()]);
const dated = z.object({ price: z.number(), source: z.string(), at: z.string() });

export const roycoTrancheSchema = z.object({
  key: z.string(),
  slug: z.string(),
  kind: z.enum(['senior', 'junior']),
  name: z.string(),
  /** Tranche token, lowercased: the share a depositor holds. */
  address: z.string(),
  /** `name()` and `symbol()` of the tranche token. */
  tokenName: z.string().nullable(),
  symbol: z.string().nullable(),
  chainId: z.number(),
  kernel: z.string(),
  entryPoint: z.string(),
  /** What the tranche holds: pBedrockStrategies (the Bedrock vault's share token). */
  collateral: z.object({ symbol: z.string(), address: z.string(), decimals: z.number() }),
  block: z.number(),
  blockAt: z.string(),
  /** Tranche tokens outstanding. */
  totalSupply: z.number().nullable(),
  /** `totalAssets()`: the tranche's claim in collateral tokens and its NAV in USDC. */
  collateralAssets: z.number().nullable(),
  navUsdc: z.number().nullable(),
  /** NAV per tranche token in USDC (`convertToAssets(1e18).nav`): the share price. */
  sharePrice: z.number().nullable(),
  /** Collateral tokens per tranche token. */
  collateralPerShare: z.number().nullable(),
  tvlUsd: z.number().nullable(),
  assetUsd: dated.nullable(),
  paused: z.boolean().nullable(),
  /**
   * `maxDeposit` in collateral tokens: what the market takes now before coverage binds. Null when
   * the contract returns no bound (the junior tranche reads a near-maximum integer) or the read failed.
   */
  maxDeposit: z.number().nullable(),
  /** EntryPoint `getTrancheConfig`: requests on, and their delays and windows in seconds. */
  requests: z
    .object({
      enabled: z.boolean(),
      depositDelaySec: z.number(),
      depositExpirySec: z.number(),
      redemptionDelaySec: z.number(),
      redemptionExpirySec: z.number(),
      gateByOracleUpdate: z.boolean(),
    })
    .nullable(),
  /** [day-end block time ms, USDC NAV per tranche token], oldest first. */
  history: z.array(point),
  /** [the same times, TVL in USD]. */
  tvlHistory: z.array(point),
  historyGaps: z.array(z.number()).optional(),
  missing: z.array(z.string()),
});
export type RoycoTranche = z.infer<typeof roycoTrancheSchema>;

export const roycoMarketSchema = z.object({
  kernel: z.string(),
  entryPoint: z.string(),
  accountant: z.string(),
  chainId: z.number(),
  /** Kernel `paused()` and EntryPoint `paused()`. */
  paused: z.boolean().nullable(),
  entryPointPaused: z.boolean().nullable(),
  /** Market state from the kernel's accounting preview: 0 is the normal state. */
  state: z.number().nullable(),
  /** NAV of the collateral and of each tranche, in USDC. */
  collateralNav: z.number().nullable(),
  seniorNav: z.number().nullable(),
  juniorNav: z.number().nullable(),
  /** Junior NAV over the market's NAV, our ratio of the two reads. */
  coverage: z.number().nullable(),
  /** `minCoverageWAD` and how much of it is used (`coverageUtilizationWAD`), as ratios. */
  minCoverage: z.number().nullable(),
  coverageUtilization: z.number().nullable(),
  /** Utilization at which the market liquidates the senior position. */
  liquidationUtilization: z.number().nullable(),
  juniorImpermanentLoss: z.number().nullable(),
  /** USDC per collateral token from the market's oracle. */
  collateralPrice: z.number().nullable(),
  /**
   * The oracle refuses the Bedrock price (`STALE_SOURCE_PRICE`): it is older than `priceMaxAgeSec`.
   * Bedrock's price changes only when a cycle settles, so a cycle longer than the limit leaves the
   * tranches with no NAV until it settles. Null when the oracle read failed for another reason.
   */
  priceStale: z.boolean().nullable(),
  /** The oracle's `SOURCE_PRICE_STALENESS_THRESHOLD_SECONDS`: the oldest Bedrock price it takes. */
  priceMaxAgeSec: z.number().nullable(),
  /** Collateral tokens the kernel holds. */
  collateralHeld: z.number().nullable(),
  missing: z.array(z.string()),
});
export type RoycoMarket = z.infer<typeof roycoMarketSchema>;

export const blockhouseSnapshotSchema = z.object({
  fetchedAt: z.string(),
  /** The Bedrock vault: a Pareto vault read the Pareto way, under its own slug. */
  base: paretoVaultSchema.nullable(),
  market: roycoMarketSchema.nullable(),
  tranches: z.array(roycoTrancheSchema),
  pendingDays: z.number().optional(),
  errors: z.array(z.string()),
});
export type BlockhouseSnapshot = z.infer<typeof blockhouseSnapshotSchema>;

// --- reads ---------------------------------------------------------------------------------

/** `AssetClaims` as the tranche returns it. */
export interface RoycoClaims {
  collateralAssets: string;
  lptAssets: string;
  stShares: string;
  nav: string;
}

export interface RoycoTrancheReads {
  name: string | null;
  symbol: string | null;
  totalSupply: string | null;
  totalAssets: RoycoClaims | null;
  perShare: RoycoClaims | null;
  paused: boolean | null;
  maxDeposit: string | null;
  config: {
    enabled: boolean;
    depositDelaySeconds: number;
    depositExpirySeconds: number;
    redemptionDelaySeconds: number;
    redemptionExpirySeconds: number;
    gateByOracleUpdate: boolean;
  } | null;
}

export interface RoycoMarketReads {
  paused: boolean | null;
  entryPointPaused: boolean | null;
  preview: {
    marketState: number;
    collateralNAV: string;
    stEffectiveNAV: string;
    jtEffectiveNAV: string;
    jtImpermanentLoss: string;
    coverageUtilizationWAD: string;
    minCoverageWAD: string;
    coverageLiquidationUtilizationWAD: string;
  } | null;
  oracle: string | null;
  /** The oracle read reverted with `STALE_SOURCE_PRICE`; null when it was read or failed otherwise. */
  oracleStale: boolean | null;
  oracleMaxAge: string | null;
  collateralHeld: string | null;
}

const wad = (v: string | null | undefined) => (v == null ? null : toUnits(BigInt(v), 18));
/** A bound of 1e30 tokens or more is the contract saying "no bound". */
const NO_BOUND = 10n ** 48n;
const roycoBound = (v: string | null) =>
  v === null || BigInt(v) >= NO_BOUND ? null : toUnits(BigInt(v), 18);

export function toRoycoTranche(
  c: BlockhouseTrancheConfig,
  r: RoycoTrancheReads,
  at: { block: number; blockAt: string },
  usd: { price: number; source: string; at: string } | null,
  extra: { history: [number, number][]; tvlHistory: [number, number][]; gaps: number[] },
): RoycoTranche {
  const nav = wad(r.totalAssets?.nav);
  const missing = (
    [
      'name',
      'symbol',
      'totalSupply',
      'totalAssets',
      'perShare',
      'paused',
      'maxDeposit',
      'config',
    ] as const
  ).filter((f) => r[f] === null);
  return {
    key: c.key,
    slug: blockhouseSlug(c.key),
    kind: c.kind,
    name: c.name,
    address: c.address.toLowerCase(),
    tokenName: r.name,
    symbol: r.symbol,
    chainId: BLOCKHOUSE_ROYCO.chainId,
    kernel: BLOCKHOUSE_ROYCO.kernel.toLowerCase(),
    entryPoint: BLOCKHOUSE_ROYCO.entryPoint.toLowerCase(),
    collateral: {
      symbol: 'pBedrockStrategies',
      address: BLOCKHOUSE_BEDROCK.aa.toLowerCase(),
      decimals: 18,
    },
    block: at.block,
    blockAt: at.blockAt,
    totalSupply: wad(r.totalSupply),
    collateralAssets: wad(r.totalAssets?.collateralAssets),
    navUsdc: nav,
    sharePrice: wad(r.perShare?.nav),
    collateralPerShare: wad(r.perShare?.collateralAssets),
    tvlUsd: nav !== null && usd ? nav * usd.price : null,
    assetUsd: usd,
    paused: r.paused,
    maxDeposit: roycoBound(r.maxDeposit),
    requests: r.config
      ? {
          enabled: r.config.enabled,
          depositDelaySec: r.config.depositDelaySeconds,
          depositExpirySec: r.config.depositExpirySeconds,
          redemptionDelaySec: r.config.redemptionDelaySeconds,
          redemptionExpirySec: r.config.redemptionExpirySeconds,
          gateByOracleUpdate: r.config.gateByOracleUpdate,
        }
      : null,
    history: extra.history,
    tvlHistory: extra.tvlHistory,
    historyGaps: extra.gaps,
    missing,
  };
}

export function toRoycoMarket(r: RoycoMarketReads): RoycoMarket {
  const p = r.preview;
  const collateralNav = wad(p?.collateralNAV);
  const juniorNav = wad(p?.jtEffectiveNAV);
  const missing = (
    ['paused', 'entryPointPaused', 'preview', 'oracle', 'oracleMaxAge', 'collateralHeld'] as const
  ).filter((f) => r[f] === null);
  return {
    kernel: BLOCKHOUSE_ROYCO.kernel.toLowerCase(),
    entryPoint: BLOCKHOUSE_ROYCO.entryPoint.toLowerCase(),
    accountant: BLOCKHOUSE_ROYCO.accountant.toLowerCase(),
    chainId: BLOCKHOUSE_ROYCO.chainId,
    paused: r.paused,
    entryPointPaused: r.entryPointPaused,
    state: p ? p.marketState : null,
    collateralNav,
    seniorNav: wad(p?.stEffectiveNAV),
    juniorNav,
    coverage:
      collateralNav !== null && juniorNav !== null && collateralNav > 0
        ? juniorNav / collateralNav
        : null,
    minCoverage: wad(p?.minCoverageWAD),
    coverageUtilization: wad(p?.coverageUtilizationWAD),
    liquidationUtilization: wad(p?.coverageLiquidationUtilizationWAD),
    juniorImpermanentLoss: wad(p?.jtImpermanentLoss),
    collateralPrice: wad(r.oracle),
    priceStale: r.oracle !== null ? false : r.oracleStale,
    priceMaxAgeSec: r.oracleMaxAge === null ? null : Number(r.oracleMaxAge),
    collateralHeld: wad(r.collateralHeld),
    missing,
  };
}

// --- pure helpers --------------------------------------------------------------------------

/**
 * The tranches' NAV follows the market's oracle, which is the Bedrock vault's share price: it steps
 * when a cycle settles. The same rule as Pareto: a window with no step has no APY.
 */
export const blockhousePriceMoved = paretoPriceMoved;

/** The facts a tranche page states about the market it is part of. */
export const roycoTrancheRole = (kind: 'senior' | 'junior') =>
  kind === 'junior'
    ? 'first loss: junior NAV absorbs a loss of the collateral before senior, and senior pays junior a share of the yield for it'
    : 'protected: senior NAV takes a loss only once junior NAV is used up, and pays junior a share of the yield for that cover';
