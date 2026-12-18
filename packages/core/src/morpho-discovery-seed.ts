import type { MorphoDiscoveryChain } from './morpho-discovery';

/** Starting state of the morpho-discovery scan per chain (none yet: every chain scans from MORPHO_CONTRACTS.from). */
export const MORPHO_DISCOVERY_SEED: Readonly<Record<number, MorphoDiscoveryChain>> = {};
