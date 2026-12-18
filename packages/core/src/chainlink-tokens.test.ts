import { afterAll, beforeAll, describe, expect, setSystemTime, test } from 'bun:test';
import {
  CHAINLINK_FRESH_MS,
  chainlinkCandidateKeys,
  chainlinkKeyFor,
  chainlinkTokenFallback,
  type ChainlinkTokenSnapshot,
} from './chainlink-tokens';
import { applyOraclePrices, morphoFallbackPrices, morphoPriceAsOf } from './morpho';
import { CHAINLINK_DIRECT_FEEDS } from './chainlink-tokens';
import { PEG_ASSETS } from './pegs';
import {
  tokenDexFallback,
  tokenDexLabel,
  type TokenDexPrice,
  type TokenDexSnapshot,
} from './token-dex-prices';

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

  test('a CoinGecko price minutes newer than a fresh Chainlink read does not take its place', () => {
    const spot = { coins: { 'usd-coin': { usd: 0.99, at: Date.parse('2026-12-18T14:35:00Z') } } };
    const f = morphoFallbackPrices(null, null, spot, snap);
    expect(f.get(USDC)?.source).toBe('Chainlink USDC/USD on Ethereum');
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

const EURCV = '1:0x5f7827fdeb7c20b443265fc2f40845b715385ff2';
const MUSD = '143:0xaca92e438df0b2401ff60da7e4337b687a2435da';
const NOW = Date.parse('2026-12-18T15:00:00Z');

const dexPrice = (over: Partial<TokenDexPrice> = {}): TokenDexPrice => ({
  usd: 1.0681,
  symbol: 'EURCV',
  chainId: 1,
  dex: 'uniswap-v3',
  pool: '0x1f195908f2ee7a6fc15d33b30c82298f568e805c',
  fee: 500,
  quoteSymbol: 'USDC',
  quoteAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  quotePrice: 1.0684,
  quoteUsd: 0.9997,
  quoteUsdSource: 'USDC/USD',
  quoteBalance: 1_519_481,
  tokenBalance: 1_606_760,
  block: 26_657_931,
  at: '2026-12-18T14:48:47.000Z',
  ...over,
});
const dexSnap = (prices: Record<string, TokenDexPrice>): TokenDexSnapshot => ({
  readAt: '2026-12-18T14:49:00.000Z',
  chains: { '1': { block: 26_657_931, blockTime: '2026-12-18T14:48:47.000Z' } },
  failed: [],
  prices,
});

describe('direct Chainlink feeds', () => {
  test('every direct feed is a plain "X / USD" feed bound to a token on its own chain', () => {
    for (const [key, f] of Object.entries(CHAINLINK_DIRECT_FEEDS)) {
      expect(key.startsWith(`${f.chainId}:0x`)).toBe(true);
      expect(f.pair).toMatch(/ \/ USD$/);
      expect(f.feed).toMatch(/^0x[0-9a-fA-F]{40}$/);
    }
    // Every peg-asset token with a direct feed is a token we price by address.
    for (const key of Object.keys(CHAINLINK_DIRECT_FEEDS))
      if (key in PEG_ASSETS) expect(PEG_ASSETS[key]).toBeTruthy();
  });

  test('a token on another chain takes its own feed, labelled with that chain', () => {
    const withMonad: ChainlinkTokenSnapshot = {
      ...snap,
      tokens: {
        ...snap.tokens,
        [MUSD]: {
          chainId: 143,
          usd: 0.9998,
          updatedAt: '2026-12-18T14:33:52.000Z',
          pair: 'MUSD / USD',
          feed: '0x78470CDDC272E0540757fFbd5160D7877a060681',
        },
      },
    };
    const f = chainlinkTokenFallback(withMonad, [MUSD]);
    expect(f.get(MUSD)?.source).toBe('Chainlink MUSD/USD on Monad');
    expect(f.get(MUSD)?.at).toBe('2026-12-18T14:30:00.000Z');
  });
});

describe('DEX pool prices in the fallback map', () => {
  // morphoFallbackPrices judges a pool snapshot's age against the clock.
  beforeAll(() => setSystemTime(new Date(NOW)));
  afterAll(() => setSystemTime());

  test('label names the pool and chain; a EURC quote names its Chainlink pair', () => {
    expect(tokenDexLabel(dexPrice())).toBe(
      'Uniswap v3 EURCV/USDC pool 0x1f195908f2ee7a6fc15d33b30c82298f568e805c on Ethereum',
    );
    expect(
      tokenDexLabel(
        dexPrice({
          dex: 'curve',
          symbol: 'EUROP',
          quoteSymbol: 'EURC',
          quoteUsdSource: 'EURC/USD',
        }),
      ),
    ).toBe(
      'Curve EUROP/EURC pool 0x1f195908f2ee7a6fc15d33b30c82298f568e805c on Ethereum × Chainlink EURC/USD',
    );
  });

  test('a pool price replaces CoinGecko where no feed exists', () => {
    const spot = { coins: { 'societe-generale-forge-eurcv': { usd: 1.07, at: NOW } } };
    const f = morphoFallbackPrices(null, null, spot, snap, [], dexSnap({ [EURCV]: dexPrice() }));
    expect(f.get(EURCV)?.source).toMatch(/^Uniswap v3 EURCV\/USDC pool 0x1f19/);
    expect(f.get(EURCV)?.price).toBe(1.0681);
    expect(f.get(EURCV)?.at).toBe('2026-12-18T14:48:47.000Z');
  });

  test('Chainlink outranks a pool even when the pool read is newer, until the round is stale', () => {
    const key = USDC;
    // Round dated by the read (fresh): wins over a pool read 18 minutes later.
    const fresh = morphoFallbackPrices(null, null, null, snap, [], dexSnap({ [key]: dexPrice() }));
    expect(fresh.get(key)?.source).toBe('Chainlink USDC/USD on Ethereum');
    // A round past the longest heartbeat before the pool read loses to the pool.
    const stale: ChainlinkTokenSnapshot = {
      ...snap,
      readAt: '2026-12-21T00:00:00.000Z',
      tokens: {
        [USDC]: {
          usd: 0.9998,
          updatedAt: '2026-12-16T15:00:00.000Z',
          pair: 'USDC / USD',
          feed: '0x1',
        },
      },
    };
    const g = morphoFallbackPrices(null, null, null, stale, [], dexSnap({ [key]: dexPrice() }));
    expect(g.get(key)?.source).toMatch(/^Uniswap v3/);
  });

  test('a snapshot or a price older than three hours is not used', () => {
    const old = dexSnap({ [EURCV]: dexPrice() });
    expect(tokenDexFallback(old, Date.parse('2026-12-18T18:00:00Z')).size).toBe(0);
    expect(tokenDexFallback(old, Date.parse('2026-12-18T16:00:00Z')).size).toBe(1);
    const oldPrice = dexSnap({ [EURCV]: dexPrice({ at: '2026-12-18T10:00:00.000Z' }) });
    expect(tokenDexFallback(oldPrice, NOW).size).toBe(0);
    expect(tokenDexFallback(null, NOW).size).toBe(0);
  });
});
