import { describe, expect, test } from 'bun:test';
import { countStocksWithSupply, type EquityRow } from './equities-list';

const row = (slug: string, circulating: number | null, maxChainSupply?: number): EquityRow =>
  ({ slug, circulating, ...(maxChainSupply === undefined ? {} : { maxChainSupply }) }) as EquityRow;

describe('countStocksWithSupply', () => {
  test('counts a stock once when any of its tokens has supply', () => {
    const groups = [
      { tokens: ['tslax', 'tsla-robinhood'] },
      { tokens: ['nflxx', 'nflxc'] },
      { tokens: ['spyon'] },
    ];
    const rows = [
      row('tslax', 0),
      row('tsla-robinhood', 12),
      row('nflxx', null),
      row('nflxc', 0),
      row('spyon', null, 5),
    ];
    // TSLA has one token with supply, NFLX none, SPY on-chain supply only.
    expect(countStocksWithSupply(groups, rows)).toBe(2);
  });

  test('a token missing from the rows counts as no supply', () => {
    expect(countStocksWithSupply([{ tokens: ['gone'] }], [])).toBe(0);
  });
});
