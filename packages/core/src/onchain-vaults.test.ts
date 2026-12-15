import { describe, expect, test } from 'bun:test';
import {
  ONCHAIN_PRODUCTS,
  countRule,
  mergePoints,
  onchainHouseApy,
  onchainProduct,
  onchainSnapshotSchema,
  onchainTotals,
  onchainTvlHistory,
  priceProbeShares,
  rayRateToApy,
  resolveAssetUsd,
  sharePriceOf,
  toUnits,
  trimPoints,
  tvlUsdOf,
  type OnchainPoint,
} from './onchain-vaults';

const DAY = 86_400_000;

describe('config', () => {
  test('keys are unique, addresses are 20 bytes, holds point at products in the config', () => {
    const keys = ONCHAIN_PRODUCTS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const p of ONCHAIN_PRODUCTS) {
      expect(p.address).toMatch(/^0x[0-9a-fA-F]{40}$/);
      for (const k of p.holds ?? []) expect(onchainProduct(k)).toBeDefined();
      expect(p.category.source.length).toBeGreaterThan(0);
      expect(p.addressSource.url.length).toBeGreaterThan(0);
      expect(p.supplyRule.length).toBeGreaterThan(0);
    }
  });

  test('the same share address is listed at most once per chain', () => {
    const seen = new Set<string>();
    for (const p of ONCHAIN_PRODUCTS) {
      const id = `${p.chainId}:${p.address.toLowerCase()}`;
      expect(seen.has(id)).toBe(false);
      seen.add(id);
    }
  });
});

describe('maths', () => {
  test('ray per-second rate to APY: ssr read on 2026-12-15 is 3.80%', () => {
    expect(rayRateToApy(1000000001182641576793209935n)).toBeCloseTo(0.038, 4);
    expect(rayRateToApy(10n ** 27n)).toBe(0);
  });

  test('toUnits keeps precision above 2^53', () => {
    expect(toUnits(3124322692981050161374360779n, 18)).toBeCloseTo(3_124_322_692.981, 2);
    expect(toUnits(1_500_000n, 6)).toBe(1.5);
  });

  test('share price uses extra digits, so 6-decimal vaults are not quantised', () => {
    expect(priceProbeShares(6)).toBe(10n ** 12n);
    // convertToAssets(1e12) on spUSDC = 1_044_363_981_242 (12 digits of a 6-decimal asset)
    expect(sharePriceOf(1_044_363_981_242n, 6)).toBe(1.044363981242);
  });
});

describe('history', () => {
  const pt = (day: number, nav: number, t = day - 1000): OnchainPoint => ({
    t,
    nav,
    block: day,
    day,
  });

  test('mergePoints: a re-read of a day replaces it, bad values dropped, time order', () => {
    const out = mergePoints([pt(2 * DAY, 1.1), pt(DAY, 1.0)], [pt(2 * DAY, 1.2), pt(3 * DAY, 0)]);
    expect(out.map((p) => p.nav)).toEqual([1.0, 1.2]);
  });

  test('mergePoints: oracle points sharing a time stay one per day', () => {
    const out = mergePoints([], [pt(DAY, 1.1, 500), pt(2 * DAY, 1.1, 500)]);
    expect(out).toHaveLength(2);
  });

  test('trimPoints keeps days inside the window by their day', () => {
    const now = 100 * DAY;
    expect(trimPoints([pt(50 * DAY, 1), pt(95 * DAY, 1)], now, 45).map((p) => p.day)).toEqual([
      95 * DAY,
    ]);
  });

  test('onchainHouseApy: 30 days of 4% growth gives about 4%; a short series gives none', () => {
    const now = 40 * DAY;
    const daily = 1.04 ** (1 / 365);
    const points = Array.from({ length: 36 }, (_, i) =>
      pt((5 + i) * DAY, daily ** i, (5 + i) * DAY),
    );
    const h = onchainHouseApy(points, now);
    expect(h?.apy).toBeCloseTo(0.04, 3);
    expect(h?.days).toBe(30);
    expect(onchainHouseApy(points.slice(-10), now)).toBeNull();
  });
});

describe('prices and totals', () => {
  const susds = onchainProduct('sky-susds')!;
  const susdc = onchainProduct('spark-susdc')!;
  const usyc = onchainProduct('circle-usyc')!;

  test('chainlink price is labelled with its chain; missing feed gives null', () => {
    const feed = susds.asset.usd.kind === 'chainlink' ? susds.asset.usd.feed.toLowerCase() : '';
    const cl = new Map([[feed, { price: 0.9998, at: '2026-12-14T20:09:23.000Z' }]]);
    expect(resolveAssetUsd(susds, cl, new Map(), new Map())).toEqual({
      price: 0.9998,
      source: 'Chainlink USDS / USD (Ethereum)',
      at: '2026-12-14T20:09:23.000Z',
    });
    expect(resolveAssetUsd(susds, new Map(), new Map(), new Map())).toBeNull();
  });

  test('fallback prices are looked up by chain and asset address', () => {
    const p = onchainProduct('maple-syrupusdg')!;
    const key = `1:${p.asset.address!.toLowerCase()}`;
    const fb = new Map([
      [key, { price: 1.0001, at: '2026-12-15T00:00:00.000Z', source: 'CoinGecko USDG/USD' }],
    ]);
    expect(resolveAssetUsd(p, new Map(), fb, new Map())).toEqual({
      price: 1.0001,
      at: '2026-12-15T00:00:00.000Z',
      source: 'CoinGecko USDG/USD',
    });
    expect(resolveAssetUsd(p, new Map(), new Map(), new Map())).toBeNull();
  });

  test('a product-priced asset takes the older of the two dates', () => {
    const p = {
      ...susdc,
      asset: { ...susdc.asset, usd: { kind: 'product', key: 'sky-susds' } as const },
    };
    const readings = new Map([
      [
        'sky-susds',
        {
          sharePrice: 1.12,
          priceAt: '2026-12-15T14:00:00.000Z',
          assetUsd: { price: 1, source: 'X', at: '2026-12-14T00:00:00.000Z' },
        },
      ],
    ]);
    const r = resolveAssetUsd(p, new Map(), new Map(), readings);
    expect(r?.price).toBeCloseTo(1.12);
    expect(r?.at).toBe('2026-12-14T00:00:00.000Z');
  });

  test('an oracle product is already in USD', () => {
    expect(tvlUsdOf(usyc, 17.5e6, null)).toBe(17.5e6);
    expect(tvlUsdOf(susds, 100, null)).toBeNull();
    expect(tvlUsdOf(susds, 100, { price: 0.5 })).toBe(50);
  });

  test('a holder of another product is kept out of the total', () => {
    expect(countRule(susdc, 100).counted).toBe(false);
    expect(countRule(susds, 100)).toEqual({ counted: true });
    expect(countRule(susds, null).counted).toBe(false);
    const t = onchainTotals(
      [
        { key: 'sky-susds', tvlUsd: 100, counted: true },
        { key: 'spark-susdc', tvlUsd: 50, counted: false },
      ],
      new Map([['spark-susdc', 'Holds sUSDS, already counted']]),
    );
    expect(t.countedUsd).toBe(100);
    expect(t.excluded).toEqual([{ key: 'spark-susdc', reason: 'Holds sUSDS, already counted' }]);
  });

  test('shares of a counted product held by another counted product are subtracted once', () => {
    const t = onchainTotals(
      [
        {
          key: 'sky-susds',
          tvlUsd: 1000,
          counted: true,
          heldBy: [
            { key: 'spark-spusdt', label: 'x', shares: 300, usd: 336 },
            { key: 'spark-spusdc', label: 'y', shares: 10, usd: 11 },
          ],
        },
        { key: 'spark-spusdt', tvlUsd: 500, counted: true },
        { key: 'spark-spusdc', tvlUsd: 50, counted: false },
      ],
      new Map(),
    );
    expect(t.overlapUsd).toBe(336);
    expect(t.countedUsd).toBe(1164);
  });

  test('a snapshot without the optional fields still parses', () => {
    const r = {
      key: 'sky-susds',
      provider: 'sky',
      chainId: 1,
      address: '0x',
      symbol: 'sUSDS',
      block: 1,
      blockTime: null,
      totalSupply: null,
      sharePrice: null,
      priceAt: null,
      tvlAsset: null,
      assetUsd: null,
      tvlUsd: null,
      liquidity: null,
      cooldownSeconds: null,
      queuedShares: null,
      currentRate: null,
      history: [{ t: 1, nav: 1, block: 1 }],
      houseApy: null,
      counted: false,
      error: null,
    };
    expect(
      onchainSnapshotSchema.safeParse({
        fetchedAt: 'x',
        checkedAt: 'x',
        blocks: {},
        products: [r],
        totals: { countedUsd: 0, countedProducts: 0, excluded: [], rule: '' },
        errors: [],
      }).success,
    ).toBe(true);
  });
});

describe('onchainTvlHistory', () => {
  test('supply × nav per day; points without supply are skipped; last read of a day wins', () => {
    const product = onchainProduct('sky-susds')!;
    const history: OnchainPoint[] = [
      { t: DAY - 1, nav: 1.1, block: 1, day: DAY, supply: 100 },
      { t: 2 * DAY - 1, nav: 1.2, block: 2, day: 2 * DAY },
      { t: 3 * DAY - 1, nav: 1.3, block: 3, day: 3 * DAY, supply: 10 },
      { t: 3 * DAY - 1, nav: 1.5, block: 4, day: 3 * DAY, supply: 10 },
    ];
    const out = onchainTvlHistory({ history }, product);
    expect(out.map((x) => x.day)).toEqual([DAY, 3 * DAY]);
    expect(out[0]!.asset).toBeCloseTo(110);
    expect(out[1]!.asset).toBeCloseTo(15);
  });

  test('old points without supply or held still parse', () => {
    expect(
      onchainSnapshotSchema.shape.products.element.shape.history.safeParse([
        { t: 1, nav: 1, block: 1, day: 0 },
        { t: 2, nav: 1, block: 2, day: DAY, supply: 5, held: { 'spark-spusdt': 2 } },
      ]).success,
    ).toBe(true);
  });
});
