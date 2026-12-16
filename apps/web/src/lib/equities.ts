import 'server-only';
import {
  type BackpackSnapshot,
  XSTOCKS_ACTIONS_SOURCE,
  XSTOCKS_CATALOG_SOURCE,
  XSTOCKS_FEEDS_SOURCE,
  XSTOCKS_MARKET_SOURCE,
  XSTOCKS_SUPPLY_SOURCE,
  XSTOCK_NETWORKS,
  XSTOCK_TRACKED_CHAIN_IDS,
  xstockNetwork,
  xstockNetworkByChainId,
  xstockOutside,
  xstockSlug,
  xstockActionRowSchema,
  xstocksActionsSnapshotSchema,
  xstocksCatalogSnapshotSchema,
  xstocksFeedsSnapshotSchema,
  xstockOracleRowSchema,
  xstockBridgeRowSchema,
  xstocksMarketSnapshotSchema,
  xstocksSupplySnapshotSchema,
  type XstockActionRow,
  type XstockAsset,
  type XstockBridgeRow,
  type XstockOracleRow,
  type XstockMarketRow,
  type XstockNetwork,
} from '@bearing/core';
import { sql } from 'drizzle-orm';
import { connection } from 'next/server';
import { z } from 'zod';
import { getDb } from './db';
import { groupEquities, indexGroups, type EquityGroup } from './equity-groups';
import { getIssuerEquities, loadIssuerEquities } from './equity-issuers';
import { oncePerRequest } from './request-memo';

/**
 * Tokenized equities (xStocks) view model: the four xstocks:* snapshots joined per symbol.
 * Issuer figures (names, circulating supply, quote, holdings, corporate actions) are Backed's;
 * supply per chain is our own on-chain read. See packages/core/src/xstocks.ts for the contract.
 */

export type ChainReadStatus =
  /** Read on-chain this run. */
  | 'read'
  /** A tracked chain that failed this run, or has no row for this asset. */
  | 'not-read'
  /** A network we do not read (Solana, TON, Tron, or an EVM chain outside the tracked list). */
  | 'not-tracked';

export interface EquityChain {
  network: string;
  label: string;
  chainId: number | null;
  address: string;
  explorerUrl: string;
  status: ChainReadStatus;
  totalSupply: number | null;
  systemHeld: number | null;
  /** totalSupply minus Backed's listed system wallets, never below zero. An upper bound. */
  outside: number | null;
  block: number | null;
  blockTime: string | null;
  /** uiMultiplier() at the read block (Robinhood, Coinbase); unset for xStocks. */
  multiplier?: number | null;
}

export interface Equity {
  slug: string;
  /** Issuer id, see EQUITY_ISSUERS in @bearing/core. */
  issuer: string;
  /** Networks the token is deployed on, also set on list rows where `chains` is empty. */
  networks: string[];
  symbol: string;
  name: string;
  tokenIsin: string | null;
  underlyingSymbol: string | null;
  underlyingIsin: string | null;
  currency: string | null;
  exchangeName: string | null;
  exchangeMic: string | null;
  country: string | null;
  tradingHoursMode: string | null;
  halted: boolean;
  /** True when Issuance is not among allowedOperations (and the asset is not halted). */
  redemptionOnly: boolean;
  allowedOperations: string[];
  /**
   * Supply, tokens. xStocks: issuer-reported circulating (proof of reserves). Robinhood and
   * Coinbase: our on-chain total supply on their one chain. Ondo: null (per chain only).
   */
  circulating: number | null;
  sharesHeld: number | null;
  holdings: XstockMarketRow['holdings'];
  porAt: string | null;
  /** Price per token, USD: Backed's quote, Robinhood's bid/ask mid or Coinbase's NAV. */
  quote: number | null;
  /** circulating x quote. Null when either is missing. */
  tvl: number | null;
  multiplier: number | null;
  chains: EquityChain[];
  chainsDeployed: number;
  chainsRead: number;
  /** Sum of `outside` over chains we read; null when none was read. */
  outsideTotal: number | null;
  /** When the price was stamped (xStocks: asset pages only). */
  quotesAt?: string | null;
  /** Other issuers: the xStocks slug whose logo shows the same underlying. */
  logoSlug?: string | null;
  /** Other issuers: what `quote` is. */
  priceKind?: 'mid' | 'nav' | null;
  /**
   * When this token's reference price was taken: xStocks, the time we fetched this asset's quote;
   * Robinhood and Coinbase, the time the issuer stamped it. Null when unknown (older rows).
   */
  refAt?: string | null;
  /** xStocks: the underlying exchange's session around the quote, from Backed's asset list. */
  session?: { period: string; at: string; endsAt: string | null } | null;
  /** Coinbase: the issuer's own supply figure, to compare with ours. */
  issuerSupply?: number | null;
  /** Ondo: stock or ETF, as the issuer lists it. */
  kind?: 'stock' | 'etf' | null;
  /** Other issuers: the largest per-chain supply we read (lists Ondo rows with supply). */
  maxChainSupply?: number;
}

export interface EquitiesData {
  equities: Equity[];
  fetchedAt: {
    catalog: string | null;
    market: string | null;
    quotes: string | null;
    supply: string | null;
    actions: string | null;
    /** Robinhood, Coinbase and their supply read: fetch time of the oldest of those snapshots. */
    issuers?: string | null;
  };
  /** Chains the supply reader covers: id -> block and block time of the newest run. */
  readBlocks: Record<string, { block: number; blockTime: string }>;
  failedChains: number[];
  /** Distinct networks any asset is deployed on. */
  networks: string[];
  /** Backpack Securities: the chain read behind its rows. */
  backpack?: BackpackSnapshot | null;
}

type Snapshot<T> = { snapshot: T; fetchedAt: string } | null;

/**
 * Latest api_snapshots row of `source`, parsed. Missing or invalid is null; never throws.
 * DEV ONLY: with NODE_ENV=development and XSTOCKS_FIXTURE_DIR set, `<dir>/<file>.json` is read
 * instead (the supply file may be an array of snapshots, newest last).
 */
async function load<S extends z.ZodType<{ fetchedAt: string }>>(
  source: string,
  schema: S,
  file: string,
): Promise<Snapshot<z.infer<S>>> {
  try {
    let payload: unknown;
    let fetchedAt: string | null = null;
    const dir = process.env.XSTOCKS_FIXTURE_DIR;
    if (process.env.NODE_ENV === 'development' && dir) {
      const { readFile } = await import('node:fs/promises');
      payload = JSON.parse(await readFile(`${dir}/${file}.json`, 'utf8'));
      if (Array.isArray(payload)) payload = payload.at(-1);
    } else {
      const r = (await getDb().execute(sql`
        select payload, fetched_at from api_snapshots where source = ${source}
        order by fetched_at desc limit 1`)) as unknown as { payload: unknown; fetched_at: Date }[];
      if (!r[0]) return null;
      payload = r[0].payload;
      fetchedAt = new Date(r[0].fetched_at).toISOString();
    }
    const parsed = schema.safeParse(payload);
    if (!parsed.success) return null;
    return { snapshot: parsed.data, fetchedAt: fetchedAt ?? parsed.data.fetchedAt };
  } catch {
    return null;
  }
}

type SupplySnapshot = z.infer<typeof xstocksSupplySnapshotSchema>;
const supplyLiteSchema = z.looseObject({
  fetchedAt: z.string(),
  chains: z.record(z.string(), z.unknown()),
  failed: z.array(z.number()),
  assets: z.record(z.string(), z.unknown()),
});

const trackedIds = new Set<number>(XSTOCK_TRACKED_CHAIN_IDS);

function networkOf(name: string): XstockNetwork {
  return xstockNetwork(name) ?? { network: name, label: name, chainId: null, explorer: '' };
}

function buildChains(
  a: XstockAsset,
  supply: z.infer<typeof xstocksSupplySnapshotSchema> | null,
  symbol: string,
): EquityChain[] {
  const out: EquityChain[] = [];
  const failed = new Set(supply?.failed ?? []);
  const sup = supply?.assets[symbol];
  for (const d of a.evm) {
    for (const name of d.networks) {
      const n = networkOf(name);
      const id = n.chainId;
      const tracked = id !== null && trackedIds.has(id);
      const row = tracked && id !== null ? sup?.chains[String(id)] : undefined;
      const meta = id !== null ? supply?.chains[String(id)] : undefined;
      const status: ChainReadStatus = !tracked
        ? 'not-tracked'
        : row && !failed.has(id!)
          ? 'read'
          : 'not-read';
      out.push({
        network: n.network,
        label: n.label,
        chainId: id,
        address: d.address,
        explorerUrl: n.explorer ? `${n.explorer}${d.address}` : '',
        status,
        totalSupply: status === 'read' ? row![0] : null,
        systemHeld: status === 'read' ? row![1] : null,
        outside: status === 'read' ? xstockOutside(row!) : null,
        block: status === 'read' ? (meta?.block ?? null) : null,
        blockTime: status === 'read' ? (meta?.blockTime ?? null) : null,
      });
    }
  }
  for (const [name, address] of Object.entries(a.other)) {
    const n = networkOf(name);
    out.push({
      network: n.network,
      label: n.label,
      chainId: null,
      address,
      explorerUrl: n.explorer ? `${n.explorer}${address}` : '',
      status: 'not-tracked',
      totalSupply: null,
      systemHeld: null,
      outside: null,
      block: null,
      blockTime: null,
    });
  }
  // Display order of XSTOCK_NETWORKS, unknown networks last.
  const order = (c: EquityChain) => {
    const i = XSTOCK_NETWORKS.findIndex((n) => n.network === c.network);
    return i < 0 ? 99 : i;
  };
  return out.toSorted((x, y) => order(x) - order(y));
}

/** One catalog asset joined with its market row and the supply snapshot. */
function equityFrom(
  a: XstockAsset,
  m: XstockMarketRow | null,
  supply: SupplySnapshot | null,
): Equity {
  const circulating = m?.circulating ?? null;
  const quote = m?.quote ?? null;
  const chains = buildChains(a, supply, a.symbol);
  const read = chains.filter((c) => c.status === 'read');
  const ops = a.allowedOperations;
  return {
    slug: xstockSlug(a.symbol),
    issuer: 'xstocks',
    networks: [...new Set(chains.map((c) => c.network))],
    symbol: a.symbol,
    name: a.name,
    tokenIsin: a.isin,
    underlyingSymbol: a.underlying.symbol,
    underlyingIsin: a.underlying.isin,
    currency: a.underlying.currency,
    exchangeName: a.underlying.exchange?.name ?? null,
    exchangeMic: a.underlying.exchange?.mic ?? null,
    country: a.underlying.exchange?.country ?? null,
    tradingHoursMode: a.tradingHoursMode,
    halted: a.halted,
    redemptionOnly: !a.halted && !ops.includes('Issuance'),
    allowedOperations: ops,
    circulating,
    sharesHeld: m?.sharesHeld ?? null,
    holdings: m?.holdings ?? [],
    porAt: m?.porAt ?? null,
    quote,
    tvl: circulating !== null && quote !== null ? circulating * quote : null,
    multiplier: supply?.assets[a.symbol]?.multiplier ?? null,
    chains,
    chainsDeployed: chains.length,
    chainsRead: read.length,
    outsideTotal: read.length ? read.reduce((s, c) => s + (c.outside ?? 0), 0) : null,
    refAt: m?.quoteAt ?? null,
    session: sessionOf(m),
  };
}

/** The exchange session stored with a market row, when it is complete. */
function sessionOf(
  m: Pick<XstockMarketRow, 'period' | 'periodAt' | 'periodEndsAt'> | null | undefined,
): Equity['session'] {
  return m?.period && m.periodAt
    ? { period: m.period, at: m.periodAt, endsAt: m.periodEndsAt ?? null }
    : null;
}

const usesFixtures = () =>
  process.env.NODE_ENV === 'development' && Boolean(process.env.XSTOCKS_FIXTURE_DIR);

/**
 * The list in one SQL round trip: Postgres unpacks the three newest snapshots and returns one
 * compact row per asset (no per-chain detail), so a cold Worker isolate moves about 0.3 MB instead
 * of the 2 MB of whole payloads. Rows carry `chains: []`; use getEquity() for the per-chain table.
 */
async function loadEquitiesSql(): Promise<EquitiesData> {
  const db = getDb();
  type Row = {
    a: XstockAsset;
    circulating: number | null;
    quote: number | null;
    quote_at: string | null;
    period: string | null;
    period_at: string | null;
    period_ends_at: string | null;
    deployed: number;
    chains_read: number;
    outside: number | null;
    multiplier: number | null;
    networks: string[] | null;
  };
  const [rows, meta] = await Promise.all([
    db.execute(sql`
      with c as (select payload from api_snapshots where source = ${XSTOCKS_CATALOG_SOURCE}
                 order by fetched_at desc limit 1),
           m as (select payload from api_snapshots where source = ${XSTOCKS_MARKET_SOURCE}
                 order by fetched_at desc limit 1),
           s as (select payload from api_snapshots where source = ${XSTOCKS_SUPPLY_SOURCE}
                 order by fetched_at desc limit 1),
           -- Unpack market and supply once and join by symbol. Reaching into the whole payload once
           -- per asset detoasted it 1,520 times (8 s on production instead of 0.15 s).
           ma as materialized (
             select a.key as sym, (a.value->>'circulating')::float8 as circulating,
               (a.value->>'quote')::float8 as quote, a.value->>'quoteAt' as quote_at,
               a.value->>'period' as period, a.value->>'periodAt' as period_at,
               a.value->>'periodEndsAt' as period_ends_at
             from m, jsonb_each(m.payload->'assets') a),
           sa as materialized (
             select a.key as sym, (a.value->>'multiplier')::float8 as multiplier,
               (select count(*) from jsonb_each(a.value->'chains')) as chains_read,
               (select sum(greatest((v.value->>0)::float8 - (v.value->>1)::float8, 0))
                  from jsonb_each(a.value->'chains') v) as outside
             from s, jsonb_each(s.payload->'assets') a)
      select e - 'evm' - 'other' as a, ma.circulating, ma.quote, ma.quote_at, ma.period,
        ma.period_at, ma.period_ends_at,
        (select coalesce(sum(jsonb_array_length(x->'networks')), 0) from jsonb_array_elements(e->'evm') x)
          + (select count(*) from jsonb_object_keys(e->'other')) as deployed,
        coalesce(sa.chains_read, 0) as chains_read, sa.outside, sa.multiplier,
        (select coalesce(array_agg(distinct n), '{}') from (
          select jsonb_array_elements_text(x->'networks') as n from jsonb_array_elements(e->'evm') x
          union
          select jsonb_object_keys(e->'other')) t) as networks
      from c cross join lateral jsonb_array_elements(c.payload->'assets') e
      left join ma on ma.sym = e->>'symbol' left join sa on sa.sym = e->>'symbol'`) as unknown as Promise<
      Row[]
    >,
    db.execute(sql`
      select
        (select fetched_at from api_snapshots where source = ${XSTOCKS_CATALOG_SOURCE}
          order by fetched_at desc limit 1) as catalog_at,
        (select jsonb_build_object('at', fetched_at, 'quotes', payload->'quotesAt')
          from api_snapshots where source = ${XSTOCKS_MARKET_SOURCE}
          order by fetched_at desc limit 1) as market,
        (select jsonb_build_object('at', fetched_at, 'chains', payload->'chains', 'failed', payload->'failed')
          from api_snapshots where source = ${XSTOCKS_SUPPLY_SOURCE}
          order by fetched_at desc limit 1) as supply,
        (select array_agg(distinct n) from (
          select jsonb_array_elements_text(x->'networks') as n
          from api_snapshots c, jsonb_array_elements(c.payload->'assets') e, jsonb_array_elements(e->'evm') x
          where c.id = (select id from api_snapshots where source = ${XSTOCKS_CATALOG_SOURCE}
                        order by fetched_at desc limit 1)
          union
          select jsonb_object_keys(e->'other')
          from api_snapshots c, jsonb_array_elements(c.payload->'assets') e
          where c.id = (select id from api_snapshots where source = ${XSTOCKS_CATALOG_SOURCE}
                        order by fetched_at desc limit 1)
        ) t) as networks`) as unknown as Promise<
      {
        catalog_at: Date | null;
        market: { at: string; quotes: string | null } | null;
        supply: {
          at: string;
          chains: Record<string, { block: number; blockTime: string }>;
          failed: number[];
        } | null;
        networks: string[] | null;
      }[]
    >,
  ]);
  const x = meta[0];
  const iso = (t: Date | string | null | undefined) => (t ? new Date(t).toISOString() : null);
  const equities = rows.map((r) => {
    const a = { ...r.a, evm: [], other: {} } as XstockAsset;
    const e = equityFrom(a, null, null);
    const circulating = r.circulating;
    const quote = r.quote;
    const chainsRead = Number(r.chains_read);
    return {
      ...e,
      networks: r.networks ?? [],
      circulating,
      quote,
      tvl: circulating !== null && quote !== null ? circulating * quote : null,
      chainsDeployed: Number(r.deployed),
      chainsRead,
      outsideTotal: chainsRead ? Number(r.outside ?? 0) : null,
      multiplier: r.multiplier === null ? null : Number(r.multiplier),
      refAt: r.quote_at,
      session: sessionOf({
        period: r.period,
        periodAt: r.period_at,
        periodEndsAt: r.period_ends_at,
      }),
    };
  });
  return {
    equities,
    fetchedAt: {
      catalog: iso(x?.catalog_at),
      market: iso(x?.market?.at),
      quotes: x?.market?.quotes ?? null,
      supply: iso(x?.supply?.at),
      actions: null,
    },
    readBlocks: x?.supply?.chains ?? {},
    failedChains: x?.supply?.failed ?? [],
    networks: x?.networks ?? [],
  };
}

/** One asset with its per-chain table, fetched from the snapshots by Postgres (a few KB). */
async function loadEquitySql(slug: string): Promise<Equity | null> {
  const db = getDb();
  const found = (await db.execute(sql`
    select e as a from api_snapshots c, jsonb_array_elements(c.payload->'assets') e
    where c.id = (select id from api_snapshots where source = ${XSTOCKS_CATALOG_SOURCE}
                  order by fetched_at desc limit 1)
      and lower(e->>'symbol') = ${slug.toLowerCase()}
    limit 1`)) as unknown as { a: XstockAsset }[];
  const a = found[0]?.a;
  if (!a) return null;
  const [market, supply] = await Promise.all([
    db.execute(sql`
      select payload->'assets'->${a.symbol}::text as m, payload->>'quotesAt' as quotes
      from api_snapshots where source = ${XSTOCKS_MARKET_SOURCE}
      order by fetched_at desc limit 1`) as unknown as Promise<
      { m: XstockMarketRow | null; quotes: string | null }[]
    >,
    db.execute(sql`
      select payload->'assets'->${a.symbol}::text as a, payload->'chains' as chains,
        payload->'failed' as failed, payload->>'fetchedAt' as fetched
      from api_snapshots where source = ${XSTOCKS_SUPPLY_SOURCE}
      order by fetched_at desc limit 1`) as unknown as Promise<
      {
        a: SupplySnapshot['assets'][string] | null;
        chains: SupplySnapshot['chains'];
        failed: number[];
        fetched: string;
      }[]
    >,
  ]);
  const sup = supply[0];
  const snapshot: SupplySnapshot | null = sup
    ? {
        fetchedAt: sup.fetched,
        chains: sup.chains ?? {},
        failed: sup.failed ?? [],
        systemWallets: [],
        assets: sup.a ? { [a.symbol]: sup.a } : {},
      }
    : null;
  return { ...equityFrom(a, market[0]?.m ?? null, snapshot), quotesAt: market[0]?.quotes ?? null };
}

async function loadEquities(): Promise<EquitiesData> {
  const [catalog, market, supply] = await Promise.all([
    load(XSTOCKS_CATALOG_SOURCE, xstocksCatalogSnapshotSchema, 'catalog'),
    load(XSTOCKS_MARKET_SOURCE, xstocksMarketSnapshotSchema, 'market'),
    // Our own pipeline wrote and validated it; re-validating about 13,700 per-chain tuples on
    // every cold Worker isolate cost seconds, so only the top level is checked here.
    load(XSTOCKS_SUPPLY_SOURCE, supplyLiteSchema, 'supply') as Promise<Snapshot<SupplySnapshot>>,
  ]);
  const networks = new Set<string>();
  const equities: Equity[] = (catalog?.snapshot.assets ?? []).map((a) => {
    const e = equityFrom(a, market?.snapshot.assets[a.symbol] ?? null, supply?.snapshot ?? null);
    for (const c of e.chains) networks.add(c.network);
    return e;
  });
  return {
    equities,
    fetchedAt: {
      catalog: catalog?.fetchedAt ?? null,
      market: market?.fetchedAt ?? null,
      quotes: market?.snapshot.quotesAt ?? null,
      supply: supply?.fetchedAt ?? null,
      actions: null,
    },
    readBlocks: supply?.snapshot.chains ?? {},
    failedChains: supply?.snapshot.failed ?? [],
    networks: [...networks],
  };
}

const byDate = (a: XstockActionRow, b: XstockActionRow) =>
  (Date.parse(a.effectiveAt ?? a.createdAt) || 0) - (Date.parse(b.effectiveAt ?? b.createdAt) || 0);

let cached: { at: number; value: EquitiesData } | null = null;

/**
 * The joined view model. Memoises the settled value (never a pending promise, which would hold
 * Workers sockets owned by another request) for 60 s; oncePerRequest() shares a load between
 * callers of one request on Node. Empty `equities` means the catalog has not been indexed yet.
 */
export async function getEquities(): Promise<EquitiesData> {
  await connection();
  if (cached && Date.now() - cached.at < 60_000) return cached.value;
  return oncePerRequest('getEquities', async () => {
    const x = usesFixtures() ? await loadEquities() : await loadEquitiesSql();
    const others = usesFixtures()
      ? { equities: [], readBlocks: {}, complete: true, oldestAt: null, backpack: null }
      : await loadIssuerEquities(x.equities);
    const value: EquitiesData = {
      ...x,
      fetchedAt: { ...x.fetchedAt, issuers: others.oldestAt },
      equities: [...x.equities, ...others.equities],
      readBlocks: { ...others.readBlocks, ...x.readBlocks },
      networks: [...new Set([...x.networks, ...others.equities.flatMap((e) => e.networks)])],
      backpack: others.backpack,
    };
    // A list missing Robinhood and Coinbase after a failed read is shown once, not cached.
    if (x.equities.length && others.complete) cached = { at: Date.now(), value };
    return value;
  });
}

/** One asset with its per-chain table. Memoised per slug for 60 s like getEquities(). */
export async function getEquity(slug: string): Promise<Equity | null> {
  await connection();
  const key = slug.toLowerCase();
  const hit = cachedOne.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  return oncePerRequest(`getEquity:${key}`, async () => {
    if (usesFixtures()) {
      const d = await loadEquities();
      const quotesAt = d.fetchedAt.quotes;
      const e = d.equities.find((x) => x.slug === key);
      return e ? { ...e, quotesAt } : null;
    }
    // xStocks slugs end in `x`; other issuers' slugs never do (checked in core tests).
    const value = key.endsWith('x')
      ? await loadEquitySql(key)
      : ((await getIssuerEquities()).find((e) => e.slug === key) ?? (await loadEquitySql(key)));
    if (value) {
      if (cachedOne.size > 200) cachedOne.clear();
      cachedOne.set(key, { at: Date.now(), value });
    }
    return value;
  });
}

const cachedOne = new Map<string, { at: number; value: Equity }>();

export interface EquityActions {
  upcoming: XstockActionRow[];
  past: XstockActionRow[];
  fetchedAt: string | null;
}

/** Corporate actions of one symbol. The snapshot lists every asset, so it is filtered here. */
export async function getEquityActions(symbol: string): Promise<EquityActions> {
  await connection();
  let mine: XstockActionRow[] = [];
  let fetchedAt: string | null = null;
  const dir = process.env.XSTOCKS_FIXTURE_DIR;
  if (process.env.NODE_ENV === 'development' && dir) {
    const snap = await load(XSTOCKS_ACTIONS_SOURCE, xstocksActionsSnapshotSchema, 'actions');
    mine = snap
      ? [...snap.snapshot.upcoming, ...snap.snapshot.history].filter(
          (r) => r.symbol.toLowerCase() === symbol.toLowerCase(),
        )
      : [];
    fetchedAt = snap?.fetchedAt ?? null;
  } else {
    // The snapshot lists every asset (about 1 MB); Postgres picks out this symbol's rows.
    try {
      const rows = (await getDb().execute(sql`
        with s as (
          select payload, fetched_at from api_snapshots where source = ${XSTOCKS_ACTIONS_SOURCE}
          order by fetched_at desc limit 1
        )
        select e as row, s.fetched_at
        from s, jsonb_array_elements(
          coalesce(s.payload->'upcoming', '[]'::jsonb) || coalesce(s.payload->'history', '[]'::jsonb)
        ) e
        where lower(e->>'symbol') = lower(${symbol})`)) as unknown as {
        row: unknown;
        fetched_at: Date;
      }[];
      mine = rows.flatMap((r) => {
        const p = xstockActionRowSchema.safeParse(r.row);
        return p.success ? [p.data] : [];
      });
      fetchedAt = rows[0] ? new Date(rows[0].fetched_at).toISOString() : null;
    } catch {
      mine = [];
    }
  }
  const now = Date.now();
  const isUpcoming = (r: XstockActionRow) =>
    r.effectiveAt !== null && Date.parse(r.effectiveAt) > now;
  // The same event can appear in both lists with a different version: keep one row per id.
  const seen = new Map<string, XstockActionRow>();
  for (const r of mine) seen.set(r.id, r);
  const all = [...seen.values()];
  return {
    upcoming: all.filter(isUpcoming).toSorted(byDate),
    past: all.filter((r) => !isUpcoming(r)).toSorted((a, b) => byDate(b, a)),
    fetchedAt,
  };
}

// ---------------------------------------------------------------------------------------------
// Supply history of one asset
// ---------------------------------------------------------------------------------------------

export interface SupplyHistoryPoint {
  /** UTC midnight of the day, ms. */
  day: number;
  /** When the kept sample was taken, ms. */
  at: number;
  /** chain id -> supply outside Backed's listed system wallets. */
  outside: Record<number, number>;
}

const HISTORY_DAYS = 90;

/**
 * Outside-system-wallet supply per tracked chain for one symbol, one point per UTC day (the last
 * sample of the day), over the last 90 days, from xstock_supply_daily (written by the indexer's
 * xstocks-supply pipeline), so the Worker never loads whole snapshot payloads.
 */
export async function getEquitySupplyHistory(symbol: string): Promise<SupplyHistoryPoint[]> {
  await connection();
  let raw: { fetched_at: Date | string; a: unknown }[] = [];
  const dir = process.env.XSTOCKS_FIXTURE_DIR;
  try {
    if (process.env.NODE_ENV === 'development' && dir) {
      const { readFile } = await import('node:fs/promises');
      const snaps = JSON.parse(await readFile(`${dir}/supply.json`, 'utf8')) as {
        fetchedAt: string;
        assets: Record<string, unknown>;
      }[];
      raw = (Array.isArray(snaps) ? snaps : [snaps]).map((s) => ({
        fetched_at: s.fetchedAt,
        a: s.assets[symbol] ?? null,
      }));
    } else {
      // One narrow row per chain and UTC day (xstock_supply_daily), folded into the snapshot-like
      // shape the loop below reads.
      const rows = (await getDb().execute(sql`
        select day::text as day, chain_id, total_supply, system_held, read_at
        from xstock_supply_daily
        where symbol = ${symbol}
          and day > (now() - ${`${HISTORY_DAYS} days`}::interval)::date
        order by day`)) as unknown as {
        day: string;
        chain_id: number;
        total_supply: number;
        system_held: number;
        read_at: Date | string;
      }[];
      const days = new Map<
        string,
        { fetched_at: string; a: { chains: Record<string, [number, number]> } }
      >();
      for (const r of rows) {
        const d = days.get(r.day) ?? { fetched_at: `${r.day}T12:00:00Z`, a: { chains: {} } };
        d.a.chains[String(r.chain_id)] = [Number(r.total_supply), Number(r.system_held)];
        const at = new Date(r.read_at).toISOString();
        if (at > d.fetched_at) d.fetched_at = at;
        days.set(r.day, d);
      }
      raw = [...days.values()];
    }
  } catch {
    return [];
  }
  const byDay = new Map<number, SupplyHistoryPoint>();
  for (const r of raw) {
    const a = r.a as { chains?: Record<string, [number, number]> } | null;
    if (!a?.chains) continue;
    const at = new Date(r.fetched_at).getTime();
    const day = Math.floor(at / 86_400_000) * 86_400_000;
    const outside: Record<number, number> = {};
    for (const [id, tuple] of Object.entries(a.chains)) {
      if (!Array.isArray(tuple) || tuple.length < 2) continue;
      outside[Number(id)] = xstockOutside([Number(tuple[0]), Number(tuple[1])]);
    }
    // Rows come oldest first, so the last sample of a day wins.
    byDay.set(day, { day, at, outside });
  }
  return [...byDay.values()].toSorted((x, y) => x.day - y.day);
}

/** Display label of a chain id from the xStocks network list. */
export const equityChainLabel = (id: number) => xstockNetworkByChainId(id)?.label ?? `Chain ${id}`;

export interface EquityGroups {
  groups: EquityGroup[];
  bySlug: Map<string, EquityGroup>;
  byToken: Map<string, EquityGroup>;
  tokens: Map<string, Equity>;
}

let groupsMemo: { src: Equity[]; value: EquityGroups } | null = null;

/** Every token grouped by the stock or fund it tracks (lib/equity-groups.ts), from getEquities(). */
export async function getEquityGroups(): Promise<EquityGroups> {
  const { equities } = await getEquities();
  if (groupsMemo?.src !== equities) {
    const groups = groupEquities(equities);
    groupsMemo = {
      src: equities,
      value: { groups, ...indexGroups(groups), tokens: new Map(equities.map((e) => [e.slug, e])) },
    };
  }
  return groupsMemo.value;
}

/** The stock a token tracks and the other issuers' tokens on it, in issuer order. */
export async function getEquityPeers(
  e: Equity,
): Promise<{ group: EquityGroup | null; peers: Equity[] }> {
  const g = await getEquityGroups();
  const group = g.byToken.get(e.slug) ?? null;
  const peers = (group?.tokens ?? [])
    .filter((s) => s !== e.slug)
    .map((s) => g.tokens.get(s))
    .filter((x): x is Equity => !!x);
  return { group, peers };
}

// ---------------------------------------------------------------------------------------------
// Reserve ratio history of one asset
// ---------------------------------------------------------------------------------------------

export interface ReserveHistoryPoint {
  /** UTC midnight of the day, ms. */
  day: number;
  /** When the kept sample was taken, ms. */
  at: number;
  /** Shares Backed reports holding, share units. */
  sharesHeld: number;
  /** Tokens Backed reports in circulation, share units. */
  circulating: number;
}

/**
 * Issuer-reported shares held and circulating for one symbol, one point per UTC day (the last
 * sample of the day) over the last 90 days. Postgres picks the symbol out of the market snapshots
 * (about 1,500 assets each), so the Worker never loads whole payloads.
 */
export async function getEquityReserveHistory(symbol: string): Promise<ReserveHistoryPoint[]> {
  await connection();
  try {
    const rows = (await getDb().execute(sql`
      select distinct on (date_trunc('day', fetched_at at time zone 'UTC'))
        fetched_at, payload->'assets'->${symbol}::text as a
      from api_snapshots
      where source = ${XSTOCKS_MARKET_SOURCE}
        and fetched_at > now() - ${`${HISTORY_DAYS} days`}::interval
      order by date_trunc('day', fetched_at at time zone 'UTC'), fetched_at desc`)) as unknown as {
      fetched_at: Date | string;
      a: { sharesHeld?: number | null; circulating?: number | null } | null;
    }[];
    const out: ReserveHistoryPoint[] = [];
    for (const r of rows) {
      const held = r.a?.sharesHeld;
      const circ = r.a?.circulating;
      if (typeof held !== 'number' || typeof circ !== 'number' || !(circ > 0)) continue;
      const at = new Date(r.fetched_at).getTime();
      out.push({
        day: Math.floor(at / 86_400_000) * 86_400_000,
        at,
        sharesHeld: held,
        circulating: circ,
      });
    }
    return out.toSorted((x, y) => x.day - y.day);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------------------------
// Multiplier history of one asset
// ---------------------------------------------------------------------------------------------

export interface MultiplierStep {
  /** Effective date, ms. */
  at: number;
  from: number;
  to: number;
  type: string;
}

/**
 * Past rebasing steps of the multiplier from corporate actions: rows with a date and two different
 * multipliers, oldest first. Cancelled or failed events are left out.
 */
export function multiplierSteps(past: XstockActionRow[], now = Date.now()): MultiplierStep[] {
  return past
    .flatMap((r) => {
      const at = r.effectiveAt ? Date.parse(r.effectiveAt) : NaN;
      const s = r.status.toLowerCase();
      if (!Number.isFinite(at) || at > now || /cancel|fail|reject/.test(s)) return [];
      if (r.multiplierOld === null || r.multiplierNew === null) return [];
      if (r.multiplierOld === r.multiplierNew) return [];
      return [{ at, from: r.multiplierOld, to: r.multiplierNew, type: r.type }];
    })
    .toSorted((a, b) => a.at - b.at);
}

// ---------------------------------------------------------------------------------------------
// Oracles and bridges of one asset
// ---------------------------------------------------------------------------------------------

export type EquityBridge = Omit<XstockBridgeRow, 'symbols'>;

export interface EquityFeeds {
  fetchedAt: string;
  oracles: XstockOracleRow[];
  bridges: EquityBridge[];
}

/**
 * This symbol's price feeds and the bridge contracts that carry it, from the xstocks:feeds
 * snapshot. Null when that source has not been indexed yet (the page hides the sections).
 * DEV ONLY: XSTOCKS_FEEDS_FIXTURE=<path to a feeds snapshot json> is read instead of the database.
 */
export async function getEquityFeeds(symbol: string): Promise<EquityFeeds | null> {
  await connection();
  try {
    const file = process.env.XSTOCKS_FEEDS_FIXTURE;
    if (process.env.NODE_ENV === 'development' && file) {
      const { readFile } = await import('node:fs/promises');
      const p = xstocksFeedsSnapshotSchema.safeParse(JSON.parse(await readFile(file, 'utf8')));
      if (!p.success) return null;
      return {
        fetchedAt: p.data.fetchedAt,
        oracles: p.data.oracles.filter((o) => o.symbol === symbol),
        bridges: p.data.bridges
          .filter((b) => b.symbols.includes(symbol))
          .map(({ symbols: _symbols, ...b }) => b),
      };
    }
    const rows = (await getDb().execute(sql`
      with s as (
        select payload, fetched_at from api_snapshots where source = ${XSTOCKS_FEEDS_SOURCE}
        order by fetched_at desc limit 1
      )
      select 'meta' as kind, null::jsonb as row, s.fetched_at from s
      union all
      select 'oracle', e, s.fetched_at
      from s, jsonb_array_elements(coalesce(s.payload->'oracles', '[]'::jsonb)) e
      where e->>'symbol' = ${symbol}
      union all
      select 'bridge', e - 'symbols', s.fetched_at
      from s, jsonb_array_elements(coalesce(s.payload->'bridges', '[]'::jsonb)) e
      where e->'symbols' @> to_jsonb(${symbol}::text)`)) as unknown as {
      kind: 'meta' | 'oracle' | 'bridge';
      row: unknown;
      fetched_at: Date | string;
    }[];
    const meta = rows.find((r) => r.kind === 'meta');
    if (!meta) return null;
    const oracles = rows.flatMap((r) => {
      const p = r.kind === 'oracle' ? xstockOracleRowSchema.safeParse(r.row) : null;
      return p?.success ? [p.data] : [];
    });
    const bridges = rows.flatMap((r) => {
      const p =
        r.kind === 'bridge' ? xstockBridgeRowSchema.omit({ symbols: true }).safeParse(r.row) : null;
      return p?.success ? [p.data] : [];
    });
    return { fetchedAt: new Date(meta.fetched_at).toISOString(), oracles, bridges };
  } catch {
    return null;
  }
}
