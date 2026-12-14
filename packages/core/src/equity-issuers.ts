import { z } from 'zod';
import ondoList from './ondo-tokens.json';

/**
 * Tokenized equities from issuers other than xStocks: Robinhood (Robinhood Chain), Coinbase (Base)
 * and Ondo Global Markets (Ethereum, BNB Chain, HyperEVM, Robinhood Chain). xStocks keeps its own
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

export type EquityIssuerId = 'xstocks' | 'robinhood' | 'coinbase' | 'ondo';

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
