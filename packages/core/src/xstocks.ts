import { z } from 'zod';

/**
 * xStocks (xstocks.fi): tokenized stocks and ETFs issued by Backed Assets (JE) Limited as tracker
 * certificates, one token per underlying share or unit, deployed on many chains.
 *
 * Sources, written into api_snapshots by the indexer and read by the web app:
 * - XSTOCKS_CATALOG_SOURCE: the asset list from Backed's public API (names, ISINs, exchange,
 *   addresses per chain, trading status). Issuer data, website only (not served through our API).
 * - XSTOCKS_MARKET_SOURCE: Backed's proof of reserves (shares held, circulating supply as the issuer
 *   reports it) and Backed's indicative quote per asset. Issuer data, website only.
 * - XSTOCKS_SUPPLY_SOURCE: our own on-chain reads per tracked EVM chain: totalSupply and the balance
 *   held by Backed's listed system wallets, plus the rebasing multiplier. Ours.
 * - XSTOCKS_ACTIONS_SOURCE: corporate actions (dividends, splits) from Backed's public API.
 *
 * Rules that follow from the research:
 * - The same EVM address is used on every EVM chain; Solana, TON and Tron have their own.
 * - Supply on each chain includes inventory Backed pre-mints into its system wallets, so the number
 *   we show per chain is "held outside Backed's listed system wallets" = totalSupply - their
 *   balances. It is an upper bound: Backed's own circulating figure excludes more than the listed
 *   wallets (about 5 percent less on TSLAx, unexplained). Never call it circulating.
 * - EVM balances are already scaled by the rebasing multiplier (dividends are reinvested by raising
 *   it), so supply moves on corporate actions with no transfer.
 * - TVL = Backed's reported circulating supply x Backed's quote, labelled as issuer-reported.
 * - Backed logos are not ours to host or hotlink. Stock or ETF is not given (`underlying.type` is
 *   null everywhere), so it is not shown.
 */

export const XSTOCKS_API = 'https://api.xstocks.fi/api/v2/public';
export const XSTOCKS_CATALOG_SOURCE = 'xstocks:catalog';
export const XSTOCKS_MARKET_SOURCE = 'xstocks:market';
export const XSTOCKS_SUPPLY_SOURCE = 'xstocks:supply';
export const XSTOCKS_ACTIONS_SOURCE = 'xstocks:corporate-actions';
/** Oracle feeds and bridge routes from Backed's public API, one full restatement a day. */
/** Topic of the log a token emits when its multiplier is set: (newMultiplier, activationTime). */
export const XSTOCK_MULTIPLIER_TOPIC =
  '0x0fc82f15d800f52869be69bb6dec5615511ff09b246f46c6fe20618c2a845d20' as const;

export const XSTOCKS_FEEDS_SOURCE = 'xstocks:feeds';

/** URL slug of an asset page: the lower-cased symbol, e.g. `tslax`. */
export const xstockSlug = (symbol: string) => symbol.toLowerCase();

/**
 * Networks Backed lists, by the name its API uses. `chainId` is the EVM chain id, or null for
 * Solana, TON and Tron (Backed's deployments carry none). `explorer` builds a token link.
 */
export interface XstockNetwork {
  network: string;
  label: string;
  chainId: number | null;
  explorer: string;
}

export const XSTOCK_NETWORKS: XstockNetwork[] = [
  { network: 'Ethereum', label: 'Ethereum', chainId: 1, explorer: 'https://etherscan.io/token/' },
  {
    network: 'Arbitrum',
    label: 'Arbitrum',
    chainId: 42161,
    explorer: 'https://arbiscan.io/token/',
  },
  {
    network: 'Ink',
    label: 'Ink',
    chainId: 57073,
    explorer: 'https://explorer.inkonchain.com/token/',
  },
  { network: 'Monad', label: 'Monad', chainId: 143, explorer: 'https://monadscan.com/token/' },
  {
    network: 'BinanceSmartChain',
    label: 'BNB Chain',
    chainId: 56,
    explorer: 'https://bscscan.com/token/',
  },
  {
    network: 'Optimism',
    label: 'Optimism',
    chainId: 10,
    explorer: 'https://optimistic.etherscan.io/token/',
  },
  { network: 'Mantle', label: 'Mantle', chainId: 5000, explorer: 'https://mantlescan.xyz/token/' },
  {
    network: 'HyperEVM',
    label: 'HyperEVM',
    chainId: 999,
    explorer: 'https://hyperevmscan.io/token/',
  },
  {
    network: 'XLayer',
    label: 'X Layer',
    chainId: 196,
    explorer: 'https://www.oklink.com/xlayer/token/',
  },
  { network: 'Solana', label: 'Solana', chainId: null, explorer: 'https://solscan.io/token/' },
  { network: 'Ton', label: 'TON', chainId: null, explorer: 'https://tonviewer.com/' },
  { network: 'Tron', label: 'Tron', chainId: null, explorer: 'https://tronscan.org/#/token20/' },
];

export const xstockNetwork = (network: string): XstockNetwork | undefined =>
  XSTOCK_NETWORKS.find((n) => n.network === network);
export const xstockNetworkByChainId = (chainId: number): XstockNetwork | undefined =>
  XSTOCK_NETWORKS.find((n) => n.chainId === chainId);

/**
 * EVM chains whose supply we read on-chain. Kept apart from @bearing/chains CHAIN_IDS on purpose:
 * that list also gates Lagoon, Euler and log indexing. Order is display order.
 */
export const XSTOCK_TRACKED_CHAIN_IDS = [1, 42161, 57073, 143, 56, 10, 5000, 999, 196] as const;
export type XstockTrackedChainId = (typeof XSTOCK_TRACKED_CHAIN_IDS)[number];

// ---------------------------------------------------------------------------------------------
// Backed public API responses (only the fields we use; unknown fields pass through untouched).
// ---------------------------------------------------------------------------------------------

const pageSchema = z.object({ currentPage: z.number(), hasNextPage: z.boolean() });
const decimal = z.union([z.string(), z.number()]).nullable();

export const xstocksApiAssetSchema = z.object({
  symbol: z.string(),
  name: z.string(),
  isin: z.string().nullable(),
  underlyingSymbol: z.string().nullable(),
  underlyingIsin: z.string().nullable(),
  underlying: z
    .object({
      symbol: z.string().nullable(),
      isin: z.string().nullable(),
      currency: z.string().nullable(),
      exchange: z
        .object({
          mic: z.string().nullable(),
          name: z.string().nullable(),
          abbreviation: z.string().nullable().optional(),
          timezone: z.string().nullable(),
          country: z.string().nullable(),
        })
        .nullable(),
    })
    .nullable(),
  isTradingHalted: z.boolean(),
  allowedOperations: z.array(z.string()),
  trading: z
    .object({
      tradingHoursMode: z.string().nullable(),
      /** Session of the underlying's exchange when the list was served: market, extended, ... */
      currentPeriod: z.string().nullish(),
      nextChangeAt: z.string().nullish(),
    })
    .nullable()
    .optional(),
  deployments: z.array(
    z.object({
      network: z.string(),
      chainId: z.number().nullable().optional(),
      address: z.string(),
      /** ERC-4626 wrapper for DeFi (docs.xstocks.fi/developers/wrapped-xstocks), current one. */
      wrapperAddressV2: z.string().nullish(),
      /** Legacy wrapper, still listed on some assets. */
      wrapperAddress: z.string().nullish(),
    }),
  ),
});
export type XstocksApiAsset = z.infer<typeof xstocksApiAssetSchema>;
export const xstocksAssetsPageSchema = z.object({
  nodes: z.array(xstocksApiAssetSchema),
  page: pageSchema,
});

export const xstocksPorNodeSchema = z.object({
  symbol: z.string(),
  timestamp: z.string().nullable(),
  sharesHeld: decimal,
  circulatingSupply: decimal,
  holdings: z.array(z.object({ provider: z.string(), quantity: decimal, symbol: z.string() })),
});
export const xstocksPorPageSchema = z.object({
  nodes: z.array(xstocksPorNodeSchema),
  page: pageSchema,
});

export const xstocksWalletsSchema = z.object({
  nodes: z.array(z.object({ address: z.string(), networkType: z.string() })),
});

export const xstocksQuoteSchema = z.object({ quote: z.number().nullable() });

export const xstocksActionSchema = z.object({
  eventId: z.string(),
  version: z.number(),
  xstockSymbol: z.string(),
  caType: z.string(),
  effectiveTimeUtc: z.string().nullable(),
  multiplierOld: decimal,
  multiplierNew: decimal,
  grossCashflowUsd: decimal,
  netCashflowUsd: decimal,
  withholdingTaxRate: decimal,
  fromUnits: decimal,
  toUnits: decimal,
  redemptionPriceUsd: decimal,
  notes: z.string().nullable(),
  createdTimeUtc: z.string(),
  status: z.string(),
});
export type XstocksApiAction = z.infer<typeof xstocksActionSchema>;
export const xstocksActionsPageSchema = z.object({
  nodes: z.array(xstocksActionSchema),
  page: pageSchema,
});

/** Parse one of Backed's decimal strings; null when missing or not a finite number. */
export function xstocksNum(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

// ---------------------------------------------------------------------------------------------
// Snapshot payloads (what we store; compact on purpose, the raw asset list is about 10 MB).
// ---------------------------------------------------------------------------------------------

export const xstockAssetSchema = z.object({
  symbol: z.string(),
  name: z.string(),
  isin: z.string().nullable(),
  underlying: z.object({
    symbol: z.string().nullable(),
    isin: z.string().nullable(),
    currency: z.string().nullable(),
    exchange: z
      .object({
        mic: z.string().nullable(),
        name: z.string().nullable(),
        country: z.string().nullable(),
        timezone: z.string().nullable(),
      })
      .nullable(),
  }),
  halted: z.boolean(),
  allowedOperations: z.array(z.string()),
  tradingHoursMode: z.string().nullable(),
  /** EVM address -> networks it is deployed on (normally one address for every EVM chain). */
  evm: z.array(
    z.object({
      address: z.string(),
      networks: z.array(z.string()),
      /**
       * Wrapped xStock contracts Backed lists for this address (`wrapperAddressV2`, then the legacy
       * `wrapperAddress`), lower-cased. Absent on catalogs stored before this field.
       */
      wrappers: z.array(z.string()).optional(),
    }),
  ),
  /** Non-EVM network name -> address. */
  other: z.record(z.string(), z.string()),
});
export type XstockAsset = z.infer<typeof xstockAssetSchema>;

export const xstocksCatalogSnapshotSchema = z.object({
  fetchedAt: z.string(),
  assets: z.array(xstockAssetSchema),
});
export type XstocksCatalogSnapshot = z.infer<typeof xstocksCatalogSnapshotSchema>;

/** Trim one API asset to what we store. */
export function trimXstockAsset(a: XstocksApiAsset): XstockAsset {
  const evm = new Map<string, string[]>();
  const wrappers = new Map<string, Set<string>>();
  const other: Record<string, string> = {};
  for (const d of a.deployments) {
    const net = xstockNetwork(d.network);
    const isEvm = (d.chainId ?? net?.chainId ?? null) !== null;
    if (isEvm) {
      const addr = d.address.toLowerCase();
      evm.set(addr, [...(evm.get(addr) ?? []), d.network]);
      for (const w of [d.wrapperAddressV2, d.wrapperAddress]) {
        if (w && /^0x[0-9a-fA-F]{40}$/.test(w)) {
          const set = wrappers.get(addr) ?? new Set<string>();
          set.add(w.toLowerCase());
          wrappers.set(addr, set);
        }
      }
    } else {
      other[d.network] = d.address;
    }
  }
  const ex = a.underlying?.exchange ?? null;
  return {
    symbol: a.symbol,
    name: a.name,
    isin: a.isin,
    underlying: {
      symbol: a.underlying?.symbol ?? a.underlyingSymbol,
      isin: a.underlying?.isin ?? a.underlyingIsin,
      currency: a.underlying?.currency ?? null,
      exchange: ex
        ? { mic: ex.mic, name: ex.name, country: ex.country, timezone: ex.timezone }
        : null,
    },
    halted: a.isTradingHalted,
    allowedOperations: a.allowedOperations,
    tradingHoursMode: a.trading?.tradingHoursMode ?? null,
    evm: [...evm].map(([address, networks]) => {
      const w = wrappers.get(address);
      return w?.size ? { address, networks, wrappers: [...w] } : { address, networks };
    }),
    other,
  };
}

export const xstockMarketRowSchema = z.object({
  /** Backed's circulating supply (proof of reserves), in tokens. */
  circulating: z.number().nullable(),
  /** Underlying shares Backed reports holding. */
  sharesHeld: z.number().nullable(),
  /** Custodian or broker name -> shares, as Backed lists them. */
  holdings: z.array(z.object({ provider: z.string(), quantity: z.number().nullable() })),
  /** When Backed stamped the proof-of-reserves row. */
  porAt: z.string().nullable(),
  /** Backed's indicative quote in USD per token; null when not fetched or not given. */
  quote: z.number().nullable(),
  /** When we fetched this asset's quote (Backed gives no time with it). Absent on older rows. */
  quoteAt: z.string().nullable().optional(),
  /**
   * Session of the underlying's exchange as Backed's asset list gave it (`trading.currentPeriod`:
   * market, extended, overnight, closed), read at `periodAt` and valid until `periodEndsAt`
   * (`trading.nextChangeAt`). Absent on older rows or when the list could not be read.
   */
  period: z.string().nullable().optional(),
  periodAt: z.string().nullable().optional(),
  periodEndsAt: z.string().nullable().optional(),
});
export type XstockMarketRow = z.infer<typeof xstockMarketRowSchema>;

export const xstocksMarketSnapshotSchema = z.object({
  fetchedAt: z.string(),
  /** When the quote loop finished (quotes are fetched one asset at a time). */
  quotesAt: z.string().nullable(),
  assets: z.record(z.string(), xstockMarketRowSchema),
});
export type XstocksMarketSnapshot = z.infer<typeof xstocksMarketSnapshotSchema>;

/** Per-chain on-chain supply: [totalSupply, held by Backed's listed system wallets], in tokens. */
export const xstockChainSupplySchema = z.tuple([z.number(), z.number()]);

export const xstocksSupplySnapshotSchema = z.object({
  fetchedAt: z.string(),
  /** chain id (as a string key) -> block the whole chain was read at. */
  chains: z.record(z.string(), z.object({ block: z.number(), blockTime: z.string() })),
  /** Chains that failed this run (kept out of `assets`, shown as "not read"). */
  failed: z.array(z.number()),
  /** Chains whose tokens' isPaused() was read this run (on-chain; absent in older snapshots). */
  pauseRead: z.array(z.number()).optional(),
  systemWallets: z.array(z.string()),
  assets: z.record(
    z.string(),
    z.object({
      /** Rebasing multiplier read on Ethereum (1 = no corporate action applied yet). */
      multiplier: z.number().nullable(),
      /** Chains (as string keys) where the token contract answers isPaused() with true. */
      pausedOn: z.array(z.string()).optional(),
      /** chain id (as a string key) -> [totalSupply, systemHeld]. */
      chains: z.record(z.string(), xstockChainSupplySchema),
    }),
  ),
});
export type XstocksSupplySnapshot = z.infer<typeof xstocksSupplySnapshotSchema>;

export const xstockActionRowSchema = z.object({
  id: z.string(),
  symbol: z.string(),
  type: z.string(),
  status: z.string(),
  effectiveAt: z.string().nullable(),
  createdAt: z.string(),
  multiplierOld: z.number().nullable(),
  multiplierNew: z.number().nullable(),
  grossUsd: z.number().nullable(),
  netUsd: z.number().nullable(),
  withholdingTaxRate: z.number().nullable(),
  fromUnits: z.number().nullable(),
  toUnits: z.number().nullable(),
  notes: z.string().nullable(),
});
export type XstockActionRow = z.infer<typeof xstockActionRowSchema>;

/**
 * One multiplier change read from a token contract on Ethereum: the log the token emits when Backed
 * sets a new multiplier (two words: the new multiplier, 18 decimals, and the unix time it takes effect).
 */
export const xstockMultiplierEventSchema = z.object({
  symbol: z.string(),
  address: z.string(),
  block: z.number(),
  txHash: z.string(),
  multiplierNew: z.number(),
  /** When the new multiplier applies, from the log. */
  activatesAt: z.string(),
  /** When the block was mined. */
  loggedAt: z.string().nullable(),
});
export type XstockMultiplierEvent = z.infer<typeof xstockMultiplierEventSchema>;

export const xstocksActionsSnapshotSchema = z.object({
  fetchedAt: z.string(),
  upcoming: z.array(xstockActionRowSchema),
  history: z.array(xstockActionRowSchema),
  /** Multiplier changes read from the token contracts on Ethereum (the dividend and split amounts above stay Backed's). */
  onchain: z
    .object({
      chainId: z.number(),
      /** Logs read up to this block. */
      toBlock: z.number(),
      /** First block of the window these events cover. */
      fromBlock: z.number(),
      events: z.array(xstockMultiplierEventSchema),
    })
    .optional(),
});
export type XstocksActionsSnapshot = z.infer<typeof xstocksActionsSnapshotSchema>;

export function trimXstockAction(a: XstocksApiAction): XstockActionRow {
  return {
    id: a.eventId,
    symbol: a.xstockSymbol,
    type: a.caType,
    status: a.status,
    effectiveAt: a.effectiveTimeUtc,
    createdAt: a.createdTimeUtc,
    multiplierOld: xstocksNum(a.multiplierOld),
    multiplierNew: xstocksNum(a.multiplierNew),
    grossUsd: xstocksNum(a.grossCashflowUsd),
    netUsd: xstocksNum(a.netCashflowUsd),
    withholdingTaxRate: xstocksNum(a.withholdingTaxRate),
    fromUnits: xstocksNum(a.fromUnits),
    toUnits: xstocksNum(a.toUnits),
    notes: a.notes,
  };
}

// ---------------------------------------------------------------------------------------------
// Oracles and bridges (GET /public/oracles, paged; GET /public/bridges, one list)
// ---------------------------------------------------------------------------------------------

export const xstocksApiOracleSchema = z.object({
  symbol: z.string(),
  network: z.string(),
  managedBy: z.string(),
  feedType: z.string().nullable().optional(),
  address: z.string().nullable().optional(),
  createdAt: z.string().nullable().optional(),
  metadata: z
    .object({
      feedId: z.string().nullable().optional(),
      pythLazerId: z.number().nullable().optional(),
      hermesId: z.string().nullable().optional(),
      verifierContract: z.string().nullable().optional(),
    })
    .passthrough()
    .nullable()
    .optional(),
});
export const xstocksOraclesPageSchema = z.object({
  nodes: z.array(xstocksApiOracleSchema),
  page: pageSchema,
});

export const xstocksApiBridgeSchema = z.object({
  address: z.string(),
  network: z.string(),
  chainId: z.number().nullable().optional(),
  managedBy: z.string(),
  sourceNetworks: z.array(z.string()),
  destinationNetworks: z.array(z.string()),
  products: z.array(z.object({ symbol: z.string() }).passthrough()),
});
export const xstocksBridgesSchema = z.array(xstocksApiBridgeSchema);

/** One price feed for one token on one network. Pull-based feeds have no price contract. */
export const xstockOracleRowSchema = z.object({
  symbol: z.string(),
  network: z.string(),
  /** 'Chainlink' or 'Pyth' as Backed names them. */
  managedBy: z.string(),
  feedType: z.string().nullable(),
  /** Chainlink Data Streams feed id. */
  feedId: z.string().nullable(),
  /** Pyth Lazer id. */
  pythLazerId: z.number().nullable(),
  /** Pyth Hermes (price service) id. */
  hermesId: z.string().nullable(),
  verifierContract: z.string().nullable(),
  address: z.string().nullable(),
  createdAt: z.string().nullable(),
});
export type XstockOracleRow = z.infer<typeof xstockOracleRowSchema>;

/** One bridge contract and the tokens it carries (symbols only, the deployments are dropped). */
export const xstockBridgeRowSchema = z.object({
  network: z.string(),
  chainId: z.number().nullable(),
  address: z.string(),
  /** 'ChainlinkCCIP' at the time of writing. */
  managedBy: z.string(),
  sourceNetworks: z.array(z.string()),
  destinationNetworks: z.array(z.string()),
  symbols: z.array(z.string()),
});
export type XstockBridgeRow = z.infer<typeof xstockBridgeRowSchema>;

export const xstocksFeedsSnapshotSchema = z.object({
  fetchedAt: z.string(),
  oracles: z.array(xstockOracleRowSchema),
  bridges: z.array(xstockBridgeRowSchema),
});
export type XstocksFeedsSnapshot = z.infer<typeof xstocksFeedsSnapshotSchema>;

export function trimXstockOracle(o: z.infer<typeof xstocksApiOracleSchema>): XstockOracleRow {
  const m = o.metadata ?? {};
  return {
    symbol: o.symbol,
    network: o.network,
    managedBy: o.managedBy,
    feedType: o.feedType ?? null,
    feedId: m.feedId ?? null,
    pythLazerId: m.pythLazerId ?? null,
    hermesId: m.hermesId ?? null,
    verifierContract: m.verifierContract ?? null,
    address: o.address ?? null,
    createdAt: o.createdAt ?? null,
  };
}

export function trimXstockBridge(b: z.infer<typeof xstocksApiBridgeSchema>): XstockBridgeRow {
  return {
    network: b.network,
    chainId: b.chainId ?? null,
    address: b.address,
    managedBy: b.managedBy,
    sourceNetworks: b.sourceNetworks,
    destinationNetworks: b.destinationNetworks,
    symbols: [...new Set(b.products.map((p) => p.symbol))].toSorted(),
  };
}

/** Supply held outside Backed's listed system wallets on one chain (never below zero). */
export const xstockOutside = ([total, held]: [number, number]) => Math.max(0, total - held);
