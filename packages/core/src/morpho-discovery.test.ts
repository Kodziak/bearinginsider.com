import { describe, expect, test } from 'bun:test';
import {
  MORPHO_CONTRACTS,
  borrowToTarget,
  discoveryComplete,
  listedMarketIds,
  morphoDiscoveryChainSchema,
  type MorphoDiscoveryChain,
} from './morpho-discovery';
import { MORPHO_DISCOVERY_SEED } from './morpho-discovery-seed';
import { MORPHO_SEED_MARKETS } from './morpho';
import { MORPHO_LISTED_VAULTS } from './morpho-vaults-listed';

const Z = '0x0000000000000000000000000000000000000000';
const chain = (markets: MorphoDiscoveryChain['markets']): MorphoDiscoveryChain => ({
  scannedTo: 100,
  head: 100,
  markets,
  vaults: {},
});

describe('listedMarketIds', () => {
  const c = chain({
    '0xa': ['0xusdc', '0xmtbill', Z, Z, '1', 1],
    '0xb': ['0xmtbill', '0xweth', Z, Z, '1', 2],
    '0xc': ['0xusdc', '0xweth', Z, Z, '1', 3],
  });
  test('a tracked token as collateral or loan lists the market', () => {
    expect(listedMarketIds(c, new Set(['0xmtbill']))).toEqual(['0xa', '0xb']);
  });
  test('seeds are added only when the market exists', () => {
    expect(listedMarketIds(c, new Set(), ['0xC', '0xd'])).toEqual(['0xc']);
  });
});

describe('discoveryComplete', () => {
  test('complete when the scan reached the head, within the slack', () => {
    expect(discoveryComplete({ ...chain({}), scannedTo: 90, head: 100 })).toBe(false);
    expect(discoveryComplete({ ...chain({}), scannedTo: 90, head: 100 }, 10)).toBe(true);
    expect(discoveryComplete(undefined)).toBe(false);
  });
});

describe('borrowToTarget', () => {
  test('90% of supply minus borrow; never negative', () => {
    expect(borrowToTarget(1_000n, 500n)).toBe(400n);
    expect(borrowToTarget(100n, 95n)).toBe(0n);
  });
});

describe('MORPHO_CONTRACTS and MORPHO_LISTED_VAULTS', () => {
  test('every listed vault is on a chain we scan', () => {
    for (const v of MORPHO_LISTED_VAULTS) expect(MORPHO_CONTRACTS[v.chainId]).toBeDefined();
    expect(MORPHO_LISTED_VAULTS.length).toBe(204);
    const keys = new Set(MORPHO_LISTED_VAULTS.map((v) => `${v.chainId}:${v.address}`));
    expect(keys.size).toBe(MORPHO_LISTED_VAULTS.length);
  });
});

describe('MORPHO_DISCOVERY_SEED', () => {
  test('Monad: a real partial scan from the deploy block, not complete, so its markets stay carried', () => {
    const seed = morphoDiscoveryChainSchema.parse(MORPHO_DISCOVERY_SEED[143]);
    const from = MORPHO_CONTRACTS[143]!.from;
    expect(seed.scannedTo).toBeGreaterThan(from);
    expect(seed.head).toBeGreaterThanOrEqual(seed.scannedTo);
    expect(seed.head).not.toBe(seed.scannedTo + 1);
    expect(discoveryComplete(seed, 100_000)).toBe(false);
    for (const [, , , , , block] of Object.values(seed.markets)) {
      expect(block).toBeGreaterThanOrEqual(from);
      expect(block).toBeLessThanOrEqual(seed.scannedTo);
    }
    for (const [version, , , block] of Object.values(seed.vaults)) {
      expect(['v1', 'v2']).toContain(version);
      expect(block).toBeLessThanOrEqual(seed.scannedTo);
    }
    // Listed vaults and reviewed markets created before the cursor are all in it.
    for (const v of MORPHO_LISTED_VAULTS.filter((x) => x.chainId === 143))
      if (seed.vaults[v.address.toLowerCase()])
        expect(seed.vaults[v.address.toLowerCase()]![0]).toBe(v.version);
    for (const m of MORPHO_SEED_MARKETS.filter((x) => x.chainId === 143))
      expect(seed.markets[m.marketId.toLowerCase()]).toBeDefined();
  });
});
