import { z } from 'zod';
import {
  CHAINLINK_ETHEREUM_EQUIVALENT,
  CHAINLINK_FRESH_MS,
  chainlinkTokenFallback,
  type ChainlinkTokenSnapshot,
} from './chainlink-tokens';
import {
  PEG_ASSETS,
  SPOT_ONLY_ASSETS,
  spotSymbolOf,
  type PegSnapshot,
  type SpotSnapshot,
} from './pegs';
import { TARGET_UTILIZATION } from './rates';
import { tokenDexFallback, type TokenDexSnapshot } from './token-dex-prices';

export { TARGET_UTILIZATION };

/**
 * Morpho Blue AdaptiveCurveIRM, as the Morpho Read API reports it.
 *
 * Facts and where they come from (checked 2026-12-04):
 * - Target utilization 90% and curve steepness 4: Morpho docs (learn/concepts/blue/irm) and
 *   `borrowRateView` called on both allow-listed IRMs below. Holding rateAtTarget fixed, the rate is
 *   x0.25 at 0% utilization, x1 at 90%, x2.5 at 95% and x4 at 100%. The IRM does not expose these
 *   as public getters, so the on-chain evidence is behavioural, not a constant read.
 * - APY = exp(ratePerSecond x 31,536,000) - 1. Supply rate = borrow rate x utilization x (1 - fee),
 *   compounded after scaling (Morpho docs, "Supply APY Calculation").
 * - rateAtTarget is the per-second rate at 90% utilization, in WAD (1e18). It drifts with
 *   utilization over time, so a curve is only valid for the rateAtTarget it was drawn with.
 */
export const CURVE_STEEPNESS = 4;
export const SECONDS_PER_YEAR = 31_536_000;

/**
 * IRM contracts verified to follow the curve above. Anything else gets no curve.
 * Add an entry only after calling `borrowRateView` on it and checking x0.25 / x1 / x2.5 / x4.
 */
export const ADAPTIVE_CURVE_IRMS: Readonly<Record<number, readonly string[]>> = {
  1: ['0x870ac11d48b15db9a138cf899d20f13f79ba00bc'],
  143: ['0x09475a3d6ea8c314c592b1a3799bde044e2f400f'],
};

export function isAdaptiveCurveIrm(chainId: number, irm: string): boolean {
  return ADAPTIVE_CURVE_IRMS[chainId]?.includes(irm.toLowerCase()) ?? false;
}

/** WAD string (1e18 = 1) to a plain number. Precision loss past 2^53 is irrelevant for rates. */
export function wadToNumber(wad: string | number | bigint): number {
  return Number(wad) / 1e18;
}

const clamp01 = (u: number) => Math.min(1, Math.max(0, u));

/**
 * Borrow rate per second at a utilization, for a market whose rate at target is `rateAtTarget`
 * (per second, as a plain number: WAD / 1e18).
 */
export function borrowRateAt(utilization: number, rateAtTarget: number): number {
  const u = clamp01(utilization);
  const err =
    u > TARGET_UTILIZATION
      ? (u - TARGET_UTILIZATION) / (1 - TARGET_UTILIZATION)
      : (u - TARGET_UTILIZATION) / TARGET_UTILIZATION;
  const coeff = err < 0 ? 1 - 1 / CURVE_STEEPNESS : CURVE_STEEPNESS - 1;
  return (coeff * err + 1) * rateAtTarget;
}

/** Supply rate per second: borrow rate x utilization x (1 - fee). `fee` is a ratio (0.1 = 10%). */
export function supplyRateAt(utilization: number, rateAtTarget: number, fee: number): number {
  return borrowRateAt(utilization, rateAtTarget) * clamp01(utilization) * (1 - fee);
}

/** Compound a per-second rate over a year, the way Morpho reports APY. */
export function rateToApy(ratePerSecond: number): number {
  return Math.expm1(ratePerSecond * SECONDS_PER_YEAR);
}

export const borrowApyAt = (utilization: number, rateAtTarget: number) =>
  rateToApy(borrowRateAt(utilization, rateAtTarget));

export const supplyApyAt = (utilization: number, rateAtTarget: number, fee: number) =>
  rateToApy(supplyRateAt(utilization, rateAtTarget, fee));

export interface CurvePoint {
  utilization: number;
  borrowApy: number;
  supplyApy: number;
}

/** Evenly spaced samples from 0 to 100%, always including the 90% kink exactly. */
export function curveSamples(rateAtTarget: number, fee: number, steps = 200): CurvePoint[] {
  const us = new Set<number>([TARGET_UTILIZATION]);
  for (let i = 0; i <= steps; i++) us.add(i / steps);
  return [...us]
    .toSorted((a, b) => a - b)
    .map((utilization) => ({
      utilization,
      borrowApy: borrowApyAt(utilization, rateAtTarget),
      supplyApy: supplyApyAt(utilization, rateAtTarget, fee),
    }));
}

/**
 * Snapshot payloads, as the indexer stores them in api_snapshots (source 'morpho' and
 * 'morpho:history'). Field names inside `config`, `state` and the like are the Read API's own
 * (https://api.morpho.org/v0, OpenAPI at https://docs.morpho.org/openapi.json).
 */
const str = z.string();
const intLike = z.union([z.number(), z.string()]);

export const morphoChainSchema = z.looseObject({
  chain_id: z.number(),
  name: str,
  last_indexed_block: intLike.nullish(),
});
export const morphoChainsResponseSchema = z.looseObject({ data: z.array(morphoChainSchema) });

export const morphoMarketConfigSchema = z.looseObject({
  chain_id: z.number(),
  market_id: str,
  loan_token: str,
  collateral_token: str,
  oracle_address: str,
  irm_address: str,
  lltv_wad: str,
  creation_block_number: intLike.optional(),
  creation_timestamp: z.number().optional(),
});
export const morphoMarketListSchema = z.looseObject({
  data: z.array(morphoMarketConfigSchema),
  cursor: z.string().nullish(),
});

export const morphoMarketStateSchema = z.looseObject({
  chain_id: z.number(),
  market_id: str,
  last_indexed_block: intLike,
  last_accrual_timestamp: z.number(),
  total_supply_assets: str,
  total_borrow_assets: str,
  fee_wad: str,
  rate_at_target_per_second_wad: str,
});
export const morphoMarketStateResponseSchema = z.looseObject({ data: morphoMarketStateSchema });

export const morphoLiquiditySchema = z.looseObject({
  market_liquidity: str,
  /** Absent on on-chain rows of chains without a confirmed PublicAllocator. */
  reallocatable_liquidity: str.optional(),
  last_indexed_block: intLike.optional(),
});
export const morphoLiquidityResponseSchema = z.looseObject({ data: morphoLiquiditySchema });

export const morphoTokenSchema = z.looseObject({
  chain_id: z.number(),
  address: str,
  symbol: str.nullable(),
  name: str.nullable().optional(),
  decimals: z.number(),
  tags: z.array(str).nullish(),
});
export const morphoTokenResponseSchema = z.looseObject({ data: morphoTokenSchema });

export const morphoPriceSchema = z.looseObject({
  address: str,
  price: z.number().nullable(),
  timestamp: intLike.nullish(),
  provider: str.nullish(),
});
export const morphoPriceResponseSchema = z.looseObject({ data: morphoPriceSchema });

export const morphoApyHistoryResponseSchema = z.looseObject({
  data: z.array(
    z.looseObject({ timestamp: z.number(), borrow_apy: z.number(), supply_apy: z.number() }),
  ),
});
export const morphoStateHistoryResponseSchema = z.looseObject({
  data: z.array(
    z.looseObject({
      timestamp: z.number(),
      total_supply_assets: str,
      total_borrow_assets: str,
    }),
  ),
});

export const morphoSnapshotSchema = z.looseObject({
  /**
   * 'morpho-read-api': written by the Read API pipeline, or an older on-chain overlay of such a
   * row. 'morpho-blue-onchain': listed, configured and read on-chain (morpho-markets-onchain).
   */
  source: z.enum(['morpho-read-api', 'morpho-blue-onchain']),
  baseUrl: str.optional(),
  fetchedAt: str,
  chains: z.array(morphoChainSchema),
  markets: z.array(
    z.looseObject({
      config: morphoMarketConfigSchema,
      state: morphoMarketStateSchema,
      liquidity: morphoLiquiditySchema.nullable(),
    }),
  ),
  /** Keyed `${chainId}:${lowercase address}`. */
  tokens: z.record(
    str,
    z.looseObject({
      meta: morphoTokenSchema.nullable(),
      price: morphoPriceSchema.nullable(),
      /**
       * On-chain rows only: where `price` comes from (the API's own, or a fallback named in
       * MORPHO_FALLBACK_PRICE_NOTE) and the ISO time of that price. Absent on API rows and on rows
       * written before these fields.
       */
      priceSource: str.optional(),
      priceAt: str.optional(),
    }),
  ),
  /**
   * On-chain rows only. priceAsOf: the oldest token price any market uses. loanPriceAsOf: the
   * oldest loan-token price, the one behind every USD amount (supplied, borrowed, liquidity).
   */
  priceAsOf: str.optional(),
  loanPriceAsOf: str.optional(),
  /**
   * 'morpho-blue-onchain' rows: exit liquidity (market liquidity and borrow to target; no
   * reallocatable liquidity) was computed on-chain at onchainAt, not carried from the Read API row.
   */
  liquidityOnchain: z.boolean().optional(),
  /** 'morpho-blue-onchain' rows: `${chainId}:${block}` -> unix seconds, kept so blocks are read once. */
  blockTimes: z.record(str, z.number()).optional(),
});
export type MorphoSnapshot = z.infer<typeof morphoSnapshotSchema>;

export const morphoHistorySnapshotSchema = z.looseObject({
  /** 'morpho-blue-onchain': rebuilt from Morpho Blue reads (morpho-history-onchain). */
  source: z.enum(['morpho-read-api', 'morpho-blue-onchain']),
  fetchedAt: str,
  lookback: str,
  /** What the APY fields average over. The Read API derives it from the lookback. */
  apyWindow: str,
  markets: z.array(
    z.looseObject({
      chain_id: z.number(),
      market_id: str,
      points: z.array(
        z.looseObject({
          timestamp: z.number(),
          total_supply_assets: str,
          total_borrow_assets: str,
          /** Null when the API had no APY point for this hour. */
          borrow_apy: z.number().nullable(),
          supply_apy: z.number().nullable(),
        }),
      ),
    }),
  ),
});
export type MorphoHistorySnapshot = z.infer<typeof morphoHistorySnapshotSchema>;

/**
 * Morpho Blue markets the on-chain pipeline adds when the base snapshot does not list them, so they
 * do not depend on the Read API being reachable. Each id was reviewed by hand: the market's
 * collateral is a product we track and the market is public on the issuer's app.
 *
 * Nest (Plume) loops on Ethereum, USDC loan, adaptive-curve IRM 0x870a…00bc. Ids from the Read API
 * (GET /v0/blue/markets?chain_id=1&collateral_tokens=<every Nest share token>, read 2026-12-15) and
 * the Loop page of app.plume.org (same ids, "public" there, read 2026-12-15). Morpho's API lists
 * them as not listed, so no listing flag is used. The matching markets on Plume (98866) are
 * "position-only" on Plume's page and winding down; Morpho's API does not serve that chain.
 */
/** createdAt: creation_timestamp (unix seconds) from the same Read API list response. */
export const MORPHO_SEED_MARKETS: readonly {
  chainId: number;
  marketId: string;
  createdAt: number;
  note: string;
}[] = [
  {
    chainId: 1,
    marketId: '0xbc32188b61522b84140ca39b8c9ecf94fdf97acb64a6c1a5a987f025f927f9a7',
    createdAt: 1787814575,
    note: 'nOPAL / USDC, LLTV 86%',
  },
  {
    chainId: 1,
    marketId: '0xdacb18fea25c9ef5340a7cef4328d4721d2bb93d64c5d607a1fe7b7b8ecbd68d',
    createdAt: 1787646983,
    note: 'nALPHA / USDC, LLTV 86%',
  },
  {
    chainId: 1,
    marketId: '0xa48bf078e1543ff7148d5b858909dd664ef9891bdebe07fce7fe69bc763ad5ce',
    createdAt: 1786726631,
    note: "nALPHA / USDC, LLTV 86% (second market, not on Plume's page)",
  },
  {
    chainId: 1,
    marketId: '0xbd2a3db5fd995fdb01721bd9e402b44cedd7d332e200fb09c1cd1efb3b70efa5',
    createdAt: 1787814551,
    note: 'nFXCF / USDC, LLTV 77%',
  },
  {
    chainId: 1,
    marketId: '0x615fe1b12db377a38eadbaa2268b8b81aefe9739b9c2e57400776ff8086e5e12',
    createdAt: 1788346571,
    note: 'nBASIS / USDC, LLTV 86%',
  },
];

/** One fallback USD price: value, ISO time of the price itself, and what it is. */
export interface FallbackPrice {
  price: number;
  at: string;
  source: string;
}

/**
 * Tokens priced from a Chainlink reference feed (source 'chainlink', ETH/USD and BTC/USD on
 * Ethereum) on on-chain rows. Addresses and symbols as the Read API's token
 * metadata gives them in our snapshot. WETH is ETH one for one. WBTC and cbBTC are priced at the
 * BTC reference price, not at their own market price, and the source says so.
 */
export const MORPHO_REFERENCE_PRICED: Readonly<
  Record<string, { feed: 'ETH' | 'BTC'; symbol: string }>
> = {
  '1:0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2': { feed: 'ETH', symbol: 'WETH' },
  '1:0x2260fac5e5542a773aa44fbcfedf7c193bc2c599': { feed: 'BTC', symbol: 'WBTC' },
  '1:0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf': { feed: 'BTC', symbol: 'cbBTC' },
  '143:0xd18b7ec58cdf4876f6afebd3ed1730e4ce10414b': { feed: 'BTC', symbol: 'cbBTC' },
};

export const MORPHO_FALLBACK_PRICE_NOTE =
  'USD prices are read on-chain where Chainlink has a feed for the token (the Feed Registry on Ethereum, by token address, and USD feeds read directly from the feed contract; a token quoted in ETH or BTC is converted with ETH/USD or BTC/USD), and WETH, WBTC and cbBTC fall back to Chainlink ETH/USD and BTC/USD. A collateral token takes its market’s own oracle price times the loan token’s USD price. Tokens without a feed take the price of their deepest on-chain DEX pool (Uniswap v3 or Curve, at least $10,000 on each side, the pool named in the source), else CoinGecko’s spot price, else its peg series. Other tokens keep the last Read API price, dated as such.';

/** The `chainlink` api_snapshots payload (reference-prices pipeline). */
export type ChainlinkReference = Partial<Record<string, { usd: number; updatedAt: string }>>;

const isoOf = (ms: number) => new Date(ms).toISOString();

/**
 * Fallback USD prices by `${chainId}:${lowercase address}`, from sources the indexer already polls.
 * Each price is dated by its own stamp (CoinGecko's last point, the feed's updatedAt), never by
 * when we fetched it; a converted price takes the older of its two stamps.
 */
export function morphoFallbackPrices(
  pegs: PegSnapshot | null,
  chainlink: ChainlinkReference | null,
  spot: SpotSnapshot | null = null,
  tokens: ChainlinkTokenSnapshot | null = null,
  /** Further token keys to price from `tokens` (e.g. every token of a snapshot). */
  keys: Iterable<string> = [],
  /** DEX pool prices read on-chain: below Chainlink, above CoinGecko. */
  dex: TokenDexSnapshot | null = null,
): Map<string, FallbackPrice> {
  const out = new Map<string, FallbackPrice>();
  const ref = (k: string) => {
    const r = chainlink?.[k];
    const t = r ? Date.parse(r.updatedAt) : NaN;
    return r && r.usd > 0 && Number.isFinite(t) ? { usd: r.usd, t } : null;
  };
  const eur = ref('EUR');
  for (const [key, id] of Object.entries(PEG_ASSETS)) {
    const coin = pegs?.coins[id];
    const s = coin?.stats;
    if (!s || !(s.price > 0) || !Number.isFinite(s.at)) continue;
    if (coin.peg === 'usd') {
      out.set(key, { price: s.price, at: isoOf(s.at), source: `CoinGecko ${coin.symbol}/USD` });
    } else if (coin.peg === 'eur' && eur) {
      out.set(key, {
        price: s.price * eur.usd,
        at: isoOf(Math.min(s.at, eur.t)),
        source: `CoinGecko ${coin.symbol}/EUR × Chainlink EUR/USD`,
      });
    }
  }
  // A spot price replaces the peg-series price when it is newer (the series refresh twice a day).
  for (const [key, id] of Object.entries({ ...PEG_ASSETS, ...SPOT_ONLY_ASSETS })) {
    const c = spot?.coins[id];
    const symbol = spotSymbolOf(id);
    if (!c || !(c.usd > 0) || !Number.isFinite(c.at) || !symbol) continue;
    const have = out.get(key);
    if (have && Date.parse(have.at) >= c.at) continue;
    out.set(key, { price: c.usd, at: isoOf(c.at), source: `CoinGecko ${symbol}/USD` });
  }
  // On-chain DEX pools replace CoinGecko for tokens without a Chainlink feed.
  for (const [key, p] of tokenDexFallback(dex)) out.set(key, p);
  for (const [key, { feed, symbol }] of Object.entries(MORPHO_REFERENCE_PRICED)) {
    const r = ref(feed);
    if (!r) continue;
    out.set(key, {
      price: r.usd,
      at: isoOf(r.t),
      source:
        feed === 'ETH'
          ? `Chainlink ETH/USD (${symbol} is ETH one for one)`
          : `Chainlink BTC/USD (BTC reference price, not ${symbol}'s own market)`,
    });
  }
  // Chainlink feeds by token address win over everything above: read on-chain, dated by the read.
  const cl = chainlinkTokenFallback(tokens, [
    ...Object.keys(PEG_ASSETS),
    ...Object.keys(SPOT_ONLY_ASSETS),
    ...Object.keys(MORPHO_REFERENCE_PRICED),
    ...Object.keys(CHAINLINK_ETHEREUM_EQUIVALENT),
    ...keys,
  ]);
  for (const [key, p] of cl) {
    const have = out.get(key);
    // Chainlink outranks a DEX pool or CoinGecko unless it is older than a feed's longest
    // heartbeat: a CoinGecko price a few minutes newer must not take the token back off-chain.
    if (!have || Date.parse(p.at) + CHAINLINK_FRESH_MS >= Date.parse(have.at)) out.set(key, p);
  }
  return out;
}

type SnapshotTokens = MorphoSnapshot['tokens'];

/** ISO time of a token's price: the stored priceAt, else the API's timestamp, else `fallbackAt`. */
export function morphoPriceAt(
  t: SnapshotTokens[string] | undefined,
  fallbackAt: string,
): string | null {
  if (!t?.price || t.price.price === null) return null;
  if (t.priceAt) return t.priceAt;
  const ts = Number(t.price.timestamp);
  return Number.isFinite(ts) && ts > 0 ? isoOf(ts * 1000) : fallbackAt;
}

/** True when the market state says nothing is supplied. No state, or an unreadable one, is not empty. */
function isEmptyMarket(state: { total_supply_assets?: string | number | null } | null | undefined) {
  const v = state?.total_supply_assets;
  if (v === null || v === undefined) return false;
  try {
    return BigInt(v) === 0n;
  } catch {
    return false;
  }
}

/**
 * Overlay fallback prices on a snapshot's tokens: a token takes the fallback when it is newer
 * than the price it has. Every priced token gets priceSource and priceAt. priceAsOf is the oldest
 * price any market with supply uses; loanPriceAsOf the oldest such loan-token price. Pure.
 */
export function applyFallbackPrices(
  tokens: SnapshotTokens,
  markets: {
    config: { chain_id: number; loan_token: string; collateral_token: string };
    state?: { total_supply_assets?: string | number | null } | null;
  }[],
  fallback: ReadonlyMap<string, FallbackPrice>,
  baseAt: string,
): { tokens: SnapshotTokens; priceAsOf: string; loanPriceAsOf: string; refreshed: number } {
  const out: SnapshotTokens = {};
  let refreshed = 0;
  for (const [key, t] of Object.entries(tokens)) {
    const at = morphoPriceAt(t, baseAt);
    const f = fallback.get(key);
    if (f && (at === null || Date.parse(f.at) > Date.parse(at))) {
      const [chainId, address] = key.split(':');
      out[key] = {
        ...t,
        price: {
          ...t.price,
          address: t.price?.address ?? t.meta?.address ?? address!,
          chain_id: Number(chainId),
          price: f.price,
          timestamp: String(Math.floor(Date.parse(f.at) / 1000)),
          provider: f.source,
        },
        priceSource: f.source,
        priceAt: f.at,
      };
      refreshed++;
    } else if (at !== null) {
      out[key] = {
        ...t,
        priceSource:
          t.priceSource ?? `Morpho Read API (${t.price?.provider ?? 'provider not stated'})`,
        priceAt: at,
      };
    } else {
      out[key] = t;
    }
  }
  return { tokens: out, ...morphoPriceAsOf(out, markets, baseAt), refreshed };
}

type PricedMarket = {
  config: { chain_id: number; loan_token: string; collateral_token: string };
  state?: { total_supply_assets?: string | number | null } | null;
};

/**
 * priceAsOf: the oldest price any market with supply uses; loanPriceAsOf: the oldest such
 * loan-token price. A market with nothing supplied has no USD amount for its prices to date.
 */
export function morphoPriceAsOf(
  tokens: SnapshotTokens,
  markets: readonly PricedMarket[],
  baseAt: string,
): { priceAsOf: string; loanPriceAsOf: string } {
  const oldest = (keys: string[]) => {
    let min: string | null = null;
    for (const k of keys) {
      const at = morphoPriceAt(tokens[k], baseAt);
      if (at !== null && (min === null || Date.parse(at) < Date.parse(min))) min = at;
    }
    return min ?? baseAt;
  };
  const key = (c: number, a: string) => `${c}:${a.toLowerCase()}`;
  const priced = markets.filter((m) => !isEmptyMarket(m.state));
  const loans = priced.map((m) => key(m.config.chain_id, m.config.loan_token));
  const all = [...loans, ...priced.map((m) => key(m.config.chain_id, m.config.collateral_token))];
  return { priceAsOf: oldest(all), loanPriceAsOf: oldest(loans) };
}

/**
 * Price collateral tokens from their markets' own oracles. A Morpho oracle's price() is one unit of
 * collateral in loan-token units, scaled by 1e(36 + loan decimals - collateral decimals); times the
 * loan token's USD price it is the collateral's USD price as that market values it (which can
 * differ from where the token trades). A collateral in several markets takes the oracle of the
 * one with the most supplied. The price is dated by the older of the loan price and the read, and
 * replaces only an older price. Pure.
 */
export function applyOraclePrices(
  tokens: SnapshotTokens,
  markets: readonly (PricedMarket & { config: { market_id: string } })[],
  oracle: ReadonlyMap<string, bigint>,
  readAt: string,
  baseAt: string,
): { tokens: SnapshotTokens; refreshed: number } {
  const key = (c: number, a: string) => `${c}:${a.toLowerCase()}`;
  const best = new Map<string, { usd: number; at: string; source: string; weight: number }>();
  for (const m of markets) {
    if (isEmptyMarket(m.state)) continue;
    const p = oracle.get(key(m.config.chain_id, m.config.market_id));
    if (!p || p <= 0n) continue;
    const loanKey = key(m.config.chain_id, m.config.loan_token);
    const collKey = key(m.config.chain_id, m.config.collateral_token);
    const loan = tokens[loanKey];
    const coll = tokens[collKey];
    const loanUsd = loan?.price?.price;
    const loanDec = loan?.meta?.decimals;
    const collDec = coll?.meta?.decimals;
    const loanAt = morphoPriceAt(loan, baseAt);
    if (typeof loanUsd !== 'number' || !(loanUsd > 0) || loanAt === null) continue;
    if (typeof loanDec !== 'number' || typeof collDec !== 'number') continue;
    const inLoan = Number(p) / 10 ** (36 + loanDec - collDec);
    if (!Number.isFinite(inLoan) || inLoan <= 0) continue;
    const supply = Number(m.state?.total_supply_assets ?? 0) / 10 ** loanDec;
    const weight = supply * loanUsd;
    const have = best.get(collKey);
    if (have && have.weight >= weight) continue;
    const at = Date.parse(loanAt) < Date.parse(readAt) ? loanAt : readAt;
    const sym = (t: typeof loan) => t?.meta?.symbol ?? 'token';
    const loanSource = loan?.priceSource ?? 'its USD price';
    best.set(collKey, {
      usd: inLoan * loanUsd,
      at,
      source: `Morpho market oracle (${sym(coll)} in ${sym(loan)}) × ${loanSource}`,
      weight,
    });
  }
  const out: SnapshotTokens = { ...tokens };
  let refreshed = 0;
  for (const [k, b] of best) {
    const t = out[k];
    if (!t) continue;
    const at = morphoPriceAt(t, baseAt);
    if (at !== null && Date.parse(at) >= Date.parse(b.at)) continue;
    const [chainId, address] = k.split(':');
    out[k] = {
      ...t,
      price: {
        ...t.price,
        address: t.price?.address ?? t.meta?.address ?? address!,
        chain_id: Number(chainId),
        price: b.usd,
        timestamp: String(Math.floor(Date.parse(b.at) / 1000)),
        provider: 'morpho-oracle',
      },
      priceSource: b.source,
      priceAt: b.at,
    };
    refreshed++;
  }
  return { tokens: out, refreshed };
}
