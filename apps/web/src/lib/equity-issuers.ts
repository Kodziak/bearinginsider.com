import 'server-only';
import { oldest } from './as-of';
import {
  BACKPACK_SOURCE,
  COINBASE_CATALOG_SOURCE,
  EQUITY_ISSUERS,
  EQUITY_SUPPLY_SOURCE,
  ROBINHOOD_CATALOG_SOURCE,
  XSTOCKS_CATALOG_SOURCE,
  SOLANA_CHAIN_ID,
  backpackLive,
  backpackSlug,
  backpackSnapshotSchema,
  deploymentKey,
  issuerCatalogSnapshotSchema,
  issuerTokenSlug,
  ondoTokens,
  xstockNetworkByChainId,
  type BackpackMint,
  type BackpackSnapshot,
  type EquityIssuerId,
  type EquitySupplySnapshot,
  type IssuerToken,
} from '@bearing/core';
import { sql } from 'drizzle-orm';
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { getDb } from './db';
import type { Equity, EquityChain } from './equities';

/**
 * Robinhood, Coinbase and Ondo rows for /equities, in the same Equity shape as xStocks (see
 * packages/core/src/equity-issuers.ts for the rules). Website only: issuer catalogs and prices are
 * not served through the public API, MCP, CSV or llms.txt.
 *
 * - Supply is our on-chain read per deployment (raw supply / decimals, no multiplier).
 * - Robinhood and Coinbase are on one chain each, so their supply is that chain's figure.
 * - Ondo deployments are separate contracts and bridged copies may double count: per chain only,
 *   never summed, so an Ondo row has no supply total and no TVL.
 * - TVL = supply × the issuer's price per token (Robinhood bid/ask mid, Coinbase NAV), only where
 *   the issuer gives one.
 */

interface ChainMeta {
  network: string;
  label: string;
  explorer: string;
}

const EXTRA_CHAINS: Record<number, ChainMeta> = {
  8453: { network: 'Base', label: 'Base', explorer: 'https://basescan.org/token/' },
  [SOLANA_CHAIN_ID]: {
    network: 'Solana',
    label: 'Solana',
    // Solana addresses are case-sensitive: never lower-cased on the way to this link.
    explorer: 'https://solscan.io/token/',
  },
  4663: {
    network: 'Robinhood Chain',
    label: 'Robinhood Chain',
    explorer: 'https://robinhoodchain.blockscout.com/token/',
  },
};

/** Network name (the filter value), label and explorer of a chain id, shared with xStocks names. */
export function chainMeta(id: number): ChainMeta {
  const x = xstockNetworkByChainId(id);
  if (x) return { network: x.network, label: x.label, explorer: x.explorer };
  return EXTRA_CHAINS[id] ?? { network: `Chain ${id}`, label: `Chain ${id}`, explorer: '' };
}

/** Display order of chains on a row: the issuer's own order. */
const CHAIN_ORDER = [1, 56, 8453, 4663, 999, SOLANA_CHAIN_ID];
const chainRank = (id: number) => {
  const i = CHAIN_ORDER.indexOf(id);
  return i < 0 ? 99 : i;
};

/** xStocks logo slugs by underlying ISIN and by US ticker. */
interface LogoLookup {
  byIsin: ReadonlyMap<string, string>;
  byTicker: ReadonlyMap<string, string>;
}

/** What loadIssuerEquities reads from an xStocks row to reuse its logo. */
type LogoSource = Pick<Equity, 'slug' | 'underlyingIsin' | 'underlyingSymbol' | 'exchangeMic'>;

const US_MICS = new Set(['XNAS', 'XNYS', 'XNGS', 'XNMS', 'ARCX', 'BATS', 'XASE']);

const supplyLite = z.looseObject({
  fetchedAt: z.string(),
  chains: z.record(z.string(), z.object({ block: z.number(), blockTime: z.string() })),
  failed: z.array(z.number()),
  issuers: z.record(z.string(), z.record(z.string(), z.tuple([z.number(), z.number().nullable()]))),
});

interface IssuerSnapshots {
  robinhood: IssuerToken[];
  coinbase: IssuerToken[];
  supply: EquitySupplySnapshot | null;
  /** Backpack Securities (Solana, chain only); null before the indexer has stored one. */
  backpack: BackpackSnapshot | null;
  /** Fetch time of the oldest of the snapshots (null when none was found). */
  oldestAt: string | null;
}

/**
 * DEV ONLY: with NODE_ENV=development and BACKPACK_FIXTURE=<path to a backpack:tokens snapshot
 * json>, that file is read instead of the database, like XSTOCKS_FIXTURE_DIR for xStocks. It is a
 * real read of the chain (a dry run of the indexer's backpack-securities pipeline writes one), never invented.
 */
async function backpackFixture(): Promise<BackpackSnapshot | null> {
  const file = process.env.BACKPACK_FIXTURE;
  if (process.env.NODE_ENV !== 'development' || !file) return null;
  const p = backpackSnapshotSchema.safeParse(JSON.parse(await readFile(file, 'utf8')));
  return p.success ? p.data : null;
}

async function loadSnapshots(): Promise<IssuerSnapshots> {
  const rows = (await getDb().execute(sql`
    select distinct on (source) source, payload, fetched_at from api_snapshots
    where source in (${ROBINHOOD_CATALOG_SOURCE}, ${COINBASE_CATALOG_SOURCE}, ${EQUITY_SUPPLY_SOURCE}, ${BACKPACK_SOURCE})
    order by source, fetched_at desc`)) as unknown as {
    source: string;
    payload: unknown;
    fetched_at: Date | string;
  }[];
  const get = (s: string) => rows.find((r) => r.source === s)?.payload;
  const catalog = (s: string) => {
    const raw = get(s);
    if (raw === undefined) return [];
    const p = issuerCatalogSnapshotSchema.safeParse(raw);
    // A stored list that no longer parses is a failed read, not an issuer with no tokens.
    if (!p.success) throw new Error(`${s} snapshot does not parse`);
    return p.data.tokens;
  };
  const sup = supplyLite.safeParse(get(EQUITY_SUPPLY_SOURCE));
  // A Backpack snapshot that does not parse is read as none: the issuer simply is not listed.
  const bp = backpackSnapshotSchema.safeParse(get(BACKPACK_SOURCE));
  return {
    backpack: (await backpackFixture()) ?? (bp.success ? bp.data : null),
    robinhood: catalog(ROBINHOOD_CATALOG_SOURCE),
    coinbase: catalog(COINBASE_CATALOG_SOURCE),
    supply: sup.success ? (sup.data as EquitySupplySnapshot) : null,
    oldestAt: oldest(...rows.filter((r) => r.source !== BACKPACK_SOURCE).map((r) => r.fetched_at)),
  };
}

function rowFrom(
  issuer: EquityIssuerId,
  t: IssuerToken,
  supply: EquitySupplySnapshot | null,
  logos: LogoLookup,
): Equity {
  const reads = supply?.issuers[issuer] ?? {};
  const failed = new Set(supply?.failed ?? []);
  const chains: EquityChain[] = t.deployments
    .map((d) => {
      const m = chainMeta(d.chainId);
      const r = reads[deploymentKey(d.chainId, d.address)];
      const meta = supply?.chains[String(d.chainId)];
      const read = Boolean(r) && !failed.has(d.chainId);
      return {
        network: m.network,
        label: m.label,
        chainId: d.chainId,
        address: d.address,
        explorerUrl: m.explorer ? `${m.explorer}${d.address}` : '',
        status: read ? ('read' as const) : ('not-read' as const),
        totalSupply: read ? r![0] : null,
        systemHeld: null,
        outside: null,
        block: read ? (meta?.block ?? null) : null,
        blockTime: read ? (meta?.blockTime ?? null) : null,
        multiplier: read ? r![1] : null,
      };
    })
    .toSorted((a, b) => chainRank(a.chainId!) - chainRank(b.chainId!));
  const read = chains.filter((c) => c.status === 'read');
  // One chain: that chain's supply. Several (Ondo): no total, never summed.
  const supplyTotal =
    issuer === 'ondo' || chains.length !== 1 ? null : (read[0]?.totalSupply ?? null);
  const price = t.price?.value ?? null;
  const multiplier = read.find((c) => c.multiplier !== null)?.multiplier ?? t.multiplier ?? null;
  return {
    slug: issuerTokenSlug(issuer, t.symbol),
    issuer,
    networks: [...new Set(chains.map((c) => c.network))],
    symbol: t.symbol,
    name: t.name,
    tokenIsin: t.tokenIsin,
    underlyingSymbol: t.ticker,
    underlyingIsin: t.isin,
    currency: null,
    exchangeName: null,
    exchangeMic: null,
    country: null,
    tradingHoursMode: null,
    halted: t.halted,
    redemptionOnly: false,
    allowedOperations: [],
    circulating: supplyTotal,
    sharesHeld: null,
    holdings: [],
    porAt: null,
    quote: price,
    tvl: supplyTotal !== null && price !== null ? supplyTotal * price : null,
    multiplier,
    chains,
    chainsDeployed: chains.length,
    chainsRead: read.length,
    outsideTotal: null,
    quotesAt: t.price?.at ?? null,
    refAt: t.price?.at ?? null,
    // Ondo's published ISINs are not reliable (see lib/equity-groups.ts): match it on the ticker.
    logoSlug:
      (issuer === 'ondo'
        ? logos.byTicker.get((t.ticker ?? t.symbol).toUpperCase())
        : t.isin
          ? logos.byIsin.get(t.isin)
          : undefined) ?? null,
    priceKind: t.price?.kind ?? null,
    issuerSupply: t.issuerSupply,
    kind: t.kind,
    maxChainSupply: read.reduce((m, c) => Math.max(m, c.totalSupply ?? 0), 0),
  };
}

/**
 * A Backpack Securities mint as an Equity row. Supply is the mint's own supply read from Solana
 * (raw / decimals, no multiplier); there is no price, so no quote and no TVL. The address keeps
 * its case. Joined to a stock only by ticker (lib/equity-groups.ts), never by ISIN.
 */
export function backpackRow(
  t: BackpackMint,
  snap: Pick<BackpackSnapshot, 'slot' | 'blockTime' | 'fetchedAt'>,
  logos: LogoLookup,
  slug = backpackSlug(t.symbol),
): Equity {
  const m = chainMeta(SOLANA_CHAIN_ID);
  const chain: EquityChain = {
    network: m.network,
    label: m.label,
    chainId: SOLANA_CHAIN_ID,
    address: t.mint,
    explorerUrl: `${m.explorer}${t.mint}`,
    status: 'read',
    totalSupply: t.supply,
    systemHeld: null,
    outside: null,
    block: snap.slot,
    blockTime: snap.blockTime ?? snap.fetchedAt,
    multiplier: t.multiplier,
  };
  return {
    slug,
    issuer: 'backpack',
    networks: [m.network],
    symbol: t.symbol,
    name: t.name,
    tokenIsin: null,
    underlyingSymbol: t.symbol,
    underlyingIsin: null,
    currency: null,
    exchangeName: null,
    exchangeMic: null,
    country: null,
    tradingHoursMode: null,
    halted: false,
    redemptionOnly: false,
    allowedOperations: [],
    circulating: t.supply,
    sharesHeld: null,
    holdings: [],
    porAt: null,
    quote: null,
    tvl: null,
    multiplier: t.multiplier,
    chains: [chain],
    chainsDeployed: 1,
    chainsRead: 1,
    outsideTotal: null,
    quotesAt: null,
    refAt: null,
    logoSlug: logos.byTicker.get(t.symbol.toUpperCase()) ?? null,
    priceKind: null,
    issuerSupply: null,
    kind: null,
    maxChainSupply: t.supply,
  };
}

/** Mints with supply above zero as rows; a symbol two mints share gets the mint's start added. */
function backpackRows(snap: BackpackSnapshot, logos: LogoLookup): Equity[] {
  const live = backpackLive(snap.tokens);
  const count = new Map<string, number>();
  for (const t of live)
    count.set(backpackSlug(t.symbol), (count.get(backpackSlug(t.symbol)) ?? 0) + 1);
  return live.map((t) => {
    const base = backpackSlug(t.symbol);
    const slug = count.get(base)! > 1 ? `${base}-${t.mint.slice(0, 4).toLowerCase()}` : base;
    return backpackRow(t, snap, logos, slug);
  });
}

/**
 * Every Robinhood, Coinbase, Ondo and Backpack Securities token as an Equity row. `xstocks` gives the logo to reuse by
 * underlying ISIN (no issuer logo is fetched or hosted for these). Never throws: a missing source
 * leaves that issuer out (Ondo needs no source, only its on-chain supply), and `complete` is false
 * so callers neither cache the short list nor answer 404 for a token it left out.
 */
export async function loadIssuerEquities(xstocks: readonly LogoSource[]): Promise<{
  equities: Equity[];
  readBlocks: Record<string, { block: number; blockTime: string }>;
  complete: boolean;
  /** Fetch time of the oldest Robinhood, Coinbase or supply snapshot behind the rows. */
  oldestAt: string | null;
  /** The Backpack Securities read behind its rows. */
  backpack: BackpackSnapshot | null;
}> {
  let snaps: IssuerSnapshots = {
    robinhood: [],
    coinbase: [],
    supply: null,
    backpack: null,
    oldestAt: null,
  };
  let complete = true;
  try {
    snaps = await loadSnapshots();
  } catch {
    // One retry: a read that times out under load must not drop two issuers from the site.
    try {
      snaps = await loadSnapshots();
    } catch {
      // Leave Robinhood and Coinbase out; Ondo still lists from the committed token list.
      complete = false;
    }
  }
  const logos = { byIsin: new Map<string, string>(), byTicker: new Map<string, string>() };
  for (const e of xstocks) {
    if (e.underlyingIsin) logos.byIsin.set(e.underlyingIsin, e.slug);
    if (e.underlyingSymbol && (!e.exchangeMic || US_MICS.has(e.exchangeMic)))
      logos.byTicker.set(e.underlyingSymbol.toUpperCase(), e.slug);
  }
  const equities = [
    ...snaps.robinhood.map((t) => rowFrom('robinhood', t, snaps.supply, logos)),
    ...snaps.coinbase.map((t) => rowFrom('coinbase', t, snaps.supply, logos)),
    ...ondoTokens().map((t) => rowFrom('ondo', t, snaps.supply, logos)),
    ...(snaps.backpack ? backpackRows(snaps.backpack, logos) : []),
  ];
  return {
    equities,
    readBlocks: snaps.supply?.chains ?? {},
    complete,
    oldestAt: snaps.oldestAt,
    backpack: snaps.backpack,
  };
}

export interface IssuerHistoryPoint {
  day: number;
  at: number;
  /** chain id → token supply. */
  supply: Record<number, number>;
}

/** Token supply per chain for one issuer token, one point per UTC day, last 90 days. */
export async function getIssuerSupplyHistory(e: Equity): Promise<IssuerHistoryPoint[]> {
  const keys = e.chains.filter((c) => c.chainId !== null);
  if (!keys.length) return [];
  try {
    const rows = (await getDb().execute(sql`
      select day::text as day, chain_id, total_supply, read_at from equity_supply_daily
      where issuer = ${e.issuer}
        and (chain_id, address) in (${sql.join(
          keys.map((c) => sql`(${c.chainId}, ${c.address.toLowerCase()})`),
          sql`, `,
        )})
        and day > (now() - interval '90 days')::date
      order by day`)) as unknown as {
      day: string;
      chain_id: number;
      total_supply: number;
      read_at: Date | string;
    }[];
    const byDay = new Map<number, IssuerHistoryPoint>();
    for (const r of rows) {
      const day = Date.parse(`${r.day}T00:00:00Z`);
      const p = byDay.get(day) ?? { day, at: 0, supply: {} };
      p.supply[Number(r.chain_id)] = Number(r.total_supply);
      p.at = Math.max(p.at, new Date(r.read_at).getTime());
      byDay.set(day, p);
    }
    return [...byDay.values()].toSorted((a, b) => a.day - b.day);
  } catch {
    return [];
  }
}

export const issuerName = (id: string) =>
  (EQUITY_ISSUERS as Record<string, { name: string } | undefined>)[id]?.name ?? id;

/** xStocks slug, underlying ISIN, ticker and MIC from the newest catalog: a few KB. */
async function xstockLogoSources(): Promise<LogoSource[]> {
  const rows = (await getDb().execute(sql`
    select e->'underlying'->>'isin' as isin, lower(e->>'symbol') as slug,
      e->'underlying'->>'symbol' as ticker, e->'underlying'->'exchange'->>'mic' as mic
    from api_snapshots c, jsonb_array_elements(c.payload->'assets') e
    where c.id = (select id from api_snapshots where source = ${XSTOCKS_CATALOG_SOURCE}
                  order by fetched_at desc limit 1)`)) as unknown as {
    isin: string | null;
    slug: string;
    ticker: string | null;
    mic: string | null;
  }[];
  return rows.map((r) => ({
    slug: r.slug,
    underlyingIsin: r.isin,
    underlyingSymbol: r.ticker,
    exchangeMic: r.mic,
  }));
}

let memo: { at: number; value: Equity[]; backpack: BackpackSnapshot | null } | null = null;

/**
 * Robinhood, Coinbase and Ondo rows on their own, without the xStocks list (asset pages). Memoised
 * per isolate for 60 s like getEquities(); only a settled, complete value is kept. Throws when the
 * issuer snapshots could not be read: a token missing from a partial list is not a missing page,
 * and answering 404 for it would tell crawlers it is gone.
 */
export async function getIssuerEquities(): Promise<Equity[]> {
  if (memo && Date.now() - memo.at < 60_000) return memo.value;
  const sources = await xstockLogoSources().catch(() => [] as LogoSource[]);
  const { equities, complete, backpack } = await loadIssuerEquities(sources);
  if (!complete) {
    // The last complete list, however old, beats a false 404; with none there is nothing to say.
    if (memo) return memo.value;
    throw new Error('Robinhood and Coinbase token lists could not be read');
  }
  memo = { at: Date.now(), value: equities, backpack };
  return equities;
}

/** The newest Backpack Securities read (supply, discovery); null before the first snapshot. */
export async function getBackpackRead(): Promise<BackpackSnapshot | null> {
  await getIssuerEquities();
  return memo?.backpack ?? null;
}
