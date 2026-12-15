import { z } from 'zod';
import { unitsToNumber } from './morpho-vaults';

/**
 * Aave v3 pools as lending markets: Tydro (Aave v3 "Whitelabel" market on Ink), the Aave v3 pools
 * on Ethereum and SparkLend (an Aave v3 fork), see AAVE_MARKETS. Plus the Avant "Earn" products
 * Tydro surfaces. Written by the indexer pipeline `aave-markets` into api_snapshots (source
 * AAVE_MARKETS_SOURCE), read by the web universe.
 *
 * Everything is read on-chain from one block (PoolDataProvider, oracle, ERC-4626 views), so the
 * numbers are reproducible. Rates are ratios (0.0642 = 6.42%). Token amounts are decimal-adjusted
 * numbers; raw bigints never leave the pipeline.
 */

export const AAVE_MARKETS_SOURCE = 'aave:markets';

export const INK_CHAIN_ID = 57073;
const SECONDS_PER_YEAR = 31_536_000;
const RAY = 1e27;

/** Tydro market on Ink. Pool, data provider and oracle are resolved from the provider on-chain. */
export const TYDRO_INK = {
  protocol: 'tydro',
  chainId: INK_CHAIN_ID,
  /** PoolAddressesProvider ("Aave V3 Ink Whitelabel Market"). */
  addressesProvider: '0x4172E6aAEC070ACB31aaCE343A58c93E4C70f44D',
  pool: '0x2816cf15F6d2A220E789aA011D5EE4eB6c47FEbA',
} as const;

/**
 * One Aave v3 style pool we read. Addresses come from the protocol's own address book (sourceUrl,
 * fetched on checkedAt) and were confirmed on-chain the same day: the addresses provider returns
 * this pool from getPool() and the market id named in `marketId`.
 */
export interface AaveMarketDef {
  /** Stable id, part of reserve URLs for every market but Tydro (whose ids predate it). */
  key: string;
  /** Who runs the pool, as the web names it: 'tydro', 'aave' or 'spark'. */
  protocol: 'tydro' | 'aave' | 'spark';
  /** Display name: "Aave v3 Core". */
  name: string;
  chainId: number;
  addressesProvider: string;
  pool: string;
  /** getMarketId() on the addresses provider, as read on checkedAt. */
  marketId: string;
  /** Address book the addresses come from; Tydro's predate this list and have none recorded. */
  sourceUrl?: string;
  checkedAt: string;
  /**
   * App page for the pool, for the "open on" link. Aave market ids (proto_*_v3) checked in
   * aave/interface src/ui-config/marketsConfig.tsx on 2026-12-15; Spark's app root only.
   */
  appUrl: string;
}

const AAVE_BOOK =
  'https://github.com/bgd-labs/aave-address-book/blob/5cda402a6636d34c8ba67760bf586a161031b4e7/src';

/**
 * The reviewed list of pools. Tydro first: its failure still fails the run (the Avant products are
 * priced from it); any other pool failing is carried forward from the previous snapshot.
 */
export const AAVE_MARKETS: readonly AaveMarketDef[] = [
  {
    key: 'tydro-ink',
    protocol: 'tydro',
    name: 'Tydro',
    chainId: INK_CHAIN_ID,
    addressesProvider: TYDRO_INK.addressesProvider,
    pool: TYDRO_INK.pool,
    marketId: 'Aave V3 Ink Whitelabel Market',
    checkedAt: '2026-12-15',
    appUrl: 'https://app.tydro.com',
  },
  // Tydro's second pool, "Euro" in its app, run with Bitwise: EURC lent against PST, sUSDai and
  // mGLOeuro. Addresses from the market config in the app's bundle (app.tydro.com), checked
  // on-chain: the addresses provider returns this pool and market id.
  {
    key: 'tydro-euro',
    protocol: 'tydro',
    name: 'Tydro Euro',
    chainId: INK_CHAIN_ID,
    addressesProvider: '0x971E5b3cD02E6cCB5C0F4dA3D165aC1d979499b8',
    pool: '0xBfF9343Df8680Fa4B7a04a3F0265965a5fEb60c4',
    marketId: 'Aave V3 Ink Whitelabel Bitwise Market',
    checkedAt: '2026-12-16',
    appUrl: 'https://app.tydro.com/markets/?marketName=bitwise_ink_v3',
  },
  {
    key: 'aave-core',
    protocol: 'aave',
    name: 'Aave v3 Core',
    chainId: 1,
    addressesProvider: '0x2f39d218133AFaB8F2B819B1066c7E434Ad94E9e',
    pool: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2',
    marketId: 'Aave Ethereum Market',
    sourceUrl: `${AAVE_BOOK}/AaveV3Ethereum.sol`,
    checkedAt: '2026-12-15',
    appUrl: 'https://app.aave.com/markets/?marketName=proto_mainnet_v3',
  },
  {
    key: 'aave-prime',
    protocol: 'aave',
    name: 'Aave v3 Prime',
    chainId: 1,
    addressesProvider: '0xcfBf336fe147D643B9Cb705648500e101504B16d',
    pool: '0x4e033931ad43597d96D6bcc25c280717730B58B1',
    marketId: 'Aave V3 Lido Ethereum',
    sourceUrl: `${AAVE_BOOK}/AaveV3EthereumLido.sol`,
    checkedAt: '2026-12-15',
    appUrl: 'https://app.aave.com/markets/?marketName=proto_lido_v3',
  },
  {
    key: 'aave-etherfi',
    protocol: 'aave',
    name: 'Aave v3 EtherFi',
    chainId: 1,
    addressesProvider: '0xeBa440B438Ad808101d1c451C1C5322c90BEFCdA',
    pool: '0x0AA97c284e98396202b6A04024F5E2c65026F3c0',
    marketId: 'Aave V3 EtherFi Ethereum',
    sourceUrl: `${AAVE_BOOK}/AaveV3EthereumEtherFi.sol`,
    checkedAt: '2026-12-15',
    appUrl: 'https://app.aave.com/markets/?marketName=proto_etherfi_v3',
  },
  {
    key: 'aave-horizon',
    protocol: 'aave',
    name: 'Aave Horizon',
    chainId: 1,
    addressesProvider: '0x5D39E06b825C1F2B80bf2756a73e28eFAA128ba0',
    pool: '0xAe05Cd22df81871bc7cC2a04BeCfb516bFe332C8',
    marketId: 'Horizon RWA Market',
    sourceUrl: `${AAVE_BOOK}/AaveV3EthereumHorizon.sol`,
    checkedAt: '2026-12-15',
    appUrl: 'https://app.aave.com/markets/?marketName=proto_horizon_v3',
  },
  {
    key: 'sparklend',
    protocol: 'spark',
    name: 'SparkLend',
    chainId: 1,
    addressesProvider: '0x02C3eA4e34C0cBd694D2adFa2c690EECbC1793eE',
    pool: '0xC13e21B648A5Ee794902342038FF3aDAB66BE987',
    marketId: 'Spark Protocol',
    sourceUrl:
      'https://github.com/sparkdotfi/spark-address-registry/blob/494f592c4522ec6571164416a1f1828f345b1a58/src/SparkLend.sol',
    checkedAt: '2026-12-15',
    appUrl: 'https://app.spark.fi',
  },
];

/** Avant Bitcoin Yield on Ink: the products behind app.tydro.com/earn/avant. */
export const AVANT_INK = {
  kbtc: '0x73E0C0d45E048D25Fc26Fa3159b0aA04BfA4Db98',
  avkbtc: '0x8c4774fC52477fE4bDB46a5189bFeccA64BAD5f2',
  /** Senior: ERC-4626 over avkBTC, 24h cooldown. */
  savkbtc: '0x4Cb97DA6F8A9f9371a33A78Df9b1968C61f141Cf',
  /** Junior ("avkBTC MAX"): price-feed token, price = avkBTC per avkBTCx. */
  avkbtcx: '0x41B44772b8835b46dCd16242d60993922B23f118',
  priceStorage: '0x5A033e09f82F0301110f6b33254C2e85D5CBC2Ca',
  apiSenior: 'https://app.avantprotocol.com/api/apy/savkbtc',
  apiJunior: 'https://app.avantprotocol.com/api/apy/avkbtcx',
} as const;

// --- pure math -----------------------------------------------------------------------------

/** Aave ray (1e27) to a plain number. */
export function aaveRayToNumber(ray: bigint | string): number {
  const v = BigInt(ray);
  // Split to stay exact before the float division: ray values are up to ~1e29.
  return Number(v / 10n ** 9n) / 1e18 + Number(v % 10n ** 9n) / RAY;
}

/** Annualised rate (APR as ray) to APY with per-second compounding, as the Aave UI does. */
export function rayAprToApy(ray: bigint | string): number {
  const apr = aaveRayToNumber(ray);
  return Math.expm1(SECONDS_PER_YEAR * Math.log1p(apr / SECONDS_PER_YEAR));
}

/** Basis points (10000 = 100%) to a ratio. */
export const bpsToRatio = (bps: bigint | number): number => Number(bps) / 10_000;

/** Aave liquidation bonus is stored as 10000 + bonus: 10750 -> 0.075. 0 (not collateral) -> 0. */
export const bonusToRatio = (raw: bigint | number): number => {
  const n = Number(raw);
  return n > 10_000 ? (n - 10_000) / 10_000 : 0;
};

/** Caps are whole token units, 0 = no cap. */
export const capToNull = (cap: bigint | number): number | null =>
  Number(cap) === 0 ? null : Number(cap);

/** Realized APY from two share-price observations `elapsedSec` apart, annualised by compounding. */
export function sharePriceApy(now: number, then: number, elapsedSec: number): number | null {
  if (!(now > 0) || !(then > 0) || !(elapsedSec > 0)) return null;
  return Math.expm1((SECONDS_PER_YEAR / elapsedSec) * Math.log(now / then));
}

/** Percent points as reported by an API ("2.89") to a ratio. */
export function avantPercentToRatio(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n / 100 : null;
}

// --- raw reserve -> snapshot row ---------------------------------------------------------------

export interface RawAaveReserve {
  asset: string;
  symbol: string;
  decimals: number;
  /** Oracle price in base-currency units (USD with 8 decimals on Aave v3). */
  priceRaw: bigint;
  baseCurrencyUnit: bigint;
  oracleSource: string;
  aToken: string;
  variableDebtToken: string;
  totalAToken: bigint;
  totalVariableDebt: bigint;
  /** underlying.balanceOf(aToken). */
  availableLiquidity: bigint;
  liquidityRate: bigint;
  variableBorrowRate: bigint;
  ltv: bigint;
  liquidationThreshold: bigint;
  liquidationBonus: bigint;
  reserveFactor: bigint;
  supplyCap: bigint;
  borrowCap: bigint;
  usageAsCollateralEnabled: boolean;
  borrowingEnabled: boolean;
  isActive: boolean;
  isFrozen: boolean;
  isPaused: boolean;
  irm: {
    strategy: string;
    optimalUsageRatio: number;
    baseVariableBorrowRate: number;
    variableRateSlope1: number;
    variableRateSlope2: number;
  } | null;
  incentivesApr: number | null;
  incentivesBorrowApr: number | null;
  supplyPoints?: MerklPoints[];
  borrowPoints?: MerklPoints[];
  eModes?: AaveEMode[];
  /** Isolation-mode debt ceiling, whole USD cents as stored (2 decimals); 0 = not isolated. */
  debtCeiling?: bigint;
  borrowableInIsolation?: boolean;
}

export function buildAaveReserve(raw: RawAaveReserve): AaveReserve {
  const price = Number(raw.priceRaw) / Number(raw.baseCurrencyUnit);
  const supplied = unitsToNumber(raw.totalAToken, raw.decimals);
  const borrowed = unitsToNumber(raw.totalVariableDebt, raw.decimals);
  return {
    asset: raw.asset,
    symbol: raw.symbol,
    decimals: raw.decimals,
    priceUsd: price,
    supplyApy: rayAprToApy(raw.liquidityRate),
    borrowApy: rayAprToApy(raw.variableBorrowRate),
    totalSupplied: supplied,
    totalBorrowed: borrowed,
    totalSuppliedUsd: supplied * price,
    totalBorrowedUsd: borrowed * price,
    utilization: supplied > 0 ? Math.min(borrowed / supplied, 1) : 0,
    availableLiquidity: unitsToNumber(raw.availableLiquidity, raw.decimals),
    ltv: bpsToRatio(raw.ltv),
    liquidationThreshold: bpsToRatio(raw.liquidationThreshold),
    liquidationBonus: bonusToRatio(raw.liquidationBonus),
    supplyCap: capToNull(raw.supplyCap),
    borrowCap: capToNull(raw.borrowCap),
    reserveFactor: bpsToRatio(raw.reserveFactor),
    isActive: raw.isActive,
    isFrozen: raw.isFrozen,
    isPaused: raw.isPaused,
    borrowingEnabled: raw.borrowingEnabled,
    usageAsCollateralEnabled: raw.usageAsCollateralEnabled,
    aToken: raw.aToken,
    variableDebtToken: raw.variableDebtToken,
    oracleSource: raw.oracleSource,
    irm: raw.irm
      ? {
          strategy: raw.irm.strategy,
          optimalUsageRatio: bpsToRatio(raw.irm.optimalUsageRatio),
          baseVariableBorrowRate: bpsToRatio(raw.irm.baseVariableBorrowRate),
          variableRateSlope1: bpsToRatio(raw.irm.variableRateSlope1),
          variableRateSlope2: bpsToRatio(raw.irm.variableRateSlope2),
        }
      : null,
    incentivesApr: raw.incentivesApr,
    incentivesBorrowApr: raw.incentivesBorrowApr,
    supplyPoints: raw.supplyPoints ?? [],
    borrowPoints: raw.borrowPoints ?? [],
    ...(raw.eModes ? { eModes: raw.eModes } : {}),
    ...(raw.debtCeiling !== undefined ? { debtCeilingUsd: debtCeilingToUsd(raw.debtCeiling) } : {}),
    ...(raw.borrowableInIsolation !== undefined
      ? { borrowableInIsolation: raw.borrowableInIsolation }
      : {}),
  };
}

/** Aave stores the isolation-mode debt ceiling with 2 decimals (USD cents); 0 = not isolated. */
export const debtCeilingToUsd = (raw: bigint | number): number | null =>
  Number(raw) === 0 ? null : Number(raw) / 100;

// --- schema ----------------------------------------------------------------------------------

const num = z.number().finite();

/**
 * A live Merkl campaign paying points (a reward token with no market price, Merkl type PRETGE),
 * so it has no APR. `perDay` is the campaign amount spread evenly over its duration, shared by
 * all eligible holders; a holder's own rate depends on their share and any boost.
 */
export const merklPointsSchema = z.object({
  symbol: z.string(),
  name: z.string(),
  perDay: num,
  /** Campaign end, unix ms; null when Merkl gives none. */
  endsAt: num.nullable(),
  /** Merkl opportunity page. */
  url: z.string(),
  /** TVL Merkl counts as eligible for the campaign, USD; null when absent. */
  tvlUsd: num.nullable().default(null),
});
export type MerklPoints = z.infer<typeof merklPointsSchema>;

/**
 * Tydro's INK APY calculator (app.tydro.com, read from its bundle 2026-12-04): one TydroInkPoint
 * is valued as one INK, FDV = INK price x 1e9 supply, APR = points per $1,000 a day x price x
 * 365 / 1000, then compounded daily. A hypothetical for a user-entered valuation, never a yield.
 */
export const INK_TOTAL_SUPPLY = 1e9;

export function impliedPointsApy(
  points: Pick<MerklPoints, 'perDay' | 'tvlUsd'>,
  fdvUsd: number,
): number | null {
  if (!points.tvlUsd || points.tvlUsd <= 0 || !(fdvUsd > 0)) return null;
  const price = fdvUsd / INK_TOTAL_SUPPLY;
  const apr = ((points.perDay / points.tvlUsd) * 1000 * price * 365) / 1000;
  return (1 + apr / 365) ** 365 - 1;
}
const address = z.string();

/**
 * One e-mode category this reserve belongs to (Aave v3.2+). In Tydro the base LTV is 0 and
 * borrowing flag is off; collateral and borrowing are enabled per category through two bitmaps
 * (bit n = reserve id n): `collateral` = the reserve can be collateral in the category at the
 * category's LTV / liquidation threshold / bonus, `borrowable` = it can be borrowed by a user in it.
 * Optional so snapshots stored before e-mode was read still parse.
 */
export const aaveEModeSchema = z.object({
  id: z.number().int(),
  label: z.string(),
  ltv: num,
  liquidationThreshold: num,
  /** 0.04 = 4% on top of the collateral value. */
  liquidationBonus: num,
  collateral: z.boolean(),
  borrowable: z.boolean(),
});
export type AaveEMode = z.infer<typeof aaveEModeSchema>;

export const aaveReserveSchema = z.object({
  asset: address,
  symbol: z.string(),
  decimals: z.number().int(),
  priceUsd: num,
  /** Supply / borrow APY, variable rate, per-second compounding, EXCLUDING incentives. */
  supplyApy: num,
  borrowApy: num,
  totalSupplied: num,
  totalBorrowed: num,
  totalSuppliedUsd: num,
  totalBorrowedUsd: num,
  /** totalBorrowed / totalSupplied, 0..1. */
  utilization: num,
  availableLiquidity: num,
  ltv: num,
  liquidationThreshold: num,
  /** Bonus on top of the collateral value, 0.075 = 7.5%. */
  liquidationBonus: num,
  /** Whole token units, null = no cap. */
  supplyCap: num.nullable(),
  borrowCap: num.nullable(),
  reserveFactor: num,
  isActive: z.boolean(),
  isFrozen: z.boolean(),
  isPaused: z.boolean(),
  borrowingEnabled: z.boolean(),
  usageAsCollateralEnabled: z.boolean(),
  aToken: address,
  variableDebtToken: address,
  /** Chainlink-style aggregator / adapter the Aave oracle reads this asset from. */
  oracleSource: address,
  irm: z
    .object({
      strategy: address,
      optimalUsageRatio: num,
      baseVariableBorrowRate: num,
      variableRateSlope1: num,
      variableRateSlope2: num,
    })
    .nullable(),
  /** Live Merkl campaign APR for suppliers / borrowers of this reserve, null = none. */
  incentivesApr: num.nullable(),
  incentivesBorrowApr: num.nullable(),
  /** Live Merkl points campaigns for suppliers / borrowers; points have no APR. */
  supplyPoints: z.array(merklPointsSchema).default([]),
  borrowPoints: z.array(merklPointsSchema).default([]),
  /** E-mode categories the reserve is collateral and/or borrowable in; absent in old snapshots. */
  eModes: z.array(aaveEModeSchema).optional(),
  /**
   * Isolation mode: as collateral it backs only the stablecoins the pool marks borrowable in
   * isolation, up to this debt ceiling (USD). Null = not isolated; absent in old snapshots.
   */
  debtCeilingUsd: num.nullable().optional(),
  /** Borrowable by a user whose collateral is in isolation mode; absent in old snapshots. */
  borrowableInIsolation: z.boolean().optional(),
});

export const aaveMarketSchema = z.object({
  /** AaveMarketDef.key. Absent in snapshots stored before more than Tydro was read. */
  key: z.string().optional(),
  protocol: z.string(),
  /** AaveMarketDef.name; absent in old snapshots (Tydro only). */
  name: z.string().optional(),
  /** Where the addresses come from and when they were checked on-chain. */
  sourceUrl: z.string().optional(),
  checkedAt: z.string().optional(),
  /** False when Merkl incentives were not read for this pool (rates then exclude any). */
  incentivesRead: z.boolean().optional(),
  chainId: z.number().int(),
  pool: address,
  addressesProvider: address,
  dataProvider: address,
  oracle: address,
  blockNumber: z.number().int(),
  blockTimestamp: z.number().int(),
  totalSuppliedUsd: num,
  totalBorrowedUsd: num,
  reserves: z.array(aaveReserveSchema),
});

export const aaveEarnSchema = z.object({
  protocol: z.string(),
  /** Where the product is listed. */
  via: z.string(),
  chainId: z.number().int(),
  address,
  name: z.string(),
  symbol: z.string(),
  /** 'senior' = ERC-4626 vault; 'junior' = price-feed token (no ERC-4626 views). */
  tranche: z.enum(['senior', 'junior']),
  decimals: z.number().int(),
  asset: z.object({ address, symbol: z.string(), decimals: z.number().int(), priceUsd: num }),
  /** Senior: totalAssets(). Junior: totalSupply * price. In `asset` units. */
  totalAssets: num,
  totalSupply: num,
  tvlUsd: num,
  /** Underlying asset per share. */
  sharePrice: num,
  sharePrice7dAgo: num.nullable(),
  /** Realized APY from the share-price change over `apyWindowDays`, compounded. */
  apy: num.nullable(),
  apyWindowDays: num.nullable(),
  apyDerivation: z.string(),
  /** APY Avant's own API reports (what Tydro shows), null when unreachable. */
  apyReported: num.nullable(),
  apyReportedSource: z.string(),
  cooldownSeconds: z.number().int().nullable(),
  /** Live Merkl campaigns for holders: token reward APR (null = none) and points. */
  incentivesApr: num.nullable().default(null),
  points: z.array(merklPointsSchema).default([]),
});

export const aaveSnapshotSchema = z.object({
  fetchedAt: z.string(),
  markets: z.array(aaveMarketSchema),
  earn: z.array(aaveEarnSchema),
  /**
   * Pools that failed this run, by key. Their entry in `markets` is the one from the previous
   * snapshot (its own block and time) or missing when there was none. Absent in old snapshots.
   */
  failed: z.array(z.object({ key: z.string(), error: z.string() })).optional(),
});

export type AaveReserve = z.infer<typeof aaveReserveSchema>;
export type AaveMarket = z.infer<typeof aaveMarketSchema>;
export type AaveEarnProduct = z.infer<typeof aaveEarnSchema>;
export type AaveSnapshot = z.infer<typeof aaveSnapshotSchema>;

export const sumUsd = (reserves: AaveReserve[], key: 'totalSuppliedUsd' | 'totalBorrowedUsd') =>
  reserves.reduce((s, r) => s + r[key], 0);
