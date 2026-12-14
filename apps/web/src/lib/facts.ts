import 'server-only';
import type {
  AdminFacts,
  ContractFacts,
  FeedFacts,
  MorphoOracleFacts,
  TokenFacts,
  VaultFacts,
} from '@bearing/core';
import { contractFacts } from '@bearing/db';
import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { getDb } from './db';

/** One row of contract_facts, with the facts typed by the caller. */
export interface FactRow<F extends ContractFacts = ContractFacts> {
  chainId: number;
  address: string;
  facts: F;
  blockNumber: number;
  checkedAt: string;
}

type AnyRow = FactRow<ContractFacts>;

const COLUMNS = {
  chainId: contractFacts.chainId,
  address: contractFacts.address,
  facts: contractFacts.facts,
  blockNumber: contractFacts.blockNumber,
  checkedAt: contractFacts.checkedAt,
};

type DbRow = {
  chainId: number;
  address: string;
  facts: Record<string, unknown>;
  blockNumber: number;
  checkedAt: Date;
};

const toRow = (r: DbRow): AnyRow => ({
  chainId: r.chainId,
  address: r.address.toLowerCase(),
  facts: r.facts as unknown as ContractFacts,
  blockNumber: Number(r.blockNumber),
  checkedAt: new Date(r.checkedAt).toISOString(),
});

export const factKey = (chainId: number, address: string) => `${chainId}:${address.toLowerCase()}`;

/** Rows for a set of (chain, address) pairs, grouped by chain so each chain is one index lookup. */
async function byAddresses(pairs: { chainId: number; address: string }[]): Promise<AnyRow[]> {
  const perChain = new Map<number, Set<string>>();
  for (const p of pairs) {
    const set = perChain.get(p.chainId) ?? new Set<string>();
    set.add(p.address.toLowerCase());
    perChain.set(p.chainId, set);
  }
  if (perChain.size === 0) return [];
  const rows = await getDb()
    .select(COLUMNS)
    .from(contractFacts)
    .where(
      or(
        ...[...perChain].map(([chainId, set]) =>
          and(eq(contractFacts.chainId, chainId), inArray(contractFacts.address, [...set])),
        ),
      ),
    );
  return rows.map(toRow);
}

export interface ProductFacts {
  /** Vault, token and feed rows of the product, in a stable order. */
  contracts: AnyRow[];
  /** Admin rows (Safe, timelock, EOA) for every address with power over those contracts. */
  admins: Map<string, FactRow<AdminFacts>>;
}

const asAdmin = (r: AnyRow): r is FactRow<AdminFacts> => r.facts.kind === 'admin';

/** Addresses of the admins a contract points at: controllers and the proxy admin. */
function adminTargets(row: AnyRow): string[] {
  const f = row.facts;
  if (f.kind === 'vault' || f.kind === 'token') {
    const out = (f.controllers ?? []).map((c) => c.address);
    if (f.proxy?.admin) out.push(f.proxy.admin);
    return out;
  }
  if (f.kind === 'admin' && f.owner) return [f.owner];
  return [];
}

/** Loads admin rows for the given contracts, following an admin's own owner up to `depth` levels. */
async function loadAdmins(
  contracts: AnyRow[],
  admins = new Map<string, FactRow<AdminFacts>>(),
  depth = 2,
): Promise<Map<string, FactRow<AdminFacts>>> {
  const wanted = contracts
    .flatMap((r) => adminTargets(r).map((address) => ({ chainId: r.chainId, address })))
    .filter((p) => !admins.has(factKey(p.chainId, p.address)));
  if (wanted.length === 0 || depth === 0) return admins;
  const found = (await byAddresses(wanted)).filter(asAdmin);
  for (const r of found) admins.set(factKey(r.chainId, r.address), r);
  return loadAdmins(found, admins, depth - 1);
}

/** Every vault, token and feed contract of one product, plus the admins above them. */
export async function getProductFacts(slug: string): Promise<ProductFacts> {
  const rows = await getDb()
    .select(COLUMNS)
    .from(contractFacts)
    .where(eq(contractFacts.productSlug, slug));
  const contracts = rows
    .map(toRow)
    .toSorted((a, b) => a.chainId - b.chainId || a.address.localeCompare(b.address));
  const admins = await loadAdmins(contracts);
  return { contracts, admins };
}

export interface MarketOracle {
  oracle: FactRow<MorphoOracleFacts> | null;
  feeds: FactRow<FeedFacts>[];
}

const isOracle = (r: AnyRow): r is FactRow<MorphoOracleFacts> => r.facts.kind === 'morpho-oracle';
const isFeed = (r: AnyRow): r is FactRow<FeedFacts> => r.facts.kind === 'feed';

export const marketKey = (chainId: number, marketId: string) =>
  `${chainId}:${marketId.toLowerCase()}`;

/**
 * Oracle and feed facts for Morpho markets. Pass the oracle address when known (exact lookup);
 * without it the oracle is found through the market ids it serves (capped at 10 per oracle).
 */
export async function getMarketOracles(
  markets: { chainId: number; marketId: string; oracle: string | null }[],
): Promise<Map<string, MarketOracle>> {
  const out = new Map<string, MarketOracle>();
  if (markets.length === 0) return out;

  const known = markets.filter((m) => m.oracle);
  const unknown = markets.filter((m) => !m.oracle);
  const oracleRows = (
    await byAddresses(known.map((m) => ({ chainId: m.chainId, address: m.oracle! })))
  ).filter(isOracle);
  const byOracle = new Map(oracleRows.map((r) => [factKey(r.chainId, r.address), r]));

  const byMarket = new Map<string, FactRow<MorphoOracleFacts>>();
  if (unknown.length > 0) {
    const rows = await getDb()
      .select(COLUMNS)
      .from(contractFacts)
      .where(
        and(
          eq(contractFacts.kind, 'morpho-oracle'),
          or(
            ...unknown.map(
              (m) =>
                sql`${contractFacts.facts}->'marketIds' @> ${JSON.stringify([m.marketId.toLowerCase()])}::jsonb`,
            ),
          ),
        ),
      );
    for (const r of rows.map(toRow).filter(isOracle))
      for (const id of r.facts.marketIds) byMarket.set(marketKey(r.chainId, id), r);
  }

  const picked = markets.map((m) => ({
    m,
    oracle: m.oracle
      ? (byOracle.get(factKey(m.chainId, m.oracle)) ?? null)
      : (byMarket.get(marketKey(m.chainId, m.marketId)) ?? null),
  }));

  const feedRows = (
    await byAddresses(
      picked.flatMap(({ oracle }) =>
        oracle ? oracle.facts.feeds.map((address) => ({ chainId: oracle.chainId, address })) : [],
      ),
    )
  ).filter(isFeed);
  const feedByKey = new Map(feedRows.map((r) => [factKey(r.chainId, r.address), r]));

  for (const { m, oracle } of picked) {
    out.set(marketKey(m.chainId, m.marketId), {
      oracle,
      feeds: oracle
        ? oracle.facts.feeds.flatMap((a) => {
            const f = feedByKey.get(factKey(oracle.chainId, a));
            return f ? [f] : [];
          })
        : [],
    });
  }
  return out;
}

export type { AdminFacts, FeedFacts, MorphoOracleFacts, TokenFacts, VaultFacts };
