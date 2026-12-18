import type { Category } from './types';

export interface ProductCategory {
  category: Category;
  /** The issuer's own wording, or null when it gives none. */
  stated: string | null;
  note: string;
}

/**
 * A registry product's category entry. `listed`: the issuer's own marketplace lists the product
 * (Midas: it is in the marketplace API; products it does not list are white-label or retired).
 * `managedBy`: curator ids (curators.ts) of the managers the issuer names for the product.
 */
export interface MarketplaceCategory extends ProductCategory {
  listed: boolean;
  managedBy?: string[];
}

/** Where the Midas categories were read, and when. The API sits behind a browser check. */
export const MIDAS_CATEGORY_SOURCE = {
  url: 'https://api-prod.midas.app/api/marketplace/products',
  page: 'https://midas.app/products',
  checkedAt: '2026-12-05',
};

/**
 * Strategy category per product, taken from the issuer's own classification. Midas: the
 * `category` field of its marketplace API (Asset-Backed Credit -> private credit, Market Neutral
 * Crypto and Crypto Basis Trade -> basis and market-neutral, Fixed Income -> T-bills for mTBILL
 * and fixed income otherwise, Lending -> lending). Products Midas gives no category stay 'other'.
 * Avant: its docs describe the protocol as market-neutral strategies.
 * Atoma: its docs describe both vaults as hedged, market-neutral perpetual trading (ATOMA_CATEGORY_SOURCE).
 * Lagoon vaults are not registry products: see LAGOON_STRATEGY_CATEGORY.
 */
export const PRODUCT_CATEGORY: Record<string, MarketplaceCategory> = {
  'midas-mtbill': {
    category: 'tbill',
    stated: 'Fixed Income',
    listed: true,
    managedBy: ['superstate', 'blackrock'],
    note: 'Midas category, managed by Superstate and Blackrock',
  },
  'midas-mbasis': {
    category: 'basis',
    stated: 'Crypto Basis Trade',
    listed: true,
    managedBy: ['edge-capital'],
    note: 'Midas category, managed by Edge Capital',
  },
  'midas-mbtc': {
    category: 'lending',
    stated: 'Lending',
    listed: true,
    note: 'Midas category',
  },
  'midas-medge': {
    category: 'basis',
    stated: 'Market Neutral Crypto',
    listed: true,
    managedBy: ['edge-capital'],
    note: 'Midas category, managed by Edge Capital',
  },
  'midas-mmev': {
    category: 'basis',
    stated: 'Market Neutral Crypto',
    listed: true,
    managedBy: ['rockawayx'],
    note: 'Midas category, managed by RockawayX',
  },
  'midas-mre7': {
    category: 'basis',
    stated: 'Market Neutral Crypto',
    listed: true,
    managedBy: ['re7-labs'],
    note: 'Midas category, managed by Re7 Labs',
  },
  'midas-msl': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-mfone': {
    category: 'private-credit',
    stated: 'Asset-Backed Credit',
    listed: true,
    managedBy: ['fasanara'],
    note: 'Midas category, managed by Fasanara',
  },
  'midas-mhyper': {
    category: 'basis',
    stated: 'Market Neutral Crypto',
    listed: true,
    managedBy: ['hyperithm'],
    note: 'Midas category, managed by Hyperithm',
  },
  'midas-mapollo': {
    category: 'basis',
    stated: 'Market Neutral Crypto',
    listed: true,
    managedBy: ['apollo-crypto'],
    note: 'Midas category, managed by Apollo Crypto',
  },
  'midas-mliquidity': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-hypeeth': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-hypebtc': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-hypeusd': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-tusde': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-teth': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-tbtc': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-mevbtc': {
    category: 'basis',
    stated: 'Market Neutral Crypto',
    listed: true,
    managedBy: ['rockawayx'],
    note: 'Midas category, managed by RockawayX',
  },
  'midas-mfarm': {
    category: 'basis',
    stated: 'Market Neutral Crypto',
    listed: true,
    managedBy: ['farm-capital'],
    note: 'Midas category, managed by Farm Capital',
  },
  'midas-msyrupusd': {
    category: 'basis',
    stated: 'Market Neutral Crypto',
    listed: true,
    managedBy: ['m1-capital'],
    note: 'Midas category, managed by M1 Capital',
  },
  'midas-msyrupusdp': {
    category: 'basis',
    stated: 'Market Neutral Crypto',
    listed: true,
    managedBy: ['plasma', 'edge-capital'],
    note: 'Midas category, managed by Plasma and Edge Capital',
  },
  'midas-tacmbtc': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-tacmedge': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-tacmmev': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-zerogusdv': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-zerogethv': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-zerogbtcv': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-jiv': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-mre7btc': {
    category: 'basis',
    stated: 'Market Neutral Crypto',
    listed: true,
    managedBy: ['re7-labs'],
    note: 'Midas category, managed by Re7 Labs',
  },
  'midas-acrembtc1': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-mwildusd': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-mevusd': {
    category: 'basis',
    stated: 'Market Neutral Crypto',
    listed: true,
    managedBy: ['apollo-crypto'],
    note: 'Midas category, managed by Apollo Crypto',
  },
  'midas-meveth': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-obeatusd': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-mhypereth': {
    category: 'basis',
    stated: 'Market Neutral Crypto',
    listed: true,
    managedBy: ['hyperithm'],
    note: 'Midas category, managed by Hyperithm',
  },
  'midas-mhyperbtc': {
    category: 'basis',
    stated: 'Market Neutral Crypto',
    listed: true,
    managedBy: ['hyperithm'],
    note: 'Midas category, managed by Hyperithm',
  },
  'midas-mportofino': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-mkralpha': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-mrox': {
    category: 'basis',
    stated: 'Market Neutral Crypto',
    listed: true,
    managedBy: ['rockawayx'],
    note: 'Midas category, managed by RockawayX',
  },
  'midas-mtu': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-mm1usd': {
    category: 'basis',
    stated: 'Market Neutral Crypto',
    listed: true,
    managedBy: ['m1-capital'],
    note: 'Midas category, managed by M1 Capital',
  },
  'midas-mglobal': {
    category: 'private-credit',
    stated: 'Asset-Backed Credit',
    listed: true,
    managedBy: ['fasanara'],
    note: 'Midas category, managed by Fasanara',
  },
  'midas-bondusd': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-bondeth': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-bondbtc': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-stockmarkettrbasistrade': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-carrytradeusdtryleverage': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-mwin': {
    category: 'fixed-income',
    stated: 'Fixed Income',
    listed: true,
    managedBy: ['wellington-management'],
    note: 'Midas category, managed by Wellington Management',
  },
  'midas-qhvnusd': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-sgold': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-turtlepst': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-mglo': {
    category: 'private-credit',
    stated: 'Asset-Backed Credit',
    listed: true,
    managedBy: ['fasanara'],
    note: 'Midas category, managed by Fasanara',
  },
  'midas-mm1btc': {
    category: 'basis',
    stated: 'Market Neutral Crypto',
    listed: true,
    managedBy: ['m1-capital'],
    note: 'Midas category, managed by M1 Capital',
  },
  'midas-mgloeuro': {
    category: 'private-credit',
    stated: 'Asset-Backed Credit',
    listed: true,
    managedBy: ['fasanara'],
    note: 'Midas category, managed by Fasanara',
  },
  'midas-malpha': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-re7yield': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-re7btc': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-marb': {
    category: 'basis',
    stated: 'Market Neutral Crypto',
    listed: true,
    managedBy: ['hyperithm'],
    note: 'Midas category, managed by Hyperithm',
  },
  'midas-marbeth': {
    category: 'basis',
    stated: 'Market Neutral Crypto',
    listed: true,
    managedBy: ['hyperithm'],
    note: 'Midas category, managed by Hyperithm',
  },
  'midas-marbbtc': {
    category: 'basis',
    stated: 'Market Neutral Crypto',
    listed: true,
    managedBy: ['hyperithm'],
    note: 'Midas category, managed by Hyperithm',
  },
  'midas-mftac': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-morinigoldyield': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-morinibtcyield': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-dvusd': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'midas-sdvusd': {
    category: 'other',
    stated: null,
    listed: false,
    note: 'Midas lists no category (white-label or retired product)',
  },
  'avant-savkbtc': {
    category: 'basis',
    stated: 'Market-neutral strategies',
    listed: true,
    note: 'Senior tranche; Avant docs: yield from advanced market-neutral strategies',
  },
  'avant-avkbtcx': {
    category: 'basis',
    stated: 'Market-neutral strategies',
    listed: true,
    note: 'Junior tranche; Avant docs: yield from advanced market-neutral strategies',
  },
  'atoma-index': {
    category: 'basis',
    stated: 'Points-focused vault, every position hedged',
    listed: true,
    note: 'Atoma docs: capital rotates across paired perpetual venues to maximize points, keeping every position hedged',
  },
  'atoma-rwa': {
    category: 'basis',
    stated: 'Market-neutral trading on stock and commodity perpetuals',
    listed: true,
    note: 'Atoma docs: cross-venue spread trading and funding arbitrage on hedged RWA perpetuals',
  },
  'accountable-601091250': {
    category: 'basis',
    stated: null,
    listed: true,
    note: 'Accountable labels it CREDIT only; the product name says delta neutral',
  },
  'accountable-603161016': {
    category: 'basis',
    stated: null,
    listed: true,
    note: 'Accountable labels it CREDIT only; the product name says delta neutral',
  },
  'accountable-512021430': {
    category: 'basis',
    stated: null,
    listed: true,
    note: 'Accountable labels it CREDIT only; the product name says delta neutral',
  },
  'accountable-605201359': {
    category: 'basis',
    stated: 'DELTA NEUTRAL',
    listed: true,
    note: 'Accountable custom badge on the loan: DELTA NEUTRAL',
  },
  'accountable-607271322': {
    category: 'leveraged-yield',
    stated: null,
    listed: true,
    note: 'Accountable labels it YIELD only; the product name says loop vault',
  },
};

/**
 * Accountable's API gives each loan only loan_label (CREDIT or YIELD), loan_implementation and an
 * optional custom_badge, not a strategy. The generated registry maps loan_implementation; the
 * accountable-* entries above refine it from the loan's own name or badge (checked 2026-12-07).
 */
export const ACCOUNTABLE_CATEGORY_SOURCE = {
  url: 'https://yield.accountable.capital',
  checkedAt: '2026-12-07',
};
export const AVANT_CATEGORY_SOURCE = 'https://docs.avantprotocol.com/';

/** Atoma vault pages (checked 2026-12-05). */
export const ATOMA_CATEGORY_SOURCE = {
  index: 'https://docs.atoma.fi/vaults/atoma-index',
  rwa: 'https://docs.atoma.fi/vaults/atoma-rwa',
  checkedAt: '2026-12-05',
};

/**
 * Lagoon: each vault carries the strategy category its curator picked in Lagoon
 * (`strategyCategory` in GET https://app.lagoon.finance/api/vault, checked 2026-12-05). Mapped to
 * our labels; a vault without one, or with a key not listed here, stays 'other'.
 */
export const LAGOON_STRATEGY_CATEGORY: Record<string, ProductCategory> = {
  market_neutral_crypto: {
    category: 'basis',
    stated: 'Market neutral crypto',
    note: 'Lagoon strategy category set for the vault',
  },
  private_credit: {
    category: 'private-credit',
    stated: 'Private credit',
    note: 'Lagoon strategy category set for the vault',
  },
  fixed_income: {
    category: 'fixed-income',
    stated: 'Fixed income',
    note: 'Lagoon strategy category set for the vault',
  },
  directional: {
    category: 'strategy',
    stated: 'Directional',
    note: 'Lagoon strategy category set for the vault',
  },
  diversified: {
    category: 'strategy',
    stated: 'Diversified',
    note: 'Lagoon strategy category set for the vault',
  },
};

export const LAGOON_CATEGORY_SOURCE = 'https://app.lagoon.finance/api/vault';

/** Lagoon strategy category key to our category, with the issuer wording. */
export function lagoonCategory(
  key: string | null | undefined,
  label?: string | null,
): ProductCategory {
  const c = key ? LAGOON_STRATEGY_CATEGORY[key] : undefined;
  if (c) return c;
  return {
    category: 'other',
    stated: label ?? null,
    note: key ? `Lagoon strategy category "${key}" has no mapping yet` : 'Lagoon lists no category',
  };
}

/**
 * Euler v2: every vault we list is an EVK lending vault (it accepts collateral and lends its
 * deposits). Euler's labels describe its products as lending and borrowing markets ("A lending and
 * borrowing market for USDC…", GET https://v3.euler.finance/v3/labels/products, checked
 * 2026-12-05), so the category is lending. Collateral-only vaults are not listed.
 */
export const EULER_CATEGORY: ProductCategory = {
  category: 'lending',
  stated: 'Lending and borrowing market',
  note: 'Euler product description in its labels',
};
export const EULER_CATEGORY_SOURCE = 'https://v3.euler.finance/v3/labels/products';

/**
 * Kamino Earn vaults allocate one deposit token across Kamino Lend reserves (the lending markets
 * of the same protocol), so the category is lending. Kamino describes Earn as "lend" vaults that
 * "earn yield from Kamino Lend" (kamino.com/earn, checked 2026-12-06).
 */
export const KAMINO_CATEGORY: ProductCategory = {
  category: 'lending',
  stated: 'Earn vault lending into Kamino Lend reserves',
  note: 'Vault allocation strategy: the reserves it may lend into, from the Kamino API',
};
export const KAMINO_CATEGORY_SOURCE = 'https://api.kamino.finance/kvaults/vaults';

/**
 * Upshift: each vault carries a `public_type` label (GET https://api.upshift.finance/v1/tokenized_vaults,
 * checked 2026-12-07: "DeFi Yield" on most vaults, "Lending" on Upshift USDC, "Pre-deposit" on
 * closed Kelp TAC vaults, none on some). "DeFi Yield" says the yield is earned on-chain by a
 * strategy, not where it comes from, so it maps to our 'strategy' ("DeFi strategy"). "Lending"
 * maps to lending. A vault with no label, or one not listed here (Pre-deposit is a stage, not a
 * source of yield), stays 'other'. Descriptions are never read for a finer category.
 */
export const UPSHIFT_PUBLIC_TYPE_CATEGORY: Record<string, ProductCategory> = {
  'DeFi Yield': {
    category: 'strategy',
    stated: 'DeFi Yield',
    note: 'Upshift public_type of the vault',
  },
  Lending: { category: 'lending', stated: 'Lending', note: 'Upshift public_type of the vault' },
};

export const UPSHIFT_CATEGORY_SOURCE = 'https://api.upshift.finance/v1/tokenized_vaults';

/** Upshift public_type to our category, with Upshift's wording. */
export function upshiftCategory(publicType: string | null | undefined): ProductCategory {
  const c = publicType ? UPSHIFT_PUBLIC_TYPE_CATEGORY[publicType] : undefined;
  if (c) return c;
  return {
    category: 'other',
    stated: publicType ?? null,
    note: publicType
      ? `Upshift public_type "${publicType}" has no mapping`
      : 'Upshift states no type for the vault',
  };
}

/** Midas listing state of a registry product: the date it was last checked against the Midas marketplace. */
export function midasListing(slug: string): { listed: boolean; checkedAt: string } | null {
  const c = PRODUCT_CATEGORY[slug];
  return c && slug.startsWith('midas-')
    ? { listed: c.listed, checkedAt: MIDAS_CATEGORY_SOURCE.checkedAt }
    : null;
}

/**
 * Nest (Plume) vaults. Nest's API carries no strategy label, so the category comes from the asset
 * class Nest's docs name for the vault (docs.nest.credit/about/asset-classes, checked 2026-12-11), or
 * from the vault's own name where it names the asset (CLO), or from the description Nest's API gives
 * the asset a vault targets (`targetComposition[].description` in NEST_API_SOURCE, checked
 * 2026-12-15) where that names one kind of yield. nALPHA is a "Diversified RWA Index" holding other
 * Nest vaults: no single category, so 'other' with that wording. Vaults no source names stay 'other'.
 *
 * nOPAL: the docs group it with nALPHA as a "Diversified RWA Index", but its API entry targets one
 * asset, LiquidStone by BlackOpal ("Credit Card Receivables Financing"), with the Nest Treasury and
 * Basis vaults beside it, so it is private credit with the API's wording.
 */
export const NEST_CATEGORY_SOURCE = 'https://docs.nest.credit/about/asset-classes';
const NEST_DOCS = 'Nest docs, asset classes';
export const NEST_API_CATEGORY_SOURCE = {
  url: 'https://api.nest.credit/v1/vaults',
  checkedAt: '2026-12-15',
};
const nestApi = (asset: string) =>
  `Nest API, target asset of the vault (${asset}), checked ${NEST_API_CATEGORY_SOURCE.checkedAt}`;
export const NEST_VAULT_CATEGORY: Record<string, ProductCategory> = {
  'nest-treasury-vault': { category: 'tbill', stated: 'U.S. Treasuries', note: NEST_DOCS },
  'nest-basis-vault': { category: 'basis', stated: 'Crypto Basis', note: NEST_DOCS },
  'nest-credit-vault': {
    category: 'private-credit',
    stated: 'Payment Financing',
    note: NEST_DOCS,
  },
  'nest-alpha-vault': { category: 'other', stated: 'Diversified RWA Index', note: NEST_DOCS },
  'nest-opal-vault': {
    category: 'private-credit',
    stated: 'Credit Card Receivables Financing',
    note: `${nestApi('LiquidStone by BlackOpal, beside the Nest Treasury and Basis vaults')}. Nest docs call it a Diversified RWA Index`,
  },
  'nest-axi-vault': {
    category: 'private-credit',
    stated: 'Payment Settlement Financing',
    note: nestApi('Axiym AXI'),
  },
  nprime: {
    category: 'private-credit',
    stated: 'Figure HELOC-backed private credit',
    note: nestApi('Hastra PRIME'),
  },
  'plume-factor-vault': {
    category: 'private-credit',
    stated: 'Tradable private credit direct deal',
    note: nestApi('Tradable private credit deals and Hastra PRIME, beside the Nest Treasury vault'),
  },
  'nest-acrdx-vault': {
    category: 'private-credit',
    stated: 'Tokenized Credit Fund',
    note: nestApi('Apollo ACRDX, beside the Nest Treasury vault'),
  },
  'nest-wisdom-vault': { category: 'other', stated: 'Diversified RWA Index', note: NEST_DOCS },
  'nest-cloa-vault': {
    category: 'fixed-income',
    stated: 'PGIM AAA CLO ETF',
    note: 'Vault name (Nest PGIM AAA CLO ETF Vault)',
  },
  'nest-falconx-clo': {
    category: 'fixed-income',
    stated: 'FalconX CLO',
    note: 'Vault name (Nest FalconX CLO Vault)',
  },
};

/** Nest vault slug to our category, with Nest's wording. */
export function nestCategory(slug: string): ProductCategory {
  return (
    NEST_VAULT_CATEGORY[slug] ?? {
      category: 'other',
      stated: null,
      note: 'Nest names no asset class for the vault',
    }
  );
}

/**
 * Ember vaults: the `strategy` line Ember's API gives each vault (GET
 * https://vaults.api.prod.ember.so/api/v2/vaults, checked 2026-12-16), mapped where it names one
 * source of yield. Where the line is general and the vault's own description in the same API is
 * specific ("runs looping strategies", "BTC basis+ fund"), EMBER_VAULT_CATEGORY decides, by receipt
 * symbol. The API's `category` is a shelf in Ember's app ("Featured", "Partner Vaults"), so it is
 * not used. A line not listed here ("Infrastructure Equity", "Diversified RWAs") stays 'other' with
 * Ember's wording.
 */
export const EMBER_CATEGORY_SOURCE = 'https://vaults.api.prod.ember.so/api/v2/vaults';
export const EMBER_STRATEGY_CATEGORY: Record<string, Category> = {
  'Asset-Backed Credit': 'private-credit',
  'Consumer Credit': 'private-credit',
  'Levered Credit': 'leveraged-yield',
  'Overcollateralized Loans': 'lending',
  'Secured Credit Facility': 'lending',
  'Market-neutral statistical arbitrage': 'basis',
  'Market Neutral Strategy': 'basis',
  'Basis Trading': 'basis',
  'Private Liquidity': 'strategy',
  'Stablecoin Yield': 'strategy',
  'Diversified Stablecoin Strategy': 'strategy',
  'Liquidity Provisioning': 'strategy',
};
export const EMBER_VAULT_CATEGORY: Record<string, { category: Category; described: string }> = {
  hBTC: { category: 'basis', described: 'allocates to a BTC basis+ fund' },
  mrcUSD: { category: 'fixed-income', described: 'runs a one-year fixed income strategy' },
  eSUI: { category: 'leveraged-yield', described: 'runs looping strategies' },
  eBLUE: { category: 'leveraged-yield', described: 'runs looping strategies' },
  vBTCvc: { category: 'leveraged-yield', described: 'runs looping strategies' },
};

/** An Ember vault to our category, with Ember's wording. */
export function emberCategory(symbol: string, strategy: string | null): ProductCategory {
  const own = EMBER_VAULT_CATEGORY[symbol];
  if (own)
    return {
      category: own.category,
      stated: strategy,
      note: `Vault description in the Ember API: ${own.described}`,
    };
  const category = strategy ? EMBER_STRATEGY_CATEGORY[strategy] : undefined;
  return {
    category: category ?? 'other',
    stated: strategy,
    note: category
      ? 'Strategy line of the vault in the Ember API'
      : strategy
        ? `Ember strategy “${strategy}” names no source of yield we have a category for`
        : 'Ember states no strategy for the vault',
  };
}

/**
 * Pareto credit vaults: each vault is one facility lent to one institutional borrower between
 * epochs (docs.pareto.credit, product/credit-vaults, reviewed 2026-11-25), so all of them are
 * private credit. The borrower's line of business, as the live-vaults page states it, is the
 * stated label.
 */
export const PARETO_CATEGORY_SOURCE =
  'https://docs.pareto.credit/product/credit-vaults/live-vaults/';
export function paretoCategory(vertical: string | null): ProductCategory {
  return {
    category: 'private-credit',
    stated: vertical,
    note: vertical
      ? `Pareto lends each vault to one borrower; its live-vaults page gives the borrower’s vertical as “${vertical}”`
      : 'Pareto lends each vault to one borrower; its live-vaults page gives no vertical for this one',
  };
}

/**
 * Wildcat markets are loans to a registered borrower at a rate the borrower sets, with nothing
 * posted against them. Wildcat describes the protocol as "enabling undercollateralised borrowing
 * and lending" in "fixed-rate credit markets" (docs.wildcat.finance, The Elevator Pitch, checked
 * 2026-12-16), so the category is private credit.
 */
export const WILDCAT_CATEGORY: ProductCategory = {
  category: 'private-credit',
  stated: 'Undercollateralised, fixed-rate credit markets',
  note: 'Wildcat docs: what the protocol is',
};
export const WILDCAT_CATEGORY_SOURCE = 'https://docs.wildcat.finance/overview/introduction';

/**
 * Concrete vaults: the vault contract states no strategy (each curator connects its own
 * strategies), so every vault is 'other' with no stated wording. Concrete's app describes its
 * vaults; Bearing does not read it.
 */
export function concreteCategory(): ProductCategory {
  return {
    category: 'other',
    stated: null,
    note: 'The vault contract states no strategy: the curator connects the strategies the vault allocates to, and Concrete’s app describes them (not read here)',
  };
}

/**
 * Blockhouse's credit vault: the Bedrock vault is a Pareto credit vault that lends to one facility,
 * and the Royco Senior and Junior tranches hold its shares, so all three are private credit.
 * Blockhouse's strategies page calls it a "Securitized credit facility" (checked 2026-12-18).
 */
export const BLOCKHOUSE_CATEGORY: ProductCategory = {
  category: 'private-credit',
  stated: 'Securitized credit facility',
  note: 'Blockhouse’s strategies page: the vault lends USDC to one credit facility through a Pareto vault; the Senior and Junior tranches hold that vault’s shares',
};
export const BLOCKHOUSE_CATEGORY_SOURCE = 'https://crypto.blockhouse.app/strategies';
