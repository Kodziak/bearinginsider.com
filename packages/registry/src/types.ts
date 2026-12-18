import type { ChainId, ContractRole } from '@bearing/chains';

export type Provider =
  | 'midas'
  | 'accountable'
  | 'morpho'
  | 'tydro'
  | 'avant'
  | 'atoma'
  | 'lagoon'
  | 'euler'
  | 'kamino'
  | 'upshift'
  | 'nest'
  | 'ember'
  | 'pareto'
  | 'concrete'
  | 'blockhouse'
  | 'sky'
  | 'ethena'
  | 'spark'
  | 'maple'
  | 'fluid'
  | 'circle'
  | 'centrifuge'
  | 'wildcat'
  | 'curvance';

/**
 * What the product's yield comes from, as its issuer or curator describes it. Labels, not ratings.
 * Per-product sources live in categories.ts.
 */
export type Category =
  | 'tbill'
  | 'fixed-income'
  | 'private-credit'
  | 'basis'
  | 'lending'
  | 'strategy'
  | 'leveraged-yield'
  | 'other';

export interface TrackedContract {
  role: ContractRole;
  address: `0x${string}`;
  /**
   * Deployment block. Backfill starts here. Leave undefined and run
   * `bun run --cwd apps/indexer cli registry:resolve` to find it, then paste it in.
   */
  startBlock?: number;
}

export interface Deployment {
  chainId: ChainId;
  contracts: TrackedContract[];
}

export interface Product {
  slug: string;
  provider: Provider;
  name: string;
  category: Category;
  deployments: Deployment[];
}
