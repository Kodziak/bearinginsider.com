import { expect, test } from 'bun:test';
import { percentToRatio, performanceFeeToRatio, yieldBreakdown } from './accountable';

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
