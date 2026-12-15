import { describe, expect, test } from 'bun:test';
import {
  daysToExpiry,
  impliedRateFromLn,
  liquidityInAsset,
  PENDLE_MARKET_FACTORIES,
  pendleListing,
  pendleSnapshotSchema,
  ptPriceFromLn,
  YEAR_SECONDS,
  type PendleMarket,
} from './pendle';
import { PENDLE_SEED } from './pendle-seed';

const WAD = 10n ** 18n;
/** ln(1.08) in 1e18 fixed point. */
const LN_8PC = BigInt(Math.round(Math.log(1.08) * 1e18));

describe('impliedRateFromLn', () => {
  test('exp(ln) - 1', () => {
    expect(impliedRateFromLn(LN_8PC)).toBeCloseTo(0.08, 10);
    expect(impliedRateFromLn(0n)).toBe(0);
  });
});

describe('ptPriceFromLn', () => {
  test('one year out at 8% is 1 / 1.08', () => {
    expect(ptPriceFromLn(LN_8PC, YEAR_SECONDS)).toBeCloseTo(1 / 1.08, 10);
  });
  test('half a year out compounds, not simple interest', () => {
    expect(ptPriceFromLn(LN_8PC, YEAR_SECONDS / 2)).toBeCloseTo(1 / Math.sqrt(1.08), 10);
  });
  test('1 at and after expiry', () => {
    expect(ptPriceFromLn(LN_8PC, 0)).toBe(1);
    expect(ptPriceFromLn(LN_8PC, -100)).toBe(1);
  });
});

describe('liquidityInAsset', () => {
  test('PT at its price plus SY at the exchange rate', () => {
    // 1,000 PT at 0.95 + 500 SY at 1.2 asset per SY, 6 decimals.
    const v = liquidityInAsset(1_000_000_000n, 500_000_000n, (12n * WAD) / 10n, 0.95, 6);
    expect(v).toBeCloseTo(950 + 600, 6);
  });
});

describe('daysToExpiry', () => {
  test('whole days, never negative', () => {
    expect(daysToExpiry(86_400 * 10 + 5, 0)).toBe(10);
    expect(daysToExpiry(100, 200)).toBe(0);
  });
});

const market = (over: Partial<PendleMarket>): PendleMarket => ({
  chainId: 1,
  market: '0x' + '1'.repeat(40),
  factory: '0x' + '2'.repeat(40),
  pt: '0x' + '3'.repeat(40),
  yt: '0x' + '4'.repeat(40),
  sy: '0x' + '5'.repeat(40),
  expiry: 2_000_000_000,
  expired: false,
  ptSymbol: 'PT-x',
  ptDecimals: 18,
  syName: 'SY x',
  yieldToken: null,
  yieldTokenSymbol: null,
  asset: { type: 0, address: '0x' + '6'.repeat(40), symbol: 'USDC', decimals: 18 },
  raw: { totalPt: '0', totalSy: '0', lastLnImpliedRate: '0', syExchangeRate: '0' },
  impliedRate: 0.05,
  ptPrice: 0.97,
  liquidityAsset: 200_000,
  liquidityUsd: 200_000,
  assetUsd: { price: 1, at: '2026-12-15T00:00:00.000Z', source: 'test' },
  ...over,
});

describe('pendleListing', () => {
  test('matured first, then unpriced, then the floor', () => {
    expect(pendleListing(market({ expired: true }), 100_000)).toBe('matured');
    expect(pendleListing(market({ liquidityUsd: null }), 100_000)).toBe('unpriced');
    expect(pendleListing(market({ liquidityUsd: 99_999 }), 100_000)).toBe('below-floor');
    expect(pendleListing(market({}), 100_000)).toBe('listed');
  });
});

describe('pendleSnapshotSchema', () => {
  test('a snapshot without `failed` (older rows) still parses', () => {
    const parsed = pendleSnapshotSchema.parse({
      fetchedAt: '2026-12-15T00:00:00.000Z',
      source: 'x',
      chains: [],
      markets: [market({})],
    });
    expect(parsed.markets).toHaveLength(1);
  });
});

test('the discovery seed covers every chain, with whole addresses and no duplicates', () => {
  for (const chainId of Object.keys(PENDLE_MARKET_FACTORIES)) {
    const seed = PENDLE_SEED[Number(chainId)]!;
    const markets = seed.known.map((k) => k.market);
    expect(markets.length).toBeGreaterThan(0);
    expect(markets.every((m) => /^0x[0-9a-f]{40}$/.test(m))).toBe(true);
    expect(new Set(markets).size).toBe(markets.length);
  }
});
