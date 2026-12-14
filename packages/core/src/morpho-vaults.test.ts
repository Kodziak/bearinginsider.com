import { describe, expect, test } from 'bun:test';
import {
  ZERO_ADDRESS,
  allocationShares,
  buildCuratorIndex,
  capToNumber,
  historyPoints,
  matchCurator,
  mergeVaultHistory,
  thinToMonthly,
  vaultHistoryPoints,
  rayToNumber,
  tvlHistoryPoints,
  unitsToNumber,
  wadToRatio,
} from './morpho-vaults';

describe('unit conversion', () => {
  test('wad to ratio', () => {
    expect(wadToRatio('50000000000000000')).toBe(0.05);
    expect(wadToRatio('0')).toBe(0);
    expect(wadToRatio(null)).toBeNull();
  });

  test('ray to a decimal share price', () => {
    expect(rayToNumber('1057042467766578163163161235')).toBeCloseTo(1.057042467766578, 11);
    expect(rayToNumber(null)).toBeNull();
  });

  test('asset amounts respect decimals and stay exact for big values', () => {
    expect(unitsToNumber('12906007254', 6)).toBeCloseTo(12906.007254, 6);
    expect(unitsToNumber('3039870186002350472943', 18)).toBeCloseTo(3039.87018600235, 9);
    expect(unitsToNumber('822753137627178983772404', 18)).toBeCloseTo(822753.137627179, 6);
    expect(unitsToNumber('1', 18)).toBe(0);
    expect(unitsToNumber('-1500000', 6)).toBe(-1.5);
    expect(unitsToNumber(null, 6)).toBe(0);
  });

  test('"no cap" values become null', () => {
    expect(capToNumber('340282366920938463463374607431768211455', 18)).toBeNull();
    expect(capToNumber('20000000000000000000000', 18)).toBe(20000);
    expect(capToNumber('0', 18)).toBe(0);
    expect(capToNumber(null, 18)).toBeNull();
  });
});

describe('curator matching', () => {
  const index = buildCuratorIndex([
    {
      curator_id: 'gauntlet',
      name: 'Gauntlet',
      image_url: 'https://x/g.png',
      verified: true,
      addresses: [{ chain_id: 1, curator_address: '0x9E33faAE38ff641094fa68c65c2cE600b3410585' }],
    },
    {
      curator_id: 'nobody',
      name: 'Nobody',
      verified: false,
      addresses: [{ chain_id: 1, curator_address: '0x1111111111111111111111111111111111111111' }],
    },
  ]);

  test('matches the curator address case-insensitively on the right chain', () => {
    const hit = matchCurator(index, 1, { curator: '0x9e33faae38ff641094fa68c65c2ce600b3410585' });
    expect(hit?.id).toBe('gauntlet');
    expect(
      matchCurator(index, 42161, { curator: '0x9E33faAE38ff641094fa68c65c2cE600b3410585' }),
    ).toBeNull();
  });

  test('falls back to the owner when the curator is null or the zero address', () => {
    const owner = '0x9E33faAE38ff641094fa68c65c2cE600b3410585';
    expect(matchCurator(index, 1, { curator: ZERO_ADDRESS, owner })?.id).toBe('gauntlet');
    expect(matchCurator(index, 1, { curator: null, owner })?.id).toBe('gauntlet');
  });

  test('does not fall back to the owner when a curator is set', () => {
    const owner = '0x9E33faAE38ff641094fa68c65c2cE600b3410585';
    expect(
      matchCurator(index, 1, { curator: '0x2222222222222222222222222222222222222222', owner }),
    ).toBeNull();
  });

  test('unverified curators never match', () => {
    expect(
      matchCurator(index, 1, { curator: '0x1111111111111111111111111111111111111111' }),
    ).toBeNull();
  });
});

describe('allocations and history', () => {
  test('shares over the listed total', () => {
    expect(allocationShares([75, 25])).toEqual([0.75, 0.25]);
  });

  test('shares over an explicit total, and zero total', () => {
    expect(allocationShares([50], 200)).toEqual([0.25]);
    expect(allocationShares([0, 0])).toEqual([0, 0]);
  });

  test('history drops null prices, converts to ms and sorts', () => {
    const rows = [
      { timestamp: 200, share_price_ray: '1010000000000000000000000000' },
      { timestamp: 100, share_price_ray: null },
      { timestamp: 50, share_price_ray: '1000000000000000000000000000' },
    ];
    expect(historyPoints(rows)).toEqual([
      [50_000, 1],
      [200_000, 1.01],
    ]);
  });
});

describe('tvl history', () => {
  test('total_assets to asset units, ms, sorted; skips missing values', () => {
    const rows = [
      { timestamp: 1788480000, total_assets: '69303540442313' },
      { timestamp: 1788393600, total_assets: '69259982627764' },
      { timestamp: 1788566400, total_assets: null },
      { timestamp: 1788652800 },
    ];
    expect(tvlHistoryPoints(rows, 6)).toEqual([
      [1788393600000, 69259982.627764],
      [1788480000000, 69303540.442313],
    ]);
  });

  test('18-decimal assets', () => {
    expect(tvlHistoryPoints([{ timestamp: 1, total_assets: '1500000000000000000' }], 18)).toEqual([
      [1000, 1.5],
    ]);
  });
});

describe('long vault history', () => {
  test('maps rows to [ms, assets, price] and drops rows without total_assets', () => {
    const pts = vaultHistoryPoints(
      [
        {
          timestamp: 200,
          total_assets: '2500000',
          share_price_ray: '1050000000000000000000000000',
        },
        { timestamp: 100, total_assets: '1000000', share_price_ray: null },
        { timestamp: 150, total_assets: null },
      ],
      6,
    );
    expect(pts).toEqual([
      [100_000, 1, null],
      [200_000, 2.5, 1.05],
    ]);
  });

  test('monthly points are kept only before the first weekly point', () => {
    const weekly: [number, number, number | null][] = [
      [300, 3, 1.3],
      [400, 4, 1.4],
    ];
    const monthly: [number, number, number | null][] = [
      [100, 1, 1.1],
      [200, 2, 1.2],
      [300, 3, 1.3],
      [350, 3.5, 1.35],
    ];
    expect(mergeVaultHistory(weekly, monthly).map((p) => p[0])).toEqual([100, 200, 300, 400]);
    expect(mergeVaultHistory([], monthly)).toHaveLength(4);
  });

  test('daily points thin to the last point of each UTC month', () => {
    const d = (m: number, day: number) => Date.UTC(2026, m, day);
    const pts: [number, number, number | null][] = [
      [d(0, 1), 1, 1],
      [d(0, 31), 2, 1],
      [d(1, 10), 3, 1],
      [d(1, 11), 4, 1],
      [d(3, 5), 5, 1],
    ];
    expect(thinToMonthly(pts).map((p) => p[1])).toEqual([2, 4, 5]);
  });
});
