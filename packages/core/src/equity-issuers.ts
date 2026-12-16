import { z } from 'zod';
import ondoList from './ondo-tokens.json';

/**
 * Tokenized equities from issuers other than xStocks: Robinhood (Robinhood Chain), Coinbase (Base),
 * Ondo Global Markets (Ethereum, BNB Chain, HyperEVM, Robinhood Chain) and Backpack Securities
 * (Solana, chain only: see backpack-securities.ts). xStocks keeps its own
 * sources and table (packages/core/src/xstocks.ts) because its supply is read differently
 * (balances already scaled, minus Backed's system wallets).
 *
 * Sources, written into api_snapshots by the indexer and read by the web app:
 * - `robinhood:catalog`: Robinhood's keyless asset list and token prices (bid/ask already per
 *   token, so multiplier-adjusted). Issuer data, website only.
 * - `coinbase:catalog`: Coinbase's keyless tokenized-stocks list, with `nav_price` (per token) on
 *   the few tokens that have a feed. Issuer data, website only.
 * - Ondo: no source. The token list was read once from the CSV Ondo links from its docs and is
 *   committed as `ondo-tokens.json` (stocks and ETFs only, EVM addresses only). No Ondo API, site
 *   or CDN is ever fetched (their terms bar automated extraction); supply is our own on-chain read.
 * - `equities:supply`: our own on-chain reads, one per deployment: totalSupply (raw, divided by the
 *   token's decimals, not multiplied) and uiMultiplier() where the token has one.
 *
 * Rules:
 * - Key a deployment by chain id and lower-cased address, never by symbol (Robinhood's `CRM` has no
 *   suffix; Coinbase symbols can change on-chain).
 * - Join issuers on the underlying ISIN. Coinbase's `adgm_isin` is the token's own ISIN, never the
 *   join key.
 * - Ondo deployments on different chains are separate contracts and bridged copies may double
 *   count, so Ondo supply is shown per chain and never summed.
 * - Value = token supply x price per token. Robinhood's tokenBid/tokenAsk and Coinbase's nav_price
 *   are per token already (checked 2026-12-08: SNDK at multiplier 8 quotes about 695 on both), so
 *   the multiplier is not applied again. Tokens with no price have no value (never 0).
 */

export type EquityIssuerId = 'xstocks' | 'robinhood' | 'coinbase' | 'ondo' | 'backpack';

export interface EquityIssuer {
  id: EquityIssuerId;
  name: string;
  /** Legal issuer of the tokens. */
  entity: string;
  /** What the token is, in the issuer's words, shortened. */
  wrapper: string;
  /** Symbol suffix the issuer uses, e.g. `x` in TSLAx; empty when none. */
  suffix: string;
  url: string;
  /** EVM chains we read supply on for this issuer. */
  chainIds: readonly number[];
}

export const EQUITY_ISSUERS: Record<EquityIssuerId, EquityIssuer> = {
  xstocks: {
    id: 'xstocks',
    name: 'xStocks',
    entity: 'Backed Assets (JE) Limited',
    wrapper: 'Tracker certificate',
    suffix: 'x',
    url: 'https://xstocks.fi',
    chainIds: [1, 42161, 57073, 143, 56, 10, 5000, 999, 196],
  },
  robinhood: {
    id: 'robinhood',
    name: 'Robinhood',
    entity: 'Robinhood Assets (Jersey) Limited',
    wrapper: 'Tokenized debt security',
    suffix: '',
    url: 'https://docs.robinhood.com/chain/stock-tokens/',
    chainIds: [4663],
  },
  coinbase: {
    id: 'coinbase',
    name: 'Coinbase',
    entity: 'Coinbase Onchain SPV Ltd (ADGM)',
    wrapper: 'Tokenized security certificate',
    suffix: 'c',
    url: 'https://docs.base.org/specifications/b20/tokenized-stocks-on-base',
    chainIds: [8453],
  },
  ondo: {
    id: 'ondo',
    name: 'Ondo',
    entity: 'Ondo Global Markets (BVI) Limited',
    wrapper: 'Total return tracker',
    suffix: 'on',
    url: 'https://docs.ondo.finance/ondo-stocks/overview',
    chainIds: [1, 56, 999, 4663],
  },
  backpack: {
    id: 'backpack',
    name: 'Backpack Securities',
    entity: 'Trek Nexus Markets Ltd (BVI)',
    wrapper: 'Bare-trust receipt',
    suffix: '',
    url: 'https://support.backpack.exchange/legal/general-legal/user-agreement',
    // Solana, read by packages/core/src/backpack-securities.ts; none of the EVM chains.
    chainIds: [],
  },
};

export const EQUITY_ISSUER_IDS = Object.keys(EQUITY_ISSUERS) as EquityIssuerId[];

export const ROBINHOOD_ASSETS_URL = 'https://api.robinhood.com/rhj/assets';
export const ROBINHOOD_PRICES_URL = 'https://api.robinhood.com/rhj/prices';
export const COINBASE_TOKENS_URL = 'https://api.coinbase.com/v1/tokenized-stocks';

export const ROBINHOOD_CATALOG_SOURCE = 'robinhood:catalog';
export const COINBASE_CATALOG_SOURCE = 'coinbase:catalog';
export const EQUITY_SUPPLY_SOURCE = 'equities:supply';

export const deploymentKey = (chainId: number, address: string) =>
  `${chainId}:${address.toLowerCase()}`;

// ---------------------------------------------------------------- normalised shape

export const issuerDeploymentSchema = z.object({
  chainId: z.number().int(),
  address: z.string(),
  decimals: z.number().int(),
});
export type IssuerDeployment = z.infer<typeof issuerDeploymentSchema>;

export const issuerTokenSchema = z.object({
  /** Stable id from the issuer: Robinhood asset id, Coinbase address, Ondo symbol. */
  id: z.string(),
  symbol: z.string(),
  name: z.string(),
  /** Underlying ticker, when the issuer gives one or it follows from the symbol. */
  ticker: z.string().nullable(),
  /** ISIN of the underlying share or fund (the join key across issuers). */
  isin: z.string().nullable(),
  /** ISIN of the token itself (Coinbase `adgm_isin`). */
  tokenIsin: z.string().nullable(),
  kind: z.enum(['stock', 'etf']).nullable(),
  active: z.boolean(),
  deployments: z.array(issuerDeploymentSchema),
  /** Shares per token from the issuer's API; null when the issuer gives none. */
  multiplier: z.number().nullable(),
  /** Price per token in USD, with what it is. */
  price: z
    .object({ value: z.number(), at: z.string().nullable(), kind: z.enum(['mid', 'nav']) })
    .nullable(),
  /** Issuer-reported supply (Coinbase only), tokens. */
  issuerSupply: z.number().nullable(),
  firstMintAt: z.string().nullable(),
  logoUrl: z.string().nullable(),
  halted: z.boolean(),
});
export type IssuerToken = z.infer<typeof issuerTokenSchema>;

export const issuerCatalogSnapshotSchema = z.object({
  fetchedAt: z.string(),
  issuer: z.enum(['robinhood', 'coinbase']),
  tokens: z.array(issuerTokenSchema),
});
export type IssuerCatalogSnapshot = z.infer<typeof issuerCatalogSnapshotSchema>;

const num = (v: string | number | null | undefined): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

// ---------------------------------------------------------------- Robinhood

const robinhoodDeploymentSchema = z.object({
  contractAddress: z.string(),
  chainId: z.number().int(),
});

export const robinhoodAssetSchema = z.object({
  id: z.string(),
  tokenSymbol: z.string(),
  tokenName: z.string(),
  deployments: z.array(robinhoodDeploymentSchema),
  currentMultiplier: z.string().nullish(),
  status: z.string(),
  logoUrl: z.string().nullish(),
  tokenDecimals: z.number().int().nullish(),
  isin: z.string().nullish(),
});
export const robinhoodAssetsSchema = z.object({ assets: z.array(robinhoodAssetSchema) });

export const robinhoodQuoteSchema = z.object({
  tokenSymbol: z.string(),
  deployments: z.array(robinhoodDeploymentSchema),
  tokenBid: z.string().nullish(),
  tokenAsk: z.string().nullish(),
  isTradingHalt: z.boolean().nullish(),
  generatedAt: z.string().nullish(),
});
export const robinhoodPricesSchema = z.object({ quotes: z.array(robinhoodQuoteSchema) });

/** "Salesforce • Robinhood Token" → "Salesforce". */
const robinhoodName = (n: string) => n.replace(/\s*[•·-]\s*Robinhood Token\s*$/i, '').trim();

export function robinhoodTokens(
  assets: z.infer<typeof robinhoodAssetsSchema>,
  prices: z.infer<typeof robinhoodPricesSchema> | null,
): IssuerToken[] {
  const quotes = new Map<string, z.infer<typeof robinhoodQuoteSchema>>();
  for (const q of prices?.quotes ?? []) {
    for (const d of q.deployments) quotes.set(deploymentKey(d.chainId, d.contractAddress), q);
  }
  return assets.assets.map((a) => {
    const decimals = a.tokenDecimals ?? 18;
    const deployments = a.deployments.map((d) => ({
      chainId: d.chainId,
      address: d.contractAddress.toLowerCase(),
      decimals,
    }));
    const q = deployments.map((d) => quotes.get(deploymentKey(d.chainId, d.address))).find(Boolean);
    const bid = num(q?.tokenBid);
    const ask = num(q?.tokenAsk);
    const mid = bid !== null && ask !== null && bid > 0 && ask > 0 ? (bid + ask) / 2 : null;
    return {
      id: a.id,
      symbol: a.tokenSymbol,
      name: robinhoodName(a.tokenName),
      ticker: a.tokenSymbol,
      isin: a.isin || null,
      tokenIsin: null,
      kind: null,
      active: a.status === 'ASSET_STATUS_ACTIVE',
      deployments,
      multiplier: num(a.currentMultiplier),
      price: mid !== null ? { value: mid, at: q?.generatedAt ?? null, kind: 'mid' as const } : null,
      issuerSupply: null,
      firstMintAt: null,
      logoUrl: a.logoUrl || null,
      halted: q?.isTradingHalt === true,
    };
  });
}

// ---------------------------------------------------------------- Coinbase

export const coinbaseTokenSchema = z.object({
  contract_address: z.string(),
  symbol: z.string(),
  name: z.string(),
  decimals: z.number().int(),
  icon_url: z.string().nullish(),
  total_supply: z.number().nullish(),
  isin: z.string().nullish(),
  adgm_isin: z.string().nullish(),
  multiplier: z.number().nullish(),
  first_mint_date: z.string().nullish(),
  nav_price: z.number().nullish(),
  nav_price_updated_at: z.string().nullish(),
});
export const coinbasePageSchema = z.object({
  tokens: z.array(coinbaseTokenSchema),
  next_page_token: z.string().nullish(),
});

export const COINBASE_CHAIN_ID = 8453;

export function coinbaseTokens(tokens: z.infer<typeof coinbaseTokenSchema>[]): IssuerToken[] {
  return tokens.map((t) => {
    const address = t.contract_address.toLowerCase();
    return {
      id: address,
      symbol: t.symbol,
      name: t.name,
      ticker: t.symbol.endsWith('c') ? t.symbol.slice(0, -1) : null,
      isin: t.isin || null,
      tokenIsin: t.adgm_isin || null,
      kind: null,
      active: true,
      deployments: [{ chainId: COINBASE_CHAIN_ID, address, decimals: t.decimals }],
      multiplier: t.multiplier ?? null,
      price:
        t.nav_price && t.nav_price > 0
          ? { value: t.nav_price, at: t.nav_price_updated_at ?? null, kind: 'nav' as const }
          : null,
      issuerSupply: t.total_supply ?? null,
      firstMintAt: t.first_mint_date ?? null,
      logoUrl: t.icon_url || null,
      halted: false,
    };
  });
}

// ---------------------------------------------------------------- Ondo (committed list)

const ondoListSchema = z.object({
  source: z.string(),
  tokens: z.array(
    z.object({
      symbol: z.string(),
      name: z.string(),
      ticker: z.string(),
      kind: z.enum(['stock', 'etf']),
      isin: z.string().nullable(),
      deployments: z.record(z.string(), z.string()),
    }),
  ),
});

export const ONDO_LIST_SOURCE =
  'Ondo Global Markets token list (CSV linked from docs.ondo.finance/addresses), read 2026-12-08';

let ondoMemo: IssuerToken[] | null = null;

/** Ondo stocks and ETFs from the committed list; 18 decimals everywhere (research section 2). */
export function ondoTokens(): IssuerToken[] {
  ondoMemo ??= ondoListSchema.parse(ondoList).tokens.map((t) => ({
    id: t.symbol,
    symbol: t.symbol,
    name: t.name,
    ticker: t.ticker && t.ticker !== '-' ? t.ticker : null,
    isin: t.isin,
    tokenIsin: null,
    kind: t.kind,
    active: true,
    deployments: Object.entries(t.deployments).map(([chainId, address]) => ({
      chainId: Number(chainId),
      address,
      decimals: 18,
    })),
    multiplier: null,
    price: null,
    issuerSupply: null,
    firstMintAt: null,
    logoUrl: null,
    halted: false,
  }));
  return ondoMemo;
}

// ---------------------------------------------------------------- on-chain supply

/** [token supply (raw / 10^decimals, no multiplier), uiMultiplier() or null]. */
export const deploymentSupplySchema = z.tuple([z.number(), z.number().nullable()]);

export const equitySupplySnapshotSchema = z.object({
  fetchedAt: z.string(),
  chains: z.record(z.string(), z.object({ block: z.number(), blockTime: z.string() })),
  /** Chain ids that could not be read this round. */
  failed: z.array(z.number()),
  /** issuer → deploymentKey → supply. */
  issuers: z.record(z.string(), z.record(z.string(), deploymentSupplySchema)),
});
export type EquitySupplySnapshot = z.infer<typeof equitySupplySnapshotSchema>;

/** URL slug for a non-xStocks token: the lower-cased symbol, prefixed where it has no suffix. */
export function issuerTokenSlug(issuer: EquityIssuerId, symbol: string): string {
  const s = symbol.toLowerCase();
  return issuer === 'robinhood' ? `${s}-robinhood` : s;
}

// ---------------------------------------------------------------- DEX trading prices (ours)

/**
 * Prices at which tokenized equities actually trade, read by us on-chain from Uniswap v3 pools
 * (indexer pipeline `equity-dex-prices`). Nothing here comes from a third-party price API.
 *
 * Rule, stated on the pages:
 * - Pools: only those the official UniswapV3Factory of the chain returns for `getPool(token, quote,
 *   fee)`, fee tiers 0.01, 0.05, 0.3 and 1 percent, quote tokens below (USD stablecoins taken at
 *   $1, shown by name).
 * - A pool counts when its in-range liquidity is above zero and each side holds at least
 *   DEX_LIQUIDITY_FLOOR_USD (quote side at face value, token side at the pool price). The deepest
 *   pool (largest quote-side balance) of a token on a chain is kept.
 * - Price = the pool's current price (slot0), per token. A wrapped xStock pool is converted back to
 *   one xStock with the wrapper's own convertToAssets() read at the same block.
 */
export const EQUITY_DEX_SOURCE = 'equities:dex-prices';
export const DEX_LIQUIDITY_FLOOR_USD = 10_000;
export const DEX_FEE_TIERS = [100, 500, 3000, 10000] as const;

export const DEX_RULE =
  'Uniswap v3 pools found through the official factory on each chain, against USD stablecoins taken at $1. A pool counts when it has in-range liquidity and at least $10,000 on each side; the deepest one per token and chain is kept. The price is the pool price at one block, per token; a wrapped xStock is converted back to one xStock with the wrapper’s own rate at that block.';

/** UniswapV3Factory per chain, from developers.uniswap.org/deployments.json (read 2026-12-15). */
export const UNISWAP_V3_FACTORIES: Record<number, string> = {
  1: '0x1F98431c8aD98523631AE4a59f267346ea31F984',
  10: '0x1F98431c8aD98523631AE4a59f267346ea31F984',
  56: '0xdB1d10011AD0Ff90774D0C6Bb92e5C5c8b4461F7',
  143: '0x204FAca1764B154221e35c0d20aBb3c525710498',
  196: '0x4B2ab38DBF28D31D467aA8993f6c2585981D6804',
  999: '0xf0db7b58379503491d857dB50AC9ece64c653918',
  4663: '0x1f7d7550B1b028f7571E69A784071F0205FD2EfA',
  5000: '0x0d922Fb1Bc191F64970ac40376643808b4B74Df9',
  8453: '0x33128a8fC17869897dcE68Ed026d694621f6FDfD',
  42161: '0x1F98431c8aD98523631AE4a59f267346ea31F984',
  57073: '0x640887A9ba3A9C53Ed27D0F7e8246A4F933f3424',
};
export const UNISWAP_DEPLOYMENTS_URL = 'https://developers.uniswap.org/deployments.json';

export interface DexQuoteToken {
  symbol: string;
  address: string;
  /** Where the address was read (fetched 2026-12-15); decimals are read on-chain. */
  source: string;
}

const CIRCLE = 'https://developers.circle.com/stablecoins/usdc-contract-addresses';
const BACKED = 'https://api.xstocks.fi/api/v2/public/assets (deployments[].stablecoins)';

/** USD stablecoins pools are searched against, per chain. */
export const DEX_QUOTE_TOKENS: Record<number, DexQuoteToken[]> = {
  1: [
    { symbol: 'USDC', address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', source: CIRCLE },
    { symbol: 'USDT', address: '0xdac17f958d2ee523a2206206994597c13d831ec7', source: BACKED },
  ],
  10: [{ symbol: 'USDC', address: '0x0b2c639c533813f4aa9d7837caf62653d097ff85', source: CIRCLE }],
  56: [{ symbol: 'USDC', address: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', source: BACKED }],
  143: [{ symbol: 'USDC', address: '0x754704bc059f8c67012fed69bc8a327a5aafb603', source: CIRCLE }],
  196: [{ symbol: 'USDC', address: '0xb6ceceab302e2e4948951ee7843fc24e92933061', source: CIRCLE }],
  999: [{ symbol: 'USDC', address: '0xb88339cb7199b77e23db6e890353e22632ba630f', source: CIRCLE }],
  4663: [
    {
      symbol: 'USDG',
      address: '0x5fc5360d0400a0fd4f2af552add042d716f1d168',
      source: 'https://docs.robinhood.com/chain/contracts/',
    },
  ],
  5000: [{ symbol: 'USDC', address: '0x09bc4e0d864854c6afb6eb9a9cdf58ac190d0df9', source: BACKED }],
  8453: [{ symbol: 'USDC', address: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', source: CIRCLE }],
  42161: [
    { symbol: 'USDC', address: '0xaf88d065e77c8cc2239327c5edb3a432268e5831', source: CIRCLE },
  ],
  57073: [
    { symbol: 'USDC', address: '0x2d270e6886d130d724215a266106e6832161eaed', source: CIRCLE },
  ],
};

/** One kept pool: the deepest pool of one token on one chain that passed the rule. */
export const equityDexPoolSchema = z.object({
  issuer: z.string(),
  /** The issuer's symbol of the equity token (names the page; matching is by address). */
  symbol: z.string(),
  chainId: z.number().int(),
  /** The equity token (lower-cased), also when the pool trades its wrapper. */
  token: z.string(),
  /** Token the pool holds: the equity token or its wrapper (lower-cased). */
  traded: z.string(),
  /** True when `traded` is a wrapped xStock. */
  wrapped: z.boolean(),
  /** Wrapper only: equity tokens per wrapper share at the read block. */
  assetsPerShare: z.number().nullable(),
  pool: z.string(),
  dex: z.literal('uniswap-v3'),
  /** Fee tier in hundredths of a basis point (500 = 0.05%). */
  fee: z.number().int(),
  quoteSymbol: z.string(),
  quoteAddress: z.string(),
  /** Quote tokens per one equity token (wrapper converted), from slot0. */
  price: z.number().positive(),
  /** Quote tokens held by the pool. */
  quoteBalance: z.number(),
  /** Traded tokens held by the pool. */
  tokenBalance: z.number(),
});
export type EquityDexPool = z.infer<typeof equityDexPoolSchema>;

/** A pool the factory returned, kept for the hourly reads until the next discovery. */
export const equityDexCandidateSchema = z.object({
  issuer: z.string(),
  symbol: z.string(),
  chainId: z.number().int(),
  token: z.string(),
  traded: z.string(),
  wrapped: z.boolean(),
  pool: z.string(),
  fee: z.number().int(),
  quoteSymbol: z.string(),
  quoteAddress: z.string(),
});
export type EquityDexCandidate = z.infer<typeof equityDexCandidateSchema>;

export const equityDexSnapshotSchema = z.object({
  fetchedAt: z.string(),
  /** When the pool list was last searched through the factories. */
  discoveredAt: z.string(),
  chains: z.record(z.string(), z.object({ block: z.number(), blockTime: z.string() })),
  failed: z.array(z.number()),
  /** Every pool the factories returned (also those below the floor). */
  candidates: z.array(equityDexCandidateSchema),
  /** Pools that passed the rule, one per token and chain. */
  pools: z.array(equityDexPoolSchema),
});
export type EquityDexSnapshot = z.infer<typeof equityDexSnapshotSchema>;

/**
 * Price of token0 in token1 from a Uniswap v3 sqrtPriceX96, adjusted for decimals. Returns
 * `quote per base` for the token the caller names as base.
 */
export function v3Price(
  sqrtPriceX96: bigint,
  dec0: number,
  dec1: number,
  baseIsToken0: boolean,
): number | null {
  if (sqrtPriceX96 <= 0n) return null;
  const r = Number(sqrtPriceX96) / 2 ** 96;
  const p01 = r * r * 10 ** (dec0 - dec1);
  if (!Number.isFinite(p01) || p01 <= 0) return null;
  return baseIsToken0 ? p01 : 1 / p01;
}

/**
 * The rule above for one candidate read: in-range liquidity, both sides at least the floor.
 * `price` is quote per traded token (before any wrapper conversion).
 */
export function passesDexFloor(r: {
  liquidity: bigint;
  price: number | null;
  quoteBalance: number;
  tokenBalance: number;
}): boolean {
  if (r.liquidity <= 0n || r.price === null) return false;
  return (
    r.quoteBalance >= DEX_LIQUIDITY_FLOOR_USD && r.tokenBalance * r.price >= DEX_LIQUIDITY_FLOOR_USD
  );
}

/** One kept pool per token and chain: the largest quote-side balance wins. */
export function deepestPools(pools: readonly EquityDexPool[]): EquityDexPool[] {
  const best = new Map<string, EquityDexPool>();
  for (const p of pools) {
    const k = `${p.issuer}|${p.chainId}|${p.token}`;
    const cur = best.get(k);
    if (!cur || p.quoteBalance > cur.quoteBalance) best.set(k, p);
  }
  return [...best.values()];
}
