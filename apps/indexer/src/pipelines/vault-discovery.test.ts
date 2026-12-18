import { expect, test } from 'bun:test';
import {
  DISCOVERY_SLACK_BLOCKS,
  LAGOON_DISCOVERY,
  discoveredVaults,
  discoveryDone,
  planRange,
} from '@bearing/core';
import type { Log } from 'viem';
import { foldDiscoveryLogs } from './vault-discovery';

test('a range whose factories created nothing is skipped; others split until they fit a window', () => {
  expect(planRange([1, 1_000_000], 0, 5_000)).toEqual({ kind: 'skip' });
  expect(planRange([1, 5_000], 2, 5_000)).toEqual({ kind: 'logs' });
  expect(planRange([1, 10_001], 1, 5_000)).toEqual({
    kind: 'split',
    parts: [
      [1, 5_001],
      [5_002, 10_001],
    ],
  });
});

test('logs fold into the chain state by vault, first sighting kept', () => {
  const log = (proxy: string, block: number) =>
    ({
      eventName: 'ProxyDeployed',
      args: { proxy, deployer: '0x1' },
      address: '0x8D6F5479B14348186FAE9BC7E636E947C260F9B1',
      blockNumber: BigInt(block),
    }) as unknown as Log;
  const s = foldDiscoveryLogs(
    { scannedTo: 0, head: 0, vaults: {} },
    [log('0xAbC', 10), log('0xabc', 12), log('0xDef', 11)],
    LAGOON_DISCOVERY,
  );
  expect(s.vaults).toEqual({
    '0xabc': ['0x8d6f5479b14348186fae9bc7e636e947c260f9b1', 10],
    '0xdef': ['0x8d6f5479b14348186fae9bc7e636e947c260f9b1', 11],
  });
});

test('seeds join the discovered vaults', () => {
  const m = discoveredVaults(LAGOON_DISCOVERY, 1, {
    scannedTo: 1,
    head: 1,
    vaults: { '0xabc': ['0xf', 5] },
  });
  expect(m.get('0xabc')).toBe(5);
  expect(m.get('0xb09f761cb13baca8ec087ac476647361b6314f98')).toBe(21_867_552);
  expect(m.size).toBe(7);
});

test('a start placeholder from a failed first run is not a finished scan', () => {
  // What a failed first run stored on Ethereum on 2026-12-18: cursor at the factory's first block.
  const placeholder = { scannedTo: 24_419_742, head: 24_419_743, vaults: {} };
  expect(discoveryDone(placeholder, DISCOVERY_SLACK_BLOCKS)).toBe(false);
  expect(discoveryDone({ scannedTo: 26_659_355, head: 26_659_355, vaults: {} }, 5_000)).toBe(true);
  expect(discoveryDone({ scannedTo: 26_655_000, head: 26_659_355, vaults: {} }, 5_000)).toBe(true);
  expect(discoveryDone({ scannedTo: 22_999_080, head: 26_659_355, vaults: {} }, 5_000)).toBe(false);
  expect(discoveryDone(undefined)).toBe(false);
});
