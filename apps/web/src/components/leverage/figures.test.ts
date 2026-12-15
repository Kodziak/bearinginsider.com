import { describe, expect, test } from 'bun:test';
import type { LeverageRow } from '@/lib/leverage';
import { figures, groupOf, parseAmount, sizeFit, unusableReason } from './figures';

const row = (over: Partial<LeverageRow> = {}): LeverageRow =>
  ({
    id: 'r',
    protocol: 'morpho',
    collateral: { productName: 'Nest Opal' },
    collateralApy: { headline: 0.1, d7: 0.11, d30: null },
    collateralApyMissing: null,
    borrowApy: 0.07,
    borrowAvg: null,
    maxLtv: 0.86,
    liquidationLtv: 0.86,
    availableUsd: 641_687,
    ...over,
  }) as unknown as LeverageRow;

describe('groups', () => {
  test('a market with $1 to borrow leaves the ranking whatever its APY', () => {
    const r = row({ availableUsd: 1, collateralApy: { headline: 0.4, d7: null, d30: null } });
    const f = figures(r, 2, 'headline', 'worst');
    expect(groupOf(r, f)).toBe('no-liquidity');
    expect(unusableReason(r, f)).toBe('Under $1,000 available to borrow now');
  });

  test('no collateral APY is its own group, with the product reason', () => {
    const r = row({
      collateralApy: { headline: null, d7: null, d30: null },
      collateralApyMissing: 'No NAV update near 30 days back',
    });
    const f = figures(r, 2, 'headline', 'worst');
    expect(f.net).toBeNull();
    expect(groupOf(r, f)).toBe('no-apy');
    expect(unusableReason(r, f)).toBe('No collateral APY: no NAV update near 30 days back');
    // Another basis says which window is missing.
    const g = figures(r, 2, '30d', 'worst');
    expect(unusableReason(r, g)).toBe(
      'No collateral APY: no 30-day price change stored for Nest Opal',
    );
  });

  test('thin and usable', () => {
    const thin = row({ availableUsd: 20_000 });
    expect(groupOf(thin, figures(thin, 2, 'headline', 'worst'))).toBe('thin');
    const ok = row();
    expect(groupOf(ok, figures(ok, 2, 'headline', 'worst'))).toBe('usable');
    const losing = row({ borrowApy: 0.3 });
    expect(groupOf(losing, figures(losing, 3, 'headline', 'worst'))).toBe('thin');
  });
});

describe('size', () => {
  test('borrow needed is amount × (L − 1) against what is available', () => {
    const r = row({ availableUsd: 166_199 });
    const f = figures(r, 3, 'headline', 'worst');
    expect(sizeFit(50_000, f, r.availableUsd)).toEqual({
      amount: 50_000,
      borrow: 100_000,
      position: 150_000,
      fits: true,
    });
    expect(sizeFit(100_000, f, r.availableUsd)?.fits).toBe(false);
    expect(sizeFit(null, f, r.availableUsd)).toBeNull();
  });

  test('parseAmount reads dollars with separators and suffixes', () => {
    expect(parseAmount('250000')).toBe(250_000);
    expect(parseAmount('$250,000')).toBe(250_000);
    expect(parseAmount('250k')).toBe(250_000);
    expect(parseAmount('1.5M')).toBe(1_500_000);
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('-5')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
    expect(parseAmount('0')).toBeNull();
  });
});
