import { describe, expect, test } from 'bun:test';
import {
  kaminoDailyPoints,
  kaminoHistoryPointSchema,
  kaminoHistoryStart,
  kaminoListItemSchema,
  kaminoMergeDaily,
  kaminoMetricsSchema,
  kaminoRealisedApy,
  kaminoReserveSchema,
  kaminoSnapshotSchema,
  kaminoTvlUsd,
  kaminoUsdSymbol,
  kaminoVaultSchema,
  toKaminoVault,
  type KaminoReserveInfo,
} from './kamino';

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const item = kaminoListItemSchema.parse({
  address: 'B5pjfZAiKjyUEuqB2694NHrsjcaM67uuJaWqjzTVtzR6',
  programId: 'KvauGMspG5k6rtzrqqn7WNn3oZdyKqLKwK2XWQ8FLjd',
  state: {
    name: 'Example USDC',
    tokenMint: USDC,
    tokenMintDecimals: 6,
    sharesMint: 'Shares1',
    performanceFeeBps: 500,
    managementFeeBps: 0,
    vaultAdminAuthority: 'Admin1',
    creationTimestamp: 1771118565,
    vaultAllocationStrategy: [{ reserve: 'ResA' }, { reserve: 'ResB' }],
  },
});
const metrics = kaminoMetricsSchema.parse({
  apy: '0.08',
  apy30d: '0.0784',
  apyIncentives: '0',
  apyFarmRewards: '0.029',
  apyReservesIncentives: '0.00004',
  tokensInvestedUsd: '900000.5',
  tokensAvailableUsd: '100000',
  tokensPerShare: '1.0274',
  numberOfHolders: 12,
});
const pt = (ts: string, tps: string, reserves?: unknown) =>
  kaminoHistoryPointSchema.parse({ timestamp: ts, tvl: '1000000', tokensPerShare: tps, reserves });

describe('kamino', () => {
  test('maps only listed mints to a USD symbol', () => {
    expect(kaminoUsdSymbol(USDC)).toBe('USDC');
    expect(kaminoUsdSymbol('So11111111111111111111111111111111111111112')).toBeNull();
  });

  test('tvl is invested plus available', () => {
    expect(kaminoTvlUsd(metrics)).toBeCloseTo(1_000_000.5);
    expect(kaminoTvlUsd({})).toBeNull();
  });

  test('daily points keep the first of each day, hourly or daily', () => {
    const days = kaminoDailyPoints([
      pt('2026-12-02T01:00:00.000Z', '1.02'),
      pt('2026-12-01T00:00:00.000Z', '1.00'),
      pt('2026-12-01T05:00:00.000Z', '1.01'),
      pt('2026-12-02T00:00:00.000Z', '0'),
    ]);
    expect(days.map((d) => [d.day, d.tokensPerShare])).toEqual([
      ['2026-12-01', 1.0],
      ['2026-12-02', 1.02],
    ]);
  });

  test('merge lets fresh points win and history start overlaps three days', () => {
    const prev = [
      { day: '2026-12-01', tokensPerShare: 1, tvlUsd: null },
      { day: '2026-12-05', tokensPerShare: 1.1, tvlUsd: null },
    ];
    const merged = kaminoMergeDaily(prev, [{ day: '2026-12-05', tokensPerShare: 1.2, tvlUsd: 5 }]);
    expect(merged.at(-1)?.tokensPerShare).toBe(1.2);
    expect(kaminoHistoryStart(prev, Date.parse('2026-12-06T00:00:00Z'))).toBe('2026-12-02');
    expect(kaminoHistoryStart(undefined, Date.parse('2026-12-06T00:00:00Z'))).toBe('2026-09-07');
  });

  test('realised apy compounds share growth over the window and needs 7 days', () => {
    const days = [
      { day: '2026-11-06', tokensPerShare: 1, tvlUsd: null },
      { day: '2026-12-06', tokensPerShare: 1.005, tvlUsd: null },
    ];
    const r = kaminoRealisedApy(days)!;
    expect(r.days).toBe(30);
    expect(r.apy).toBeCloseTo(1.005 ** (365 / 30) - 1, 8);
    expect(kaminoRealisedApy(days.slice(1))).toBeNull();
    expect(kaminoRealisedApy([])).toBeNull();
  });

  test('toKaminoVault builds a row that passes the snapshot schema', () => {
    const reserves = new Map<string, KaminoReserveInfo>([
      [
        'ResA',
        {
          market: 'Main Market',
          reserve: kaminoReserveSchema.parse({
            reserve: 'ResA',
            liquidityToken: 'USDC',
            totalSupplyUsd: '1000',
            totalBorrowUsd: '800',
            maxLtv: '0.8',
            borrowApy: '0.1',
          }),
        },
      ],
    ]);
    const days = [
      { day: '2026-11-06', tokensPerShare: 1, tvlUsd: 1 },
      { day: '2026-12-06', tokensPerShare: 1.006, tvlUsd: 1 },
    ];
    const v = toKaminoVault(item, metrics, {
      reserves,
      days,
      latestPointAt: '2026-12-06T00:00:00.000Z',
      reserveRows: pt('2026-12-06T00:00:00.000Z', '1', [
        { pubkey: 'ResA', supplyApy: '0.08', rewardsApy: '0', allocationRatio: '0.9' },
        { pubkey: 'ResB', supplyApy: '0.01', rewardsApy: '0', allocationRatio: '0.00001' },
      ]).reserves,
    });
    expect(kaminoVaultSchema.safeParse(v).success).toBe(true);
    expect(v.asset.symbol).toBe('USDC');
    expect(v.performanceFee).toBeCloseTo(0.05);
    expect(v.managementFee).toBe(0);
    expect(v.incentives.farm).toBeCloseTo(0.029);
    expect(v.allocations).toHaveLength(1);
    expect(v.allocations[0]).toMatchObject({
      market: 'Main Market',
      token: 'USDC',
      utilization: 0.8,
    });
    expect(v.spark).toEqual([1, 1.006]);
    expect(v.address).toBe('B5pjfZAiKjyUEuqB2694NHrsjcaM67uuJaWqjzTVtzR6');
    const snap = kaminoSnapshotSchema.safeParse({
      fetchedAt: '2026-12-06T00:00:00Z',
      floorUsd: 100000,
      vaults: [v],
      excluded: {
        nonUsd: { vaults: 0, mints: {} },
        belowFloor: { vaults: 0, tvlUsd: 0 },
        unpriced: 0,
        failed: 0,
      },
      listed: 1,
      marketsOk: true,
      historyOk: true,
    });
    expect(snap.success).toBe(true);
  });
});
