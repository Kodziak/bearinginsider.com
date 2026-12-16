import { describe, expect, test } from 'bun:test';
import { wildcatSnapshotSchema, wildcatSlug } from '@bearing/core';
import type { PublicClient } from 'viem';
import type { Logger } from '../logger';
import type { RpcPool } from '../rpc/pool';
import { buildTargets } from './contract-facts';
import { lostMarkets, multicallStrict, readGroups } from './wildcat-markets';

const fake = (results: unknown[]) =>
  ({ multicall: async () => results }) as unknown as PublicClient;

describe('multicallStrict', () => {
  test('per-call failures stay per call', async () => {
    const res = await multicallStrict(
      fake([
        { status: 'success', result: 1n },
        { status: 'failure', error: new Error('execution reverted') },
      ]),
      { contracts: [] },
    );
    expect(res.map((r) => r.status)).toEqual(['success', 'failure']);
  });
  test('a rate limited batch throws, and the message does not read as a log range error', async () => {
    const err = new Error('HTTP request failed. Status: 429 Request exceeds defined limit');
    let thrown: Error | null = null;
    await multicallStrict(fake([{ status: 'failure', error: err }]), { contracts: [] }).catch(
      (e) => (thrown = e),
    );
    expect(String(thrown)).toContain('http 429');
    expect(String(thrown)).not.toMatch(/limit/i);
  });
});

describe('contract checks for Wildcat markets', () => {
  test('Ethereum markets are targets, Plasma ones are not', () => {
    const snap = wildcatSnapshotSchema.parse({
      fetchedAt: '2026-12-16T00:00:00.000Z',
      floorUsd: 100_000,
      chains: [],
      prices: [],
      markets: [],
    });
    const mk = (chainId: number, address: string) =>
      ({ chainId, address }) as unknown as (typeof snap.markets)[number];
    const a = '0xc9499006a149c553d18171747ed19aa7c6dd19e2';
    const t = buildTargets({
      pools: new Map([[1, {} as RpcPool]]),
      logger: {} as Logger,
      vaults: null,
      markets: null,
      wildcat: { ...snap, markets: [mk(1, a), mk(9745, '0x' + '1'.repeat(40))] },
    });
    const w = [...t.contracts.values()].filter((c) => c.role === 'wildcat.market');
    expect(w.map((c) => c.productSlug)).toEqual([wildcatSlug(1, a)]);
  });
});

describe('markets whose read fails', () => {
  const call = (address: string) => ({ address, abi: [], functionName: 'name' }) as never;
  const poolOf = (answer: (address: string, size: number) => boolean) => {
    const sizes: number[] = [];
    const client = {
      multicall: async ({ contracts }: { contracts: { address: string }[] }) => {
        sizes.push(contracts.length);
        return contracts.map((c) =>
          answer(c.address, contracts.length)
            ? { status: 'success', result: c.address }
            : { status: 'failure', error: new Error('returned no data') },
        );
      },
    };
    const pool = { call: async (_: unknown, fn: (c: unknown) => unknown) => fn(client) } as never;
    return { pool, sizes };
  };

  test('are asked again on their own', async () => {
    const { pool, sizes } = poolOf((a, size) => a !== '0xb' || size === 1);
    const res = await readGroups(pool, [[call('0xa')], [call('0xb')], [call('0xc')]], 1n, 3);
    expect(res.map(([r]) => r!.status)).toEqual(['success', 'success', 'success']);
    expect(sizes).toEqual([3, 1]);
  });

  test('stay failed after the retries, in their own place', async () => {
    const { pool, sizes } = poolOf((a) => a !== '0xb');
    const res = await readGroups(
      pool,
      [[call('0xa'), call('0xa')], [call('0xb')], [call('0xc')]],
      1n,
      2,
    );
    expect(res.map((g) => g.map((r) => r.status))).toEqual([
      ['success', 'success'],
      ['failure'],
      ['success'],
    ]);
    expect(sizes).toEqual([3, 1, 1, 1, 1]);
  });

  test('count as lost only when the last snapshot lists them', () => {
    const previous = { markets: [{ chainId: 1, address: '0xab' }] } as never;
    expect(lostMarkets(previous, [{ chainId: 1, addresses: ['0xAB', '0xcd'] }])).toEqual([
      '1:0xab',
    ]);
    expect(lostMarkets(previous, [{ chainId: 9745, addresses: ['0xAB'] }])).toEqual([]);
    expect(lostMarkets(null, [{ chainId: 1, addresses: ['0xab'] }])).toEqual([]);
  });
});
