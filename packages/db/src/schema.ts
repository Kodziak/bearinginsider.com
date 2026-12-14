import { sql } from 'drizzle-orm';
import {
  bigint,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

const blockNumber = (name?: string) =>
  name ? bigint(name, { mode: 'number' }) : bigint({ mode: 'number' });
const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();

/**
 * One row per tracked contract: the per-source cursor (docs/INDEXING.md §1, §4).
 * Synced from packages/registry on every indexer start. A new row starts at
 * start_block - 1, which makes it "lagging" and backfills it automatically.
 */
export const sources = pgTable(
  'sources',
  {
    id: serial().primaryKey(),
    chainId: integer().notNull(),
    address: text().notNull(),
    role: text().notNull(),
    productSlug: text().notNull(),
    startBlock: blockNumber().notNull(),
    /** Highest block whose logs are fully stored for this source. */
    syncedTo: blockNumber().notNull(),
    active: integer().notNull().default(1),
    lastError: text(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('sources_chain_address').on(t.chainId, t.address)],
);

/** Raw logs, decoded where the role ABI knows the event. Source of truth for every derivation. */
export const rawLogs = pgTable(
  'raw_logs',
  {
    chainId: integer().notNull(),
    blockNumber: blockNumber().notNull(),
    blockTime: timestamp({ withTimezone: true }).notNull(),
    txHash: text().notNull(),
    logIndex: integer().notNull(),
    address: text().notNull(),
    topic0: text(),
    topics: text().array().notNull(),
    data: text().notNull(),
    /** Decoded event name, null when the ABI does not know topic0. */
    event: text(),
    /** Decoded args, bigints as decimal strings. */
    args: jsonb().$type<Record<string, unknown>>(),
  },
  (t) => [
    primaryKey({ columns: [t.chainId, t.txHash, t.logIndex] }),
    index('raw_logs_address_block').on(t.chainId, t.address, t.blockNumber),
    index('raw_logs_event').on(t.event),
  ],
);

/** Hourly contract state (totalSupply, share price) at the block closest to each UTC hour. */
export const stateSamples = pgTable(
  'state_samples',
  {
    chainId: integer().notNull(),
    address: text().notNull(),
    hour: timestamp({ withTimezone: true }).notNull(),
    blockNumber: blockNumber().notNull(),
    totalSupply: numeric({ precision: 78, scale: 0 }),
    /** Assets per 1 whole share, from convertToAssets(10^decimals). */
    sharePrice: numeric({ precision: 78, scale: 0 }),
  },
  (t) => [primaryKey({ columns: [t.chainId, t.address, t.hour] })],
);

/** Underlying-asset transfers in and out of tracked addresses: the money trail (INDEXING.md §3b). */
export const assetTransfers = pgTable(
  'asset_transfers',
  {
    chainId: integer().notNull(),
    blockNumber: blockNumber().notNull(),
    blockTime: timestamp({ withTimezone: true }).notNull(),
    txHash: text().notNull(),
    logIndex: integer().notNull(),
    asset: text().notNull(),
    from: text().notNull(),
    to: text().notNull(),
    amount: numeric({ precision: 78, scale: 0 }).notNull(),
    hop: integer().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.chainId, t.txHash, t.logIndex] }),
    index('asset_transfers_from').on(t.chainId, t.from),
    index('asset_transfers_to').on(t.chainId, t.to),
  ],
);

/** Curated address labels. kind drives the flow graph (borrower, custodian, exchange, bridge, offramp...). */
export const addressLabels = pgTable(
  'address_labels',
  {
    chainId: integer().notNull(),
    address: text().notNull(),
    label: text().notNull(),
    kind: text().notNull(),
    /** Follow this address's outgoing transfers (hop 2+ is opt-in). */
    track: integer().notNull().default(0),
    source: text().notNull(),
    verifiedAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.chainId, t.address] })],
);

/** Raw hourly payloads from off-chain APIs (Accountable, DefiLlama). Never lose what we received. */
export const apiSnapshots = pgTable(
  'api_snapshots',
  {
    id: serial().primaryKey(),
    source: text().notNull(),
    fetchedAt: createdAt(),
    status: integer().notNull(),
    payload: jsonb().notNull(),
  },
  (t) => [index('api_snapshots_source_time').on(t.source, t.fetchedAt)],
);

/** Pipeline-level bookkeeping (non-per-source pipelines, last run, last error). */
export const pipelineState = pgTable('pipeline_state', {
  name: text().primaryKey(),
  lastRunAt: timestamp({ withTimezone: true }),
  lastOkAt: timestamp({ withTimezone: true }),
  lastError: text(),
  metadata: jsonb()
    .$type<Record<string, unknown>>()
    .notNull()
    .default(sql`'{}'::jsonb`),
});

/**
 * Daily token supply derived from mint/burn Transfers in raw_logs (pipeline `derive`).
 * One row per (token, UTC day), end-of-day supply in raw units. Precomputed so the web never
 * aggregates raw_logs per request.
 */
export const dailySupply = pgTable(
  'daily_supply',
  {
    chainId: integer().notNull(),
    address: text().notNull(),
    day: timestamp({ withTimezone: true }).notNull(),
    supply: numeric({ precision: 78, scale: 0 }).notNull(),
    /** Raw units minted and burned during the day. */
    minted: numeric({ precision: 78, scale: 0 }).notNull(),
    burned: numeric({ precision: 78, scale: 0 }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.chainId, t.address, t.day] })],
);

/**
 * Facts read from contracts (pipeline `contract-facts`): standard, proxy, admin, owner, timelock,
 * oracle feeds and their age. Overwritten on each check. `facts` shape: @bearing/core contract-facts.
 */
export const contractFacts = pgTable(
  'contract_facts',
  {
    chainId: integer().notNull(),
    address: text().notNull(),
    /** vault | token | feed | morpho-oracle | admin */
    kind: text().notNull(),
    productSlug: text(),
    facts: jsonb().$type<Record<string, unknown>>().notNull(),
    blockNumber: blockNumber().notNull(),
    checkedAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.chainId, t.address] }),
    index('contract_facts_product').on(t.productSlug),
  ],
);

/**
 * Append-only log of incidents and changes per product: NAV or share-price drops, pauses, config,
 * cap and allocation changes, bad debt. Written at ingest time by `derive` and the API pipelines;
 * `dedupeKey` makes re-runs idempotent. Shape of `details`: @bearing/core events.
 */
export const productEvents = pgTable(
  'product_events',
  {
    id: serial().primaryKey(),
    dedupeKey: text().notNull(),
    /** incident | change */
    category: text().notNull(),
    kind: text().notNull(),
    productSlug: text().notNull(),
    chainId: integer(),
    address: text(),
    at: timestamp({ withTimezone: true }).notNull(),
    blockNumber: blockNumber(),
    txHash: text(),
    /** on-chain | accountable-api | morpho-api | curated */
    source: text().notNull(),
    title: text().notNull(),
    details: jsonb()
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    recordedAt: createdAt(),
  },
  (t) => [
    uniqueIndex('product_events_dedupe').on(t.dedupeKey),
    index('product_events_product_at').on(t.productSlug, t.at),
    index('product_events_at').on(t.at),
  ],
);

/**
 * Per-reserve time series for Aave v3 forks (Tydro on Ink), pipeline `aave-reserve-history`.
 * One row per (chain, underlying asset, UTC hour): hourly going forward, daily (00:00 UTC)
 * for the backfill. Token amounts are decimal-adjusted; rates are ratios (0.05 = 5%).
 */
export const aaveReserveSamples = pgTable(
  'aave_reserve_samples',
  {
    chainId: integer().notNull(),
    /** Lowercase underlying token address. */
    asset: text().notNull(),
    hour: timestamp({ withTimezone: true }).notNull(),
    blockNumber: blockNumber().notNull(),
    /** aToken total supply, token units. */
    supplied: doublePrecision().notNull(),
    /** Total variable debt, token units. */
    borrowed: doublePrecision().notNull(),
    supplyApy: doublePrecision().notNull(),
    borrowApy: doublePrecision().notNull(),
    /** Aave oracle price in USD, null when the oracle had no price at that block. */
    priceUsd: doublePrecision(),
    /** borrowed / supplied, 0 when nothing is supplied, capped at 1. */
    utilization: doublePrecision().notNull(),
  },
  (t) => [primaryKey({ columns: [t.chainId, t.asset, t.hour] })],
);

/**
 * Daily on-chain total assets of ERC-4626 / ERC-7540 vaults, one row per vault and UTC day, read
 * with totalAssets() at the last block at or before 00:00 UTC of `day`. Provider-neutral: Lagoon
 * today, other vault providers add their vaults to the same pipeline. A vault has no row before
 * its deployment. Raw units; value in USD = total_assets / 10^asset_decimals × the asset's price.
 */
export const vaultTvlDaily = pgTable(
  'vault_tvl_daily',
  {
    provider: text().notNull(),
    chainId: integer().notNull(),
    /** Lowercase vault address. */
    vault: text().notNull(),
    day: date({ mode: 'string' }).notNull(),
    blockNumber: blockNumber().notNull(),
    /** totalAssets() in the asset's smallest unit. */
    totalAssets: numeric().notNull(),
    /** Lowercase underlying asset address. */
    asset: text().notNull(),
    assetDecimals: integer().notNull(),
    /**
     * convertToAssets(10^shareDecimals) at the same block: assets per one whole share, in the
     * asset's smallest unit. Null until read (rows from before the column existed are filled in
     * by the pipeline) or when the vault has no convertToAssets.
     */
    sharePrice: numeric(),
  },
  (t) => [primaryKey({ columns: [t.provider, t.chainId, t.vault, t.day] })],
);

/**
 * xStocks supply per asset, tracked EVM chain and UTC day (the last hourly read of the day wins),
 * written by the indexer pipeline `xstocks-supply`. Kept narrow so an asset page reads 90 small
 * rows instead of 90 whole supply snapshots. Amounts are whole tokens, already scaled by the
 * rebasing multiplier. See packages/core/src/xstocks.ts.
 */
export const xstockSupplyDaily = pgTable(
  'xstock_supply_daily',
  {
    symbol: text().notNull(),
    chainId: integer().notNull(),
    day: date({ mode: 'string' }).notNull(),
    blockNumber: blockNumber().notNull(),
    readAt: timestamp({ withTimezone: true }).notNull(),
    totalSupply: doublePrecision().notNull(),
    /** Held by Backed's listed system wallets at the same block. */
    systemHeld: doublePrecision().notNull(),
    multiplier: doublePrecision(),
  },
  (t) => [primaryKey({ columns: [t.symbol, t.day, t.chainId] })],
);

/**
 * One on-chain supply read per day for tokenized equities of other issuers (Robinhood, Coinbase,
 * Ondo), per deployment. `totalSupply` is raw supply divided by the token's decimals, with no
 * multiplier applied; `multiplier` is uiMultiplier() at the same block, null where the token has none.
 */
export const equitySupplyDaily = pgTable(
  'equity_supply_daily',
  {
    issuer: text().notNull(),
    chainId: integer().notNull(),
    /** Lower-cased token address. */
    address: text().notNull(),
    day: date({ mode: 'string' }).notNull(),
    blockNumber: blockNumber().notNull(),
    readAt: timestamp({ withTimezone: true }).notNull(),
    totalSupply: doublePrecision().notNull(),
    multiplier: doublePrecision(),
  },
  (t) => [primaryKey({ columns: [t.issuer, t.chainId, t.address, t.day] })],
);
