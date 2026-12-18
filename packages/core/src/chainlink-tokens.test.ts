import { describe, expect, test } from 'bun:test';
import {
  CHAINLINK_FRESH_MS,
  chainlinkCandidateKeys,
  chainlinkKeyFor,
  chainlinkTokenFallback,
  type ChainlinkTokenSnapshot,
} from './chainlink-tokens';
import { applyOraclePrices, morphoFallbackPrices, morphoPriceAsOf } from './morpho';

const USDC = '1:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const MONAD_USDC = '143:0x754704bc059f8c67012fed69bc8a327a5aafb603';
const CBBTC = '1:0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf';
const MONAD_CBBTC = '143:0xd18b7ec58cdf4876f6afebd3ed1730e4ce10414b';

const snap: ChainlinkTokenSnapshot = {
  readAt: '2026-12-18T14:30:00.000Z',
  block: '1',
  tokens: {
    [USDC]: { usd: 0.9998, updatedAt: '2026-12-17T15:00:00.000Z', pair: 'USDC / USD', feed: '0x1' },
    [CBBTC]: {
      usd: 88_000,
      updatedAt: '2026-12-16T00:00:00.000Z',
      pair: 'cbBTC / USD',
      feed: '0x2',
    },
  },
};

describe('chainlink token prices', () => {
  test('candidates are Ethereum keys only, lowercased and unique', () => {
    const k = chainlinkCandidateKeys(['1:0xABC0000000000000000000000000000000000001', MONAD_USDC]);
    expect(k).toContain('1:0xabc0000000000000000000000000000000000001');
    expect(k).toContain(USDC);
    expect(k.every((x) => x.startsWith('1:'))).toBe(true);
    expect(new Set(k).size).toBe(k.length);
  });

  test('other chains map to Ethereum by peg coin or explicit equivalent', () => {
    expect(chainlinkKeyFor(MONAD_USDC)).toBe(USDC);
    expect(chainlinkKeyFor(MONAD_CBBTC)).toBe(CBBTC);
    expect(chainlinkKeyFor('143:0x0000000000000000000000000000000000000001')).toBeNull();
  });

  test('a round inside the heartbeat is dated by the read; an older one by itself', () => {
    const f = chainlinkTokenFallback(snap, [MONAD_USDC, MONAD_CBBTC]);
    expect(f.get(USDC)).toEqual({
      price: 0.9998,
      at: '2026-12-18T14:30:00.000Z',
      source: 'Chainlink USDC/USD on Ethereum',
    });
    expect(f.get(MONAD_USDC)?.at).toBe('2026-12-18T14:30:00.000Z');
    // 62.5 hours old, past CHAINLINK_FRESH_MS: dated by the round, so it reads as stale.
    expect(Date.parse(snap.readAt) - Date.parse('2026-12-16T00:00:00Z')).toBeGreaterThan(
      CHAINLINK_FRESH_MS,
    );
    expect(f.get(MONAD_CBBTC)?.at).toBe('2026-12-16T00:00:00.000Z');
  });

  test('Chainlink wins over CoinGecko in the fallback map', () => {
    const spot = { coins: { 'usd-coin': { usd: 0.99, at: Date.parse('2026-12-18T14:00:00Z') } } };
    const f = morphoFallbackPrices(null, null, spot, snap);
    expect(f.get(USDC)?.source).toBe('Chainlink USDC/USD on Ethereum');
    expect(f.get(USDC)?.price).toBe(0.9998);
  });
});

describe('oracle-priced collateral', () => {
  const tokens = {
    '1:0xloan': {
      meta: { chain_id: 1, address: '0xloan', symbol: 'USDC', name: null, decimals: 6, tags: null },
      price: { address: '0xloan', price: 1, timestamp: '1797604200', provider: 'x' },
      priceSource: 'Chainlink USDC/USD on Ethereum',
      priceAt: '2026-12-18T14:30:00.000Z',
    },
    '1:0xcoll': {
      meta: {
        chain_id: 1,
        address: '0xcoll',
        symbol: 'wstETH',
        name: null,
        decimals: 18,
        tags: null,
      },
      price: { address: '0xcoll', price: 1000, timestamp: '1700000000', provider: 'defillama' },
    },
  };
  const market = (id: string, supply: string) => ({
    config: { chain_id: 1, market_id: id, loan_token: '0xLOAN', collateral_token: '0xCOLL' },
    state: { total_supply_assets: supply },
  });

  test('price() scaled by 1e(36 + loan - collateral decimals), from the largest market', () => {
    // 1 wstETH = 1700 USDC: 1700 * 10^(36 + 6 - 18).
    const big = 1700n * 10n ** 24n;
    const small = 1500n * 10n ** 24n;
    const r = applyOraclePrices(
      tokens,
      [market('0xa', '5000000'), market('0xb', '9000000000')],
      new Map([
        ['1:0xa', small],
        ['1:0xb', big],
      ]),
      '2026-12-18T14:52:00.000Z',
      '2026-12-15T00:00:00.000Z',
    );
    expect(r.refreshed).toBe(1);
    expect(r.tokens['1:0xcoll']!.price!.price).toBeCloseTo(1700);
    expect(r.tokens['1:0xcoll']!.priceAt).toBe('2026-12-18T14:30:00.000Z');
    expect(r.tokens['1:0xcoll']!.priceSource).toBe(
      'Morpho market oracle (wstETH in USDC) × Chainlink USDC/USD on Ethereum',
    );
    const asOf = morphoPriceAsOf(r.tokens, [market('0xb', '1')], '2026-12-15T00:00:00.000Z');
    expect(asOf.priceAsOf).toBe('2026-12-18T14:30:00.000Z');
  });

  test('empty markets and missing oracle reads change nothing', () => {
    const r = applyOraclePrices(
      tokens,
      [market('0xa', '0')],
      new Map([['1:0xa', 1n]]),
      '2026-12-18T14:52:00.000Z',
      'x',
    );
    expect(r.refreshed).toBe(0);
    expect(r.tokens['1:0xcoll']!.price!.price).toBe(1000);
  });
});
