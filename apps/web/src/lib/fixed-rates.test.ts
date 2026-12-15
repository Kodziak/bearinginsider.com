import { describe, expect, test } from 'bun:test';
import type { PendleMarket, PendleSnapshot } from '@bearing/core';
import {
  filterFixedRates,
  fixedRateHref,
  fixedRateId,
  fixedRateRows,
  listingCounts,
  markFallback,
  parseFixedRateId,
  parseFixedRateQuery,
} from './fixed-rates';

const BLOCK = '2026-12-15T12:00:00.000Z';
const blockSec = Date.parse(BLOCK) / 1000;

const market = (over: Partial<PendleMarket>): PendleMarket => ({
  chainId: 1,
  market: '0x' + 'a'.repeat(40),
  factory: '0x' + '2'.repeat(40),
  pt: '0x' + '3'.repeat(40),
  yt: '0x' + '4'.repeat(40),
  sy: '0x' + '5'.repeat(40),
  expiry: blockSec + 90 * 86_400 + 100,
  expired: false,
  ptSymbol: 'PT-sUSDe-26MAR2027',
  ptDecimals: 18,
  syName: 'SY sUSDe',
  yieldToken: '0x' + 'B'.repeat(40),
  yieldTokenSymbol: 'sUSDe',
  asset: { type: 0, address: '0x' + '6'.repeat(40), symbol: 'USDe', decimals: 18 },
  raw: { totalPt: '0', totalSy: '0', lastLnImpliedRate: '0', syExchangeRate: '0' },
  impliedRate: 0.07,
  ptPrice: 0.98,
  liquidityAsset: 5_000_000,
  liquidityUsd: 5_000_000,
  assetUsd: { price: 1, at: '2026-12-15T11:00:00.000Z', source: 'test' },
  ...over,
});

const snapshot = (markets: PendleMarket[]): PendleSnapshot => ({
  fetchedAt: BLOCK,
  source: 'test',
  chains: [
    { chainId: 1, blockNumber: 1, blockTime: BLOCK, scannedTo: 1, known: [] },
    { chainId: 143, blockNumber: 1, blockTime: BLOCK, scannedTo: 1, known: [] },
  ],
  markets,
});

describe('fixedRateRows', () => {
  const s = snapshot([
    market({}),
    market({ market: '0x' + 'c'.repeat(40), expired: true, impliedRate: null }),
    market({ market: '0x' + 'd'.repeat(40), liquidityUsd: null }),
    market({ market: '0x' + 'e'.repeat(40), liquidityUsd: 50_000 }),
  ]);
  const tracked = new Map([[`1:${'0x' + 'b'.repeat(40)}`, { slug: 'x', name: 'Staked USDe' }]]);

  test('only active, priced markets at or above the floor are listed', () => {
    expect(fixedRateRows(s, null, tracked).map((r) => r.market.market)).toEqual([
      '0x' + 'a'.repeat(40),
    ]);
  });

  test('spread is fixed rate minus the T-bill APY in pp; days left from the block', () => {
    const [row] = fixedRateRows(s, { apy: 0.04, date: '2026-12-12' }, tracked);
    expect(row!.spreadPp).toBeCloseTo(3, 10);
    expect(row!.daysLeft).toBe(90);
    expect(fixedRateRows(s, null, tracked)[0]!.spreadPp).toBeNull();
  });

  test('links the tracked product by yield token address, case-insensitive', () => {
    expect(fixedRateRows(s, null, tracked)[0]!.tracked?.slug).toBe('x');
  });

  test('liquidity is dated by the older of block and price', () => {
    expect(fixedRateRows(s, null, tracked)[0]!.liquidityAt).toBe('2026-12-15T11:00:00.000Z');
  });

  test('listing counts add up', () => {
    expect(listingCounts(s)).toEqual({
      listed: 1,
      belowFloor: 1,
      unpriced: 1,
      matured: 1,
      active: 3,
    });
  });
});

describe('filters and URLs', () => {
  test('unknown values fall back to defaults', () => {
    expect(parseFixedRateQuery({ chain: 'solana', sort: 'apy' })).toEqual({
      chain: null,
      asset: null,
      sort: 'rate',
    });
  });

  test('href round-trips and leaves defaults out', () => {
    const q = parseFixedRateQuery({ chain: 'monad', asset: 'USDC', sort: 'expiry' });
    expect(fixedRateHref(q)).toBe('/fixed-rates?chain=monad&asset=USDC&sort=expiry');
    expect(fixedRateHref({ chain: null, asset: null, sort: 'rate' })).toBe('/fixed-rates');
  });

  test('chain and asset filter, sort by rate', () => {
    const s = snapshot([
      market({ impliedRate: 0.05 }),
      market({ market: '0x' + 'f'.repeat(40), chainId: 143, impliedRate: 0.09 }),
    ]);
    const rows = fixedRateRows(s, null, new Map());
    expect(filterFixedRates(rows, parseFixedRateQuery({})).map((r) => r.fixedRate)).toEqual([
      0.09, 0.05,
    ]);
    expect(filterFixedRates(rows, parseFixedRateQuery({ chain: 'monad' }))).toHaveLength(1);
    expect(filterFixedRates(rows, parseFixedRateQuery({ asset: 'usde' }))).toHaveLength(2);
  });

  test('ids round-trip', () => {
    const id = fixedRateId({ chainId: 42161, market: '0x' + 'A'.repeat(40) });
    expect(id).toBe(`arbitrum-0x${'a'.repeat(40)}`);
    expect(parseFixedRateId(id)).toEqual({ chainId: 42161, market: '0x' + 'a'.repeat(40) });
    expect(parseFixedRateId('solana-0x1')).toBeNull();
  });
});

describe('markFallback', () => {
  const row = (underlying: string, symbol: string) =>
    ({ underlying, market: { asset: { symbol, address: '0xa' } } }) as Parameters<
      typeof markFallback
    >[0];
  test('only the asset the underlying is a form of', () => {
    expect(markFallback(row('siUSD', 'iUSD'))).toBe('0xa');
    expect(markFallback(row('strUSD', 'trUSD-scaled18'))).toBe('0xa');
    expect(markFallback(row('sUSD3', 'USDC'))).toBeNull();
  });
});
