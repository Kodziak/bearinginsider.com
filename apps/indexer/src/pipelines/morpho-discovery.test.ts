import { describe, expect, test } from 'bun:test';
import type { Log } from 'viem';
import { MORPHO_CONTRACTS } from '@bearing/core';
import { logger } from '../logger';
import type { RpcPool } from '../rpc/pool';
import { MorphoDiscoveryPipeline, foldLogs, scanStart } from './morpho-discovery';
import { curatorOf } from './morpho-vaults-onchain';

const empty = { scannedTo: 0, head: 0, markets: {}, vaults: {} };
const log = (eventName: string, args: Record<string, unknown>, address = '0xF', block = 7n) =>
  ({ eventName, args, address, blockNumber: block }) as unknown as Log;

describe('foldLogs', () => {
  test('markets and vaults, lowercased, with their block', () => {
    const out = foldLogs(empty, [
      log('CreateMarket', {
        id: '0xABC',
        marketParams: {
          loanToken: '0xA0',
          collateralToken: '0xB0',
          oracle: '0xC0',
          irm: '0xD0',
          lltv: 860000000000000000n,
        },
      }),
      log('CreateMetaMorpho', { metaMorpho: '0xV1', asset: '0xA0' }, '0xFAC1', 8n),
      log('CreateVaultV2', { newVaultV2: '0xV2', asset: '0xA0' }, '0xFAC2', 9n),
    ]);
    expect(out.markets).toEqual({
      '0xabc': ['0xa0', '0xb0', '0xc0', '0xd0', '860000000000000000', 7],
    });
    expect(out.vaults).toEqual({
      '0xv1': ['v1', '0xfac1', '0xa0', 8],
      '0xv2': ['v2', '0xfac2', '0xa0', 9],
    });
    expect(empty.markets).toEqual({});
  });
});

describe('curatorOf', () => {
  test('a registry address names the curator; the owner stands in when curator() is zero', () => {
    const steak = curatorOf(1, {
      curatorAddress: '0x0000000000000000000000000000000000000000',
      owner: '0x827e86072b06674a077f592a531dce4590adecdb',
    });
    expect(steak.known).toBe(true);
    expect(steak.curator.name).toBe('Steakhouse Financial');
    expect(steak.address).toBe('0x827e86072b06674a077f592a531dce4590adecdb');
  });
  test('an unknown address is shown as the address', () => {
    const c = curatorOf(1, {
      curatorAddress: '0x1111111111111111111111111111111111111111',
      owner: null,
    });
    expect(c).toEqual({
      curator: {
        id: '0x1111111111111111111111111111111111111111',
        name: '0x1111111111111111111111111111111111111111',
        imageUrl: null,
      },
      address: '0x1111111111111111111111111111111111111111',
      known: false,
    });
  });
});

describe('seeded scan', () => {
  const market = ['0xa0', '0xb0', '0xc0', '0xd0', '860000000000000000', 99_000_000] as [
    string,
    string,
    string,
    string,
    string,
    number,
  ];
  const seed = {
    scannedTo: 100_000_000,
    head: 100_000_000,
    markets: { '0xm': market },
    vaults: {},
  };

  test('a seeded chain continues after the seed, not from the deploy block', async () => {
    const asked: bigint[] = [];
    const client = {
      getBlockNumber: async () => 100_010_000n,
      getLogs: async (a: { fromBlock: bigint }) => {
        asked.push(a.fromBlock);
        return [];
      },
    };
    const pool = {
      chainId: 143,
      call: async (_role: string, fn: (c: unknown, e: { url: string }) => unknown) =>
        fn(client, { url: 'https://rpc2.monad.xyz' }),
    } as unknown as RpcPool;
    const p = new MorphoDiscoveryPipeline(
      { db: undefined as never, logger },
      new Map([[143, pool]]),
      { 143: seed },
    );
    const out = await p.collect(null);
    expect(asked[0]).toBe(100_000_001n);
    expect(asked.every((b) => b > 100_000_000n)).toBe(true);
    expect(out.chains['143']!.scannedTo).toBe(100_010_000);
    expect(out.chains['143']!.markets).toEqual({ '0xm': market });
  });

  test('a stored row behind the seed (written before it shipped) gives way to it', () => {
    const early = {
      scannedTo: MORPHO_CONTRACTS[143]!.from + 50_000,
      head: 0,
      markets: {},
      vaults: {},
    };
    expect(scanStart(early, seed, MORPHO_CONTRACTS[143]!.from).scannedTo).toBe(100_000_000);
    const ahead = { ...seed, scannedTo: 100_500_000 };
    expect(scanStart(ahead, seed, MORPHO_CONTRACTS[143]!.from)).toBe(ahead);
    expect(scanStart(undefined, undefined, 31_907_457).scannedTo).toBe(31_907_456);
  });
});
