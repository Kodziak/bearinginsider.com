import { describe, expect, test } from 'bun:test';
import type { VaultSummary } from '@/lib/data';
import { DEFAULT_STALE_MS, headlineSource, navStaleAfter, sourceIsStale } from './figure-source';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-15T10:24:00Z');
const DEC11 = Date.parse('2026-12-11T00:00:00Z');
const DEC15 = Date.parse('2026-12-15T00:00:00Z');

const midas = (toT: number | null): VaultSummary =>
  ({
    slug: 'midas-mhyper',
    provider: 'midas',
    asOf: '2026-12-15T10:20:00.000Z',
    apyWindows:
      toT === null
        ? undefined
        : {
            d1: null,
            d7: null,
            d30: 0.09,
            spans: {
              d30: { apy: 0.09, cumulative: 0.008, actualDays: 31, fromT: toT - 31 * DAY, toT },
            },
          },
  }) as unknown as VaultSummary;

describe('headline as-of', () => {
  // 2026-12-15: the page said "as of Dec 15" while the APY window ended on the Dec 11 NAV.
  test('is the end of the APY window, not a newer NAV point', () => {
    const src = headlineSource(midas(DEC11), {
      morphoFetchedAt: null,
      lastPriceDay: DEC15,
      now: NOW,
    });
    expect(new Date(src.asOf!).getTime()).toBe(DEC11);
  });
  test('without a window, the newest NAV, never the render time', () => {
    const src = headlineSource(midas(null), {
      morphoFetchedAt: null,
      lastPriceDay: DEC11,
      now: NOW,
    });
    expect(src.asOf).toBe(DEC11);
  });
});

describe('stale age', () => {
  test('twice the observed median NAV gap, at least a day', () => {
    expect(navStaleAfter(92).ms).toBe(2 * 92 * 3_600_000);
    expect(navStaleAfter(3).ms).toBe(DAY);
    expect(navStaleAfter(null).ms).toBe(DEFAULT_STALE_MS);
  });
  test('a Dec 11 NAV with a 3.8-day cadence is not stale on Dec 15, is on Dec 20', () => {
    const src = { label: 'x', asOf: DEC11, staleAfter: navStaleAfter(92) };
    expect(sourceIsStale(src, NOW)).toBe(false);
    expect(sourceIsStale(src, DEC11 + 9 * DAY)).toBe(true);
    expect(sourceIsStale({ label: 'x', asOf: null }, NOW)).toBe(false);
  });
});
