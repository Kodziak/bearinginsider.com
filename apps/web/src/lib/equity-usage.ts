import 'server-only';
import {
  MORPHO_MARKET_PARAMS_SOURCE,
  XSTOCKS_CATALOG_SOURCE,
  deploymentKey,
  morphoVaultSlug,
  xstockNetwork,
  xstockSlug,
} from '@bearing/core';
import { sql } from 'drizzle-orm';
import { getAave } from './aave';
import { getUniverse } from './data';
import { getDb } from './db';
import { getEquities } from './equities';
import { getEulerMarkets } from './markets';
import { getMorpho } from './morpho';
import { oncePerRequest } from './request-memo';

/** One lending market or vault that uses a token, with the figures we already hold for it. */
export interface EquityUse {
  venue: 'Morpho' | 'Morpho vault' | 'Tydro' | 'Euler';
  href: string;
  /** "NVDAx / USDC" for a Morpho market, the vault name for a vault, the asset for a reserve. */
  name: string;
  /** How the token is used there. */
  role: string;
  chainId: number;
  /** Supplied to the market or reserve; for a vault, what it lends into the market. */
  suppliedUsd: number | null;
  /** Source snapshot time, ISO. */
  asOf: string;
  /** True when the venue takes the token's wrapper (wrapped xStock), not the token itself. */
  wrapped?: boolean;
}

export interface EquityUsage {
  rows: EquityUse[];
  /** Rows beyond the cap, not listed. */
  more: number;
}

/** A use found by contract address: which address (chain:address) it takes. */
type Hit = EquityUse & { key: string };

/**
 * Every tracked market and vault that takes a token, keyed by chain id and lower-cased address:
 * Morpho markets we track, Tydro (Aave v3) reserves, Euler vaults, and Morpho vaults that lend
 * into a market whose collateral or loan token is the address (market tokens read on-chain by
 * the indexer, morpho:market-params). Only vaults we list are linked.
 */
async function loadHits(): Promise<Hit[]> {
  const [morpho, aave, euler, universe, allocations] = await Promise.all([
    getMorpho().catch(() => null),
    getAave().catch(() => null),
    getEulerMarkets().catch(() => null),
    getUniverse().catch(() => null),
    vaultAllocations().catch(() => [] as Allocation[]),
  ]);
  const hits: Hit[] = [];
  for (const m of morpho?.markets ?? []) {
    for (const [addr, role] of [
      [m.collateral.address, 'Collateral'],
      [m.loan.address, 'Loan token'],
    ] as const) {
      hits.push({
        key: deploymentKey(m.chainId, addr),
        venue: 'Morpho',
        href: `/markets/${m.id}`,
        name: `${m.collateral.symbol} / ${m.loan.symbol}`,
        role,
        chainId: m.chainId,
        suppliedUsd: m.supplyUsd,
        asOf: morpho!.snapshotAt,
      });
    }
  }
  for (const r of aave?.reserves ?? []) {
    hits.push({
      key: deploymentKey(r.chainId, r.asset),
      venue: 'Tydro',
      href: `/markets/aave/${r.id}`,
      name: r.symbol,
      role: r.borrowingEnabled ? 'Reserve, can be supplied and borrowed' : 'Reserve, supply only',
      chainId: r.chainId,
      suppliedUsd: r.totalSuppliedUsd,
      asOf: aave!.snapshotAt,
    });
  }
  for (const r of euler?.rows ?? []) {
    hits.push({
      key: deploymentKey(r.chainId, r.assetAddress),
      venue: 'Euler',
      href: `/vaults/${r.slug}`,
      name: r.name,
      role: 'Vault asset',
      chainId: r.chainId,
      suppliedUsd: r.suppliedUsd,
      asOf: euler!.snapshotAt,
    });
  }
  const listed = new Map(
    (universe?.vaults ?? [])
      .filter((v) => !universe!.hidden.includes(v.slug))
      .map((v) => [v.slug, v.name]),
  );
  for (const a of allocations) {
    const slug = morphoVaultSlug(a.chainId, a.vault);
    const name = listed.get(slug);
    if (!name) continue;
    const usd = a.supply !== null && a.price !== null ? a.supply * a.price : null;
    for (const [addr, role] of [
      [a.collateral, `Lends ${a.assetSymbol} against it in a Morpho market`],
      [a.loan, 'Lends it in a Morpho market'],
    ] as const) {
      if (!addr) continue;
      hits.push({
        key: deploymentKey(a.chainId, addr),
        venue: 'Morpho vault',
        href: `/vaults/${slug}`,
        name,
        role,
        chainId: a.chainId,
        suppliedUsd: usd,
        asOf: a.asOf,
      });
    }
  }
  return hits;
}

interface Allocation {
  chainId: number;
  vault: string;
  assetSymbol: string;
  supply: number | null;
  price: number | null;
  collateral: string | null;
  loan: string | null;
  asOf: string;
}

/** Morpho vault allocations with each market's tokens, unpacked by Postgres (a few hundred rows). */
async function vaultAllocations(): Promise<Allocation[]> {
  const rows = (await getDb().execute(sql`
    with v as (select payload, fetched_at from api_snapshots where source = 'morpho:vaults'
               order by fetched_at desc limit 1),
         p as (select payload->'params' as params from api_snapshots
               where source = ${MORPHO_MARKET_PARAMS_SOURCE} order by fetched_at desc limit 1)
    select (x->>'chainId')::int as chain_id, lower(x->>'address') as vault,
      x->'asset'->>'symbol' as asset_symbol, (a->>'supplyAssets')::float8 as supply,
      (x->'asset'->>'priceUsd')::float8 as price,
      lower(p.params->((x->>'chainId') || ':' || lower(a->>'marketId'))->>'collateral') as collateral,
      lower(p.params->((x->>'chainId') || ':' || lower(a->>'marketId'))->>'loan') as loan,
      v.fetched_at
    from v cross join p
      cross join lateral jsonb_array_elements(coalesce(v.payload->'vaults', '[]'::jsonb)) x
      cross join lateral jsonb_array_elements(coalesce(x->'allocations', '[]'::jsonb)) a
    where (a->>'supplyAssets')::float8 > 0`)) as unknown as {
    chain_id: number;
    vault: string;
    asset_symbol: string;
    supply: number | null;
    price: number | null;
    collateral: string | null;
    loan: string | null;
    fetched_at: Date | string;
  }[];
  return rows.map((r) => ({
    chainId: Number(r.chain_id),
    vault: r.vault,
    assetSymbol: r.asset_symbol,
    supply: r.supply === null ? null : Number(r.supply),
    price: r.price === null ? null : Number(r.price),
    collateral: r.collateral,
    loan: r.loan,
    asOf: new Date(r.fetched_at).toISOString(),
  }));
}

/** xStocks slug per chain:address of its token and of each wrapped xStock, for the hit keys. */
async function xstockSlugsFor(
  keys: string[],
): Promise<Map<string, { slug: string; wrapped: boolean }>> {
  const out = new Map<string, { slug: string; wrapped: boolean }>();
  const addrs = [...new Set(keys.map((k) => k.split(':')[1]!))];
  if (!addrs.length) return out;
  const list = sql.join(
    addrs.map((a) => sql`${a}`),
    sql`, `,
  );
  const rows = (await getDb().execute(sql`
    select e->>'symbol' as symbol, lower(x->>'address') as address, x->'networks' as networks,
      coalesce(x->'wrappers', '[]'::jsonb) as wrappers
    from api_snapshots c, jsonb_array_elements(c.payload->'assets') e,
      jsonb_array_elements(e->'evm') x
    where c.id = (select id from api_snapshots where source = ${XSTOCKS_CATALOG_SOURCE}
                  order by fetched_at desc limit 1)
      and (lower(x->>'address') in (${list})
           or coalesce(x->'wrappers', '[]'::jsonb) ?| array[${list}]::text[])`)) as unknown as {
    symbol: string;
    address: string;
    networks: string[];
    wrappers: string[];
  }[];
  for (const r of rows) {
    for (const n of r.networks) {
      const id = xstockNetwork(n)?.chainId;
      if (!id) continue;
      out.set(deploymentKey(id, r.address), { slug: xstockSlug(r.symbol), wrapped: false });
      for (const w of r.wrappers)
        out.set(deploymentKey(id, w), { slug: xstockSlug(r.symbol), wrapped: true });
    }
  }
  return out;
}

export interface DefiIndex {
  /** Token slug -> its uses, largest supplied first. */
  bySlug: Map<string, EquityUse[]>;
}

let memo: { at: number; value: DefiIndex } | null = null;

/**
 * Uses of every token, by slug, matched on chain id and contract address (token, or a wrapped
 * xStock Backed lists for it). Never by symbol. Memoised for 60 s; empty when nothing matches.
 */
export async function getDefiIndex(): Promise<DefiIndex> {
  if (memo && Date.now() - memo.at < 60_000) return memo.value;
  return oncePerRequest('getDefiIndex', async () => {
    const [hits, { equities }] = await Promise.all([loadHits(), getEquities()]);
    const bySlug = new Map<string, EquityUse[]>();
    const issuerKeys = new Map<string, string>();
    for (const e of equities)
      for (const c of e.chains)
        if (c.chainId !== null) issuerKeys.set(deploymentKey(c.chainId, c.address), e.slug);
    const xs = await xstockSlugsFor(hits.map((h) => h.key)).catch(() => new Map());
    const seen = new Set<string>();
    for (const { key, ...use } of hits) {
      const x = xs.get(key);
      const slug = issuerKeys.get(key) ?? x?.slug;
      if (!slug) continue;
      const id = `${slug}|${use.href}|${use.role}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const list = bySlug.get(slug) ?? [];
      list.push(x?.wrapped ? { ...use, wrapped: true } : use);
      bySlug.set(slug, list);
    }
    for (const list of bySlug.values())
      list.sort((a, b) => (b.suppliedUsd ?? -1) - (a.suppliedUsd ?? -1));
    const value = { bySlug };
    memo = { at: Date.now(), value };
    return value;
  });
}

/** Markets and vaults that take this token, capped for display. */
export async function getEquityUsage(slug: string, cap = 10): Promise<EquityUsage> {
  const rows = (await getDefiIndex().catch(() => null))?.bySlug.get(slug) ?? [];
  return { rows: rows.slice(0, cap), more: Math.max(0, rows.length - cap) };
}
