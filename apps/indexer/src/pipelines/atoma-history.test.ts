import { describe, expect, test } from 'bun:test';
import { blockAtOrBefore } from './atoma-history';

// A chain with irregular block spacing: 4 blocks a second, but a slow stretch in the middle.
const ts = (n: bigint) => (n < 500n ? Number(n) / 4 : 125 + (Number(n) - 500) / 2);
const getBlock = async (n: bigint) => ({ number: n, timestamp: BigInt(Math.floor(ts(n))) });

describe('blockAtOrBefore', () => {
  test('lands within a minute before the target', async () => {
    const target = 400;
    const b = await blockAtOrBefore(getBlock, target, 1_000n, 4);
    expect(Number(b.timestamp)).toBeLessThanOrEqual(target);
    expect(Number(b.timestamp)).toBeGreaterThan(target - 60);
  });
});
