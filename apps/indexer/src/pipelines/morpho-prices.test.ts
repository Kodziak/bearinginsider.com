import { expect, test } from 'bun:test';
import type { MorphoVault } from '@bearing/core';
import { repriceAssets } from './morpho-vaults-onchain';
import { resolveUpshiftAssets } from './vault-tvl-history';

const vault = (asset: string, priceUsd: number | null, totalAssets = 100) =>
  ({
    chainId: 1,
    address: `0xv${asset}`,
    asset: { address: asset, symbol: asset, decimals: 6, priceUsd },
    totalAssets,
    tvlUsd: priceUsd === null ? null : totalAssets * priceUsd,
  }) as unknown as MorphoVault;

test('repriceAssets takes newer fallback prices and dates the row by the oldest price in use', () => {
  const prices = new Map([
    ['1:0xusdc', { price: 0.999, at: '2026-12-15T12:00:00.000Z', source: 'CoinGecko USDC/USD' }],
  ]);
  const base = '2026-12-04T22:42:43.642Z';
  const r = repriceAssets(
    [vault('0xUSDC', 1), vault('0xwars', 0.0007), vault('0xnone', null)],
    prices,
    base,
  );
  expect(r.vaults[0]!.asset.priceUsd).toBe(0.999);
  expect(r.vaults[0]!.asset.priceAt).toBe('2026-12-15T12:00:00.000Z');
  expect(r.vaults[0]!.tvlUsd).toBeCloseTo(99.9);
  expect(r.vaults[1]!.asset.priceSource).toBeUndefined();
  expect(r.priceAsOf).toBe(base);
  // Every priced asset refreshed: the row is as fresh as its oldest refreshed price.
  const only = repriceAssets([vault('0xUSDC', 1), vault('0xnone', null)], prices, base);
  expect(only.priceAsOf).toBe('2026-12-15T12:00:00.000Z');
});

test('resolveUpshiftAssets keeps only vaults that answer asset() and totalAssets()', async () => {
  let n = 0;
  const call = (async (fn: (c: unknown) => Promise<unknown>) =>
    fn({
      multicall: async () =>
        n++ === 0
          ? [
              { status: 'success', result: '0xAAA' },
              { status: 'success', result: 5n },
              { status: 'success', result: '0xAAA' },
              { status: 'failure', error: new Error('no totalAssets') },
            ]
          : [{ status: 'success', result: 6 }],
    })) as never;
  const got = new Map<string, unknown>();
  await resolveUpshiftAssets(call, ['0x1', '0x2'], (v, r) => got.set(v, r));
  expect(got.get('0x1')).toEqual({ asset: '0xaaa', decimals: 6 });
  expect(got.get('0x2')).toHaveProperty('failedAt');
});
