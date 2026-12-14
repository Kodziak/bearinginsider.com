import { describe, expect, test } from 'bun:test';
import { PEG_ASSETS, PEG_COINS, parseMarketChart, pegCoinOf, pegStats } from './pegs';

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
