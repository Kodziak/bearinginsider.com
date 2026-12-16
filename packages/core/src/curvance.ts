import { z } from 'zod';
import { unitsToNumber } from './morpho-vaults';

/**
 * Curvance lending markets on Monad. Written by the indexer pipeline `curvance-markets` into
 * api_snapshots (source CURVANCE_MARKETS_SOURCE). Contract reads only, one pinned block.
 *
 * Shape: CentralRegistry.marketManagers() lists the markets. Each market manager lists exactly
 * two cTokens (queryTokensListed) and each cToken is an ERC-4626-style share of one underlying
 * asset. A cToken is a lend token when the market manager gives it a debt cap or it carries debt:
 * lenders deposit it and earn interest from borrowers, and borrowers draw it against the other
 * token. A cToken with no debt cap and no debt is collateral only: it earns nothing and is never
 * counted as supplied. In five markets both tokens are lend tokens.
 *
 * Rates, as read from the contracts (curvance-contracts, BorrowableCToken._accrueIfNeeded):
 * - Borrow: the rate model's per-second rate at the current utilization (`predictedBorrowRate`),
 *   a fraction of debt per second in 1e18. The rate stored with the last accrual (`vestingRate`)
 *   is only rewritten when someone touches the token, so in a quiet market it is old.
 * - Interest accrues to debt in accrual periods (`vestingPeriod`, 600 s): APR is the per-second
 *   rate times a year, APY compounds it once per period.
 * - Lenders get the interest on the debt, less the protocol's `interestFee` share, spread over
 *   totalAssets (the assets held plus the debt): supply rate = borrow rate x debt / totalAssets
 *   x (1 - fee). The fee is taken as shares minted to the DAO.
 * Incentive tokens are not read; no rate here includes them.
 */

export const CURVANCE_MARKETS_SOURCE = 'curvance:markets';

export const CURVANCE_CHAIN_ID = 143;
export const CURVANCE_REGISTRY = '0x1310f352f1389969Ece6741671c4B919523912fF';

/** Where the registry address is listed by Curvance, and the day it was read and checked on-chain. */
export const CURVANCE_ADDRESS_SOURCE = {
  url: 'https://docs.curvance.com/app/protocol-overview/monad-contract-addresses',
  checkedAt: '2026-12-16',
};

/** The two Earn vaults (ERC-4626 shares that route one asset across the markets above). */
export const CURVANCE_EARN_VAULTS = [
  {
    key: 'hyausd',
    symbol: 'hyAUSD',
    name: 'High Yield AUSD Vault',
    address: '0xaD663aC84052b52BE4ed1b27BA416505e84a00Bf',
  },
  {
    key: 'hyusdc',
    symbol: 'hyUSDC',
    name: 'High Yield USDC Vault',
    address: '0x3EA4752b334070F3c72A4372263a5C391B612de1',
  },
] as const;

const SECONDS_PER_YEAR = 31_536_000;
const WAD = 1e18;
const BPS = 1e4;

// --- pure math -------------------------------------------------------------------------------

/** Per-second rate (1e18 scale) to the yearly simple rate. */
export const curvanceRateToApr = (perSecond: bigint | number): number =>
  (Number(perSecond) / WAD) * SECONDS_PER_YEAR;

/** Per-second rate compounded once per accrual period, as the contract adds interest to debt. */
export function curvanceRateToApy(perSecond: bigint | number, periodSeconds: number): number {
  const period = periodSeconds > 0 ? periodSeconds : 600;
  const r = (Number(perSecond) / WAD) * period;
  return Math.expm1((SECONDS_PER_YEAR / period) * Math.log1p(r));
}

/**
 * What lenders earn per accrual period on one unit of totalAssets: the interest on the debt, less
 * the protocol fee. Null when the token holds nothing.
 */
export function lenderGrowthPerPeriod(
  borrowPerSecond: bigint | number,
  debt: number,
  totalAssets: number,
  interestFee: number,
  periodSeconds: number,
): number | null {
  if (!(totalAssets > 0)) return null;
  const r = (Number(borrowPerSecond) / WAD) * periodSeconds;
  return r * (debt / totalAssets) * (1 - interestFee);
}

/** Collateral requirement in BPS (10300 = 103%) to the liquidation LTV (1 / 1.03). */
export const liquidationLtv = (collReq: number): number => (collReq > 0 ? BPS / collReq : 0);

// --- raw -> snapshot -------------------------------------------------------------------------

export interface RawCurvanceToken {
  address: string;
  symbol: string;
  name: string;
  decimals: number;
  asset: {
    address: string;
    symbol: string;
    decimals: number;
    /** WAD USD price from OracleManager.getPrice(asset, true, false); null when the call failed. */
    priceRaw: bigint | null;
    /** OracleManager error code: 0 none, 1 caution, 2 no price. */
    priceError: number | null;
    /** Principal tokens only: expiry() of the underlying, unix seconds. */
    expiry: bigint | null;
  };
  totalAssets: bigint;
  totalSupply: bigint;
  marketCollateralPosted: bigint;
  marketOutstandingDebt: bigint;
  /** assetsHeld(); null when it reverted (an uninitialised token). */
  assetsHeld: bigint | null;
  interestFee: bigint;
  vestingPeriod: bigint;
  /** getYieldInformation(): the rate stored with the last accrual. */
  vestingRate: bigint;
  vestingEnd: bigint;
  /** IRM.predictedBorrowRate(assetsHeld, debt); null when it reverted. */
  predictedRate: bigint | null;
  collateralCap: bigint;
  debtCap: bigint;
  collRatio: bigint;
  collReqSoft: bigint;
  collReqHard: bigint;
  liqIncBase: bigint;
  liqIncMax: bigint;
  closeFactorBase: bigint;
  actions: { mint: boolean; collateralization: boolean; borrow: boolean };
  /** Shares of this token held by each Earn vault. */
  vaultShares: { vault: string; shares: bigint }[];
}

export interface RawCurvanceMarket {
  manager: string;
  tokens: RawCurvanceToken[];
  redeemPaused: boolean;
  liquidationPaused: boolean;
  transferPaused: boolean;
  holdPeriodSeconds: number;
}

const num = z.number().finite();

export const curvanceTokenSchema = z.object({
  address: z.string(),
  symbol: z.string(),
  name: z.string(),
  decimals: z.number().int(),
  asset: z.object({
    address: z.string(),
    symbol: z.string(),
    decimals: z.number().int(),
    /** USD per unit from Curvance's OracleManager; null when it gave none or an error code. */
    priceUsd: num.nullable(),
    priceError: z.number().int().nullable(),
    /** Principal token maturity, unix seconds; null for other assets. */
    expiry: z.number().int().nullable(),
  }),
  /** 'lend': earns from borrowers. 'collateral': no debt cap and no debt, earns nothing. */
  role: z.enum(['lend', 'collateral']),
  /** Underlying units: everything deposited, including what is lent out. */
  totalAssets: num,
  totalAssetsUsd: num.nullable(),
  totalSupply: num,
  /** Underlying per share. */
  exchangeRate: num,
  /** Underlying units of the shares posted as collateral. */
  collateralPosted: num,
  collateralPostedUsd: num.nullable(),
  /** Most cToken shares that may be posted as collateral (shares, not assets: it does not drift with the exchange rate). 0: closed. */
  collateralCap: num,
  debtCap: num,
  debt: num,
  debtUsd: num.nullable(),
  /** assetsHeld(): lent-out-free assets available to withdraw or borrow. */
  liquidity: num.nullable(),
  liquidityUsd: num.nullable(),
  /** debt / (assetsHeld + debt), the rate model's utilization. */
  utilization: num.nullable(),
  /** Protocol share of interest, 0..1. */
  interestFee: num,
  accrualPeriod: z.number().int(),
  /** Rate stored with the last accrual, and when its period ended (unix seconds). */
  storedBorrowApr: num,
  storedRateEnd: z.number().int(),
  /** Yearly simple rates and the same compounded per accrual period; null on a collateral token. */
  borrowApr: num.nullable(),
  borrowApy: num.nullable(),
  supplyApr: num.nullable(),
  supplyApy: num.nullable(),
  /** Borrow limit against this token as collateral (collRatio / 10000), 0..1. */
  maxLtv: num,
  /** Liquidation LTV when this token is the collateral: soft (liquidation starts), hard. */
  liquidationLtv: num,
  hardLiquidationLtv: num,
  /** Liquidator bonus, base and highest in an auction, as a share of the repaid debt. */
  liquidationBonus: num,
  liquidationBonusMax: num,
  closeFactor: num,
  mintPaused: z.boolean(),
  collateralizationPaused: z.boolean(),
  borrowPaused: z.boolean(),
  /** Underlying units of this token held by the Earn vaults, per vault (already inside totalAssets). */
  vaultHeld: z.array(z.object({ vault: z.string(), assets: num })),
});

export const curvanceMarketSchema = z.object({
  manager: z.string(),
  /** "wsrUSD | USDC": the two underlying assets, collateral-only side first where there is one. */
  name: z.string(),
  redeemPaused: z.boolean(),
  liquidationPaused: z.boolean(),
  transferPaused: z.boolean(),
  /** Maturity (unix seconds) when one of the two assets is a principal token; otherwise null. */
  expiry: z.number().int().nullable(),
  /** Seconds a new collateral post or borrow holds redemptions (MIN_HOLD_PERIOD). */
  holdPeriod: z.number().int(),
  tokens: z.array(curvanceTokenSchema).length(2),
});

export const curvanceSnapshotSchema = z.object({
  fetchedAt: z.string(),
  chainId: z.number().int(),
  registry: z.string(),
  oracleManager: z.string(),
  blockNumber: z.number().int(),
  blockTimestamp: z.number().int(),
  markets: z.array(curvanceMarketSchema),
  /** Market managers that failed this run; carried forward from the previous snapshot. */
  failed: z.array(z.object({ key: z.string(), error: z.string() })).optional(),
});

export type CurvanceToken = z.infer<typeof curvanceTokenSchema>;
export type CurvanceMarket = z.infer<typeof curvanceMarketSchema>;
export type CurvanceSnapshot = z.infer<typeof curvanceSnapshotSchema>;

export function buildCurvanceToken(raw: RawCurvanceToken): CurvanceToken {
  const d = raw.asset.decimals;
  const totalAssets = unitsToNumber(raw.totalAssets, d);
  const totalSupply = unitsToNumber(raw.totalSupply, raw.decimals);
  const debt = unitsToNumber(raw.marketOutstandingDebt, d);
  const exchangeRate = totalSupply > 0 ? totalAssets / totalSupply : 1;
  const priceUsd =
    raw.asset.priceError === 0 && raw.asset.priceRaw !== null && raw.asset.priceRaw > 0n
      ? Number(raw.asset.priceRaw) / WAD
      : null;
  const usd = (amount: number) => (priceUsd === null ? null : amount * priceUsd);
  const lend = raw.debtCap > 0n || raw.marketOutstandingDebt > 0n;
  const fee = Number(raw.interestFee) / BPS;
  const period = Number(raw.vestingPeriod);
  const liquidity = raw.assetsHeld === null ? null : unitsToNumber(raw.assetsHeld, d);
  const utilization =
    liquidity === null
      ? totalAssets > 0
        ? Math.min(debt / totalAssets, 1)
        : null
      : debt + liquidity > 0
        ? debt / (debt + liquidity)
        : 0;
  const rate = raw.predictedRate;
  const growth =
    lend && rate !== null ? lenderGrowthPerPeriod(rate, debt, totalAssets, fee, period) : null;
  const toApy = (g: number) => Math.expm1((SECONDS_PER_YEAR / period) * Math.log1p(g));
  const collateralPosted = unitsToNumber(raw.marketCollateralPosted, raw.decimals) * exchangeRate;
  const capShares = unitsToNumber(raw.collateralCap, raw.decimals);
  return {
    address: raw.address,
    symbol: raw.symbol,
    name: raw.name,
    decimals: raw.decimals,
    asset: {
      address: raw.asset.address,
      symbol: raw.asset.symbol,
      decimals: d,
      priceUsd,
      priceError: raw.asset.priceError,
      expiry: raw.asset.expiry === null ? null : Number(raw.asset.expiry),
    },
    role: lend ? 'lend' : 'collateral',
    totalAssets,
    totalAssetsUsd: usd(totalAssets),
    totalSupply,
    exchangeRate,
    collateralPosted,
    collateralPostedUsd: usd(collateralPosted),
    collateralCap: capShares,
    debtCap: unitsToNumber(raw.debtCap, d),
    debt,
    debtUsd: usd(debt),
    liquidity,
    liquidityUsd: liquidity === null ? null : usd(liquidity),
    utilization,
    interestFee: fee,
    accrualPeriod: period,
    storedBorrowApr: curvanceRateToApr(raw.vestingRate),
    storedRateEnd: Number(raw.vestingEnd),
    borrowApr: lend && rate !== null ? curvanceRateToApr(rate) : null,
    borrowApy: lend && rate !== null ? curvanceRateToApy(rate, period) : null,
    supplyApr: growth === null ? null : (growth / period) * SECONDS_PER_YEAR,
    supplyApy: growth === null ? null : toApy(growth),
    maxLtv: Number(raw.collRatio) / BPS,
    liquidationLtv: liquidationLtv(Number(raw.collReqSoft)),
    hardLiquidationLtv: liquidationLtv(Number(raw.collReqHard)),
    liquidationBonus: Math.max(0, Number(raw.liqIncBase) / BPS - 1),
    liquidationBonusMax: Math.max(0, Number(raw.liqIncMax) / BPS - 1),
    closeFactor: Number(raw.closeFactorBase) / BPS,
    mintPaused: raw.actions.mint,
    collateralizationPaused: raw.actions.collateralization,
    borrowPaused: raw.actions.borrow,
    vaultHeld: raw.vaultShares
      .filter((v) => v.shares > 0n)
      .map((v) => ({
        vault: v.vault,
        assets: unitsToNumber(v.shares, raw.decimals) * exchangeRate,
      })),
  };
}

export function buildCurvanceMarket(raw: RawCurvanceMarket): CurvanceMarket {
  const tokens = raw.tokens.map(buildCurvanceToken);
  // Collateral-only side first, so "wsrUSD | USDC" reads collateral | loan like Curvance names it.
  const ordered = tokens.toSorted((a, b) =>
    a.role === b.role ? 0 : a.role === 'collateral' ? -1 : 1,
  );
  return {
    manager: raw.manager,
    name: ordered.map((t) => t.asset.symbol).join(' | '),
    redeemPaused: raw.redeemPaused,
    liquidationPaused: raw.liquidationPaused,
    transferPaused: raw.transferPaused,
    expiry: tokens.map((t) => t.asset.expiry).find((e) => e !== null) ?? null,
    holdPeriod: raw.holdPeriodSeconds,
    tokens: tokens as [CurvanceToken, CurvanceToken],
  };
}
