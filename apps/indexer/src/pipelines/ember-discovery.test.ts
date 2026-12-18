import { describe, expect, test } from 'bun:test';
import { EMBER_DISCOVERY_CHAINS } from '@bearing/core';
import { EmberDiscoveryPipeline, type DiscoveryPool } from './ember-discovery';

const from = EMBER_DISCOVERY_CHAINS[8453]!.from;
const DEPLOYER = '0xeed5bd26ad1608b13577bdc5d1f6912a5d40a3ac';
const REAL = '0x1111111111111111111111111111111111111111';
const FAKE = '0x2222222222222222222222222222222222222222';
const PROXY = '0x3333333333333333333333333333333333333333';
// The start state of a chain never scanned (EMBER_DISCOVERY_SEED would be used otherwise).
const unscanned = {
  fetchedAt: '2026-12-18T00:00:00.000Z',
  chains: { '8453': { scannedTo: from - 1, head: from, vaults: {}, rejected: {} } },
};
const silent = { info() {}, warn() {}, error() {}, debug() {}, child: () => silent };

const created = (emitter: string, vault: string, hash: string) => ({
  address: emitter,
  blockNumber: BigInt(from + 5),
  transactionHash: hash,
  args: { vault, name: 'Vault', symbol: 'V', collateralToken: '0xC0' },
});

describe('EmberDiscoveryPipeline', () => {
  test('keeps a vault an Ember account created and drops anyone else emitting the topic', async () => {
    const client = {
      getBlockNumber: async () => BigInt(from + 50),
      getLogs: async () => [
        created(REAL, REAL, '0xa'),
        // A contract that names another address as the vault.
        created(FAKE, REAL, '0xb'),
        // A contract that names itself, sent by an unknown account, with its own implementation.
        created(PROXY, PROXY, '0xc'),
      ],
      getTransaction: async ({ hash }: { hash: string }) => ({
        from: hash === '0xa' ? DEPLOYER : '0x9999999999999999999999999999999999999999',
      }),
      getStorageAt: async () => `0x${'0'.repeat(24)}${'ab'.repeat(20)}`,
    };
    const pool: DiscoveryPool = {
      chainId: 8453,
      call: (async (_kind: string, fn: (c: unknown, e: { url: string }) => unknown) =>
        fn(client, { url: 'test' })) as unknown as DiscoveryPool['call'],
    };
    const p = new EmberDiscoveryPipeline(
      { db: undefined as never, logger: silent as never },
      new Map([[8453, pool]]),
      { gapMs: 0 },
    );
    const out = (await p.collect(unscanned)).chains['8453']!;
    // 20 blocks short of the head.
    expect(out.scannedTo).toBe(from + 30);
    expect(Object.keys(out.vaults)).toEqual([REAL]);
    expect(out.vaults[REAL]).toEqual([from + 5, DEPLOYER, '0xc0', 'V', 'Vault']);
    expect(out.rejected).toEqual({
      [FAKE]: 'emitter is not the vault it names',
      [PROXY]: 'not deployed by an Ember account and not an EmberVault implementation',
    });
  });

  test('a failed first scan stores no state for the chain', async () => {
    const pool: DiscoveryPool = {
      chainId: 8453,
      call: (async () => {
        throw new Error('down');
      }) as unknown as DiscoveryPool['call'],
    };
    const p = new EmberDiscoveryPipeline(
      { db: undefined as never, logger: silent as never },
      new Map([[8453, pool]]),
      { gapMs: 0 },
    );
    const out = await p.collect(unscanned);
    expect(out.chains['8453']).toBeUndefined();
    expect(out.fetchedAt).toBe('2026-12-18T00:00:00.000Z');
  });
});
