import { describe, expect, test } from 'bun:test';
import {
  DAY_MS,
  blockAtOrBefore,
  missingDays,
  selectSnapshotsToDelete,
  utcDayCeil,
  utcDayStart,
  utcDays,
  type SnapshotRow,
} from './history';

describe('utc days', () => {
  test('missing days skips the ones already sampled', () => {
    const d = (n: number) => Date.UTC(2026, 11, n);
    expect(missingDays(new Set([d(2), d(4)]), d(1), d(5))).toEqual([d(1), d(3), d(5)]);
  });

  test('floor, ceil and range', () => {
    const noon = Date.UTC(2026, 11, 4, 12);
    expect(utcDayStart(noon)).toBe(Date.UTC(2026, 11, 4));
    expect(utcDayCeil(noon)).toBe(Date.UTC(2026, 11, 5));
    expect(utcDayCeil(Date.UTC(2026, 11, 4))).toBe(Date.UTC(2026, 11, 4));
    expect(utcDays(Date.UTC(2026, 11, 1), Date.UTC(2026, 11, 3))).toHaveLength(3);
    expect(utcDays(Date.UTC(2026, 11, 4), Date.UTC(2026, 11, 3))).toEqual([]);
  });
});

/** A chain with a jittery block time: timestamp(n) = t0 + n * bt + wobble, strictly increasing. */
function chain(t0: number, bt: number) {
  let reads = 0;
  const ts = (n: number) => t0 + Math.floor(n * bt + 3 * Math.sin(n / 50));
  return {
    ts,
    timestampOf: async (n: number) => {
      reads++;
      return ts(n);
    },
    reads: () => reads,
  };
}

describe('blockAtOrBefore', () => {
  for (const bt of [12, 0.4, 1]) {
    test(`finds the exact block on a ${bt}s chain in few reads`, async () => {
      const t0 = 1_700_000_000;
      const c = chain(t0, bt);
      const headN = Math.floor((120 * 86_400) / bt);
      const target = t0 + 77 * 86_400;
      const { block, probes } = await blockAtOrBefore(target, {
        timestampOf: c.timestampOf,
        lo: { number: 0, timestamp: c.ts(0) },
        hi: { number: headN, timestamp: c.ts(headN) },
        blockTimeSec: bt,
      });
      expect(c.ts(block)).toBeLessThanOrEqual(target);
      expect(c.ts(block + 1)).toBeGreaterThan(target);
      expect(probes).toBeLessThan(30);
      expect(c.reads()).toBe(probes);
    });
  }

  test('a neighbouring day as bracket needs only a handful of reads', async () => {
    const c = chain(1_700_000_000, 12);
    const day1 = 1_700_000_000 + 10 * 86_400;
    const first = await blockAtOrBefore(day1, {
      timestampOf: c.timestampOf,
      lo: { number: 0, timestamp: c.ts(0) },
      hi: { number: 1_000_000, timestamp: c.ts(1_000_000) },
      blockTimeSec: 12,
    });
    const second = await blockAtOrBefore(day1 + 86_400, {
      timestampOf: c.timestampOf,
      lo: { number: first.block, timestamp: c.ts(first.block) },
      hi: { number: 1_000_000, timestamp: c.ts(1_000_000) },
      blockTimeSec: 12,
    });
    expect(second.probes).toBeLessThanOrEqual(8);
    expect(second.block - first.block).toBeGreaterThan(7000);
  });

  test('rejects an invalid bracket', async () => {
    const base = { timestampOf: async () => 0, blockTimeSec: 12 };
    expect(
      blockAtOrBefore(100, {
        ...base,
        lo: { number: 1, timestamp: 200 },
        hi: { number: 9, timestamp: 300 },
      }),
    ).rejects.toThrow();
    expect(
      blockAtOrBefore(100, {
        ...base,
        lo: { number: 1, timestamp: 50 },
        hi: { number: 9, timestamp: 100 },
      }),
    ).rejects.toThrow();
  });
});

describe('selectSnapshotsToDelete', () => {
  const now = Date.UTC(2026, 11, 20, 10);
  const row = (id: number, source: string, iso: string, status = 200): SnapshotRow => ({
    id,
    source,
    fetchedAt: new Date(iso),
    status,
  });
  const opts = { now, keepRecentMs: 7 * DAY_MS, guarded: {} as Record<string, number | null> };

  test('keeps everything recent, one per source-day older', () => {
    const rows = [
      row(1, 'a', '2026-12-01T01:00:00Z'),
      row(2, 'a', '2026-12-01T23:00:00Z'),
      row(3, 'a', '2026-12-01T12:00:00Z'),
      row(4, 'b', '2026-12-01T05:00:00Z'),
      row(5, 'a', '2026-12-02T05:00:00Z'),
      row(6, 'a', '2026-12-19T01:00:00Z'),
      row(7, 'a', '2026-12-19T02:00:00Z'),
    ];
    expect(selectSnapshotsToDelete(rows, opts)).toEqual([1, 3]);
  });

  test('the 7-day boundary is exclusive of old rows only', () => {
    const rows = [
      row(1, 'a', '2026-12-13T10:00:00Z'),
      row(2, 'a', '2026-12-13T09:00:00Z'),
      row(3, 'a', '2026-12-13T10:00:01Z'),
    ];
    // 12-13T10:00:00 is exactly the cutoff: kept as recent.
    expect(selectSnapshotsToDelete(rows, opts)).toEqual([]);
  });

  test('prefers the newest 200 over a later failure', () => {
    const rows = [
      row(1, 'a', '2026-12-01T01:00:00Z'),
      row(2, 'a', '2026-12-01T02:00:00Z'),
      row(3, 'a', '2026-12-01T03:00:00Z', 500),
    ];
    expect(selectSnapshotsToDelete(rows, opts)).toEqual([1, 3]);
  });

  test('never deletes at or above a guarded watermark, nor anything when it is null', () => {
    const rows = [
      row(1, 'g', '2026-12-01T01:00:00Z'),
      row(2, 'g', '2026-12-01T02:00:00Z'),
      row(3, 'g', '2026-12-01T03:00:00Z'),
      row(4, 'g', '2026-12-01T04:00:00Z'),
    ];
    expect(selectSnapshotsToDelete(rows, { ...opts, guarded: { g: 3 } })).toEqual([1, 2]);
    expect(selectSnapshotsToDelete(rows, { ...opts, guarded: { g: 1 } })).toEqual([]);
    expect(selectSnapshotsToDelete(rows, { ...opts, guarded: { g: null } })).toEqual([]);
    expect(selectSnapshotsToDelete(rows, { ...opts, guarded: { other: 9 } })).toEqual([1, 2, 3]);
  });

  test('latestOnly sources keep just their newest row', () => {
    const rows = [
      row(1, 'h', '2026-12-01T01:00:00Z'),
      row(2, 'h', '2026-12-02T01:00:00Z'),
      row(3, 'h', '2026-12-19T01:00:00Z'),
    ];
    expect(selectSnapshotsToDelete(rows, { ...opts, latestOnly: ['h'] })).toEqual([1, 2]);
    const old = [row(1, 'h', '2026-12-01T01:00:00Z'), row(2, 'h', '2026-12-02T01:00:00Z')];
    expect(selectSnapshotsToDelete(old, { ...opts, latestOnly: ['h'] })).toEqual([1]);
  });
});
