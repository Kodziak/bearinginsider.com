import 'server-only';
import {
  EQUITY_DEX_SOURCE,
  equityDexPoolSchema,
  issuerTokenSlug,
  xstockNetwork,
  xstockSlug,
  type EquityIssuerId,
} from '@bearing/core';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from './db';
import { getEquityGroups, type Equity } from './equities';
import {
  premiumOf,
  type DexPrice,
  type Premium,
  type RefPrice,
  type Session,
} from './equity-price-rule';
import { oncePerRequest } from './request-memo';

/** Reference price, trading prices and the premium between them, for one token. */
export interface TokenPrices {
  ref: RefPrice | null;
  /** The deepest pool across chains; null when no pool passes the rule. */
  dex: DexPrice | null;
  /** One kept pool per chain, deepest first. */
  pools: DexPrice[];
  premium: Premium;
  /** True when our last pool read covered one of the token's chains (so "no pool" is a finding). */
  dexRead: boolean;
}

export interface PriceIndex {
  bySlug: Map<string, TokenPrices>;
  /** When the pools were read (snapshot time); null when there is no snapshot yet. */
  dexAt: string | null;
  /** Tokens with at least one pool that passes the rule. */
  traded: number;
  /** Tokens with a premium shown. */
  withPremium: number;
}

const REF_LABEL = { mid: 'Robinhood bid/ask mid', nav: 'Coinbase NAV' } as const;

export function refPrice(e: Equity): RefPrice | null {
  if (e.quote === null || !(e.quote > 0)) return null;
  const label =
    e.issuer === 'xstocks' ? 'Backed’s quote' : e.priceKind ? REF_LABEL[e.priceKind] : null;
  return label
    ? { value: e.quote, at: e.refAt ?? null, shownAt: e.refAt ?? e.quotesAt ?? null, label }
    : null;
}

const slugOf = (issuer: string, symbol: string) =>
  issuer === 'xstocks' ? xstockSlug(symbol) : issuerTokenSlug(issuer as EquityIssuerId, symbol);

/** Kept pools of the newest snapshot (the candidate list is left in Postgres). Empty when none. */
interface Pools {
  at: string | null;
  pools: DexPrice[];
  slugs: string[];
  /** Chains read in that snapshot. */
  read: Set<number>;
}

const NONE: Pools = { at: null, pools: [], slugs: [], read: new Set() };

async function loadPools(): Promise<Pools> {
  try {
    const rows = (await getDb().execute(sql`
      select payload->'pools' as pools, payload->'chains' as chains, fetched_at
      from api_snapshots where source = ${EQUITY_DEX_SOURCE}
      order by fetched_at desc limit 1`)) as unknown as {
      pools: unknown;
      chains: Record<string, { block: number; blockTime: string }> | null;
      fetched_at: Date | string;
    }[];
    const r = rows[0];
    if (!r) return NONE;
    const parsed = z.array(equityDexPoolSchema).safeParse(r.pools);
    if (!parsed.success) return NONE;
    const pools: DexPrice[] = [];
    const slugs: string[] = [];
    for (const p of parsed.data) {
      const chain = r.chains?.[String(p.chainId)];
      if (!chain) continue;
      slugs.push(slugOf(p.issuer, p.symbol));
      pools.push({
        value: p.price,
        at: chain.blockTime,
        block: chain.block,
        chainId: p.chainId,
        pool: p.pool,
        fee: p.fee,
        quoteSymbol: p.quoteSymbol,
        wrapped: p.wrapped,
        traded: p.traded,
        quoteBalance: p.quoteBalance,
      });
    }
    return {
      at: new Date(r.fetched_at).toISOString(),
      pools,
      slugs,
      read: new Set(Object.keys(r.chains ?? {}).map(Number)),
    };
  } catch {
    return NONE;
  }
}

let memo: { at: number; value: PriceIndex } | null = null;

/**
 * Prices of every token. The session of a Robinhood or Coinbase token's underlying is the one
 * Backed reported for the xStock on the same stock, when there is one. Memoised for 60 s.
 */
export async function getPriceIndex(): Promise<PriceIndex> {
  if (memo && Date.now() - memo.at < 60_000) return memo.value;
  return oncePerRequest('getPriceIndex', async () => {
    const [{ at, pools, slugs, read }, g] = await Promise.all([loadPools(), getEquityGroups()]);
    const poolsBySlug = new Map<string, DexPrice[]>();
    pools.forEach((p, i) => {
      const list = poolsBySlug.get(slugs[i]!) ?? [];
      list.push(p);
      poolsBySlug.set(slugs[i]!, list);
    });
    const bySlug = new Map<string, TokenPrices>();
    let traded = 0;
    let withPremium = 0;
    for (const e of g.tokens.values()) {
      const mine = (poolsBySlug.get(e.slug) ?? []).toSorted(
        (a, b) => b.quoteBalance - a.quoteBalance,
      );
      const ref = refPrice(e);
      const group = g.byToken.get(e.slug);
      const session: Session | null =
        e.session ?? group?.tokens.map((s) => g.tokens.get(s)?.session).find((x) => !!x) ?? null;
      const dex = mine[0] ?? null;
      const premium = premiumOf(ref, dex, session, e.halted);
      if (dex) traded += 1;
      if (premium.value !== null) withPremium += 1;
      const chainIds = e.chains.length
        ? e.chains.map((c) => c.chainId)
        : e.networks.map((n) => xstockNetwork(n)?.chainId ?? null);
      const dexRead = chainIds.some((id) => id !== null && read.has(id));
      bySlug.set(e.slug, { ref, dex, pools: mine, premium, dexRead });
    }
    const value = { bySlug, dexAt: at, traded, withPremium };
    memo = { at: Date.now(), value };
    return value;
  });
}

/** Prices of one token; an empty record when the index cannot be read. */
export async function getTokenPrices(e: Equity): Promise<TokenPrices> {
  const idx = await getPriceIndex().catch(() => null);
  return (
    idx?.bySlug.get(e.slug) ?? {
      ref: refPrice(e),
      dex: null,
      pools: [],
      premium: premiumOf(refPrice(e), null, null, e.halted),
      dexRead: false,
    }
  );
}
