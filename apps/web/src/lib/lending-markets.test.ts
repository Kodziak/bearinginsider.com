import { describe, expect, mock, test } from 'bun:test';
import type { AaveMarket, AaveReserve, CompoundSnapshot } from '@bearing/core';

// aave.ts and compound.ts are server-only; the pure functions under test need none of it.
mock.module('server-only', () => ({}));
const { leftOutReason, reserveId, toAaveData } = await import('./aave');
const { cometLeftOut, toCompoundData } = await import('./compound');

const reserve = (over: Partial<AaveReserve>): AaveReserve =>
  ({
    asset: '0xAbC',
    symbol: 'USDC',
    decimals: 6,
    priceUsd: 1,
    supplyApy: 0.03,
    borrowApy: 0.04,
    totalSupplied: 1e6,
    totalBorrowed: 5e5,
    totalSuppliedUsd: 1e6,
    totalBorrowedUsd: 5e5,
    utilization: 0.5,
    availableLiquidity: 5e5,
    ltv: 0,
    liquidationThreshold: 0,
    liquidationBonus: 0,
    supplyCap: null,
    borrowCap: null,
    reserveFactor: 0.1,
    isActive: true,
    isFrozen: false,
    isPaused: false,
    borrowingEnabled: true,
    usageAsCollateralEnabled: false,
    aToken: '0x1',
    variableDebtToken: '0x2',
    oracleSource: '0x3',
    irm: null,
    incentivesApr: null,
    incentivesBorrowApr: null,
    supplyPoints: [],
    borrowPoints: [],
    ...over,
  }) as AaveReserve;

const market = (over: Partial<AaveMarket>): AaveMarket => ({
  protocol: 'tydro',
  chainId: 57073,
  pool: '0xp',
  addressesProvider: '0xa',
  dataProvider: '0xd',
  oracle: '0xo',
  blockNumber: 1,
  blockTimestamp: 1_797_000_000,
  totalSuppliedUsd: 1e6,
  totalBorrowedUsd: 5e5,
  reserves: [],
  ...over,
});

describe('listing rule', () => {
  test('Tydro keeps every reserve, as before', () => {
    expect(leftOutReason(reserve({ isFrozen: true, totalSuppliedUsd: 45 }), 'tydro')).toBeNull();
    expect(leftOutReason(reserve({ isActive: false }), 'tydro')).toBeNull();
  });
  test('other pools: inactive, and frozen or paused under the floor, are left out', () => {
    expect(leftOutReason(reserve({ isActive: false }), 'aave')).toBe('inactive');
    expect(leftOutReason(reserve({ isFrozen: true, totalSuppliedUsd: 9_999 }), 'aave')).toBe(
      'wind-down',
    );
    expect(leftOutReason(reserve({ isPaused: true, totalSuppliedUsd: 0 }), 'spark')).toBe(
      'wind-down',
    );
    // Frozen with real supply stays listed, with its state.
    expect(leftOutReason(reserve({ isFrozen: true, totalSuppliedUsd: 2e8 }), 'aave')).toBeNull();
    // Small but open stays (in the smaller-markets fold).
    expect(leftOutReason(reserve({ totalSuppliedUsd: 50 }), 'aave')).toBeNull();
  });
});

describe('ids and pool data', () => {
  test('Tydro ids keep their old form; other pools carry the market key', () => {
    expect(reserveId(57073, '0xAbC')).toBe('57073-0xabc');
    expect(reserveId(1, '0xAbC', 'aave-core')).toBe('aave-core-0xabc');
  });

  test('an old Tydro market (no key, no name) maps as before', () => {
    const d = toAaveData(market({ reserves: [reserve({})] }), '2026-12-14T00:00:00Z', new Set());
    expect(d.platform).toBe('tydro');
    expect(d.key).toBe('tydro-ink');
    expect(d.reserves[0]?.id).toBe('57073-0xabc');
    expect(d.incentivesRead).toBe(true);
  });

  test('a new pool counts what it leaves out and flags a carried-forward read', () => {
    const d = toAaveData(
      market({
        key: 'aave-core',
        protocol: 'aave',
        name: 'Aave v3 Core',
        chainId: 1,
        incentivesRead: false,
        reserves: [
          reserve({}),
          reserve({ asset: '0xdead', isFrozen: true, totalSuppliedUsd: 0 }),
          reserve({ asset: '0xbeef', isActive: false }),
        ],
      }),
      '2026-12-15T00:00:00Z',
      new Set(['aave-core']),
    );
    expect(d.reserves.map((r) => r.id)).toEqual(['aave-core-0xabc']);
    expect(d.leftOut).toEqual({ count: 2, inactive: 1, windDown: 1 });
    expect(d.carried).toBe(true);
    expect(d.incentivesRead).toBe(false);
    expect(d.reserves[0]?.marketName).toBe('Aave v3 Core');
  });
});

describe('compound', () => {
  const snap = (over: Record<string, unknown>[]): CompoundSnapshot =>
    ({
      fetchedAt: '2026-12-15T00:00:00Z',
      markets: over.map((o, i) => ({
        key: `k${i}`,
        chainId: 1,
        comet: `0xC${i}`,
        name: 'Compound USDC',
        symbol: 'cUSDCv3',
        sourceUrl: 'https://github.com/x',
        checkedAt: '2026-12-15',
        blockNumber: 1,
        blockTimestamp: 1,
        base: {
          address: '0xb',
          symbol: 'USDC',
          decimals: 6,
          priceFeed: '0xf',
          priceUsd: 1,
          priceSource: 'x',
        },
        supplyApr: 0.02,
        borrowApr: 0.03,
        supplyApy: 0.0202,
        borrowApy: 0.0305,
        utilization: 0.6,
        totalSupplied: 1e6,
        totalBorrowed: 6e5,
        totalSuppliedUsd: 1e6,
        totalBorrowedUsd: 6e5,
        availableLiquidity: 4e5,
        baseBorrowMin: 100,
        reserves: null,
        targetReserves: null,
        storeFrontPriceFactor: null,
        irm: null,
        paused: { supply: false, transfer: false, withdraw: false, absorb: false, buy: false },
        collaterals: [
          {
            asset: '0x1',
            symbol: 'WETH',
            decimals: 18,
            priceFeed: '0x',
            priceUsd: 1000,
            borrowCollateralFactor: 0.8,
            liquidateCollateralFactor: 0.85,
            liquidationPenalty: 0.05,
            supplyCap: 100,
            totalSupplied: 1,
            totalSuppliedUsd: 1000,
          },
          {
            asset: '0x2',
            symbol: 'OLD',
            decimals: 18,
            priceFeed: '0x',
            priceUsd: 1,
            borrowCollateralFactor: 0.5,
            liquidateCollateralFactor: 0.6,
            liquidationPenalty: 0.05,
            supplyCap: 0,
            totalSupplied: 0,
            totalSuppliedUsd: 0,
          },
        ],
        ...o,
      })),
    }) as CompoundSnapshot;

  test('ids, open collateral and collateral kept out of supplied', () => {
    const d = toCompoundData(snap([{}]), '2026-12-15T00:00:00Z');
    const m = d.markets[0]!;
    expect(m.id).toBe('1-0xc0');
    expect(m.openCollateral.map((c) => c.symbol)).toEqual(['WETH']);
    expect(m.collateralUsd).toBe(1000);
    expect(m.totalSuppliedUsd).toBe(1e6);
    expect(m.liquidityUsd).toBe(4e5);
  });

  test('a paused market under the floor is left out and counted', () => {
    const paused = { supply: true, transfer: false, withdraw: false, absorb: false, buy: false };
    expect(cometLeftOut({ paused, totalSuppliedUsd: 10 })).toBe(true);
    expect(cometLeftOut({ paused, totalSuppliedUsd: 1e7 })).toBe(false);
    const d = toCompoundData(
      snap([{}, { paused, totalSuppliedUsd: 5, totalSupplied: 5 }]),
      '2026-12-15T00:00:00Z',
    );
    expect(d.markets).toHaveLength(1);
    expect(d.leftOut).toBe(1);
  });
});
