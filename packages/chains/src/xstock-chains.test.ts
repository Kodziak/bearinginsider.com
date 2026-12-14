import { describe, expect, test } from 'bun:test';
import { XSTOCK_CHAINS } from './xstock-chains';

const TRACKED = [1, 42161, 57073, 143, 56, 10, 5000, 999, 196];

describe('xstock chains', () => {
  test('cover every tracked chain with a matching viem chain and at least two endpoints', () => {
    for (const id of TRACKED) {
      const c = XSTOCK_CHAINS[id]!;
      expect(c).toBeDefined();
      expect(c.viem.id).toBe(id);
      expect(c.rpc.length).toBeGreaterThanOrEqual(2);
      expect(new Set(c.rpc).size).toBe(c.rpc.length);
      expect(c.maxBatch).toBeGreaterThan(0);
    }
  });

  test('every chain has multicall3 in its viem definition', () => {
    for (const id of TRACKED) expect(XSTOCK_CHAINS[id]!.viem.contracts?.multicall3).toBeDefined();
  });

  test('known-bad multicall endpoints are not listed', () => {
    const all = Object.values(XSTOCK_CHAINS).flatMap((c) => c.rpc);
    expect(all).not.toContain('https://rpc.flashbots.net');
    expect(all).not.toContain('https://ink.api.pocket.network');
  });
});
