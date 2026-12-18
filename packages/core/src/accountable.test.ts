import { describe, expect, test } from 'bun:test';
import {
  accountableOnchain,
  accountableTerms,
  percentToRatio,
  performanceFeeToRatio,
  yieldBreakdown,
} from './accountable';

test('accountable units', () => {
  expect(performanceFeeToRatio(100_000)).toBe(0.1);
  expect(percentToRatio(1.015)).toBeCloseTo(0.01015);
});

const pts = (name: string, v: number) => ({
  boosts_by_points: [{ point_name: name, apy_boost_percent: v }],
  total_apy_boost_percent: v,
});
const noPts = { boosts_by_points: [], total_apy_boost_percent: 0 };
const noTok = { boosts_by_token: [], total_apy_boost_percent: 0 };

test('points on a fixed-rate vault: net APY includes the boost (RWA Backed Lending)', () => {
  const b = yieldBreakdown({
    apy: 67500,
    net_apy: 7.047499999999999,
    performance_fee: 30000,
    is_rewards_included: true,
    all_points_apy_boost: pts('ACC', 0.5),
    rewards_apy_boost: noTok,
  });
  expect(b.total).toBeCloseTo(0.070475);
  expect(b.base).toBeCloseTo(0.065475);
  expect(b.incentives).toEqual([
    expect.objectContaining({ name: 'ACC', form: 'points', inTotal: true }),
  ]);
  expect(b.incentives[0]!.apy).toBeCloseTo(0.005);
});

test('large points boost (Aegis)', () => {
  const b = yieldBreakdown({
    apy: 1500,
    net_apy: 14.1275,
    performance_fee: 150000,
    all_points_apy_boost: pts('Aegis Points', 14),
  });
  expect(b.base).toBeCloseTo(0.001275);
  expect(b.total).toBeCloseTo(0.141275);
});

test('Merkl token reward counted when rewards are included (K3 x Galaxy)', () => {
  const b = yieldBreakdown({
    apy: 74935,
    net_apy: 7.144149999739702,
    performance_fee: 100000,
    is_rewards_included: true,
    all_points_apy_boost: noPts,
    rewards_apy_boost: {
      boosts_by_token: [
        { source: 'MERKL', token_symbol: 'AUSD', apy_boost_percent: 0.3999999997397019 },
      ],
      total_apy_boost_percent: 0.3999999997397019,
    },
  });
  expect(b.incentives[0]).toMatchObject({ name: 'AUSD', form: 'token', inTotal: true });
  expect(b.base).toBeCloseTo(0.06744);
});

test('excluded token reward is listed but not subtracted (Morini PIKU)', () => {
  const b = yieldBreakdown({
    apy: 0,
    net_apy: 15.651275443603438,
    performance_fee: 30000,
    is_rewards_included: false,
    all_points_apy_boost: pts('ACC', 1.5),
    rewards_apy_boost: {
      boosts_by_token: [
        {
          source: 'MERKL',
          token_symbol: 'PIKU',
          apy_boost_percent: 6.977155219903207,
          excluded_from_apy: true,
        },
      ],
    },
  });
  expect(b.incentives.find((i) => i.name === 'PIKU')!.inTotal).toBe(false);
  // apy is 0 (NAV-derived), so the ACC split cannot be proven.
  expect(b.base).toBeNull();
  expect(b.total).toBeCloseTo(0.156513);
});

test('no incentives: base equals total', () => {
  const b = yieldBreakdown({
    apy: 125000,
    net_apy: 12.125,
    performance_fee: 30000,
    all_points_apy_boost: noPts,
    rewards_apy_boost: noTok,
  });
  expect(b.base).toBeCloseTo(0.12125);
  expect(b.incentives).toEqual([]);
});

test('manager-set net APY that does not reproduce: base unknown (Hyperithm)', () => {
  const b = yieldBreakdown({
    apy: 100000,
    net_apy: 10.5,
    performance_fee: 0,
    all_points_apy_boost: pts('ACC', 1),
  });
  expect(b.base).toBeNull();
  expect(b.total).toBeCloseTo(0.105);
});

test('null net APY', () => {
  expect(yieldBreakdown({ net_apy: null }).total).toBeNull();
});

describe('accountableOnchain', () => {
  const base = {
    id: 1,
    chainId: 143,
    shares: '0xshares',
    blockNumber: 100,
    // 2026-12-18 12:00 UTC
    blockTime: Date.parse('2026-12-18T12:00:00Z') / 1000,
    decimals: 6,
    asset: { address: '0xusdc', symbol: 'USDC', decimals: 6 },
    totalSupply: 1_000_000,
    sharePrice: 1.1,
    idleAssets: 50_000,
    reservedLiquidity: 0,
    queuedShares: 0,
  };
  const history = [
    { day: '2026-11-01', sharePrice: 1.0 },
    { day: '2026-11-18', sharePrice: 1.09 },
    { day: '2026-12-11', sharePrice: 1.098 },
    { day: '2026-12-15', sharePrice: 1.099 },
  ];

  test('TVL is supply times share price, in asset and USD', () => {
    const r = accountableOnchain({ ...base, price: { usd: 0.999, source: 'Chainlink' }, history });
    expect(r.tvlAsset).toBeCloseTo(1_100_000);
    expect(r.tvlUsd).toBeCloseTo(1_098_900);
    expect(r.priceSource).toBe('Chainlink');
  });

  test('windows start at the newest daily price at least 7 and 30 days old', () => {
    const r = accountableOnchain({ ...base, price: null, history });
    expect(r.from7d?.day).toBe('2026-12-11');
    expect(r.from30d?.day).toBe('2026-11-18');
    expect(r.return30d).toBeCloseTo(1.1 / 1.09 - 1);
    expect(r.window30dDays).toBeCloseTo(30.5);
    expect(r.apy30d).toBeCloseTo((1.1 / 1.09) ** (365 / 30.5) - 1, 6);
    expect(r.tvlUsd).toBeNull();
  });

  test('a vault younger than 30 days starts from its first day; under 7 days has no APY', () => {
    const young = [
      { day: '2026-12-08', sharePrice: 1.0 },
      { day: '2026-12-15', sharePrice: 1.05 },
    ];
    const r = accountableOnchain({ ...base, price: null, history: young });
    expect(r.from30d?.day).toBe('2026-12-08');
    expect(r.window30dDays).toBeCloseTo(10.5);
    expect(r.apy30d).not.toBeNull();
    const r2 = accountableOnchain({ ...base, price: null, history: young.slice(1) });
    expect(r2.from30d?.day).toBe('2026-12-15');
    expect(r2.return30d).toBeCloseTo(1.1 / 1.05 - 1);
    expect(r2.apy30d).toBeNull();
    expect(r2.from7d).toBeNull();
  });
});

describe('accountableTerms', () => {
  const loan = (o: Record<string, bigint>) => ({
    minDeposit: 1_000_000n,
    depositPeriod: 1_814_400n,
    withdrawalPeriod: 0n,
    duration: 31_104_000n,
    startTime: 0n,
    termsSetTime: 1_790_943_971n,
    ...o,
  });
  test('a fixed-term loan not started: deposits close termsSetTime + depositPeriod', () => {
    const t = accountableTerms(loan({}), 6, { loanState: 1, paused: false })!;
    // Accountable API deposit_closes_at for this loan (610021271): 1792758371.
    expect(t.depositClosesAt).toBe(1_792_758_371);
    expect(t.maturityAt).toBeNull();
    expect(t.minDeposit).toBe(1);
  });
  test('a started loan: maturity is start + duration, no deposit deadline', () => {
    const t = accountableTerms(loan({ startTime: 1_800_000_000n }), 6, {
      loanState: 3,
      paused: false,
    })!;
    expect(t.maturityAt).toBe(1_800_000_000 + 31_104_000);
    expect(t.depositClosesAt).toBeNull();
  });
  test('a struct without the fields is no terms', () => {
    expect(accountableTerms({}, 6, { loanState: null, paused: null })).toBeNull();
  });
});
