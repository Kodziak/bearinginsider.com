import { describe, expect, test } from 'bun:test';
import type { MorphoVault } from '@bearing/core';
import {
  accrueMarket,
  adaptedRateAtTarget,
  applyMarketOnchain,
  type MarketRead,
  appendPoint,
  applyOnchain,
  sharesToAssets,
  windowApy,
  wTaylorCompounded,
  type MarketState,
  type VaultRead,
} from './morpho-onchain';

const WAD = 10n ** 18n;
const DAY = 86_400_000;

const market = (over: Partial<MarketState> = {}): MarketState => ({
  totalSupplyAssets: 1_000_000n * 10n ** 6n,
  totalSupplyShares: 1_000_000n * 10n ** 12n,
  totalBorrowAssets: 800_000n * 10n ** 6n,
  totalBorrowShares: 800_000n * 10n ** 12n,
  lastUpdate: 1_000n,
  fee: 0n,
  ...over,
});

describe('market accrual', () => {
  test('taylor matches e^x - 1 for small x', () => {
    const x = wTaylorCompounded(WAD / 1_000_000n, 3_600n); // 0.36%
    expect(Number(x) / 1e18).toBeCloseTo(Math.expm1(0.0036), 8);
  });

  test('accrues interest into supply and borrow, nothing without borrows or time', () => {
    const rate = (5n * WAD) / 100n / 31_536_000n; // 5% a year per second
    const after = accrueMarket(market(), rate, 1_000n + 86_400n);
    expect(after.totalBorrowAssets).toBeGreaterThan(market().totalBorrowAssets);
    expect(after.totalSupplyAssets - market().totalSupplyAssets).toBe(
      after.totalBorrowAssets - market().totalBorrowAssets,
    );
    expect(accrueMarket(market({ totalBorrowAssets: 0n }), rate, 99_999n).totalSupplyAssets).toBe(
      market().totalSupplyAssets,
    );
    expect(accrueMarket(market(), rate, 1_000n)).toEqual(market());
  });

  test('a fee mints shares to the fee recipient, diluting suppliers', () => {
    const rate = (5n * WAD) / 100n / 31_536_000n;
    const free = accrueMarket(market(), rate, 1_000n + 10n * 86_400n);
    const fee = accrueMarket(market({ fee: WAD / 10n }), rate, 1_000n + 10n * 86_400n);
    expect(fee.totalSupplyShares).toBeGreaterThan(market().totalSupplyShares);
    expect(sharesToAssets(10n ** 18n, fee)).toBeLessThan(sharesToAssets(10n ** 18n, free));
  });
});

describe('apy windows', () => {
  const now = 100 * DAY;
  const hist = [
    [now - 30 * DAY, 1.0],
    [now - 7 * DAY, 1.0 + 0.04 * (23 / 365)],
    [now - 1 * DAY, 1.0 + 0.04 * (29 / 365)],
  ] as [number, number][];
  const price = 1.0 + 0.04 * (30 / 365);

  test('annualises over the real elapsed time', () => {
    expect(windowApy(hist, now, price, 30)).toBeCloseTo(0.04, 2);
    expect(windowApy(hist, now, price, 1)).toBeCloseTo(0.04, 2);
  });

  test('null when no stored point is near the window start', () => {
    expect(windowApy(hist, now, price, 90)).toBeNull();
    expect(windowApy([[now - 3 * DAY, 1]], now, price, 1)).toBeNull();
  });
});

test('appendPoint keeps one point a day and drops old ones', () => {
  const s: [number, number][] = [[0, 1]];
  expect(appendPoint(s, 10 * 3_600_000, 2)).toHaveLength(1);
  expect(appendPoint(s, 25 * 3_600_000, 2)).toHaveLength(2);
  expect(appendPoint(s, 200 * DAY, 2)).toEqual([[200 * DAY, 2]]);
});

const vault = (over: Partial<MorphoVault> = {}): MorphoVault => ({
  chainId: 1,
  address: '0xabc',
  version: 'v1',
  name: 'Vault',
  symbol: 'V',
  asset: { address: '0xaaa', symbol: 'USDC', decimals: 6, priceUsd: 0.999 },
  curator: { id: 'c', name: 'Curator', imageUrl: null },
  totalAssets: 10,
  tvlUsd: 10,
  withdrawableAssets: 1,
  sharePrice: 1,
  performanceFee: 0.1,
  managementFee: null,
  timelockSeconds: 0,
  apy: { d1: 0.9, d7: 0.9, d30: 0.9, d90: 0.9 },
  history: [],
  tvlHistory: [],
  allocations: [
    {
      marketId: '0xm1',
      loanSymbol: 'USDC',
      collateralSymbol: 'WBTC',
      supplyAssets: 10,
      share: 1,
      supplyCap: 50,
    },
  ],
  createdAt: 1,
  ...over,
});

const read = (over: Partial<VaultRead> = {}): VaultRead => ({
  totalAssets: 2_000_000n,
  assetsPerShare: 1_050_000n,
  idle: 500_000n,
  allocatedTotal: null,
  positions: [
    {
      marketId: '0xm1',
      supply: 1_000_000n,
      liquidity: 400_000n,
      cap: 5_000_000n,
      loanToken: '0xaaa',
      collateral: '0xbbb',
      collateralSymbol: 'WBTC',
    },
    {
      marketId: '0xnew',
      supply: 500_000n,
      liquidity: 9_000_000n,
      cap: null,
      loanToken: '0xAAA',
      collateral: null,
      collateralSymbol: null,
    },
    {
      marketId: '0xgone',
      supply: 0n,
      liquidity: 0n,
      cap: null,
      loanToken: '0xaaa',
      collateral: null,
      collateralSymbol: null,
    },
  ],
  ...over,
});

describe('applyOnchain', () => {
  const now = Date.UTC(2026, 11, 7);

  test('overlays amounts, keeps metadata and the base price', () => {
    const v = applyOnchain(vault(), read(), now, { v2: false });
    expect(v.totalAssets).toBe(2);
    expect(v.tvlUsd).toBeCloseTo(1.998, 6);
    expect(v.sharePrice).toBeCloseTo(1.05, 9);
    expect(v.name).toBe('Vault');
    expect(v.asset.priceUsd).toBe(0.999);
    expect(v.onchainAt).toBe(new Date(now).toISOString());
  });

  test('allocations: zero supply dropped, caps read on-chain, new idle market labelled', () => {
    const v = applyOnchain(vault(), read(), now, { v2: false });
    expect(v.allocations.map((a) => a.marketId)).toEqual(['0xm1', '0xnew']);
    expect(v.allocations[0]).toMatchObject({ supplyCap: 5, collateralSymbol: 'WBTC' });
    expect(v.allocations[1]).toMatchObject({ loanSymbol: 'USDC', collateralSymbol: null });
    expect(v.allocations[0]!.share).toBeCloseTo(2 / 3, 9);
  });

  test('withdrawable is idle plus what the markets can pay out', () => {
    // 0.5 idle + min(1, 0.4) + min(0.5, 9)
    expect(applyOnchain(vault(), read(), now, { v2: false }).withdrawableAssets).toBeCloseTo(
      1.4,
      9,
    );
  });

  test('V2: null withdrawable when adapters hold assets outside the known markets', () => {
    const v = applyOnchain(vault({ version: 'v2' }), read({ allocatedTotal: 1_900_000n }), now, {
      v2: true,
    });
    expect(v.withdrawableAssets).toBeNull();
    const ok = applyOnchain(vault({ version: 'v2' }), read({ allocatedTotal: 1_500_000n }), now, {
      v2: true,
    });
    expect(ok.withdrawableAssets).not.toBeNull();
    expect(ok.allocations[0]!.share).toBeCloseTo(1_000_000 / 1_500_000, 9);
  });

  test('never carries the API apy: windows without a stored point are null', () => {
    const v = applyOnchain(vault(), read(), now, { v2: false });
    expect(v.apy).toEqual({ d1: null, d7: null, d30: null, d90: null });
  });

  test('computes a window from the stored history', () => {
    const history: [number, number][] = [[now - 7 * DAY, 1.05 / (1 + 0.05 * (7 / 365))]];
    const v = applyOnchain(vault({ history }), read(), now, { v2: false });
    expect(v.apy.d7).toBeCloseTo(0.05, 2);
    expect(v.apy.d30).toBeNull();
    expect(v.history.at(-1)).toEqual([now, v.sharePrice!]);
  });
});

describe('market overlay', () => {
  const YEAR = 365 * 86_400;
  const rate4 = BigInt(Math.round((0.04 / YEAR) * 1e18));

  test('rate at target stays put at 90% utilization and when no time passed', () => {
    const at90 = market({ totalBorrowAssets: 900_000n * 10n ** 6n });
    expect(adaptedRateAtTarget(rate4, at90, 1_000n + 86_400n)).toBe(rate4);
    expect(adaptedRateAtTarget(rate4, market(), 1_000n)).toBe(rate4);
  });

  test('rate at target falls below target and rises above it, as the contract would', () => {
    const below = adaptedRateAtTarget(rate4, market(), 1_000n + 86_400n); // 80%
    expect(Number(below) / Number(rate4)).toBeCloseTo(Math.exp((50 / 365) * (-0.1 / 0.9)), 6);
    const full = market({ totalBorrowAssets: 1_000_000n * 10n ** 6n });
    const above = adaptedRateAtTarget(rate4, full, 1_000n + 86_400n);
    expect(Number(above) / Number(rate4)).toBeCloseTo(Math.exp(50 / 365), 6);
  });

  test('accrues totals, keeps config fields, recomputes idle liquidity', () => {
    const base = {
      state: {
        total_supply_assets: '1',
        total_borrow_assets: '1',
        fee_wad: '0',
        rate_at_target_per_second_wad: rate4.toString(),
        last_accrual_timestamp: 1,
        last_indexed_block: '1',
        market_id: 'x',
      },
      liquidity: { market_liquidity: '0', reallocatable_liquidity: '7' },
    };
    const read: MarketRead = {
      state: market(),
      borrowRate: WAD / 10n ** 9n,
      rateAtTarget: null,
      block: 99n,
    };
    const out = applyMarketOnchain(base, read, 1_000n + 3_600n);
    const borrow = BigInt(out.state.total_borrow_assets);
    expect(borrow).toBeGreaterThan(800_000n * 10n ** 6n);
    expect(BigInt(out.state.total_supply_assets) - 1_000_000n * 10n ** 6n).toBe(
      borrow - 800_000n * 10n ** 6n,
    );
    expect(out.state.rate_at_target_per_second_wad).toBe(rate4.toString());
    expect(out.state.last_indexed_block).toBe('99');
    expect(out.state.market_id).toBe('x');
    expect(out.liquidity.reallocatable_liquidity).toBe('7');
    expect(out.liquidity.market_liquidity).toBe((200_000n * 10n ** 6n).toString());
  });
});
