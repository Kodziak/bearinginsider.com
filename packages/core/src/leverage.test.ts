import { describe, expect, test } from 'bun:test';
import {
  leverageUsed,
  leveragedNetApy,
  liquidationBuffer,
  ltvAtLeverage,
  maxInvestment,
  maxLeverage,
  trailingApy,
  worstDrawdown,
} from './leverage';

const D = 86_400_000;

describe('leverage', () => {
  test('max leverage is 1 ÷ (1 − LTV)', () => {
    expect(maxLeverage(0.8)).toBeCloseTo(5, 10);
    expect(maxLeverage(0.915)).toBeCloseTo(11.7647, 4);
    expect(maxLeverage(0)).toBe(1);
    expect(maxLeverage(1)).toBe(Number.POSITIVE_INFINITY);
  });

  test('chosen leverage is capped at the market maximum', () => {
    expect(leverageUsed('3', 0.8)).toEqual({ leverage: 3, capped: false, atMax: false });
    const capped = leverageUsed('5', 0.7);
    expect(capped.leverage).toBeCloseTo(1 / 0.3, 10);
    expect(capped.capped).toBe(true);
    expect(capped.atMax).toBe(true);
    expect(leverageUsed('max', 0.8).leverage).toBeCloseTo(5, 10);
    expect(leverageUsed('max', 0.8).capped).toBe(false);
    expect(leverageUsed('5', 0.8)).toEqual({ leverage: 5, capped: false, atMax: true });
  });

  test('net APY = L × collateral − (L − 1) × borrow', () => {
    // 2x of 5% collateral at 3% borrow: 10% - 3% = 7%.
    expect(leveragedNetApy(2, 0.05, 0.03)).toBeCloseTo(0.07, 12);
    // Negative carry is a fact, not an error: 3x of 3% at 6% = 9% - 12%.
    expect(leveragedNetApy(3, 0.03, 0.06)).toBeCloseTo(-0.03, 12);
    expect(leveragedNetApy(1, 0.05, 0.9)).toBeCloseTo(0.05, 12);
    expect(leveragedNetApy(2, null, 0.03)).toBeNull();
    expect(leveragedNetApy(2, 0.05, null)).toBeNull();
    expect(leveragedNetApy(Number.POSITIVE_INFINITY, 0.05, 0.03)).toBeNull();
  });

  test('liquidation buffer is 1 − LTV used ÷ LLTV', () => {
    // 2x -> debt is 50% of collateral value. LLTV 86%: price can fall 1 - 0.5/0.86.
    expect(liquidationBuffer(2, 0.86)).toBeCloseTo(1 - 0.5 / 0.86, 12);
    // At max leverage on Morpho (LTV = LLTV) there is no buffer.
    expect(liquidationBuffer(maxLeverage(0.86), 0.86)).toBeCloseTo(0, 10);
    expect(liquidationBuffer(1, 0.86)).toBe(1);
    expect(liquidationBuffer(2, 0)).toBeNull();
    // Aave: LTV 70%, threshold 75%, at max leverage.
    expect(liquidationBuffer(maxLeverage(0.7), 0.75)).toBeCloseTo(1 - 0.7 / 0.75, 10);
    expect(ltvAtLeverage(4)).toBeCloseTo(0.75, 12);
  });

  test('max investment keeps the borrow within available liquidity', () => {
    // 3x borrows 2 per 1 of equity: $1M available supports $500K.
    expect(maxInvestment(3, 1_000_000)).toBeCloseTo(500_000, 6);
    expect(maxInvestment(1, 1_000_000)).toBeNull();
    expect(maxInvestment(2, null)).toBeNull();
    expect(maxInvestment(2, 0)).toBe(0);
  });

  test('worst drawdown is the largest peak-to-trough fall with its dates', () => {
    const s = [1, 1.02, 1.04, 1.0, 1.05, 1.06, 1.03].map((v, i) => ({ day: i * D, v }));
    const dd = worstDrawdown(s)!;
    // 1.04 -> 1.00 is 3.85%; 1.06 -> 1.03 is 2.83%.
    expect(dd.depth).toBeCloseTo(1 - 1.0 / 1.04, 12);
    expect(dd.peakAt).toBe(2 * D);
    expect(dd.troughAt).toBe(3 * D);
  });

  test('worst drawdown: monotone, short and unsorted series', () => {
    const up = [1, 1.1, 1.2].map((v, i) => ({ day: i * D, v }));
    expect(worstDrawdown(up)!.depth).toBe(0);
    expect(worstDrawdown([{ day: 0, v: 1 }])).toBeNull();
    expect(worstDrawdown([])).toBeNull();
    const unsorted = [
      { day: 2 * D, v: 0.9 },
      { day: 0, v: 1 },
      { day: 1 * D, v: 1.2 },
    ];
    expect(worstDrawdown(unsorted)!.depth).toBeCloseTo(0.25, 12);
    // Zero and NaN points are dropped, not treated as a total loss.
    const bad = [
      { day: 0, v: 1 },
      { day: D, v: 0 },
      { day: 2 * D, v: Number.NaN },
      { day: 3 * D, v: 0.99 },
    ];
    expect(worstDrawdown(bad)!.depth).toBeCloseTo(0.01, 12);
  });

  test('trailing APY annualises the price change over the window', () => {
    // +0.5% in 30 days.
    const s = Array.from({ length: 31 }, (_, i) => ({ day: i * D, v: 1 + (0.005 * i) / 30 }));
    expect(trailingApy(s, 30)).toBeCloseTo(Math.expm1((365 / 30) * Math.log(1.005)), 10);
    expect(trailingApy(s, 60)).toBeNull();
    expect(trailingApy([], 7)).toBeNull();
  });
});
