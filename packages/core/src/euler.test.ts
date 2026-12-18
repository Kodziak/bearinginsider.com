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
  eulerAmountCap,
  eulerApys,
  eulerHookedOps,
  eulerUnitSymbol,
  isEulerLendingRow,
  isEulerLendingVault,
  toEulerVault,
  withEulerOnchain,
  type EulerOnchainRead,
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

describe('on-chain reads', () => {
  test('AmountCap: 0 is no cap, mantissa 0 is a zero cap', () => {
    // 12812 = 200 << 6 | 12: 200 × 10^12 / 100 base units = 2,000,000 USDC.
    expect(eulerAmountCap(12812, 6)).toBe(2_000_000);
    expect(eulerAmountCap(38410, 8)).toBe(600); // WBTC, 600 << 6 | 10
    expect(eulerAmountCap(0, 6)).toBeNull();
    expect(eulerAmountCap(12, 6)).toBe(0);
  });
  test('hooked operations follow EVK OP_* bit order', () => {
    expect(eulerHookedOps(0)).toEqual([]);
    expect(eulerHookedOps(0b1011)).toEqual(['deposit', 'mint', 'redeem']);
    expect(eulerHookedOps((1 << 6) | (1 << 14))).toEqual(['borrow', 'vaultStatusCheck']);
  });
  test('APYs match Euler: per-second rate over 365.2425 days, supply after utilization and fee', () => {
    // A rate of about 3.5% a year. The dry run of 2026-12-18 matched the API's APYs to the
    // sixth decimal on all 26 listed vaults with this formula.
    const borrows = 462_623_253_227n - 281_789_045_217n;
    const { borrowApy, supplyApy, utilization } = eulerApys(
      1_117_506_771_740_337_300n,
      281_789_045_217n,
      borrows,
      1000,
    );
    expect(utilization).toBeCloseTo(0.390889, 6);
    expect(borrowApy).toBeCloseTo(
      Math.expm1(31_556_952 * Math.log1p(Number(1_117_506_771_740_337_300n) / 1e27)),
      12,
    );
    expect(supplyApy).toBeCloseTo(borrowApy * utilization * 0.9, 12);
    expect(eulerApys(0n, 0n, 0n, 1000)).toEqual({ borrowApy: 0, supplyApy: 0, utilization: 0 });
  });
  test('units of account', () => {
    expect(eulerUnitSymbol('0x0000000000000000000000000000000000000348', null)).toBe('USD');
    expect(eulerUnitSymbol('0xbBbBBBBbbBBBbbbBbbBbbbbBBbBbbbbBbBbbBBbB', 'x')).toBe('BTC');
    expect(eulerUnitSymbol('0x00000000eFE302BEAA2b3e6e1b18d08D69a9012a', 'AUSD')).toBe('AUSD');
  });

  const base = toEulerVault(detail(), { label, now: NOW, visibility: { status: 'visible' } });
  const read: EulerOnchainRead = {
    chainId: 1,
    address: '0x797dd80692c3b2dadabce8e30c07fde5307d48a9',
    blockNumber: 24_000_000,
    readAt: '2026-12-18T15:00:00.000Z',
    name: 'EVK Vault eUSDC-2',
    symbol: 'eUSDC-2',
    asset: { address: '0xA0b8', symbol: 'USDC', decimals: 6, name: 'USD Coin' },
    totalAssets: 1_318_350_653_933n,
    cash: 542_238_836_497n,
    totalBorrows: 776_111_817_436n,
    interestRate: 1_300_000_000_000_000_000n,
    interestFee: 1000,
    supplyCap: 48013,
    borrowCap: 0,
    irm: '0xFCeb8a384877B0f2b17b1d8B352B18bd1b1123B3',
    hookTarget: '0x0000000000000000000000000000000000000000',
    hookedOps: 0,
    governor: '0x060DB084bF41872861f175d83f3cb1B5566dfEA3',
    creator: '0x7594AeBEEfD14418342e1627aD3D67B4656943a6',
    oracle: '0x83b3AA2E4E1D5D8C2F4C5B6D7E8F9A0B1C2D7136',
    unitOfAccount: '0x0000000000000000000000000000000000000348',
    unitSymbol: 'USD',
    maxLiquidationDiscount: 1500,
    configFlags: 0,
    sharePrice: { shares: 10n ** 24n, assets: 1_136_143_939_599_650_700_000_000n },
    collaterals: [
      {
        vault: '0xC1',
        asset: '0xA1',
        symbol: 'cbBTC',
        borrowLtv: 8400,
        liquidationLtv: 8600,
        targetTimestamp: 0,
        rampDuration: 0,
      },
      // Removed: both LTVs 0 after its ramp ended.
      {
        vault: '0xC2',
        asset: '0xA2',
        symbol: 'USDT',
        borrowLtv: 0,
        liquidationLtv: 0,
        targetTimestamp: 1_780_233_275,
        rampDuration: 2_592_000,
      },
      // Ramping down: borrowing closed, liquidation LTV still above 0 until the target time.
      {
        vault: '0xC3',
        asset: '0xA3',
        symbol: null,
        borrowLtv: 0,
        liquidationLtv: 4000,
        targetTimestamp: 1_800_000_000,
        rampDuration: 2_592_000,
      },
    ],
    price: {
      usd: 0.999773,
      source: 'Euler oracle router 0x83b3…7136, USDC/USD',
      at: '2026-12-18T15:00:00.000Z',
    },
  };
  const v = withEulerOnchain(base, read);
  test('figures come from the read, labels from the catalog row', () => {
    expect(v.name).toBe('USDC in Euler Prime');
    expect(v.entity?.id).toBe('euler-dao');
    expect(v.onchainAt).toBe('2026-12-18T15:00:00.000Z');
    expect(v.blockNumber).toBe(24_000_000);
    expect(v.totalAssets).toBeCloseTo(1_318_350.653933, 6);
    expect(v.tvlUsd).toBeCloseTo(1_318_350.653933 * 0.999773, 4);
    expect(v.cashUsd).toBeCloseTo(542_238.836497 * 0.999773, 4);
    expect(v.supplyCap).toBe(75_000_000);
    expect(v.borrowCap).toBeNull();
    expect(v.interestFee).toBe(0.1);
    expect(v.maxLiquidationDiscount).toBe(0.15);
    expect(v.socializeDebt).toBe(true);
    expect(v.sharePrice).toBeCloseTo(1.1361439396, 9);
    expect(v.irm).toEqual({ address: '0xfceb8a384877b0f2b17b1d8b352b18bd1b1123b3', type: 'kink' });
    expect(v.governor).toBe('0x060db084bf41872861f175d83f3cb1b5566dfea3');
    expect(v.unitOfAccount).toBe('USD');
    expect(v.assetUsd?.source).toContain('oracle router');
  });
  test('removed collaterals are left out, a ramp is flagged, a symbol falls back to the catalog', () => {
    expect(v.collaterals.map((c) => c.vault)).toEqual(['0xc1', '0xc3']);
    expect(v.collaterals[0]).toMatchObject({
      borrowLtv: 0.84,
      liquidationLtv: 0.86,
      ramping: false,
    });
    expect(v.collaterals[1]).toMatchObject({ borrowLtv: 0, liquidationLtv: 0.4, ramping: true });
    expect(isEulerLendingRow(v)).toBe(true);
    expect(isEulerLendingRow({ collaterals: v.collaterals.slice(1) })).toBe(false);
  });
  test('a new rate model loses the old type name; no price leaves USD null; flags decode', () => {
    const w = withEulerOnchain(base, {
      ...read,
      irm: '0x0000000000000000000000000000000000000001',
      configFlags: 1,
      hookTarget: '0x0000000000000000000000000000000000000000',
      hookedOps: 0b1100,
      price: null,
    });
    expect(w.irm).toEqual({ address: '0x0000000000000000000000000000000000000001', type: null });
    expect(w.socializeDebt).toBe(false);
    expect(w.hooks).toEqual({ target: null, operations: ['withdraw', 'redeem'] });
    expect(w.tvlUsd).toBeNull();
    expect(w.totalAssets).toBeCloseTo(1_318_350.653933, 6);
  });
});
