import { expect, test } from 'bun:test';
import type { AccountableLoan } from '@bearing/core';
import { accountableTargets, scaleHistory } from './accountable-vaults';

const loan = (o: Partial<AccountableLoan> & { visible?: boolean }) =>
  ({
    id: 1,
    chain_id: 143,
    shares_address: '0xAbC',
    ...o,
  }) as AccountableLoan;

test('targets: listed vaults with a share contract on a chain we read', () => {
  const t = accountableTargets(
    [
      loan({ id: 1 }),
      loan({ id: 2, chain_id: 56 }),
      loan({ id: 3, shares_address: null }),
      loan({ id: 4, visible: false }),
    ],
    new Set([1, 143]),
  );
  expect(t).toEqual([{ id: 1, chainId: 143, shares: '0xAbC' as `0x${string}` }]);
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
