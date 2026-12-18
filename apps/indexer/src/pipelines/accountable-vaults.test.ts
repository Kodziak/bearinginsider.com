import { expect, test } from 'bun:test';
import type { AccountableLoan } from '@bearing/core';
import { accountableReadList, accountableTargets, scaleHistory } from './accountable-vaults';

const loan = (o: Partial<AccountableLoan> & { visible?: boolean }) =>
  ({
    id: 1,
    chain_id: 143,
    shares_address: '0xAbC',
    ...o,
  }) as AccountableLoan;

test('targets: API vaults (public and private) with a share contract on a chain we read', () => {
  const t = accountableTargets(
    [
      loan({ id: 1 }),
      loan({ id: 2, chain_id: 56 }),
      loan({ id: 3, shares_address: null }),
      loan({ id: 4, visible: false }),
    ],
    new Set([1, 143]),
  );
  expect(t).toEqual([
    { id: 1, chainId: 143, shares: '0xAbC' as `0x${string}` },
    { id: 4, chainId: 143, shares: '0xAbC' as `0x${string}` },
  ]);
});

test('read list: discovered vaults where the scan reached the head, the API list elsewhere', () => {
  const api = [
    loan({ id: 1, chain_id: 1, shares_address: '0xAAA' }),
    loan({ id: 2, chain_id: 143, shares_address: '0xBBB' }),
  ];
  const discovery = {
    fetchedAt: '2026-12-18T00:00:00Z',
    chains: {
      '1': { scannedTo: 100, head: 100, vaults: { '0xaaa': ['0xf', 10], '0xccc': ['0xf', 20] } },
      '143': { scannedTo: 5, head: 10_000_000, vaults: { '0xddd': ['0xf', 3] } },
    },
  } as never;
  const { targets, lists } = accountableReadList(api, discovery, new Set([1, 143]));
  expect(targets).toEqual([
    { id: 1, chainId: 1, shares: '0xaaa' as `0x${string}` },
    { id: null, chainId: 1, shares: '0xccc' as `0x${string}` },
    { id: 2, chainId: 143, shares: '0xBBB' as `0x${string}` },
  ]);
  expect(lists).toEqual([
    { chainId: 1, source: 'factory-logs', discovered: 2, read: 2 },
    { chainId: 143, source: 'api', discovered: 1, read: 1 },
  ]);
});

test('daily prices are scaled by the asset decimals; zero prices dropped', () => {
  expect(
    scaleHistory(
      [
        { day: '2026-12-01', raw: '1052653' },
        { day: '2026-12-02', raw: '0' },
      ],
      6,
    ),
  ).toEqual([{ day: '2026-12-01', sharePrice: 1.052653 }]);
  expect(scaleHistory(undefined, 6)).toEqual([]);
});
