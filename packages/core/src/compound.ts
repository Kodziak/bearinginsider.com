import { z } from 'zod';
import { unitsToNumber } from './morpho-vaults';

/**
 * Compound v3 (Comet) markets as lending markets. One Comet is one market: lenders supply and
 * borrowers take a single base asset (USDC, WETH...), against collateral assets that earn nothing
 * and cannot be borrowed. Written by the indexer pipeline `compound-markets` into api_snapshots
 * (source COMPOUND_MARKETS_SOURCE).
 *
 * Every number is read on-chain from one block per chain. Rates are ratios (0.0642 = 6.42%); token
 * amounts are decimal-adjusted numbers; raw bigints never leave the pipeline.
 */

export const COMPOUND_MARKETS_SOURCE = 'compound:markets';

const SECONDS_PER_YEAR = 31_536_000;
/** Comet rates, factors and utilization are fixed point with 18 decimals. */
const FACTOR_SCALE = 1e18;
/** Comet price feeds answer with 8 decimals. */
const PRICE_SCALE = 1e8;

const COMET_REPO =
  'https://github.com/compound-finance/comet/blob/f766f51583c23acc33b2a7824654ef2029a96804/deployments';

/**
 * One Comet. Addresses from Compound's own deployment files (sourceUrl, fetched 2026-12-15) and
 * confirmed on-chain the same day: baseToken(), symbol() and decimals() match.
 *
 * `quote` is the unit the Comet's price feeds answer in. USD markets answer in USD. The WETH,
 * wstETH and WBTC markets answer in their base asset (base price = 1e8), so their USD price is
 * the price the USD market named in `usdRef` (same chain, same block) uses for the base token.
 */
export interface CometDef {
  key: string;
  chainId: number;
  comet: string;
  baseSymbol: string;
  quote: 'usd' | 'base';
  /** USD Comet on the same chain that lists this market's base token as collateral. */
  usdRef?: string;
  sourceUrl: string;
  checkedAt: string;
}

const MAINNET_USDC = '0xc3d688B66703497DAA19211EEdff47f25384cdc3';
const ARBITRUM_USDC = '0x9c4ec768c28520B50860ea7a15bd7213a9fF58bf';

export const COMET_MARKETS: readonly CometDef[] = [
  {
    key: 'usdc',
    chainId: 1,
    comet: MAINNET_USDC,
    baseSymbol: 'USDC',
    quote: 'usd',
    sourceUrl: `${COMET_REPO}/mainnet/usdc/roots.json`,
    checkedAt: '2026-12-15',
  },
  {
    key: 'usdt',
    chainId: 1,
    comet: '0x3Afdc9BCA9213A35503b077a6072F3D0d5AB0840',
    baseSymbol: 'USDT',
    quote: 'usd',
    sourceUrl: `${COMET_REPO}/mainnet/usdt/roots.json`,
    checkedAt: '2026-12-15',
  },
  {
    key: 'usds',
    chainId: 1,
    comet: '0x5D409e56D886231aDAf00c8775665AD0f9897b56',
    baseSymbol: 'USDS',
    quote: 'usd',
    sourceUrl: `${COMET_REPO}/mainnet/usds/roots.json`,
    checkedAt: '2026-12-15',
  },
  {
    key: 'weth',
    chainId: 1,
    comet: '0xA17581A9E3356d9A858b789D68B4d866e593aE94',
    baseSymbol: 'WETH',
    quote: 'base',
    usdRef: MAINNET_USDC,
    sourceUrl: `${COMET_REPO}/mainnet/weth/roots.json`,
    checkedAt: '2026-12-15',
  },
  {
    key: 'wsteth',
    chainId: 1,
    comet: '0x3D0bb1ccaB520A66e607822fC55BC921738fAFE3',
    baseSymbol: 'wstETH',
    quote: 'base',
    usdRef: MAINNET_USDC,
    sourceUrl: `${COMET_REPO}/mainnet/wsteth/roots.json`,
    checkedAt: '2026-12-15',
  },
  {
    key: 'wbtc',
    chainId: 1,
    comet: '0xe85Dc543813B8c2CFEaAc371517b925a166a9293',
    baseSymbol: 'WBTC',
    quote: 'base',
    usdRef: MAINNET_USDC,
    sourceUrl: `${COMET_REPO}/mainnet/wbtc/roots.json`,
    checkedAt: '2026-12-15',
  },
  {
    key: 'usdc',
    chainId: 42161,
    comet: ARBITRUM_USDC,
    baseSymbol: 'USDC',
    quote: 'usd',
    sourceUrl: `${COMET_REPO}/arbitrum/usdc/roots.json`,
    checkedAt: '2026-12-15',
  },
  {
    key: 'usdc.e',
    chainId: 42161,
    comet: '0xA5EDBDD9646f8dFF606d7448e414884C7d905dCA',
    baseSymbol: 'USDC.e',
    quote: 'usd',
    sourceUrl: `${COMET_REPO}/arbitrum/usdc.e/roots.json`,
    checkedAt: '2026-12-15',
  },
  {
    key: 'usdt',
    chainId: 42161,
    comet: '0xd98Be00b5D27fc98112BdE293e487f8D4cA57d07',
    baseSymbol: 'USDT',
    quote: 'usd',
    sourceUrl: `${COMET_REPO}/arbitrum/usdt/roots.json`,
    checkedAt: '2026-12-15',
  },
  {
    key: 'weth',
    chainId: 42161,
    comet: '0x6f7D514bbD4aFf3BcD1140B7344b32f063dEe486',
    baseSymbol: 'WETH',
    quote: 'base',
    usdRef: ARBITRUM_USDC,
    sourceUrl: `${COMET_REPO}/arbitrum/weth/roots.json`,
    checkedAt: '2026-12-15',
  },
];

// --- pure math -------------------------------------------------------------------------------

/** Comet per-second rate (1e18 scale) to a yearly simple rate, the APR Compound's app shows. */
export const cometRateToApr = (perSecond: bigint | number): number =>
  (Number(perSecond) / FACTOR_SCALE) * SECONDS_PER_YEAR;

/** Comet per-second rate to APY, compounded per second (the conversion used for Aave rates). */
export function cometRateToApy(perSecond: bigint | number): number {
  const r = Number(perSecond) / FACTOR_SCALE;
  return Math.expm1(SECONDS_PER_YEAR * Math.log1p(r));
}

/** Comet 1e18 fixed point factor (collateral factors, utilization) to a ratio. */
export const cometFactor = (raw: bigint | number): number => Number(raw) / FACTOR_SCALE;

/**
 * USD price of a token in a Comet whose feeds answer in `quote` units: price / base price x the
 * base token's USD price. Null when any input is missing or not positive.
 */
export function cometUsdPrice(
  priceRaw: bigint | null,
  basePriceRaw: bigint | null,
  baseUsd: number | null,
): number | null {
  if (priceRaw === null || basePriceRaw === null || baseUsd === null) return null;
  if (!(basePriceRaw > 0n) || !(baseUsd > 0)) return null;
  const v = (Number(priceRaw) / Number(basePriceRaw)) * baseUsd;
  return Number.isFinite(v) && v > 0 ? v : null;
}

export const cometPriceToNumber = (raw: bigint): number => Number(raw) / PRICE_SCALE;

// --- raw -> snapshot row ---------------------------------------------------------------------

export interface RawCometCollateral {
  asset: string;
  symbol: string;
  decimals: number;
  priceFeed: string;
  priceRaw: bigint | null;
  borrowCollateralFactor: bigint;
  liquidateCollateralFactor: bigint;
  liquidationFactor: bigint;
  /** Token units with `decimals`. */
  supplyCap: bigint;
  totalSupplyAsset: bigint;
}

export interface RawComet {
  def: CometDef;
  blockNumber: bigint;
  blockTimestamp: bigint;
  name: string;
  symbol: string;
  base: { address: string; symbol: string; decimals: number; priceFeed: string };
  basePriceRaw: bigint | null;
  /** USD price of the base token, already resolved (own feed or usdRef). */
  baseUsd: number | null;
  baseUsdSource: string;
  utilization: bigint;
  supplyRate: bigint;
  borrowRate: bigint;
  totalSupply: bigint;
  totalBorrow: bigint;
  baseBorrowMin: bigint;
  reserves: bigint | null;
  targetReserves: bigint | null;
  storeFrontPriceFactor: bigint | null;
  irm: {
    supplyKink: bigint;
    supplySlopeLow: bigint;
    supplySlopeHigh: bigint;
    supplyBase: bigint;
    borrowKink: bigint;
    borrowSlopeLow: bigint;
    borrowSlopeHigh: bigint;
    borrowBase: bigint;
  } | null;
  paused: {
    supply: boolean;
    transfer: boolean;
    withdraw: boolean;
    absorb: boolean;
    buy: boolean;
  } | null;
  collaterals: RawCometCollateral[];
}

export function buildCometMarket(raw: RawComet): CometMarket {
  const d = raw.base.decimals;
  const supplied = unitsToNumber(raw.totalSupply, d);
  const borrowed = unitsToNumber(raw.totalBorrow, d);
  const usd = (amount: number) => (raw.baseUsd === null ? null : amount * raw.baseUsd);
  const yearly = (perSecond: bigint) => cometRateToApr(perSecond);
  return {
    key: raw.def.key,
    chainId: raw.def.chainId,
    comet: raw.def.comet,
    name: raw.name,
    symbol: raw.symbol,
    sourceUrl: raw.def.sourceUrl,
    checkedAt: raw.def.checkedAt,
    blockNumber: Number(raw.blockNumber),
    blockTimestamp: Number(raw.blockTimestamp),
    base: { ...raw.base, priceUsd: raw.baseUsd, priceSource: raw.baseUsdSource },
    supplyApr: cometRateToApr(raw.supplyRate),
    borrowApr: cometRateToApr(raw.borrowRate),
    supplyApy: cometRateToApy(raw.supplyRate),
    borrowApy: cometRateToApy(raw.borrowRate),
    utilization: Math.min(cometFactor(raw.utilization), 1),
    totalSupplied: supplied,
    totalBorrowed: borrowed,
    totalSuppliedUsd: usd(supplied),
    totalBorrowedUsd: usd(borrowed),
    availableLiquidity: Math.max(0, supplied - borrowed),
    baseBorrowMin: unitsToNumber(raw.baseBorrowMin, d),
    reserves: raw.reserves === null ? null : Number(raw.reserves) / 10 ** d,
    targetReserves: raw.targetReserves === null ? null : unitsToNumber(raw.targetReserves, d),
    storeFrontPriceFactor:
      raw.storeFrontPriceFactor === null ? null : cometFactor(raw.storeFrontPriceFactor),
    irm: raw.irm
      ? {
          supplyKink: cometFactor(raw.irm.supplyKink),
          supplySlopeLow: yearly(raw.irm.supplySlopeLow),
          supplySlopeHigh: yearly(raw.irm.supplySlopeHigh),
          supplyBase: yearly(raw.irm.supplyBase),
          borrowKink: cometFactor(raw.irm.borrowKink),
          borrowSlopeLow: yearly(raw.irm.borrowSlopeLow),
          borrowSlopeHigh: yearly(raw.irm.borrowSlopeHigh),
          borrowBase: yearly(raw.irm.borrowBase),
        }
      : null,
    paused: raw.paused,
    collaterals: raw.collaterals.map((c) => {
      const priceUsd = cometUsdPrice(c.priceRaw, raw.basePriceRaw, raw.baseUsd);
      const total = unitsToNumber(c.totalSupplyAsset, c.decimals);
      return {
        asset: c.asset,
        symbol: c.symbol,
        decimals: c.decimals,
        priceFeed: c.priceFeed,
        priceUsd,
        borrowCollateralFactor: cometFactor(c.borrowCollateralFactor),
        liquidateCollateralFactor: cometFactor(c.liquidateCollateralFactor),
        liquidationPenalty: Math.max(0, 1 - cometFactor(c.liquidationFactor)),
        supplyCap: unitsToNumber(c.supplyCap, c.decimals),
        totalSupplied: total,
        totalSuppliedUsd: priceUsd === null ? null : total * priceUsd,
      };
    }),
  };
}

// --- schema ----------------------------------------------------------------------------------

const num = z.number().finite();

export const cometCollateralSchema = z.object({
  asset: z.string(),
  symbol: z.string(),
  decimals: z.number().int(),
  priceFeed: z.string(),
  priceUsd: num.nullable(),
  /** Most a user can borrow against this collateral, as a share of its value. */
  borrowCollateralFactor: num,
  /** Past this share of the collateral's value the position can be absorbed (liquidated). */
  liquidateCollateralFactor: num,
  /** Share of the collateral's value lost on absorption: 1 - liquidationFactor. */
  liquidationPenalty: num,
  /**
   * Most collateral the market accepts, token units. Comet rejects any supply that would take the
   * total past it, so 0 means no new supply is accepted (unlike Aave, where 0 means no cap).
   */
  supplyCap: num,
  totalSupplied: num,
  totalSuppliedUsd: num.nullable(),
});

export const cometMarketSchema = z.object({
  /** CometDef.key; unique together with chainId. */
  key: z.string(),
  chainId: z.number().int(),
  comet: z.string(),
  /** name() and symbol() of the Comet: "Compound USDC", "cUSDCv3". */
  name: z.string(),
  symbol: z.string(),
  sourceUrl: z.string(),
  checkedAt: z.string(),
  blockNumber: z.number().int(),
  blockTimestamp: z.number().int(),
  base: z.object({
    address: z.string(),
    symbol: z.string(),
    decimals: z.number().int(),
    priceFeed: z.string(),
    priceUsd: num.nullable(),
    /** Where the USD price comes from, in words. */
    priceSource: z.string(),
  }),
  /** Yearly simple rates (what Compound's app shows) and the same compounded per second. */
  supplyApr: num,
  borrowApr: num,
  supplyApy: num,
  borrowApy: num,
  /** totalBorrow / totalSupply as the Comet computes it, 0..1. */
  utilization: num,
  totalSupplied: num,
  totalBorrowed: num,
  totalSuppliedUsd: num.nullable(),
  totalBorrowedUsd: num.nullable(),
  /** Supplied minus borrowed, base units. */
  availableLiquidity: num,
  /** Smallest borrow the market allows, base units. */
  baseBorrowMin: num,
  /** Protocol reserves held in the base asset (can be negative), base units. */
  reserves: num.nullable(),
  targetReserves: num.nullable(),
  storeFrontPriceFactor: num.nullable(),
  /** Kinked rate model, yearly simple rates; kinks are utilizations. */
  irm: z
    .object({
      supplyKink: num,
      supplySlopeLow: num,
      supplySlopeHigh: num,
      supplyBase: num,
      borrowKink: num,
      borrowSlopeLow: num,
      borrowSlopeHigh: num,
      borrowBase: num,
    })
    .nullable(),
  paused: z
    .object({
      supply: z.boolean(),
      transfer: z.boolean(),
      withdraw: z.boolean(),
      absorb: z.boolean(),
      buy: z.boolean(),
    })
    .nullable(),
  collaterals: z.array(cometCollateralSchema),
});

export const compoundSnapshotSchema = z.object({
  fetchedAt: z.string(),
  markets: z.array(cometMarketSchema),
  /** Comets that failed this run (`chainId:key`); carried forward from the previous snapshot. */
  failed: z.array(z.object({ key: z.string(), error: z.string() })).optional(),
});

export type CometCollateral = z.infer<typeof cometCollateralSchema>;
export type CometMarket = z.infer<typeof cometMarketSchema>;
export type CompoundSnapshot = z.infer<typeof compoundSnapshotSchema>;

/**
 * Comet rate at utilization `u` from the kinked model (yearly simple rates): base + slopeLow x u
 * up to the kink, then + slopeHigh x (u - kink). Supply uses the supply parameters (Comet sets its
 * own supply curve; there is no reserve factor).
 */
export function cometRateAt(
  u: number,
  p: { kink: number; slopeLow: number; slopeHigh: number; base: number },
): number {
  return u <= p.kink
    ? p.base + p.slopeLow * u
    : p.base + p.slopeLow * p.kink + p.slopeHigh * (u - p.kink);
}
