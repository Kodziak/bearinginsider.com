import type { EmberDiscoverySnapshot } from './ember-discovery';

/**
 * The one-off historical VaultCreated scan (filled by the one-off scan): production continues every
 * chain from here.
 */
export const EMBER_DISCOVERY_SEED: EmberDiscoverySnapshot = {
  fetchedAt: '1970-01-01T00:00:00.000Z',
  chains: {},
};
