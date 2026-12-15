import { describe, expect, test } from 'bun:test';
import { onchainProduct } from '@bearing/core';
import type { RpcPool } from '../rpc/pool';
import { historyDays, missingFor, multicallAt, priceFrom } from './onchain-vaults';

const DAY = 86_400_000;
const ok = (result: unknown) => ({ status: 'success' as const, result });
const fail = { status: 'failure' as const, error: new Error('reverted') };

describe('priceFrom', () => {
  test('ERC-4626: assets per share at the block time', () => {
    const p = onchainProduct('spark-spusdc')!;
    expect(priceFrom(p, { price: ok(1_044_363_981_242n) }, 5000)).toEqual({
      price: 1.044363981242,
      t: 5000,
    });
    expect(priceFrom(p, { price: fail }, 5000).price).toBeNull();
  });

  test('oracle: dated by its own update time; a wrong description is refused', () => {
    const p = onchainProduct('circle-usyc')!;
    const round = ok([574n, 1147077968662457853n, 0n, 1797341963n, 574n]);
    const r = priceFrom(
      p,
      { round, oracleDecimals: ok(18), oracleDescription: ok('USYC / USD') },
      9e12,
    );
    expect(r.price).toBeCloseTo(1.147077968662458, 12);
    expect(r.price !== null && r.t).toBe(1797341963000);
    expect(
      priceFrom(p, { round, oracleDecimals: ok(18), oracleDescription: ok('ETH / USD') }, 0).price,
    ).toBeNull();
  });

  test('Centrifuge: hub computedAt dates the price when read, else the block', () => {
    const p = onchainProduct('centrifuge-jtrsy')!;
    const price = ok(1_125_133_062_711n);
    const withHub = priceFrom(p, { price, hubPrice: ok([1n, 1796990400n]) }, 1797345623000);
    expect(withHub.price !== null && withHub.t).toBe(1796990400000);
    const noHub = priceFrom(p, { price }, 1797345623000);
    expect(noHub.price !== null && noHub.t).toBe(1797345623000);
    expect(noHub.error).toMatch(/dated by block/);
  });
});

describe('backfill days', () => {
  test('window is today back HISTORY_DAYS, newest first', () => {
    const d = historyDays(10 * DAY + 5, 3);
    expect(d).toEqual([10 * DAY, 9 * DAY, 8 * DAY, 7 * DAY]);
  });

  test('a day with a point or a recorded gap is not read again', () => {
    const window = [3 * DAY, 2 * DAY, DAY];
    expect(missingFor({ days: new Set([2 * DAY]), gaps: new Set([DAY]) }, window)).toEqual([
      3 * DAY,
    ]);
  });
});

describe('multicallAt', () => {
  const call = {
    address: '0x0000000000000000000000000000000000000001',
    abi: [],
    functionName: 'x',
  } as const;
  const poolWith = (results: unknown[]) =>
    ({
      call: (_role: string, fn: (c: unknown) => Promise<unknown>) =>
        fn({ multicall: async () => results }),
    }) as unknown as RpcPool;

  test('a failed sentinel is an endpoint failure: it throws instead of returning reverts', async () => {
    await expect(
      multicallAt(poolWith([fail, fail]), 1n, new Map([['a', { price: call }]])),
    ).rejects.toThrow(/multicall failed/);
  });

  test('results map back by product and field, sentinel dropped', async () => {
    const out = await multicallAt(
      poolWith([ok(1n), ok(5n), fail]),
      1n,
      new Map([['a', { price: call, supply: call }]]),
    );
    expect(out.get('a')).toEqual({ price: ok(5n), supply: fail });
  });
});
