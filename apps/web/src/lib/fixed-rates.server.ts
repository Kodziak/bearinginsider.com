import 'server-only';
import type { PendleSnapshot } from '@bearing/core';
import { PRODUCTS } from '@bearing/registry';
import { sql } from 'drizzle-orm';
import type { VaultSummary } from './data';
import { getDb } from './db';
import { FIXED_RATES_SOURCE, type Tracked } from './fixed-rates';
import { memoized } from './request-memo';

/**
 * The newest `pendle:markets` snapshot, or null when none is stored: the list then says so, and the
 * detail pages answer 404.
 */
export function getPendleSnapshot(): Promise<{
  snapshot: PendleSnapshot;
  fetchedAt: string;
} | null> {
  return memoized('pendle-markets', async () => {
    const rows = (await getDb().execute(sql`
      select payload, fetched_at from api_snapshots
      where source = ${FIXED_RATES_SOURCE} order by fetched_at desc limit 1`)) as unknown as {
      payload: PendleSnapshot | null;
      fetched_at: Date;
    }[];
    const row = rows[0];
    if (!row?.payload || !Array.isArray(row.payload.markets) || !Array.isArray(row.payload.chains))
      return null;
    return { snapshot: row.payload, fetchedAt: new Date(row.fetched_at).toISOString() };
  });
}

/**
 * Listed products by contract address (`${chainId}:${lowercase address}`): registry contracts and
 * each provider's own vault or share token address, the same matching /address/<addr> uses.
 */
export function trackedByAddress(vaults: VaultSummary[]): Map<string, Tracked> {
  const listed = new Map(vaults.map((v) => [v.slug, v]));
  const out = new Map<string, Tracked>();
  for (const p of PRODUCTS) {
    const v = listed.get(p.slug);
    if (!v) continue;
    for (const d of p.deployments)
      for (const c of d.contracts)
        out.set(`${d.chainId}:${c.address.toLowerCase()}`, { slug: v.slug, name: v.name });
  }
  for (const v of vaults) {
    for (const x of [v.morpho, v.lagoon, v.euler, v.atoma, v.upshift])
      if (x) out.set(`${x.chainId}:${x.address.toLowerCase()}`, { slug: v.slug, name: v.name });
    if (v.onchain)
      out.set(`${v.onchain.chainId}:${v.onchain.address.toLowerCase()}`, {
        slug: v.slug,
        name: v.name,
      });
    if (v.wildcat)
      out.set(`${v.wildcat.chainId}:${v.wildcat.address}`, { slug: v.slug, name: v.name });
    if (v.ember)
      for (const c of v.ember.chains)
        out.set(`${c.chainId}:${c.token.toLowerCase()}`, { slug: v.slug, name: v.name });
    if (v.nest)
      for (const chainId of v.nest.chains)
        out.set(`${chainId}:${v.nest.address.toLowerCase()}`, { slug: v.slug, name: v.name });
  }
  return out;
}
