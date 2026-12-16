import { CURATED_INCIDENTS, onchainProduct } from '@bearing/core';
import { PRODUCTS, resolveCurator } from '@bearing/registry';
import { expect, test } from 'bun:test';

const REGISTRY_SLUGS = new Set(PRODUCTS.map((p) => p.slug));
/** Providers whose products are listed from a snapshot API, so their slugs are not in the registry. */
const SNAPSHOT_SLUG = /^(morpho|lagoon|euler|kamino|upshift|nest|ember|wildcat|tydro)-/;
const known = (slug: string) =>
  REGISTRY_SLUGS.has(slug) || SNAPSHOT_SLUG.test(slug) || onchainProduct(slug) !== undefined;

test('incident ids are unique', () => {
  const ids = CURATED_INCIDENTS.map((i) => i.id);
  expect(new Set(ids).size).toBe(ids.length);
});

test('curator names are the registry display names, so curator links and filters match', () => {
  for (const i of CURATED_INCIDENTS)
    for (const c of i.curators)
      expect(`${i.id}: ${c.name}`).toBe(`${i.id}: ${resolveCurator(c.name).name}`);
});

test('every curator match list covers its display name', () => {
  for (const i of CURATED_INCIDENTS)
    for (const c of i.curators)
      expect(c.match.map((m) => m.toLowerCase())).toContain(c.name.toLowerCase());
});

test('named products are registry products or snapshot-provider slugs', () => {
  for (const i of CURATED_INCIDENTS)
    for (const slug of i.productSlugs)
      expect(`${i.id}: ${slug} ${known(slug)}`).toBe(`${i.id}: ${slug} true`);
});

test('Morpho vault slugs carry the vault chain and a lowercase address', () => {
  for (const i of CURATED_INCIDENTS)
    for (const v of i.morphoVaults)
      expect(v.slug).toMatch(new RegExp(`^morpho-${v.chainId}-0x[0-9a-f]{40}$`));
});

test('an incident is verified on or after its date', () => {
  for (const i of CURATED_INCIDENTS) expect(i.verifiedAt >= i.date).toBe(true);
});
