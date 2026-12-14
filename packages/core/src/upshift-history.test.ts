import { describe, expect, test } from 'bun:test';
import fixture from './upshift.fixture.json';
import { buildUpshiftHistory, sumDailyTvl, upshiftHistorySnapshotSchema } from './upshift-history';
import { buildUpshiftSnapshot, upshiftVaultSlug } from './upshift';

const NOW = new Date('2026-12-08T16:00:00Z');
const withSnaps = (snaps: unknown[]) => {
  const list = structuredClone(fixture) as Record<string, unknown>[];
  const target = list.find(
    (v) => v.vault_name === 'Sentora USD' || String(v.vault_name).trim() === 'Sentora USD',
  )!;
  target.historical_snapshots = snaps;
  return { list, target };
};

describe('upshift history', () => {
  test('keeps the last reading of each UTC day, for in-scope vaults only', () => {
    const { list, target } = withSnaps([
      { snapshot_datetime: '2026-12-06T00:01:25.1', tvl: 10 },
      { snapshot_datetime: '2026-12-06T23:30:00', tvl: 12 },
      { snapshot_datetime: '2026-12-07T00:01:25', tvl: 20 },
      { snapshot_datetime: '2026-12-08T00:01:25', tvl: null },
      { snapshot_datetime: 'garbage', tvl: 5 },
    ]);
    const h = buildUpshiftHistory(list, NOW);
    expect(upshiftHistorySnapshotSchema.safeParse(h).success).toBe(true);
    const snap = buildUpshiftSnapshot(list, 100_000, () => {}, NOW);
    const v = snap.vaults.find((x) => x.name.trim() === 'Sentora USD')!;
    expect(v).toBeDefined();
    const key = `${v.chainId}:${target.address as string}`.toLowerCase();
    const keyOf = Object.keys(h.vaults).find((k) => k.toLowerCase() === key.toLowerCase())!;
    expect(h.vaults[keyOf]).toEqual([
      { day: '2026-12-06', tvlUsd: 12 },
      { day: '2026-12-07', tvlUsd: 20 },
    ]);
    // Every history key is a vault of the snapshot; nothing out of scope sneaks in.
    const slugs = new Set(snap.vaults.map((x) => `${x.chainId}:${x.address.toLowerCase()}`));
    for (const k of Object.keys(h.vaults)) expect(slugs.has(k.toLowerCase())).toBe(true);
    expect(upshiftVaultSlug(v.chainId, v.address)).toContain('upshift-');
  });

  test('a vault without snapshots is left out', () => {
    const h = buildUpshiftHistory(fixture, NOW);
    expect(Object.keys(h.vaults).length).toBe(0);
  });

  test('sumDailyTvl carries a vault through a missing day and counts 0 before its start', () => {
    const day = (d: string) => Date.parse(`${d}T00:00:00Z`);
    const out = sumDailyTvl(
      {
        a: [
          { day: '2026-12-01', tvlUsd: 10 },
          { day: '2026-12-03', tvlUsd: 14 },
        ],
        b: [
          { day: '2026-12-02', tvlUsd: 5 },
          { day: '2026-12-03', tvlUsd: null },
        ],
        c: [{ day: '2026-12-01', tvlUsd: 1000 }],
      },
      (k) => k !== 'c',
    );
    expect(out).toEqual([
      { day: day('2026-12-01'), usd: 10 },
      { day: day('2026-12-02'), usd: 15 },
      { day: day('2026-12-03'), usd: 19 },
    ]);
  });
});
