import { PLUME_CHAIN_ID, tokenDeployment } from '@bearing/core';
import type { VaultSummary } from './data';

/** A product's launch date and the source it comes from, in plain words. */
export interface LaunchDate {
  /** Epoch ms. */
  since: number;
  basis: string;
}

type LaunchFacts = Pick<
  VaultSummary,
  | 'morpho'
  | 'euler'
  | 'kamino'
  | 'upshift'
  | 'lagoon'
  | 'nest'
  | 'ember'
  | 'pareto'
  | 'wildcat'
  | 'concrete'
  | 'royco'
  | 'onchain'
>;

const ms = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
};

/** Seconds or milliseconds since the epoch to ms; null for zero, negative or missing. */
const epoch = (n: number | null | undefined): number | null =>
  typeof n === 'number' && Number.isFinite(n) && n > 0 ? (n > 1e12 ? n : n * 1000) : null;

/**
 * Launch date of a product from a source that states one, with that source named. Order: the
 * provider's own creation or start date, then the first token mint our indexer saw (`firstMint`,
 * only passed when the backfill reaches the deployment), then the block that deployed the share
 * token (core deployments.ts). Null when no source states a date: the
 * first day we stored a snapshot is never used, because it is when we started looking, not when
 * the product started.
 */
export function launchDate(v: LaunchFacts, firstMint: number | null): LaunchDate | null {
  const deployed = v.onchain
    ? tokenDeployment(v.onchain.chainId, v.onchain.address)
    : v.nest
      ? tokenDeployment(PLUME_CHAIN_ID, v.nest.address)
      : v.pareto
        ? tokenDeployment(v.pareto.chainId, v.pareto.token)
        : v.concrete
          ? tokenDeployment(v.concrete.chainId, v.concrete.address)
          : v.royco
            ? tokenDeployment(v.royco.chainId, v.royco.address)
            : null;
  const stated: [number | null, string][] = [
    [
      epoch(v.morpho?.createdAt),
      v.morpho?.roles
        ? 'Vault created: block time of its factory creation event'
        : 'Vault created, per the Morpho API',
    ],
    [ms(v.euler?.createdAt), 'Vault created, per the Euler API'],
    [ms(v.kamino?.createdAt), 'Vault created, per the Kamino API'],
    // A calendar date with no zone; read as UTC midnight.
    [
      ms(v.upshift?.startDate ? `${v.upshift.startDate}T00:00:00Z` : null),
      'Start date, per the Upshift API',
    ],
    [ms(v.ember?.createdAt), 'Vault created, per the Ember API'],
    [ms(v.wildcat?.createdAt), 'Market deployed, on-chain'],
    [epoch(v.lagoon?.inceptionAt), 'Inception date, per the Lagoon API'],
    [firstMint, 'First token mint, on-chain'],
    [ms(deployed?.at), 'Share token deployed, on-chain'],
  ];
  const hit = stated.find(([t]) => t !== null);
  return hit ? { since: hit[0]!, basis: hit[1] } : null;
}

/** Products with and without a launch date, per provider, for the coverage note. */
export function launchCoverage(
  vaults: Pick<VaultSummary, 'provider'>[],
  known: (i: number) => boolean,
): { provider: VaultSummary['provider']; known: number; total: number }[] {
  const by = new Map<VaultSummary['provider'], { known: number; total: number }>();
  vaults.forEach((v, i) => {
    const row = by.get(v.provider) ?? { known: 0, total: 0 };
    row.total++;
    if (known(i)) row.known++;
    by.set(v.provider, row);
  });
  return [...by].map(([provider, r]) => ({ provider, known: r.known, total: r.total }));
}
