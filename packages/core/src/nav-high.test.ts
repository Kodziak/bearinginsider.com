import { describe, expect, test } from 'bun:test';
import { navBelowHigh, returnSinceFirst } from './nav-high';

const DAY = 86_400_000;
const T0 = Date.parse('2026-10-01T00:00:00Z');
const at = (d: number, v: number) => ({ t: T0 + d * DAY, v });

describe('navBelowHigh', () => {
  test('the mALPHA shape: high 1.0216 on Oct 8, 0.9230 now', () => {
    const r = navBelowHigh([at(0, 1.0), at(7, 1.0216), at(34, 0.8969), at(62, 0.923)]);
    expect(r).not.toBeNull();
    expect(r!.highAt).toBe('2026-10-08');
    expect(r!.high).toBe(1.0216);
    expect(r!.latest).toBe(0.923);
    expect(r!.pct).toBeCloseTo(0.0965, 3);
  });
  test('null at or within 1% of the high, and for a rising series', () => {
    expect(navBelowHigh([at(0, 1), at(1, 1.01), at(2, 1.0001)])).toBeNull();
    expect(navBelowHigh([at(0, 1), at(1, 1.001), at(2, 1.002)])).toBeNull();
    expect(navBelowHigh([at(0, 1)])).toBeNull();
  });
  test('a high older than the window is ignored', () => {
    const s = [at(0, 1.2), at(100, 1.0), at(150, 0.995), at(190, 1.0)];
    expect(navBelowHigh(s)).toBeNull();
  });
  test('earliest date wins a tie; unsorted input and bad points are handled', () => {
    const r = navBelowHigh([at(5, 1.0), at(3, 1.1), at(1, 1.1), at(0, Number.NaN), at(9, 1.0)]);
    expect(r!.highAt).toBe('2026-10-02');
  });
});

describe('returnSinceFirst', () => {
  test('negative when the latest is under the first point', () => {
    expect(returnSinceFirst([at(0, 1), at(30, 1.02), at(60, 0.97)])).toBeCloseTo(-0.03, 6);
  });
  test('null for fewer than two points', () => {
    expect(returnSinceFirst([at(0, 1)])).toBeNull();
  });
});
