import { describe, expect, test } from 'bun:test';
import type { ChainlinkTokenSnapshot } from '@bearing/core';
import { quoteUsdOf, tokenTargets } from './token-dex-prices';

const RLUSD = '1:0x8292bb45bf1ee4d140127049757c2e0ff06317ed';
const EURCV = '1:0x5f7827fdeb7c20b443265fc2f40845b715385ff2';
const USR = '1:0x66a1e37c9b0eaddca17d3662d6c05f4decf3e110';
const EURE = '42161:0x0c06ccf38114ddfc35e07427b9424adcca9f44f8';
const USDC = '1:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const WETH = '1:0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
const NATIVE = '0x0000000000000000000000000000000000000000';

const chainlink: ChainlinkTokenSnapshot = {
  readAt: '2026-12-18T14:30:00.000Z',
  block: '1',
  tokens: {
    [RLUSD]: {
      usd: 0.99996,
      updatedAt: '2026-12-18T05:21:23.000Z',
      pair: 'RLUSD / USD',
      feed: '0x1',
    },
    [USDC]: {
      usd: 0.99977,
      updatedAt: '2026-12-18T14:10:11.000Z',
      pair: 'USDC / USD',
      feed: '0x2',
    },
  },
};

describe('token DEX targets', () => {
  const t = tokenTargets(chainlink, [
    `1:${NATIVE}`,
    WETH,
    '1:0xDA67B4284609D2D48E5D10CFAC411572727DC1ED',
  ]);
  const keys = [...t.values()].flat().map((x) => x.key);

  test('tokens Chainlink prices, quote tokens, native and reference-priced tokens are not looked up', () => {
    expect(keys).not.toContain(RLUSD);
    expect(keys).not.toContain(USDC);
    expect(keys).not.toContain(WETH);
    expect(keys.some((k) => k.endsWith(NATIVE))).toBe(false);
  });

  test('stablecoins without a feed and Pendle assets are, per chain, lower-cased', () => {
    expect(keys).toContain(EURCV);
    expect(keys).toContain(USR);
    expect(keys).toContain(EURE);
    expect(keys).toContain('1:0xda67b4284609d2d48e5d10cfac411572727dc1ed');
    expect(t.get(42161)?.every((x) => x.chainId === 42161)).toBe(true);
  });
});

describe('quote token USD', () => {
  test('own row, else the Ethereum equivalent, with the pair named', () => {
    expect(quoteUsdOf(chainlink, 1, USDC.split(':')[1]!)).toEqual({
      usd: 0.99977,
      source: 'USDC/USD',
    });
    // Arbitrum's USDC is the same coin as Ethereum's by PEG_ASSETS.
    expect(quoteUsdOf(chainlink, 42161, '0xaf88d065e77c8cc2239327c5edb3a432268e5831')?.usd).toBe(
      0.99977,
    );
    expect(quoteUsdOf(chainlink, 1, '0xdead')).toBeNull();
  });
});
