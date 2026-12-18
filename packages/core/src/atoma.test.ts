import { describe, expect, test } from 'bun:test';
import { atomaVenueLabel, dailyApy30d, mergeAtomaPerformance, parseAtomaIssuer } from './atoma';

const stats = {
  vault_id: 1,
  vault_address: '0xCC56410e1a136aF0eCEb7241c6aE394F4d8b581c',
  total_assets: '329071.557904',
  total_supply: '290906.942829608403',
  nav_per_share: '1.131191833041762715664518591',
  apr: '0.1890217148121634564110845756',
  points_apr: '0.1951517653922322521616795051',
  depositors: 183,
  first_deposit_ts: '2026-05-04T13:51:10Z',
  points_breakdown: [
    { venue: 'extended', points: '39194.65', usd_per_point: '0.15', value: '5879.1975' },
  ],
};
const health = {
  updated_at: '2026-12-05T12:05:14.058302Z',
  total_equity: '325852.75575405',
  total_notional: '1946386.433458',
  venues: [{ venue: 'lighter_rh', equity: '178339.684552', margin_ratio: '14.29' }],
};

describe('parseAtomaIssuer', () => {
  test('decimal strings become numbers, ratios stay ratios', () => {
    const r = parseAtomaIssuer(1, stats, health)!;
    expect(r.apr).toBeCloseTo(0.189, 3);
    expect(r.pointsApr).toBeCloseTo(0.195, 3);
    expect(r.totalAssets).toBeCloseTo(329071.557904, 6);
    expect(r.points[0]).toEqual({
      venue: 'extended',
      points: 39194.65,
      usdPerPoint: 0.15,
      valueUsd: 5879.1975,
    });
    expect(r.health?.venues[0]?.equity).toBeCloseTo(178339.68, 2);
    expect(r.statsUrl).toBe('https://atoma.fi/api/vault/stats?vault_id=1');
  });
  test('health is optional; stats are required', () => {
    expect(parseAtomaIssuer(1, stats, null)?.health).toBeNull();
    expect(parseAtomaIssuer(1, { detail: 'Not Found' }, health)).toBeNull();
  });
  test('performance series is optional, compact and parsed to ratios', () => {
    expect(parseAtomaIssuer(1, stats, health)?.performance).toBeNull();
    const perf = {
      points: [
        {
          ts: '2026-05-06T00:00:00Z',
          tvl: '27555.9',
          share_price: '1.04644194',
          roi: '0',
          points_roi: '0',
          roi_with_points: '0',
        },
        {
          ts: '2026-05-07T00:00:00Z',
          tvl: '28000.4',
          share_price: '1.0470001',
          roi: '0.0005333',
          points_roi: '0.0021',
          roi_with_points: '0.0026333',
        },
      ],
    };
    const r = parseAtomaIssuer(
      1,
      { ...stats, total_points_value: '21567.8' },
      health,
      perf,
      '2026-12-05T00:00:00Z',
    )!;
    expect(r.performance).toHaveLength(2);
    expect(r.performance?.[1]).toEqual({
      t: Date.parse('2026-05-07T00:00:00Z'),
      tvl: 28000,
      sharePrice: 1.047,
      roi: 0.000533,
      pointsRoi: 0.0021,
      roiWithPoints: 0.002633,
    });
    expect(r.totalPointsValue).toBeCloseTo(21567.8, 1);
    expect(r.performanceUrl).toContain('range_days=3650');
    expect(parseAtomaIssuer(1, stats, health, { error: 'x' })?.performance).toBeNull();
  });
  test('venue labels', () => {
    expect(atomaVenueLabel('lighter_rh')).toBe('Lighter Robinhood');
    expect(atomaVenueLabel('newvenue')).toBe('newvenue');
  });
});

describe('on-chain daily series', () => {
  const DAY = 86_400_000;
  const day = (i: number, price: number, assets = 1000) => ({
    t: i * DAY,
    block: i,
    blockTimestamp: (i * DAY) / 1000 + 86_399,
    sharePrice: price,
    totalAssets: assets,
    apy30d: null,
  });
  test('30-day APY needs a point 30 days earlier', () => {
    const pts = Array.from({ length: 31 }, (_, i) => day(i, 1 + i * 0.001));
    expect(dailyApy30d(pts, 29)).toBeNull();
    const apy = dailyApy30d(pts, 30)!;
    expect(apy).toBeGreaterThan(0.4);
    expect(apy).toBeLessThan(0.5);
  });
  test('merge: base from the chain, points from the API for the same day', () => {
    const chain = [day(1, 1), day(2, 1.01), day(3, 1.02)];
    const api = [{ t: 2 * DAY, tvl: 5, sharePrice: 9, roi: 9, pointsRoi: 0.02, roiWithPoints: 9 }];
    const m = mergeAtomaPerformance(chain, api);
    expect(m.map((p) => p.roi)).toEqual([0, 0.01, 0.02]);
    expect(m[1]!.pointsRoi).toBe(0.02);
    expect(m[1]!.roiWithPoints).toBe(0.03);
    expect(m[0]!.pointsRoi).toBeNull();
    expect(m[0]!.roiWithPoints).toBeNull();
    expect(mergeAtomaPerformance([], api)).toEqual([]);
  });
});
