import { describe, expect, test } from 'bun:test';
import {
  mergeNestHistory,
  nestChains,
  nestClosedDays,
  nestHeldSlugs,
  nestHeldUsd,
  nestOnchainTvl,
  nestRateCloses,
  nestSeries,
  nestWindowOnchain,
  PLUME_CHAIN_ID,
  toNestOnchain,
  type NestReads,
} from './nest';

describe('nestChains', () => {
  test('Plume first, known keys mapped, unknown keys dropped, Solana from the mint', () => {
    expect(
      nestChains({
        chain: { arc: {}, mainnet: {}, plume: {}, someday: {} },
        solana: { mintAddress: 'abc' },
      }),
    ).toEqual([PLUME_CHAIN_ID, 5042, 1, 501]);
  });
});

describe('nestSeries', () => {
  test('seconds to ms, oldest first, drops empty and non-positive, last value per day wins', () => {
    expect(
      nestSeries(
        [
          { day: 200, price: 1.2 },
          { day: 100, price: 1.1 },
          { day: 300, price: null },
          { day: 400, price: 0 },
          { day: 200, price: 1.25 },
        ],
        'price',
      ),
    ).toEqual([
      [100_000, 1.1],
      [200_000, 1.25],
    ]);
  });
});

describe('held Nest vaults', () => {
  test('only listed slugs, summed across chains', () => {
    const listed = new Set(['nest-opal-vault', 'nest-treasury-vault']);
    expect(
      nestHeldSlugs(
        { targetComposition: [{ slug: 'nest-opal-vault' }, { slug: 'other' }, { slug: null }] },
        listed,
      ),
    ).toEqual(['nest-opal-vault']);
    expect(
      nestHeldUsd(
        {
          data: {
            positions: {
              yieldAssets: [
                {
                  slug: 'nest-opal-vault',
                  tokens: [{ position: { value: 5 } }, { position: { value: 3 } }],
                },
                { slug: 'outside', tokens: [{ position: { value: 9 } }] },
              ],
            },
          },
        },
        new Set(['nest-opal-vault']),
      ),
    ).toEqual([{ slug: 'nest-opal-vault', usd: 8 }]);
  });

  test('nestClosedDays drops the still-open day of the read', () => {
    const d = 86_400_000;
    const t0 = Date.UTC(2026, 11, 10);
    const h: [number, number][] = [
      [t0, 1.141258],
      [t0 + d, 1.141257],
    ];
    expect(nestClosedDays(h, '2026-12-11T16:24:41.031Z')).toEqual([[t0, 1.141258]]);
    expect(nestClosedDays(h, '2026-12-12T00:10:00.000Z')).toEqual(h);
    expect(nestClosedDays(h, 'nope')).toEqual(h);
  });
});

const D = 86_400_000;
const T0 = Date.UTC(2026, 11, 10);
const sec = (ms: number) => ms / 1000;

describe('nestRateCloses', () => {
  test('rate in effect at the end of each UTC day, the newest rate for today', () => {
    const events = [
      { time: sec(T0 - D + 3_600_000), rate: 1.0 }, // before the window: sets the opening rate
      { time: sec(T0 + 18 * 3_600_000), rate: 1.002 },
      { time: sec(T0 + 20 * 3_600_000), rate: 1.001 }, // later the same day: this is the close
      { time: sec(T0 + 2 * D + 3_600_000), rate: 1.003 },
      { time: sec(T0 + 3 * D + 3_600_000), rate: 1.004 },
    ];
    const now = T0 + 3 * D + 2 * 3_600_000;
    expect(nestRateCloses(events, { from: T0, now })).toEqual([
      [T0, 1.001],
      [T0 + D, 1.001],
      [T0 + 2 * D, 1.003],
      [T0 + 3 * D, 1.004],
    ]);
  });

  test('an update after the read time is not counted for today', () => {
    const events = [
      { time: sec(T0 + 3_600_000), rate: 1.0 },
      { time: sec(T0 + 5 * 3_600_000), rate: 1.1 },
    ];
    expect(nestRateCloses(events, { from: T0, now: T0 + 2 * 3_600_000 })).toEqual([[T0, 1.0]]);
  });

  test('without an update before the window the series starts on the first update day', () => {
    const events = [{ time: sec(T0 + D + 60_000), rate: 1.0 }];
    expect(nestRateCloses(events, { from: T0, now: T0 + 2 * D })).toEqual([
      [T0 + D, 1.0],
      [T0 + 2 * D, 1.0],
    ]);
    expect(nestRateCloses([], { from: T0, now: T0 + D })).toEqual([]);
  });
});

describe('mergeNestHistory', () => {
  test('on-chain days win, older stored days are kept, nothing before keepFrom', () => {
    const stored: [number, number][] = [
      [T0 - D, 0.99],
      [T0, 1.0],
      [T0 + D, 1.01],
      [T0 + 2 * D, 1.02],
    ];
    const onchain: [number, number][] = [
      [T0 + D, 1.011],
      [T0 + 2 * D, 1.021],
    ];
    expect(mergeNestHistory(stored, onchain, T0)).toEqual([
      [T0, 1.0],
      [T0 + D, 1.011],
      [T0 + 2 * D, 1.021],
    ]);
    expect(mergeNestHistory(stored, [], T0 + D)).toEqual(stored.slice(2));
  });

  test('nestWindowOnchain: the window start must be on or after the first on-chain day', () => {
    const history: [number, number][] = [
      [T0, 1],
      [T0 + 30 * D, 1.01],
    ];
    expect(nestWindowOnchain({ history, historyOnchainFrom: T0 }, 30)).toBe(true);
    expect(nestWindowOnchain({ history, historyOnchainFrom: T0 + D }, 30)).toBe(false);
    expect(nestWindowOnchain({ history, historyOnchainFrom: null }, 30)).toBe(false);
  });
});

describe('toNestOnchain and TVL', () => {
  const reads: NestReads = {
    block: 1,
    readAt: '2026-12-18T14:26:47.000Z',
    family: 'hub',
    shareName: 'Nest FalconX CLO',
    shareSymbol: 'nFXCF',
    decimals: 6,
    totalSupply: 14_473_640_254_760n,
    rate: 1_054_797n,
    rateDecimals: 6,
    base: '0x222365EF19F7947e5484218551B56bb3965Aa7aF',
    baseSymbol: 'USDC',
    baseDecimals: 6,
    sharesLastUpdate: 16_003_903_463_134n,
    lastUpdate: 1_797_552_444,
    paused: false,
    tellerPaused: null,
    managementFee: 5_000,
    performanceFee: 50_000,
    hurdleRate: 0,
  };
  const usd = { price: 1, at: '2026-12-18T14:00:00.000Z', source: 'test' };

  test('hub: fees in 1e6, TVL from the global share count', () => {
    const o = toNestOnchain(reads, usd);
    expect(o.managementFee).toBe(0.005);
    expect(o.performanceFee).toBe(0.05);
    expect(o.plumeSupply).toBeCloseTo(14_473_640.25476, 5);
    expect(o.globalShares).toBeCloseTo(16_003_903.463134, 5);
    expect(o.base.address).toBe('0x222365ef19f7947e5484218551b56bb3965aa7af');
    expect(o.lastRateUpdate).toBe('2026-12-18T00:07:24.000Z');
    expect(nestOnchainTvl(o)).toBeCloseTo(16_003_903.463134 * 1.054797, 3);
    expect(nestOnchainTvl(toNestOnchain(reads, null))).toBeNull();
  });

  test('boring: fee in basis points, no global count, so no on-chain TVL', () => {
    const o = toNestOnchain(
      { ...reads, family: 'boring', managementFee: 50, performanceFee: null, hurdleRate: null },
      usd,
    );
    expect(o.managementFee).toBe(0.005);
    expect(o.performanceFee).toBeNull();
    expect(o.globalShares).toBeNull();
    expect(nestOnchainTvl(o)).toBeNull();
  });
});
