import { describe, expect, test } from 'bun:test';
import {
  compoundPeriodReturn,
  lagoonDetailSchema,
  lagoonListItemSchema,
  lagoonUnits,
  lagoonWindowDays,
  lagoonVaultSlug,
  toLagoonVault,
} from './lagoon';

const NOW = 1_796_400_000;
const item = lagoonListItemSchema.parse({
  address: '0xD17049ED25d8f99fe3bfd10cef2263da9995cfd8',
  name: 'Syntropia USDC ',
  symbol: 'synUSD+',
  decimals: 18,
  isVisible: true,
  asset: { address: '0xA0b8', symbol: 'USDC', decimals: 6, priceUsd: 0.9998, category: 'usd' },
  curators: [{ id: 'syntropia', name: 'Syntropia', url: 'https://syntropia.ai/' }],
  chain: { id: '1', name: 'Ethereum' },
  strategyCategory: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
  state: { totalAssets: '7376491880390343372497', totalAssetsUsd: 11820496.12 },
});
const detail = (over: Record<string, unknown> = {}, state: Record<string, unknown> = {}) =>
  lagoonDetailSchema.parse({
    address: item.address,
    inception: NOW - 200 * 86_400,
    disableAnnualization: false,
    ...over,
    state: {
      pricePerShare: 1114900,
      monthlyPerformanceRate: 0.5793529506223916,
      weeklyPerformanceRate: 0.14,
      monthlyApr: {
        linearNetApr: 9.07,
        linearNetAprWithoutExtraYields: 7.05,
        nativeYields: [{ name: 'rETH', apr: 2.02 }],
        incentives: [{ name: '$oSIA options', apr: null, incentiveType: 'point' }],
      },
      performanceFee: 2000,
      managementFee: 0,
      ...state,
    },
  });

describe('lagoon units', () => {
  test('strings beyond 2^53 and plain numbers', () => {
    expect(lagoonUnits('7376491880390343372497', 18)).toBeCloseTo(7376.49188, 4);
    expect(lagoonUnits(1114900, 6)).toBe(1.1149);
    expect(lagoonUnits(1.0230571457372703e18, 18)).toBeCloseTo(1.023057, 6);
    expect(lagoonUnits(null, 6)).toBeNull();
  });
  test('slug', () => {
    expect(lagoonVaultSlug(1, '0xABC')).toBe('lagoon-1-0xabc');
  });
});

describe('compoundPeriodReturn', () => {
  test('0.5794% over 30 days', () => {
    expect(compoundPeriodReturn(0.005793529506223916, 30)).toBeCloseTo(0.07284, 4);
  });
  test('guards', () => {
    expect(compoundPeriodReturn(null, 30)).toBeNull();
    expect(compoundPeriodReturn(-1, 30)).toBeNull();
    expect(compoundPeriodReturn(0.01, 0)).toBeNull();
  });
});

describe('toLagoonVault', () => {
  test('maps fields, keeps Lagoon APR beside our compounded APY', () => {
    const v = toLagoonVault(item, detail(), NOW);
    expect(v.address).toBe('0xd17049ed25d8f99fe3bfd10cef2263da9995cfd8');
    expect(v.name).toBe('Syntropia USDC');
    expect(v.sharePrice).toBe(1.1149);
    expect(v.return30d).toBeCloseTo(0.0057935, 6);
    expect(v.window30dDays).toBe(30);
    expect(v.apy30d).toBeCloseTo(0.07284, 4);
    expect(v.apr30d).toBeCloseTo(0.0907, 6);
    expect(v.apr30dBase).toBeCloseTo(0.0705, 6);
    expect(v.fees.performance).toBe(0.2);
    expect(v.extras).toEqual([
      { name: 'rETH', kind: 'native', apr: 0.0202, type: null, description: null },
      { name: '$oSIA options', kind: 'incentive', apr: null, type: 'point', description: null },
    ]);
    expect(v.appUrl).toBe(
      'https://app.lagoon.finance/vault/1/0xd17049ed25d8f99fe3bfd10cef2263da9995cfd8',
    );
  });
  test('a vault younger than 30 days is annualised over its age', () => {
    const v = toLagoonVault(item, detail({ inception: NOW - 10 * 86_400 }), NOW);
    expect(v.window30dDays).toBeCloseTo(10, 6);
    expect(v.apy30d).toBeCloseTo(compoundPeriodReturn(0.005793529506223916, 10)!, 10);
  });
  test('young vault: the window Lagoon’s own APR implies, else its age', () => {
    // Gami USDC High Yield, 2026-12-05: 0.24% at 9.02% linear APR, 10.9 days after deployment.
    expect(lagoonWindowDays(0.0024, 0.0902, 10.9)).toBeCloseTo(9.71, 2);
    expect(lagoonWindowDays(0.0024, null, 10.9)).toBe(10.9);
    expect(lagoonWindowDays(0.0024, 0.0902, 45)).toBe(30);
    expect(lagoonWindowDays(-0.01, 0.0902, 10.9)).toBe(10.9);
    expect(lagoonWindowDays(null, 0.0902, 10.9)).toBeNull();
  });
  test('under a week, or annualization disabled: no APY', () => {
    expect(toLagoonVault(item, detail({ inception: NOW - 3 * 86_400 }), NOW).apy30d).toBeNull();
    expect(toLagoonVault(item, detail({ disableAnnualization: true }), NOW).apy30d).toBeNull();
  });
  test('without a detail payload: list fields only', () => {
    const v = toLagoonVault(item, null, NOW);
    expect(v.detailOk).toBe(false);
    expect(v.apy30d).toBeNull();
    expect(v.tvlUsd).toBeCloseTo(11820496.12, 2);
    expect(v.totalAssets! / 1e15).toBeCloseTo(7.376491880390343, 9);
  });
});
