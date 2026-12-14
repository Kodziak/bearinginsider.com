import { describe, expect, mock, test } from 'bun:test';
import type { TvlHistory } from './tvl-history';
import type { Universe } from './data';

// overview.ts reaches data.ts, which is server-only; the pure functions under test need none of it.
mock.module('server-only', () => ({}));
const { anchorLive, liveByProvider, tvlChange30d, tvlStack } = await import('./overview');

const DAY = 86_400_000;
const TODAY = Math.floor(Date.UTC(2026, 11, 8) / DAY) * DAY;
const NOW = TODAY + 15 * 3_600_000;
const run = (from: number, to: number, usd: (i: number) => number) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({
    day: TODAY - (to - from - i) * DAY,
    usd: usd(i),
  }));

const empty = {
  midas: [],
  morpho: [],
  accountable: [],
  avant: [],
  atoma: [],
  tydro: [],
  lagoon: [],
  euler: [],
  kamino: [],
  upshift: [],
  nest: [],
};
const hist = (
  over: Partial<Record<keyof typeof empty, { day: number; usd: number }[]>>,
): TvlHistory =>
  ({
    ...empty,
    ...over,
    counts: {},
    rejected: {},
    morphoWithoutLongHistory: 0,
    upshiftFrom: 'history',
  }) as unknown as TvlHistory;

describe('anchorLive', () => {
  test('replaces today and keeps earlier days', () => {
    const pts = [
      { day: TODAY - DAY, usd: 5 },
      { day: TODAY, usd: 6 },
    ];
    expect(anchorLive(pts, TODAY, 9)).toEqual([
      { day: TODAY - DAY, usd: 5 },
      { day: TODAY, usd: 9 },
    ]);
  });
  test('adds today when the series ended earlier, leaves empty series and missing live alone', () => {
    expect(anchorLive([{ day: TODAY - 2 * DAY, usd: 5 }], TODAY, 9).at(-1)).toEqual({
      day: TODAY,
      usd: 9,
    });
    expect(anchorLive([], TODAY, 9)).toEqual([]);
    expect(anchorLive([{ day: TODAY, usd: 1 }], TODAY, undefined)).toEqual([
      { day: TODAY, usd: 1 },
    ]);
  });
});

describe('stack ends at the live total', () => {
  const live = { morpho: 300, kamino: 50, upshift: 70 };
  const h = hist({
    morpho: anchorLive(
      run(0, 100, () => 280),
      TODAY,
      live.morpho,
    ),
    kamino: anchorLive(
      run(10, 100, () => 40),
      TODAY,
      live.kamino,
    ),
    upshift: anchorLive(
      run(0, 100, (i) => 60 + i / 100),
      TODAY,
      live.upshift,
    ),
  });
  test('last grid point of every range sums to the headline', () => {
    for (const range of ['90D', '1Y', 'All'] as const) {
      const d = tvlStack(h, range, NOW, { lending: false });
      expect(d.t.at(-1)).toBe(TODAY);
      expect(d.series.reduce((a, s) => a + (s.v.at(-1) ?? 0), 0)).toBe(420);
    }
  });
  test('30-day change compares providers present at both ends', () => {
    const c = tvlChange30d(h, NOW, { lending: false })!;
    expect(c.providers).toEqual(['Morpho', 'Kamino', 'Upshift']);
    expect(c.change).toBeCloseTo(420 / (280 + 40 + 60.7) - 1, 2);
  });
});

describe('liveByProvider', () => {
  test('sums measured TVL per provider and skips unmeasured', () => {
    const u = {
      vaults: [
        { provider: 'kamino', tvlUsd: 10 },
        { provider: 'kamino', tvlUsd: 5 },
        { provider: 'kamino', tvlUsd: null },
        { provider: 'upshift', tvlUsd: 7 },
      ],
    } as unknown as Universe;
    expect(liveByProvider(u)).toEqual({ kamino: 15, upshift: 7 });
  });
});
