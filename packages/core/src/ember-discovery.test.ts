import { describe, expect, test } from 'bun:test';
import type { EmberVault } from './ember';
import {
  emberCatalogue,
  emberDiscoveryComplete,
  emberVaultCheck,
  type EmberDiscoverySnapshot,
} from './ember-discovery';

const DEPLOYER = '0xeed5bd26ad1608b13577bdc5d1f6912a5d40a3ac';
const IMPL_ETH = '0xd0ac2cd802604702df874bc45aee88e8884b896d';
const V = '0x1111111111111111111111111111111111111111';
const STRANGER = '0x9999999999999999999999999999999999999999';

describe('emberVaultCheck', () => {
  test('a vault an Ember account created is kept', () => {
    expect(emberVaultCheck(1, { emitter: V, vault: V.toUpperCase(), txFrom: DEPLOYER })).toBeNull();
  });
  test('a proxy of the EmberVault implementation is kept whoever sent it', () => {
    expect(
      emberVaultCheck(1, { emitter: V, vault: V, txFrom: STRANGER, implementation: IMPL_ETH }),
    ).toBeNull();
  });
  test('a fake emitter is dropped', () => {
    // Names another contract as the vault, even from Ember's deployer.
    expect(emberVaultCheck(1, { emitter: STRANGER, vault: V, txFrom: DEPLOYER })).toBe(
      'emitter is not the vault it names',
    );
    // Names itself, but neither the sender nor the code is Ember's.
    expect(
      emberVaultCheck(1, { emitter: V, vault: V, txFrom: STRANGER, implementation: STRANGER }),
    ).toBe('not deployed by an Ember account and not an EmberVault implementation');
    expect(
      emberVaultCheck(1, { emitter: V, vault: V, txFrom: STRANGER, implementation: null }),
    ).toBe('not deployed by an Ember account and not an EmberVault implementation');
    // Monad's deployer list does not include the second account.
    expect(
      emberVaultCheck(143, {
        emitter: V,
        vault: V,
        txFrom: '0x116046991e3f0b0967723073a87820ef5edb29f2',
        implementation: null,
      }),
    ).not.toBeNull();
  });
});

const chain = (chainId: number, address: string, status = 'active') => ({
  chainId,
  address,
  token: address,
  status,
  tvlUsd: 1,
  depositAddress: null,
  totalAssets: null,
  cap: null,
});
const vault = (symbol: string, chains: EmberVault['chains'], createdAt = '2026-01-01T00:00:00Z') =>
  ({ symbol, name: `${symbol} (API)`, managers: ['API manager'], createdAt, chains }) as EmberVault;

describe('emberCatalogue', () => {
  const discovery: EmberDiscoverySnapshot = {
    fetchedAt: '2026-12-18T12:00:00Z',
    chains: {
      '1': {
        scannedTo: 100,
        head: 100,
        vaults: {
          '0xaa': [10, DEPLOYER, '0xc', 'eA', 'Ember A'],
          '0xbb': [11, DEPLOYER, '0xc', 'eB', 'Ember B'],
          '0xee': [12, DEPLOYER, '0xc', 'eNEW', 'Ember New'],
          '0xff': [13, DEPLOYER, '0xc', 'eATOM', 'Ember Atomic pool'],
        },
        rejected: {},
      },
      // Behind its head: its API rows stay.
      '8453': { scannedTo: 50, head: 90, vaults: {}, rejected: {} },
    },
  };
  const out = emberCatalogue({
    vaults: [
      vault('eA', [chain(1, '0xaa'), chain(101, 'sui::a')]),
      vault('eB', [chain(1, '0xbb'), chain(8453, '0xb2')]),
      // On a scanned chain and not found: left out.
      vault('eGONE', [chain(1, '0xdd')]),
      // Created after the scan: kept until the next scan can see it.
      vault('eLATE', [chain(1, '0xcc')], '2026-12-18T13:00:00Z'),
    ],
    apiAddresses: new Set(['1:0xaa', '1:0xbb', '1:0xdd', '1:0xcc', '8453:0xb2', '1:0xff']),
    discovery,
    listings: { '1:0xaa': { symbol: 'eA', name: 'A', managers: ['Registry manager'] } },
  });

  test('EVM deployments come from the chain, the others from the API', () => {
    expect(out.vaults.map((v) => [v.symbol, v.chains.map((c) => c.address)])).toEqual([
      ['eA', ['0xaa', 'sui::a']],
      ['eB', ['0xbb', '0xb2']],
      ['eLATE', ['0xcc']],
    ]);
    expect(out.notOnChain).toEqual([{ chainId: 1, address: '0xdd', symbol: 'eGONE' }]);
  });
  test('names: the registry, else the contract name(), else the API', () => {
    expect(out.vaults.map((v) => [v.name, v.managers[0]])).toEqual([
      ['A', 'Registry manager'],
      ['Ember B', 'API manager'],
      ['eLATE (API)', 'API manager'],
    ]);
  });
  test('a vault found on chain that no API row has is reported, not listed', () => {
    expect(out.notInApi).toEqual([
      { chainId: 1, address: '0xee', symbol: 'eNEW', name: 'Ember New' },
    ]);
  });
});

describe('emberDiscoveryComplete', () => {
  test('done only when the scan reached its head, never for a start placeholder', () => {
    const state = (scannedTo: number, head: number) => ({
      scannedTo,
      head,
      vaults: {},
      rejected: {},
    });
    expect(emberDiscoveryComplete(state(100, 100))).toBe(true);
    expect(emberDiscoveryComplete(state(99, 100))).toBe(false);
    expect(emberDiscoveryComplete(state(9, 10))).toBe(false);
    expect(emberDiscoveryComplete(undefined)).toBe(false);
  });
});
