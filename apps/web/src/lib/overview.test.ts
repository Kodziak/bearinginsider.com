import { describe, expect, mock, test } from 'bun:test';
import type { TvlHistory } from './tvl-history';
import type { Universe } from './data';

// overview.ts reaches data.ts, which is server-only; the pure functions under test need none of it.
mock.module('server-only', () => ({}));
const {
  anchorLive,
  breakdown,
  breakdownParts,
  categoryStats,
  liveByProvider,
  listedOf,
  totals,
  trackedTvl,
  tvlChange30d,
  tvlStack,
} = await import('./overview');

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

describe('breakdown', () => {
  const v = (over: Record<string, unknown>) => ({
    provider: 'morpho',
    curator: null,
    category: 'lending',
    chains: [1],
    netApy: null,
    houseApy: null,
    ...over,
  });
  const house = (apy: number) => ({ apy, days: 30, fromT: 0, toT: 1 });
  // Every case the header has to reconcile: products under the floor, one with no TVL, shares of
  // another listed product (counted once), a multi-chain product, Other and T-bills, and Tydro.
  const u = {
    vaults: [
      v({ slug: 'a', tvlUsd: 2_000_000, houseApy: house(0.05) }),
      v({ slug: 'b', tvlUsd: 500_000, houseApy: house(0.04), chains: [1, 42161] }),
      v({ slug: 'c', tvlUsd: 50_000, provider: 'euler' }),
      v({ slug: 'd', tvlUsd: null, provider: 'midas', category: 'tbill', tvlGap: 'backfill' }),
      v({
        slug: 'e',
        tvlUsd: 3_000_000,
        provider: 'nest',
        category: 'other',
        chains: [98866],
        tvlHeldInListedUsd: 1_000_000,
        netApy: 0.07,
      }),
      v({
        slug: 'f',
        tvlUsd: 900_000,
        provider: 'midas',
        category: 'tbill',
        houseApy: house(0.04),
      }),
      v({ slug: 'g', tvlUsd: 20_000, provider: 'upshift', category: 'other', chains: [8453] }),
    ],
    aave: { snapshot: { markets: [{ chainId: 57073, totalSuppliedUsd: 9_000_000 }] } },
  } as unknown as Universe;

  test('every breakdown adds up to the header TVL and product count', () => {
    const t = totals(u);
    expect(trackedTvl(u).tydro).toBe(9_000_000);
    for (const dim of ['providers', 'chains', 'categories'] as const) {
      const b = breakdown(u, dim);
      const products = b.groups.reduce((a, g) => a + g.products, 0);
      const tvl = b.groups.reduce((a, g) => a + g.tvl, 0);
      // Rows hold the listed products, the header's count.
      expect(products).toBe(listedOf(u).length);
      expect(b.listed).toBe(t.listed);
      // Rows plus the under-floor line give every tracked product and the whole vault TVL.
      expect(products + b.floor.products).toBe(t.products);
      expect(tvl + b.floor.tvl).toBeCloseTo(t.tvl, 6);
      expect(b.tvl).toBeCloseTo(t.tvl, 6);
      // The drawn rows (rollup and floor row included) keep both sums.
      const parts = breakdownParts(b, 3);
      expect(parts.reduce((a, p) => a + p.products, 0)).toBe(t.products);
      expect(parts.reduce((a, p) => a + p.tvl, 0)).toBeCloseTo(t.tvl, 6);
      expect(parts.reduce((a, p) => a + p.share, 0)).toBeCloseTo(1, 9);
    }
    expect(t.tvl).toBe(2_000_000 + 500_000 + 50_000 + 2_000_000 + 900_000 + 20_000);
    expect(
      breakdown(u, 'categories')
        .groups.map((g) => g.key)
        .toSorted(),
    ).toEqual(['lending', 'other', 'tbill']);
    expect(breakdown(u, 'chains').groups.some((g) => g.key === 'multi')).toBe(true);
  });

  test('medians use the house APY only and say what they leave out', () => {
    const t = totals(u);
    // e reports 7% but has no house APY: not in the median.
    expect(t.houseApyCount).toBe(3);
    expect(t.houseMedianApy).toBe(0.04);
    expect(t.apyCount).toBe(1);
    const s = categoryStats(u);
    expect(s.stats).toEqual([]);
    expect(s.skipped.map((c) => [c.key, c.reason, c.count, c.products])).toEqual([
      ['lending', 'few', 2, 2],
      ['other', 'mixed', 0, 1],
      ['tbill', 'few', 1, 1],
    ]);
    expect(s.withApy).toBe(3);
  });
});
