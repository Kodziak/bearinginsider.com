import { describe, expect, test } from 'bun:test';
import {
  lastBlockAtOrBefore,
  buildReserveSample,
  firstBlockWhere,
  floorToDay,
  floorToHour,
} from './aave-history';

/** Chain with 1s blocks starting at t0, plus a few slow blocks to make it non-uniform. */
const T0 = 1_700_000_000;
const tsOf = (n: bigint) => T0 + Number(n) + (n > 5_000n ? Number(n - 5_000n) : 0);
const truth = (target: number, hi: bigint) => {
  let best = 0n;
  for (let n = 0n; n <= hi; n++) if (tsOf(n) <= target) best = n;
  return best;
};

describe('lastBlockAtOrBefore', () => {
  const hi = 20_000n;
  const targets = [
    T0 - 5,
    T0,
    T0 + 1,
    T0 + 4_999,
    T0 + 5_000,
    T0 + 9_001,
    T0 + 20_000,
    T0 + 40_000,
    T0 + 99_999,
  ];
  for (const target of targets) {
    test(`target +${target - T0} without guess`, async () => {
      expect(await lastBlockAtOrBefore(target, async (n) => tsOf(n), 0n, hi)).toBe(
        truth(target, hi),
      );
    });
    for (const guess of [0n, 3_000n, 12_345n, 20_000n]) {
      test(`target +${target - T0} guess ${guess}`, async () => {
        expect(await lastBlockAtOrBefore(target, async (n) => tsOf(n), 0n, hi, guess)).toBe(
          truth(target, hi),
        );
      });
    }
  }

  test('a close guess is cheap', async () => {
    let calls = 0;
    const target = T0 + 9_001;
    const exact = truth(target, hi);
    await lastBlockAtOrBefore(
      target,
      async (n) => {
        calls++;
        return tsOf(n);
      },
      0n,
      hi,
      exact + 100n,
    );
    expect(calls).toBeLessThan(16);
  });
});

describe('firstBlockWhere', () => {
  test('finds the first true block', async () => {
    expect(await firstBlockWhere(async (n) => n >= 777n, 0n, 10_000n)).toBe(777n);
    expect(await firstBlockWhere(async (n) => n >= 0n, 0n, 10_000n)).toBe(0n);
    expect(await firstBlockWhere(async () => true, 5n, 5n)).toBe(5n);
  });
});

describe('floors', () => {
  test('hour and day truncate in UTC', () => {
    const t = Date.UTC(2026, 11, 4, 13, 45, 12) / 1000;
    expect(floorToHour(t)).toBe(Date.UTC(2026, 11, 4, 13) / 1000);
    expect(floorToDay(t)).toBe(Date.UTC(2026, 11, 4) / 1000);
    expect(floorToDay(floorToDay(t))).toBe(floorToDay(t));
  });
});

describe('buildReserveSample', () => {
  const base = {
    decimals: 6,
    totalAToken: 2_000_000_000n,
    totalVariableDebt: 1_500_000_000n,
    liquidityRate: 4n * 10n ** 25n,
    variableBorrowRate: 6n * 10n ** 25n,
    priceRaw: 100_010_000n,
    baseCurrencyUnit: 100_000_000n,
  };
  test('maps units, apy, price and utilization', () => {
    const s = buildReserveSample(base);
    expect(s.supplied).toBe(2000);
    expect(s.borrowed).toBe(1500);
    expect(s.utilization).toBeCloseTo(0.75, 12);
    expect(s.priceUsd).toBeCloseTo(1.0001, 10);
    expect(s.supplyApy).toBeCloseTo(Math.expm1(0.04), 3);
    expect(s.borrowApy).toBeGreaterThan(0.06);
  });
  test('zero supply gives zero utilization, over-borrow is capped, missing price is null', () => {
    expect(buildReserveSample({ ...base, totalAToken: 0n }).utilization).toBe(0);
    expect(buildReserveSample({ ...base, totalVariableDebt: 3_000_000_000n }).utilization).toBe(1);
    expect(buildReserveSample({ ...base, priceRaw: null }).priceUsd).toBeNull();
  });
});
