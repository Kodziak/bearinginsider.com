import { describe, expect, test } from 'bun:test';
import {
  eulerCap,
  eulerDetailSchema,
  eulerDisplayName,
  eulerLabelSchema,
  eulerLendRewards,
  eulerListing,
  eulerRewardRowSchema,
  eulerVaultSlug,
  isEulerLendingVault,
  toEulerVault,
} from './euler';

const MAX = '115792089237316195423570985008687907853269984665640564039457584007913129639935';
const NOW = Date.parse('2026-12-05T13:00:00Z');

const detail = (over: Record<string, unknown> = {}) =>
  eulerDetailSchema.parse({
    chainId: 1,
    address: '0x797DD80692c3b2dAdabCe8e30C07fDE5307D48a9',
    isEscrow: false,
    name: 'EVK Vault eUSDC-2',
    symbol: 'eUSDC-2',
    decimals: 6,
    asset: { address: '0xA0b8', symbol: 'USDC', decimals: 6, name: 'USD Coin' },
    unitOfAccount: { symbol: 'USD' },
    governor: '0x060DB084bF41872861f175d83f3cb1B5566dfEA3',
    supplyCap: '75000000000000',
    borrowCap: MAX,
    totalAssets: '1318350653933',
    totalBorrowed: '776111817436',
    cash: '542238836497',
    exchangeRate: '1135400856299875343',
    fees: { interestFee: 0.1 },
    hooks: {
      hookedOperations: { deposit: false, withdraw: false },
      hookTarget: '0x0000000000000000000000000000000000000000',
    },
    interestRateModel: { address: '0xFCeb8a384877B0f2b17b1d8B352B18bd1b1123B3', type: 'kink' },
    totalSupplyUsd: 1318097.86,
    totalBorrowsUsd: 775962.99,
    utilization: 0.5886991,
    supplyApy: 2.2280693,
    borrowApy: 4.20526,
    collaterals: [
      {
        collateral: '0xC1',
        asset: '0xA1',
        assetSymbol: 'cbBTC',
        borrowLTV: '8400',
        liquidationLTV: '8600',
        rampDuration: '0',
      },
    ],
    ...over,
  });

const label = eulerLabelSchema.parse({
  chainId: 1,
  address: '0x797DD80692c3b2dAdabCe8e30C07fDE5307D48a9',
  productId: 'euler-prime',
  entityId: 'euler-dao',
  name: null,
  resolved: {
    name: 'Euler Prime',
    description: 'A market configured by Euler DAO.',
    entityId: 'euler-dao',
  },
});

describe('euler helpers', () => {
  test('caps: uint256 max is uncapped, 0 is a zero cap', () => {
    expect(eulerCap(MAX, 6)).toBeNull();
    expect(eulerCap('0', 6)).toBe(0);
    expect(eulerCap('75000000000000', 6)).toBe(75_000_000);
  });
  test('lending vault needs a collateral with a borrow LTV', () => {
    expect(isEulerLendingVault(detail())).toBe(true);
    expect(isEulerLendingVault(detail({ collaterals: [] }))).toBe(false);
    expect(
      isEulerLendingVault(
        detail({
          collaterals: [
            { collateral: '0x1', asset: '0x2', borrowLTV: '0', liquidationLTV: '8000' },
          ],
        }),
      ),
    ).toBe(false);
  });
  test('listing verdict', () => {
    expect(
      eulerListing({
        visibility: { status: 'warning', decidedBy: 'deprecated', explorableLend: false },
      }),
    ).toBe('deprecated');
    expect(
      eulerListing({
        visibility: { status: 'warning', decidedBy: 'advisories', explorableLend: true },
      }),
    ).toBe('listed');
    expect(
      eulerListing({
        visibility: { status: 'visible', decidedBy: 'verified', explorableLend: false },
      }),
    ).toBe('not-lendable');
  });
  test('rewards: active lend campaigns only, points without APR', () => {
    const row = eulerRewardRowSchema.parse({
      chainId: 143,
      vault: '0xa3',
      campaigns: [
        {
          provider: 'merkl',
          status: 'active',
          campaignType: 'euler_lend',
          apr: 1.5,
          rewardToken: { symbol: 'WMON' },
        },
        {
          provider: 'merkl',
          status: 'active',
          campaignType: 'euler_borrow',
          apr: 0.75,
          rewardToken: { symbol: 'WMON' },
        },
        {
          provider: 'merkl',
          status: 'ended',
          campaignType: 'euler_lend',
          apr: 1.2,
          rewardToken: { symbol: 'WMON' },
        },
        {
          provider: 'turtle',
          status: 'active',
          campaignType: 'turtle_stream',
          apr: 0,
          rewardToken: { symbol: 'Turtle Shells' },
        },
      ],
    });
    const r = eulerLendRewards(row);
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ token: 'WMON', apr: 0.015, form: 'token' });
    expect(r[1]).toMatchObject({ token: 'Turtle Shells', apr: null, form: 'points' });
  });
  test('rewards: campaigns paying the same token add up', () => {
    const row = eulerRewardRowSchema.parse({
      chainId: 143,
      vault: '0x2c',
      campaigns: [0.019989744, 0.5398967, 0.9446497].map((apr) => ({
        provider: 'merkl',
        status: 'active',
        campaignType: 'euler_lend',
        apr,
        rewardToken: { symbol: 'WMON' },
      })),
    });
    const r = eulerLendRewards(row);
    expect(r).toHaveLength(1);
    expect(r[0]!.apr).toBeCloseTo(0.01504536, 8);
  });
  test('names', () => {
    expect(eulerDisplayName(detail(), label)).toBe('USDC in Euler Prime');
    expect(eulerDisplayName(detail())).toBe('EVK Vault eUSDC-2');
    expect(eulerVaultSlug(1, '0xABC')).toBe('euler-1-0xabc');
  });
});

describe('toEulerVault', () => {
  const entities = new Map([
    ['euler-dao', { id: 'euler-dao', name: 'Euler DAO', url: 'https://euler.finance/' }],
  ]);
  const v = toEulerVault(detail(), {
    label,
    entities,
    now: NOW,
    visibility: { status: 'visible' },
  });
  test('units, ratios and caps', () => {
    expect(v.supplyApy).toBeCloseTo(0.022280693, 9);
    expect(v.borrowApy).toBeCloseTo(0.0420526, 9);
    expect(v.totalAssets).toBeCloseTo(1_318_350.653933, 6);
    expect(v.cash).toBeCloseTo(542_238.836497, 6);
    expect(v.cashUsd! / v.cash!).toBeCloseTo(1318097.86 / 1_318_350.653933, 9);
    expect(v.supplyCap).toBe(75_000_000);
    expect(v.borrowCap).toBeNull();
    expect(v.sharePrice).toBeCloseTo(1.1354008, 6);
    expect(v.collaterals[0]).toMatchObject({
      borrowLtv: 0.84,
      liquidationLtv: 0.86,
      ramping: false,
    });
  });
  test('labels and hooks', () => {
    expect(v.name).toBe('USDC in Euler Prime');
    expect(v.entity).toEqual({ id: 'euler-dao', name: 'Euler DAO', url: 'https://euler.finance/' });
    expect(v.hooks).toEqual({ target: null, operations: [] });
    const hooked = toEulerVault(
      detail({
        hooks: {
          hookedOperations: { deposit: true, mint: true, withdraw: false },
          hookTarget: '0xB3d9',
        },
      }),
    );
    expect(hooked.hooks).toEqual({ target: '0xb3d9', operations: ['deposit', 'mint'] });
    expect(hooked.entity).toBeNull();
  });
});
