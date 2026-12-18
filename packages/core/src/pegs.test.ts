import { describe, expect, test } from 'bun:test';
import {
  PEG_ASSETS,
  PEG_COINS,
  SPOT_COIN_IDS,
  SPOT_ONLY_ASSETS,
  SPOT_ONLY_COINS,
  parseMarketChart,
  parseSimplePrice,
  pegCoinOf,
  pegStats,
} from './pegs';

describe('parseMarketChart', () => {
  test('parses price points', () => {
    expect(
      parseMarketChart({
        prices: [
          [1, 0.99981234567],
          [2, 1.0001],
        ],
      }),
    ).toEqual([
      [1, 0.9998123],
      [2, 1.0001],
    ]);
  });
  test('throws on drift', () => {
    expect(() => parseMarketChart({})).toThrow();
    expect(() => parseMarketChart({ prices: [] })).toThrow();
    expect(() => parseMarketChart({ prices: [[1, 'x']] })).toThrow();
    expect(() => parseMarketChart({ prices: [[1, 0]] })).toThrow();
  });
});

describe('pegStats', () => {
  test('finds extremes and the latest price', () => {
    const s = pegStats(
      [
        [1, 1],
        [2, 0.995],
        [3, 1.002],
        [4, 0.9999],
      ],
      [
        [10, 0.99],
        [20, 1.01],
      ],
    );
    expect(s.price).toBe(0.9999);
    expect(s.at).toBe(4);
    expect(s.low).toEqual({ price: 0.995, at: 2 });
    expect(s.high).toEqual({ price: 1.002, at: 3 });
    expect(s.yearLow).toEqual({ price: 0.99, at: 10 });
    expect(s.yearHigh).toEqual({ price: 1.01, at: 20 });
  });
});

describe('PEG_ASSETS', () => {
  test('every address maps to a known coin and is lowercase', () => {
    for (const [k, id] of Object.entries(PEG_ASSETS)) {
      expect(PEG_COINS[id]).toBeDefined();
      expect(k).toBe(k.toLowerCase());
    }
  });
  test('looks up case-insensitively', () => {
    expect(pegCoinOf(1, '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48')).toBe('usd-coin');
    expect(pegCoinOf(1, '0x0000000000000000000000000000000000000001')).toBeNull();
  });
});

describe('spot prices', () => {
  test('parseSimplePrice keeps priced coins, in ms, and drops the rest', () => {
    const r = parseSimplePrice({
      'usd-coin': { usd: 0.9995, last_updated_at: 1797601557 },
      tether: { usd: 0, last_updated_at: 1797601557 },
      dai: { usd: 1 },
    });
    expect(r.coins).toEqual({ 'usd-coin': { usd: 0.9995, at: 1797601557000 } });
    expect(() => parseSimplePrice({})).toThrow();
  });

  test('every spot-only address maps to a listed coin, and the fetch asks for all of them', () => {
    for (const id of Object.values(SPOT_ONLY_ASSETS)) expect(SPOT_ONLY_COINS[id]).toBeDefined();
    for (const id of [...Object.keys(PEG_COINS), ...Object.keys(SPOT_ONLY_COINS)])
      expect(SPOT_COIN_IDS).toContain(id);
  });
});
