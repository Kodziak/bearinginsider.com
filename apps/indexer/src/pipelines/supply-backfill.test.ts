import { describe, expect, test } from 'bun:test';
import { blockAtOrBefore, pastDays } from './supply-backfill';

describe('past days', () => {
  test('yesterday back, newest first, today excluded', () => {
    const days = pastDays(Date.parse('2026-12-09T10:00:00Z'), 3);
    expect(days).toEqual(['2026-12-08', '2026-12-07', '2026-12-06']);
  });
});

describe('block search', () => {
  // A chain from block 0 at t=1000 with uneven block times: 2 s, then 12 s from block 50_000.
  const tsOf = (n: number) => (n < 50_000 ? 1_000 + n * 2 : 1_000 + 100_000 + (n - 50_000) * 12);
  const HEAD = 400_000;
  let calls = 0;
  const getBlock = async (n: bigint | 'latest') => {
    calls++;
    const num = n === 'latest' ? HEAD : Number(n);
    return { number: BigInt(num), timestamp: BigInt(tsOf(num)) };
  };

  test('finds the last block at or before the time', async () => {
    for (const ts of [1_001, 50_000, 100_999, 101_000, 101_005, 3_000_000]) {
      calls = 0;
      const b = (await blockAtOrBefore(getBlock, BigInt(ts)))!;
      expect(Number(b.timestamp)).toBeLessThanOrEqual(ts);
      if (Number(b.number) < HEAD) expect(tsOf(Number(b.number) + 1)).toBeGreaterThan(ts);
      expect(calls).toBeLessThan(80);
    }
  });

  test('the head when the time is after it; null before the first block', async () => {
    expect(Number((await blockAtOrBefore(getBlock, 10n ** 12n))!.number)).toBe(HEAD);
    expect(await blockAtOrBefore(getBlock, 999n)).toBeNull();
  });
});
