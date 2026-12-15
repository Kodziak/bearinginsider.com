import 'server-only';
import { deriveTerms } from '@bearing/core';
import { PRODUCTS } from '@bearing/registry';
import { sql } from 'drizzle-orm';
import type { Universe } from './data';
import { getDb } from './db';
import type { TermsBySlug } from './filters';

/**
 * Midas products that redeem instantly: an instant fee was set on the redemption vault
 * (SetInstantFee), or an instant redemption went through it (a fee set at deployment emits no
 * event). Limited to products whose history is fully indexed, like the vault page.
 */
async function midasInstant(u: Universe): Promise<Set<string>> {
  const vaultsOf = new Map<string, string[]>();
  for (const v of u.vaults) {
    if (v.provider !== 'midas' || !v.coverage.complete) continue;
    const p = PRODUCTS.find((x) => x.slug === v.slug);
    const addrs = (p?.deployments ?? []).flatMap((d) =>
      d.contracts
        .filter((c) => c.role === 'midas.redemption_vault')
        .map((c) => c.address.toLowerCase()),
    );
    if (addrs.length) vaultsOf.set(v.slug, addrs);
  }
  const all = [...vaultsOf.values()].flat().filter((a) => /^0x[0-9a-f]+$/.test(a));
  if (all.length === 0) return new Set();
  const found = (await getDb().execute(
    sql`select a.address from (values ${sql.raw(all.map((a) => `('${a}')`).join(','))}) as a(address)
      where exists (
        select 1 from raw_logs l where l.address = a.address
          and l.event in ('SetInstantFee', 'RedeemInstant', 'RedeemInstantWithCustomRecipient'))`,
  )) as unknown as { address: string }[];
  const have = new Set(found.map((r) => r.address.toLowerCase()));
  return new Set(
    [...vaultsOf].filter(([, addrs]) => addrs.some((a) => have.has(a))).map(([s]) => s),
  );
}

/** Exit, access and status of every vault, derived from facts a source states. */
export async function getTerms(u: Universe): Promise<TermsBySlug> {
  const instant = await midasInstant(u).catch(() => new Set<string>());
  return Object.fromEntries(
    u.vaults.map((v) => [
      v.slug,
      deriveTerms(v, { now: u.now, midasInstantRedemption: instant.has(v.slug) }),
    ]),
  );
}
