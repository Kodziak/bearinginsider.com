import { describe, expect, test } from 'bun:test';
import { parseWatch, WATCH_MAX, watchlistFeedPath, watchlistPath } from './watchlist';

describe('watchlist slugs', () => {
  test('trims, drops duplicates and malformed values, keeps the order', () => {
    expect(parseWatch(' midas-mhyper, euler-1-0xAb,midas-mhyper,,<x>,../etc')).toEqual([
      'midas-mhyper',
      'euler-1-0xAb',
    ]);
    expect(parseWatch(null)).toEqual([]);
  });
  test('caps the list', () => {
    expect(parseWatch(Array.from({ length: 80 }, (_, i) => `v-${i}`))).toHaveLength(WATCH_MAX);
  });
  test('paths round-trip', () => {
    const slugs = ['midas-mhyper', 'morpho-1'];
    const url = new URL(watchlistFeedPath(slugs), 'https://x.test');
    expect(parseWatch(url.searchParams.get('slugs'))).toEqual(slugs);
    expect(watchlistPath([])).toBe('/watchlist');
  });
});
