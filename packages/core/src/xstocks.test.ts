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

  test('wrapped xStock addresses are kept per EVM address, lower-cased, Tron ones left out', () => {
    const node = xstocksAssetsPageSchema.parse(fixture.assets).nodes[0]!;
    const evm = node.deployments.find((d) => d.chainId);
    const withWrappers = {
      ...node,
      deployments: node.deployments.map((d) =>
        d === evm
          ? { ...d, wrapperAddressV2: '0xFC7E2c3A94e77F4C97Aa73eB7DdB4A2EA52076B6' }
          : d.chainId
            ? d
            : { ...d, wrapperAddressV2: 'TGtSh4SKcFgDMFy9UPnvS3My9zzSw5NDMv' },
      ),
    };
    const a = trimXstockAsset(withWrappers);
    expect(a.evm[0]!.wrappers).toContain('0xfc7e2c3a94e77f4c97aa73eb7ddb4a2ea52076b6');
    for (const w of a.evm[0]!.wrappers ?? []) expect(w).toMatch(/^0x[0-9a-f]{40}$/);
  });

  test('outside never goes below zero', () => {
    expect(xstockOutside([45_000, 41_468.66])).toBeCloseTo(3_531.34, 2);
    expect(xstockOutside([10, 12])).toBe(0);
  });
});
