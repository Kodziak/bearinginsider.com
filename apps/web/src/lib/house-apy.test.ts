import { describe, expect, test } from 'bun:test';
import { houseFromSeries, houseFromSpan, houseFromStated } from './house-apy';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 15, 12);
const today = Date.UTC(2026, 11, 15);

describe('house APY', () => {
  test('a ~30-day window counts, a short, long or old one does not', () => {
    const span = (days: number, endAgo = 0) => ({
      apy: 0.05,
      actualDays: days,
      fromT: NOW - (days + endAgo) * DAY,
      toT: NOW - endAgo * DAY,
    });
    expect(houseFromSpan(span(30), NOW)?.apy).toBe(0.05);
    expect(houseFromSpan(span(31), NOW)?.days).toBe(31);
    expect(houseFromSpan(span(10), NOW)).toBeNull();
    expect(houseFromSpan(span(40), NOW)).toBeNull();
    expect(houseFromSpan(span(30, 20), NOW)).toBeNull();
    expect(houseFromSpan(null, NOW)).toBeNull();
  });
  test('a stated window ends at the snapshot', () => {
    const h = houseFromStated(0.06, 30, NOW, NOW)!;
    expect(h.fromT).toBe(NOW - 30 * DAY);
    expect(houseFromStated(0.06, 12, NOW, NOW)).toBeNull();
  });
  test('a daily series is measured to now, so one that stopped gives none', () => {
    const series = Array.from({ length: 40 }, (_, i) => ({
      t: today - (39 - i) * DAY,
      nav: 1 + i * 0.0001,
    }));
    const h = houseFromSeries(series, NOW)!;
    expect(h.days).toBe(30);
    expect(h.apy).toBeCloseTo((series[39]!.nav / series[9]!.nav) ** (365 / 30) - 1, 10);
    expect(houseFromSeries(series.slice(0, 33), NOW)).toBeNull();
  });
});
