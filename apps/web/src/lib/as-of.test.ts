import { describe, expect, test } from 'bun:test';
import { asOfLabel, isStale, newest, oldest } from './as-of';

describe('as-of', () => {
  test('oldest skips missing and bad dates', () => {
    expect(oldest('2026-12-04T00:00:00Z', null, 'nope', '2026-12-15T10:00:00Z')).toBe(
      '2026-12-04T00:00:00.000Z',
    );
    expect(oldest(null, undefined)).toBeNull();
  });
  test('newest', () => {
    expect(newest('2026-12-04', '2026-12-15')).toBe('2026-12-15T00:00:00.000Z');
  });
  test('isStale', () => {
    const now = '2026-12-15T00:00:00Z';
    expect(isStale('2026-12-14T00:00:00Z', now, 2 * 86_400_000)).toBe(false);
    expect(isStale('2026-12-10T00:00:00Z', now, 2 * 86_400_000)).toBe(true);
    expect(isStale(null, now, 1)).toBe(true);
  });
  test('label carries the year', () => {
    expect(asOfLabel('2026-12-04T23:00:00Z')).toBe('Dec 4, 2026');
    expect(asOfLabel(null)).toBe('');
  });
});
