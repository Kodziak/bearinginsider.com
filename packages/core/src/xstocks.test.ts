import { describe, expect, test } from 'bun:test';
import fixture from './xstocks.fixture.json';
import {
  trimXstockAction,
  trimXstockAsset,
  xstockOutside,
  xstocksActionsPageSchema,
  xstocksAssetsPageSchema,
  xstocksPorPageSchema,
  xstocksWalletsSchema,
} from './xstocks';

describe('xstocks API schemas (fixtures captured 2026-12-08)', () => {
  test('assets page parses and trims to one EVM address', () => {
    const page = xstocksAssetsPageSchema.parse(fixture.assets);
    expect(page.nodes.length).toBe(3);
    for (const node of page.nodes) {
      const a = trimXstockAsset(node);
      expect(a.evm.length).toBe(1);
      expect(a.evm[0]!.address).toBe(a.evm[0]!.address.toLowerCase());
      expect(a.evm[0]!.networks).toContain('Ethereum');
      expect(Object.keys(a.other)).toContain('Solana');
      expect(a.evm[0]!.networks).not.toContain('Solana');
    }
  });

  test('proof of reserves, wallets and actions parse', () => {
    expect(xstocksPorPageSchema.parse(fixture.por).nodes.length).toBe(3);
    expect(xstocksWalletsSchema.parse(fixture.wallets).nodes.length).toBeGreaterThan(0);
    const actions = xstocksActionsPageSchema.parse(fixture.actions).nodes.map(trimXstockAction);
    expect(actions.length).toBe(3);
    expect(typeof actions[0]!.createdAt).toBe('string');
  });

  test('outside never goes below zero', () => {
    expect(xstockOutside([45_000, 41_468.66])).toBeCloseTo(3_531.34, 2);
    expect(xstockOutside([10, 12])).toBe(0);
  });
});
