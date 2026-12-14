import { describe, expect, test } from 'bun:test';
import {
  EIP1822_PROXIABLE_SLOT,
  EIP1967_ADMIN_SLOT,
  EIP1967_BEACON_SLOT,
  EIP1967_IMPLEMENTATION_SLOT,
  REQUEST_SELECTORS,
} from '@bearing/core';
import { keccak256, stringToHex, toFunctionSelector } from 'viem';
import type { Logger } from '../logger';
import type { RpcPool } from '../rpc/pool';
import { MORPHO_BLUE, buildTargets } from './contract-facts';

const minusOne = (h: string) => `0x${(BigInt(h) - 1n).toString(16).padStart(64, '0')}`;

describe('contract-facts constants', () => {
  test('EIP-1967 slots are keccak256(label) - 1', () => {
    expect(EIP1967_IMPLEMENTATION_SLOT).toBe(
      minusOne(keccak256(stringToHex('eip1967.proxy.implementation'))),
    );
    expect(EIP1967_ADMIN_SLOT).toBe(minusOne(keccak256(stringToHex('eip1967.proxy.admin'))));
    expect(EIP1967_BEACON_SLOT).toBe(minusOne(keccak256(stringToHex('eip1967.proxy.beacon'))));
  });
  test('EIP-1822 slot is keccak256("PROXIABLE")', () => {
    expect(EIP1822_PROXIABLE_SLOT).toBe(keccak256(stringToHex('PROXIABLE')));
  });
  test('ERC-7540 request selectors', () => {
    expect(toFunctionSelector('requestDeposit(uint256,address,address)')).toBe(
      REQUEST_SELECTORS.requestDeposit,
    );
    expect(toFunctionSelector('requestRedeem(uint256,address,address)')).toBe(
      REQUEST_SELECTORS.requestRedeem,
    );
  });
  test('Morpho Blue is known on every chain we index', () => {
    expect(
      Object.keys(MORPHO_BLUE)
        .map(Number)
        .toSorted((a, b) => a - b),
    ).toEqual([1, 143, 42161]);
  });
});

describe('buildTargets', () => {
  const pools = new Map([[1, {} as RpcPool]]);
  const logger = {} as Logger;
  test('registry feeds are feed targets, other roles contracts; limits cap per role', () => {
    const t = buildTargets({
      pools,
      logger,
      vaults: null,
      markets: null,
      limits: { chains: [1], registryPerRole: 1 },
    });
    expect(t.feeds.size).toBe(1);
    expect(
      [...t.contracts.values()].some((c) => c.role === 'midas.token' && c.kind === 'token'),
    ).toBe(true);
    expect([...t.contracts.values()].every((c) => c.chainId === 1)).toBe(true);
  });
  test('chains without a pool are skipped', () => {
    const t = buildTargets({ pools: new Map(), logger, vaults: null, markets: null });
    expect(t.contracts.size + t.feeds.size).toBe(0);
  });
});
