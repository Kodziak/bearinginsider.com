import { describe, expect, test } from 'bun:test';
import fixture from './kamino-chain.fixture.json';
import { decodeKlendReserve, decodeKvault, kvaultHoldings, mintPrices } from './kamino-chain';
import {
  kaminoAppendDaily,
  kaminoDailyPoints,
  kaminoHistoryPointSchema,
  kaminoHistoryStart,
  kaminoMergeDaily,
  kaminoMetricsSchema,
  kaminoRealisedApy,
  kaminoSeriesSources,
  kaminoSnapshotSchema,
  kaminoUsdSymbol,
  kaminoVaultSchema,
  toKaminoVault,
  type KaminoChainRead,
} from './kamino';

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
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

const unzip = (b64: string) => new Uint8Array(Bun.zstdDecompressSync(Buffer.from(b64, 'base64')));
function chainRead(): KaminoChainRead {
  const state = decodeKvault(fixture.vault.address, unzip(fixture.vault.data))!;
  const reserves = new Map(
    fixture.reserves.map(
      (r) => [r.address, decodeKlendReserve(r.address, unzip(r.data))!] as const,
    ),
  );
  const at = { slot: fixture.slot, unix: fixture.blockTime };
  return {
    state,
    holdings: kvaultHoldings(state, reserves, at)!,
    reserves,
    marketNames: new Map([...reserves.values()].map((r) => [r.lendingMarket, 'Some Market'])),
    price: mintPrices(reserves.values(), fixture.blockTime).get(state.tokenMint) ?? null,
    sharesSupply: state.sharesIssued - 1000n,
    slot: fixture.slot,
    readAt: fixture.blockTime,
  };
}

describe('kamino', () => {
  test('maps only listed mints to a USD symbol', () => {
    expect(kaminoUsdSymbol(USDC)).toBe('USDC');
    expect(kaminoUsdSymbol('So11111111111111111111111111111111111111112')).toBeNull();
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

  test('a chain point is appended once per day and never overwrites a stored day', () => {
    const prev = [{ day: '2026-12-01', tokensPerShare: 1, tvlUsd: null }];
    const a = kaminoAppendDaily(prev, { day: '2026-12-01', tokensPerShare: 2, tvlUsd: 1 });
    expect(a).toBe(prev);
    const b = kaminoAppendDaily(prev, { day: '2026-12-02', tokensPerShare: 1.01, tvlUsd: 1 });
    expect(b.at(-1)).toEqual({ day: '2026-12-02', tokensPerShare: 1.01, tvlUsd: 1, src: 'chain' });
    expect(kaminoAppendDaily(b, { day: '2026-12-02', tokensPerShare: 1.02, tvlUsd: 1 })).toBe(b);
    expect(kaminoAppendDaily(prev, { day: '2026-12-03', tokensPerShare: 0, tvlUsd: 1 })).toBe(prev);
    expect(kaminoSeriesSources(b)).toEqual({ chainFrom: '2026-12-02', apiUntil: '2026-12-01' });
  });

  test('realised apy says whether both ends are chain reads, and 1d/7d need that exact day', () => {
    const days = Array.from({ length: 31 }, (_, i) => ({
      day: new Date(Date.parse('2026-11-06') + i * 86_400_000).toISOString().slice(0, 10),
      tokensPerShare: 1 + i * 0.0001,
      tvlUsd: null,
      src: i < 10 ? ('api' as const) : ('chain' as const),
    }));
    const r = kaminoRealisedApy(days)!;
    expect(r.onchain).toBe(false);
    expect(r.d1).toBeCloseTo((1.003 / 1.0029) ** 365 - 1, 8);
    expect(r.d7).toBeCloseTo((1.003 / 1.0023) ** (365 / 7) - 1, 8);
    expect(kaminoRealisedApy(days.map((d) => ({ ...d, src: 'chain' as const })))!.onchain).toBe(
      true,
    );
    const gap = days.filter((d) => d.day !== '2026-11-29');
    expect(kaminoRealisedApy(gap)!.d7).toBeNull();
  });

  test('a chain read late in its day counts the time actually elapsed', () => {
    const days = [
      {
        day: '2026-12-10',
        tokensPerShare: 1,
        tvlUsd: null,
        src: 'chain' as const,
        at: '2026-12-10T00:30:00.000Z',
      },
      {
        day: '2026-12-17',
        tokensPerShare: 1.001,
        tvlUsd: null,
        src: 'chain' as const,
        at: '2026-12-17T00:30:00.000Z',
      },
      {
        day: '2026-12-18',
        tokensPerShare: 1.0012,
        tvlUsd: null,
        src: 'chain' as const,
        at: '2026-12-18T12:30:00.000Z',
      },
    ];
    const r = kaminoRealisedApy(days)!;
    expect(r.days).toBeCloseTo(8.5, 6);
    expect(r.apy).toBeCloseTo(1.0012 ** (365 / 8.5) - 1, 8);
    expect(r.d1).toBeCloseTo((1.0012 / 1.001) ** (365 / 1.5) - 1, 8);
  });

  test('toKaminoVault builds a row from the chain read that passes the snapshot schema', () => {
    const c = chainRead();
    const days = [
      { day: '2026-11-18', tokensPerShare: 1, tvlUsd: 1 },
      { day: '2026-12-18', tokensPerShare: 1.006, tvlUsd: 1, src: 'chain' as const },
    ];
    const v = toKaminoVault(
      c,
      {
        metrics,
        at: '2026-12-18T15:00:00.000Z',
        reserveRows: pt('2026-12-18T00:00:00.000Z', '1', [
          { pubkey: c.state.allocations[0]!.reserve, rewardsApy: '0.01', allocationRatio: '0.5' },
        ]).reserves,
      },
      days,
    );
    expect(kaminoVaultSchema.safeParse(v).success).toBe(true);
    expect(v.name).toBe('Galaxy USDT');
    expect(v.asset.symbol).toBe('USDT');
    expect(v.managementFee).toBeCloseTo(0.0025);
    expect(v.performanceFee).toBe(0);
    expect(v.holders).toBe(12);
    expect(v.incentives.farm).toBeCloseTo(0.029);
    expect(v.api).toEqual({ at: '2026-12-18T15:00:00.000Z', carried: false });
    expect(v.tvlUsd).toBeCloseTo(c.holdings.aum * c.price!.usd, 4);
    expect(v.chain!.sharesIssued - v.chain!.sharesSupply!).toBeCloseTo(0.001, 9);
    const ratios =
      v.allocations.reduce((a, x) => a + x.ratio, 0) + v.chain!.tokenAvailable / v.chain!.aum;
    expect(ratios).toBeCloseTo(1, 6);
    expect(v.allocations.every((a) => a.market === 'Some Market' && a.ratesFrom === 'chain')).toBe(
      true,
    );
    expect(
      v.allocations.find((a) => a.reserve === c.state.allocations[0]!.reserve)?.rewardsApy,
    ).toBe(0.01);
    expect(v.series).toEqual({ chainFrom: '2026-12-18', apiUntil: '2026-11-18' });
    const snap = kaminoSnapshotSchema.safeParse({
      fetchedAt: '2026-12-18T15:00:00Z',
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
      apiOk: true,
      slot: fixture.slot,
      source: 'test',
    });
    expect(snap.success).toBe(true);
  });

  test('a failed API call carries the previous row and says so', () => {
    const c = chainRead();
    const prev = toKaminoVault(c, { metrics, at: '2026-12-18T14:00:00.000Z' }, []);
    const v = toKaminoVault(c, { metrics: null, at: '2026-12-18T15:00:00.000Z' }, [], {
      vault: prev,
      fetchedAt: '2026-12-18T14:00:00.000Z',
    });
    expect(v.holders).toBe(12);
    expect(v.incentives).toEqual(prev.incentives);
    expect(v.api).toEqual({ at: '2026-12-18T14:00:00.000Z', carried: true });
    const none = toKaminoVault(c, { metrics: null, at: '2026-12-18T15:00:00.000Z' }, []);
    expect(none.api).toEqual({ at: null, carried: true });
    expect(none.holders).toBeNull();
  });

  test('holders and the farm APY come from the chain read when there is one', () => {
    const c = chainRead();
    const farm = c.state.farm!;
    const v = toKaminoVault(
      {
        ...c,
        holders: 21,
        farm: {
          address: farm,
          read: 'ok',
          at: fixture.blockTime,
          apy: {
            ok: true,
            apy: 0.02,
            staked: 100,
            stakedUsd: 102,
            rewards: [
              {
                mint: 'M',
                perYear: 2.04,
                usd: 1,
                priceReserve: 'R',
                priceAsOf: fixture.blockTime,
                apy: 0.02,
              },
            ],
          },
        },
      },
      { metrics, at: '2026-12-18T15:00:00.000Z' },
      [],
    );
    expect(kaminoVaultSchema.safeParse(v).success).toBe(true);
    expect(v.holders).toBe(21);
    expect(v.holdersRead).toEqual({
      src: 'chain',
      at: new Date(fixture.blockTime * 1000).toISOString(),
      carried: false,
    });
    expect(v.incentives.farm).toBe(0.02);
    expect(v.farmRewards).toMatchObject({ src: 'chain', apy: 0.02, api: 0.029, reason: null });

    // Next run: the scan failed and the farm is of a kind not computed. The chain count is carried
    // with its time; the farm APY is Kamino's, with the reason.
    const next = toKaminoVault(
      {
        ...c,
        holders: null,
        farm: {
          address: farm,
          read: 'ok',
          at: fixture.blockTime,
          apy: { ok: false, unsupported: 'issues per slot' },
        },
      },
      { metrics, at: '2026-12-18T16:00:00.000Z' },
      [],
      { vault: v, fetchedAt: '2026-12-18T15:00:00.000Z' },
    );
    expect(next.holders).toBe(21);
    expect(next.holdersRead).toMatchObject({ src: 'chain', carried: true });
    expect(next.incentives.farm).toBeCloseTo(0.029);
    expect(next.farmRewards).toMatchObject({
      src: 'api',
      reason: 'farm issues per slot, not computed',
    });
  });

  test('a farm account that does not exist issues nothing', () => {
    const c = chainRead();
    const v = toKaminoVault(
      {
        ...c,
        farm: { address: c.state.farm!, read: 'missing', apy: null, at: fixture.blockTime },
      },
      { metrics, at: '2026-12-18T15:00:00.000Z' },
      [],
    );
    expect(v.incentives.farm).toBe(0);
    expect(v.farmRewards).toMatchObject({ src: 'chain', apy: 0, reason: 'no farm account' });
    // No chain count and no carried one: Kamino's figure, tagged.
    expect(v.holdersRead).toMatchObject({ src: 'api', carried: false });
  });

  test('old API-era snapshots still parse', () => {
    const {
      chain: _c,
      api: _a,
      series: _s,
      ...old
    } = toKaminoVault(chainRead(), { metrics, at: '2026-12-18T15:00:00.000Z' }, []);
    expect(kaminoVaultSchema.safeParse(old).success).toBe(true);
  });
});
