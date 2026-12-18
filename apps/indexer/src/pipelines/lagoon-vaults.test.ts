import { describe, expect, test } from 'bun:test';
import { assetPrice } from './lagoon-vaults';

const USDC = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const RETH = '0xae78736cd615f374d3085123a210448e74fc6393';
const prices = new Map([
  [`1:${USDC}`, { price: 0.9997, at: '2026-12-18T13:00:00Z', source: 'Chainlink USDC/USD' }],
  [
    '1:0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',
    { price: 1421.3, at: '2026-12-18T13:00:00Z', source: 'Chainlink ETH/USD' },
  ],
]);

describe('assetPrice', () => {
  test('the fallback map first', () => {
    expect(assetPrice(1, USDC.toUpperCase().replace('0X', '0x'), prices, null, 1)).toEqual({
      price: 0.9997,
      source: 'Chainlink USDC/USD',
      at: '2026-12-18T13:00:00Z',
    });
  });
  test('rETH at its exchange rate times ETH', () => {
    const p = assetPrice(1, RETH, prices, 1_178_000_000_000_000_000n, 1633);
    expect(p.price).toBeCloseTo(1.178 * 1421.3, 6);
    expect(p.source).toMatch(/^rETH exchange rate .* Chainlink ETH\/USD$/);
  });
  test("Lagoon's own price, named, when nothing else prices the asset", () => {
    expect(assetPrice(1, '0x06ea', prices, null, 44000)).toEqual({
      price: 44000,
      source: 'Lagoon API',
      at: null,
    });
    expect(assetPrice(1, '0x06ea', prices, null, null).price).toBeNull();
  });
});
