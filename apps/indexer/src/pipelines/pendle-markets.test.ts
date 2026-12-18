import { describe, expect, test } from 'bun:test';
import { isUnserved, marketRow, mergeKnown, type MarketReads } from './pendle-markets';

const WAD = 10n ** 18n;
const LN_8PC = BigInt(Math.round(Math.log(1.08) * 1e18));
const NOW = 1_800_000_000;
const USDC = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';

const reads = (over: Partial<MarketReads> = {}): MarketReads => ({
  market: '0x1111111111111111111111111111111111111111',
  factory: '0x2222222222222222222222222222222222222222',
  expiry: NOW + 365 * 86_400,
  tokens: {
    sy: '0x3333333333333333333333333333333333333333',
    pt: '0x4444444444444444444444444444444444444444',
    yt: '0x5555555555555555555555555555555555555555',
  },
  // 1,000 PT and 500 SY at 1.1 USDC per SY, 6 decimals.
  storage: { totalPt: 1_000_000_000n, totalSy: 500_000_000n, lastLnImpliedRate: LN_8PC },
  sy: {
    exchangeRate: (11n * WAD) / 10n,
    assetType: 0,
    asset: USDC,
    assetDecimals: 6,
    yieldToken: '0x6666666666666666666666666666666666666666',
    name: 'SY test',
  },
  pt: { symbol: 'PT-test', decimals: 6 },
  assetSymbol: 'USDC',
  yieldTokenSymbol: 'tUSDC',
  ...over,
});

const prices = new Map([
  [`1:${USDC}`, { price: 1, at: '2026-12-15T00:00:00.000Z', source: 'CoinGecko USDC/USD' }],
  [
    '1:0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',
    { price: 3000, at: '2026-12-15T00:00:00.000Z', source: 'Chainlink ETH/USD' },
  ],
]);

describe('marketRow', () => {
  test('rate, PT price and liquidity from the raw reads', () => {
    const r = marketRow(1, reads(), NOW, prices);
    expect(r.impliedRate).toBeCloseTo(0.08, 10);
    expect(r.ptPrice).toBeCloseTo(1 / 1.08, 10);
    expect(r.liquidityAsset).toBeCloseTo(1000 / 1.08 + 550, 4);
    expect(r.liquidityUsd).toBeCloseTo(r.liquidityAsset!, 6);
    expect(r.expired).toBe(false);
  });

  test('matured: no rate, PT at par', () => {
    const r = marketRow(1, reads({ expiry: NOW - 1 }), NOW, prices);
    expect(r.expired).toBe(true);
    expect(r.impliedRate).toBeNull();
    expect(r.ptPrice).toBe(1);
  });

  test('no USD price held: liquidity in the asset only', () => {
    const r = marketRow(42161, reads(), NOW, prices);
    expect(r.liquidityAsset).not.toBeNull();
    expect(r.liquidityUsd).toBeNull();
    expect(r.assetUsd).toBeNull();
  });

  test('native ETH on Arbitrum takes the Ethereum WETH price; on Monad it is MON and unpriced', () => {
    const native = reads({
      sy: { ...reads().sy, asset: '0x0000000000000000000000000000000000000000', assetDecimals: 6 },
    });
    expect(marketRow(42161, native, NOW, prices).assetUsd?.price).toBe(3000);
    const mon = marketRow(143, native, NOW, prices);
    expect(mon.asset.symbol).toBe('MON');
    expect(mon.liquidityUsd).toBeNull();
  });

  test('MON takes the price of WMON from its Chainlink feed, and the source names the chain', () => {
    const native = reads({
      sy: { ...reads().sy, asset: '0x0000000000000000000000000000000000000000', assetDecimals: 6 },
    });
    const monad = new Map([
      [
        '143:0x3bd359c1119da7da1d913d1c4d2b7c461115433a',
        {
          price: 0.00845,
          at: '2026-12-18T14:30:00.000Z',
          source: 'Chainlink MON/USD (WMON is MON one for one) on Monad',
        },
      ],
    ]);
    expect(marketRow(143, native, NOW, monad).assetUsd?.source).toBe(
      'Chainlink MON/USD (WMON is MON one for one) on Monad',
    );
  });

  test('a DEX pool price keeps its pool in the source', () => {
    const asset = '0x2a8e1e676ec238d8a992307b495b45b3feaa5e86';
    const pool = new Map([
      [
        `1:${asset}`,
        {
          price: 0.99951,
          at: '2026-12-18T14:48:47.000Z',
          source: 'Curve OUSD/USDC pool 0x6d18e1a7faeb1f0467a77c0d293872ab685426dc on Ethereum',
        },
      ],
    ]);
    const r = marketRow(1, reads({ sy: { ...reads().sy, asset } }), NOW, pool);
    expect(r.assetUsd?.source).toMatch(/^Curve OUSD\/USDC pool 0x6d18/);
    expect(r.liquidityUsd).toBeCloseTo(r.liquidityAsset! * 0.99951, 6);
  });

  test('Pendle’s 18-decimal wrapper takes the price of the token it wraps', () => {
    const wrapper = '0x7777777777777777777777777777777777777777' as const;
    const r = marketRow(
      1,
      reads({
        sy: { ...reads().sy, asset: wrapper },
        assetSymbol: 'USDC-scaled18',
        wraps: { address: USDC, symbol: 'USDC' },
      }),
      NOW,
      prices,
    );
    expect(r.assetUsd?.price).toBe(1);
    expect(r.asset.wraps?.symbol).toBe('USDC');
  });

  test('decimals that do not line up, or an LP accounting asset: no liquidity figure', () => {
    expect(
      marketRow(1, reads({ pt: { symbol: 'PT', decimals: 18 } }), NOW, prices).liquidityAsset,
    ).toBeNull();
    expect(
      marketRow(1, reads({ sy: { ...reads().sy, assetType: 1 } }), NOW, prices).liquidityUsd,
    ).toBeNull();
  });
});

describe('mergeKnown', () => {
  test('adds new markets lowercased, keeps order, no duplicates', () => {
    const known = [{ market: '0xaa', factory: '0xf1' }];
    expect(
      mergeKnown(known, [
        { market: '0xAA', factory: '0xF1' },
        { market: '0xBB', factory: '0xF2' },
      ]),
    ).toEqual([
      { market: '0xaa', factory: '0xf1' },
      { market: '0xbb', factory: '0xf2' },
    ]);
  });
});

test('a batch the endpoint did not serve is told apart from a contract that reverts', () => {
  expect(isUnserved({ status: 'failure', error: { functionName: 'aggregate3' } })).toBe(true);
  expect(isUnserved({ status: 'failure', error: { functionName: 'yieldToken' } })).toBe(false);
  expect(isUnserved({ status: 'success', result: 1n })).toBe(false);
});
