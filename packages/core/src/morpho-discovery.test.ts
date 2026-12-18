import { describe, expect, test } from 'bun:test';
import {
  MORPHO_CONTRACTS,
  borrowToTarget,
  discoveryComplete,
  listedMarketIds,
  type MorphoDiscoveryChain,
} from './morpho-discovery';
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
