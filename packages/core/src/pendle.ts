import { z } from 'zod';

/**
 * Pendle V2 markets (fixed rates). Written by the indexer pipeline `pendle-markets` into
 * api_snapshots (source PENDLE_MARKETS_SOURCE), read by the web page /fixed-rates.
 *
 * Source: the chain only. Pendle's REST API (api-v2.pendle.finance) and website are not used: the
 * Terms of Use (PENDLE_TERMS_URL, "Date Last Revised: 1 October 2026", section 2) say "User shall not
 * crawl, scrape, cache or otherwise access any content from the Website via automated means". The
 * same sentence goes on "and User shall not use automated data collection, data mining, robots or
 * any other data gathering methods of any kind on the Website and/or Pendle Protocol", and the terms
 * define "Pendle Protocol" to include the Smart Contracts. Whether reading public chain state falls
 * under that is the owner's call: decided on 2026-12-15 to read and show it.
 *
 * Market discovery: CreateNewMarket logs of every market factory named in Pendle's official
 * deployment files (PENDLE_DEPLOYMENTS_URL, pinned commit), confirmed on chain by bytecode at the
 * deploy block found by binary search on 2026-12-15. A market counts only when its own factory()
 * read returns the factory that emitted the log.
 *
 * Maths, from MarketMathCore.sol at the same commit:
 * - `lastLnImpliedRate` (1e18) is ln(1 + r) per year of 365 days, set by the market's last trade.
 *   The implied fixed rate is r = exp(ln) - 1: what a PT bought at that price returns, annualised,
 *   if held to expiry. It is a quote at the last trade, not a fill for size and not a realised return.
 * - PT price in the accounting asset = exp(-ln × secondsToExpiry / YEAR) (the inverse of
 *   `_getExchangeRateFromImpliedRate`).
 * - Pool liquidity in the accounting asset = totalPt × ptPrice + totalSy × SY.exchangeRate / 1e18
 *   (`syToAsset`; PT raw units are asset raw units, as the market adds them directly).
 *
 * PT fixed rate, the underlying's own yield, YT implied yield and LP yield are different numbers. Only
 * the PT fixed rate is read here, and it never feeds the site's rankings or medians (it is not a
 * realised 30-day figure).
 */

export const PENDLE_MARKETS_SOURCE = 'pendle:markets';
export const PENDLE_TERMS_URL = 'https://docs.pendle.finance/pendle-v2/TermsOfUse';
export const PENDLE_COMMIT = '82e69f0b2279c85f250a87cb0fe16a2b432ebb72';
export const PENDLE_DEPLOYMENTS_URL = `https://github.com/pendle-finance/pendle-core-v2-public/tree/${PENDLE_COMMIT}/deployments`;
export const PENDLE_ADDRESSES_CHECKED = '2026-12-15';

export const YEAR_SECONDS = 365 * 86_400;

export interface PendleFactory {
  /** The key in Pendle's deployment file. */
  key: string;
  address: `0x${string}`;
  /** First block with bytecode (binary search on eth_getCode, 2026-12-15). */
  deployBlock: number;
}

/** Market factories per chain from `deployments/<chainId>-core.json` at PENDLE_COMMIT. */
export const PENDLE_MARKET_FACTORIES: Record<number, PendleFactory[]> = {
  1: [
    {
      key: 'marketFactory',
      address: '0x27b1dAcd74688aF24a64BD3C9C1B143118740784',
      deployBlock: 16032059,
    },
    {
      key: 'marketFactoryV3',
      address: '0x1A6fCc85557BC4fB7B534ed835a03EF056552D52',
      deployBlock: 18669498,
    },
    {
      key: 'marketFactoryV4',
      address: '0x3d75Bd20C983edb5fD218A1b7e0024F1056c7A2F',
      deployBlock: 20323253,
    },
    {
      key: 'marketFactoryV5',
      address: '0x6fcf753f2C67b83f7B09746Bbc4FA0047b35D050',
      deployBlock: 20512280,
    },
    {
      key: 'marketFactoryV6',
      address: '0x6d247b1c044fA1E22e6B04fA9F71Baf99EB29A9f',
      deployBlock: 23638439,
    },
  ],
  42161: [
    {
      key: 'marketFactory',
      address: '0xf5a7De2D276dbda3EEf1b62A9E718EFf4d29dDC8',
      deployBlock: 62979673,
    },
    {
      key: 'marketFactoryV3',
      address: '0x2FCb47B58350cD377f94d3821e7373Df60bD9Ced',
      deployBlock: 154873897,
    },
    {
      key: 'marketFactoryV4',
      address: '0xd9f5e9589016da862D2aBcE980A5A5B99A94f3E8',
      deployBlock: 233004891,
    },
    {
      key: 'marketFactoryV5',
      address: '0xd29e76c6F15ada0150D10A1D3f45aCCD2098283B',
      deployBlock: 242035998,
    },
    {
      key: 'marketFactoryV6',
      address: '0x49F2f7002669E0e4425Fa0203975625Ab4af3143',
      deployBlock: 392471311,
    },
  ],
  143: [
    {
      key: 'marketFactoryV6',
      address: '0xA3cb62a49b66eB2536cf6F3C7AC82293784888A3',
      deployBlock: 75588954,
    },
  ],
};

/** Native-asset placeholder some SYs report as their accounting asset. */
export const NATIVE_ASSET = '0x0000000000000000000000000000000000000000';

// --- snapshot --------------------------------------------------------------------------------

const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/);

export const pendleMarketSchema = z.object({
  chainId: z.number(),
  market: address,
  factory: address,
  pt: address,
  yt: address,
  sy: address,
  /** Unix seconds. */
  expiry: z.number(),
  expired: z.boolean(),
  ptSymbol: z.string().nullable(),
  ptDecimals: z.number().nullable(),
  syName: z.string().nullable(),
  /** The token the SY wraps (sUSDe, a vault share, an LST). Links to a tracked product by address. */
  yieldToken: address.nullable(),
  yieldTokenSymbol: z.string().nullable(),
  /** The accounting asset: PT redeems 1:1 in it at expiry. 0 = token, 1 = AMM LP, 2 = bridged. */
  asset: z.object({
    type: z.number(),
    address,
    symbol: z.string().nullable(),
    decimals: z.number(),
    /** Set when the asset is Pendle's 18-decimal wrapper (PendleDecimalsWrapper): its rawToken(). */
    wraps: z.object({ address, symbol: z.string().nullable() }).optional(),
  }),
  /** Raw reads, base-10 strings, so the maths can be redone. */
  raw: z.object({
    totalPt: z.string(),
    totalSy: z.string(),
    lastLnImpliedRate: z.string(),
    syExchangeRate: z.string(),
  }),
  /** exp(ln) - 1. Null after expiry. */
  impliedRate: z.number().nullable(),
  /** PT price in the accounting asset. 1 after expiry. */
  ptPrice: z.number().nullable(),
  /** Pool liquidity in the accounting asset. Null when units do not line up. */
  liquidityAsset: z.number().nullable(),
  /** liquidityAsset × assetUsd; null when no dated USD price is held for the accounting asset. */
  liquidityUsd: z.number().nullable(),
  assetUsd: z.object({ price: z.number(), at: z.string(), source: z.string() }).nullable(),
});
export type PendleMarket = z.infer<typeof pendleMarketSchema>;

export const pendleChainReadSchema = z.object({
  chainId: z.number(),
  blockNumber: z.number(),
  /** ISO time of the pinned block: the as-of of every figure read on this chain. */
  blockTime: z.string(),
  /** CreateNewMarket logs are scanned up to here; the next run starts at +1. */
  scannedTo: z.number(),
  /** Every market any factory created, as discovered (expired included), for the next run. */
  known: z.array(z.object({ market: address, factory: address })),
});
export type PendleChainRead = z.infer<typeof pendleChainReadSchema>;

export const pendleSnapshotSchema = z.object({
  fetchedAt: z.string(),
  source: z.string(),
  chains: z.array(pendleChainReadSchema),
  /** Active and recently matured markets with their reads. */
  markets: z.array(pendleMarketSchema),
  /** Chains whose read failed this run (their markets are absent, never zero). */
  failed: z.array(z.object({ chainId: z.number(), error: z.string() })).optional(),
});
export type PendleSnapshot = z.infer<typeof pendleSnapshotSchema>;

/** CoinGecko `/simple/token_price/{platform}` by contract address, with the price's own time. */
export const coingeckoTokenPricesSchema = z.record(
  z.string(),
  z.object({ usd: z.number().nullish(), last_updated_at: z.number().nullish() }),
);

// --- maths -----------------------------------------------------------------------------------

const WAD = 1e18;

/** Annual implied fixed rate from Pendle's ln implied rate (1e18 fixed point). */
export function impliedRateFromLn(lnImpliedRate: bigint): number {
  return Math.expm1(Number(lnImpliedRate) / WAD);
}

/** PT price in the accounting asset, `secondsToExpiry` before expiry; 1 at or after expiry. */
export function ptPriceFromLn(lnImpliedRate: bigint, secondsToExpiry: number): number {
  if (secondsToExpiry <= 0) return 1;
  return Math.exp((-Number(lnImpliedRate) / WAD) * (secondsToExpiry / YEAR_SECONDS));
}

/**
 * Pool liquidity in the accounting asset: PT valued at `ptPrice` plus SY converted at the SY's
 * exchange rate. Raw amounts are in asset base units (`decimals`).
 */
export function liquidityInAsset(
  totalPt: bigint,
  totalSy: bigint,
  syExchangeRate: bigint,
  ptPrice: number,
  decimals: number,
): number {
  const syAsAsset = (totalSy * syExchangeRate) / 10n ** 18n;
  const scale = 10 ** decimals;
  return (Number(totalPt) / scale) * ptPrice + Number(syAsAsset) / scale;
}

/** Whole days left until expiry at `nowSec` (0 once matured). */
export const daysToExpiry = (expiry: number, nowSec: number) =>
  Math.max(0, Math.floor((expiry - nowSec) / 86_400));

/** Matured markets stay in the snapshot this long, so the page can say they matured. */
export const PENDLE_MATURED_KEEP_DAYS = 30;

export type PendleListing = 'listed' | 'below-floor' | 'unpriced' | 'matured';

/**
 * The listing rule: an active market is listed when its pool liquidity has a dated USD value at or
 * above the floor. Markets with no USD reference for the accounting asset are counted, not listed,
 * since we cannot tell their size in dollars.
 */
export function pendleListing(m: PendleMarket, floorUsd: number): PendleListing {
  if (m.expired) return 'matured';
  if (m.liquidityUsd === null) return 'unpriced';
  return m.liquidityUsd >= floorUsd ? 'listed' : 'below-floor';
}

/** IPMarketFactory's market creation event (contracts/interfaces/IPMarketFactory.sol). */
export const CREATE_NEW_MARKET_EVENT =
  'event CreateNewMarket(address indexed market, address indexed PT, int256 scalarRoot, int256 initialAnchor, uint256 lnFeeRateRoot)';
