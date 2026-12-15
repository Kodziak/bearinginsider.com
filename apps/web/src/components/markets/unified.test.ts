import { describe, expect, test } from 'bun:test';
import { marketTotals } from './unified';

describe('marketTotals', () => {
  test('sums priced rows, counts unpriced ones apart and orders chains by supply', () => {
    const t = marketTotals([
      { chainId: 1, suppliedUsd: 100, borrowedUsd: 40 },
      { chainId: 57073, suppliedUsd: 500, borrowedUsd: null },
      { chainId: 1, suppliedUsd: null, borrowedUsd: 10 },
      { chainId: 143, suppliedUsd: 50, borrowedUsd: 5 },
    ]);
    expect(t.supplied).toBe(650);
    expect(t.borrowed).toBe(55);
    expect(t.unpricedSupply).toBe(1);
    expect(t.unpricedBorrow).toBe(1);
    expect(t.chainIds).toEqual([57073, 1, 143]);
  });

  test('no rows, no chains', () => {
    expect(marketTotals([]).chainIds).toEqual([]);
  });
});
