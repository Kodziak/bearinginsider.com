import { describe, expect, test } from 'bun:test';
import { dropNavOutliers, navReference } from './nav-outliers';

const v = (x: number) => x;

describe('dropNavOutliers', () => {
  test('a clean series is untouched', () => {
    const s = [1, 1.001, 1.002, 1.004];
    const r = dropNavOutliers(s, v);
    expect(r.kept).toEqual(s);
    expect(r.dropped).toEqual([]);
  });

  test('a lone unscaled answer in a long series is dropped', () => {
    const s = [1.0, 1.01, 100000, 1.02, 1.03, 0.0001];
    const r = dropNavOutliers(s, v);
    expect(r.kept).toEqual([1.0, 1.01, 1.02, 1.03]);
    expect(r.dropped).toEqual([100000, 0.0001]);
  });

  test('bad answers that are half the series do not make the good ones outliers (mGLOeuro)', () => {
    const s = [100000, 100000, 1, 1.00342089];
    const r = dropNavOutliers(s, v);
    expect(r.kept).toEqual([1, 1.00342089]);
    expect(r.dropped).toEqual([100000, 100000]);
  });

  test('exactly 50x is kept, beyond it is not', () => {
    expect(dropNavOutliers([1, 1, 1, 50], v).kept).toHaveLength(4);
    expect(dropNavOutliers([1, 1, 1, 50.5], v).dropped).toEqual([50.5]);
    expect(dropNavOutliers([50, 50, 50, 1], v).kept).toHaveLength(4);
  });

  test('zero and non-finite answers are dropped, order is kept', () => {
    const r = dropNavOutliers([1, 0, 1.1, Number.NaN, 1.2], v);
    expect(r.kept).toEqual([1, 1.1, 1.2]);
    expect(r.dropped).toHaveLength(2);
  });

  test('reads the value through the accessor and keeps the items', () => {
    const s = [
      { day: 1, v: 1 },
      { day: 2, v: 1e5 },
      { day: 3, v: 1.01 },
      { day: 4, v: 1.02 },
    ];
    const r = dropNavOutliers(s, (p) => p.v);
    expect(r.kept.map((p) => p.day)).toEqual([1, 3, 4]);
    expect(r.dropped.map((p) => p.day)).toEqual([2]);
  });

  test('empty and all-invalid input', () => {
    expect(dropNavOutliers([], v)).toEqual({ kept: [], dropped: [] });
    expect(dropNavOutliers([0, -1], v)).toEqual({ kept: [], dropped: [0, -1] });
    expect(navReference([])).toBeNull();
  });

  test('equal groups: the one with the newest point wins', () => {
    expect(navReference([100000, 1])).toBe(1);
    expect(navReference([1, 100000])).toBe(100000);
  });
});
