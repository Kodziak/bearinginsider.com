import { describe, expect, mock, test } from 'bun:test';

mock.module('server-only', () => ({}));

import { Market, MARKET_PROTOCOL_IDS } from '@bearing/core/api';

const { toAaveData } = await import('@/lib/aave');
const { toCompoundData } = await import('@/lib/compound');
const { toCurvanceData } = await import('@/lib/curvance');
const {
  licenseEulerMarket,
  licenseMarket,
  morphoPriceSourceKey,
  morphoRules,
  rawAavePoolReserve,
  rawAaveReserve,
  rawCometMarket,
  rawCurvanceMarket,
  rawEulerMarket,
} = await import('./markets');

type MorphoMarket = import('@/lib/morpho').MorphoMarket;

const addr = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;
const NOW = '2026-12-18T10:00:00.000Z';

const reserve = {
  asset: addr(1),
  symbol: 'USDC',
  decimals: 6,
  priceUsd: 1,
  supplyApy: 0.03,
  borrowApy: 0.04,
  totalSupplied: 2_000_000,
  totalBorrowed: 1_000_000,
  totalSuppliedUsd: 2_000_000,
  totalBorrowedUsd: 1_000_000,
  utilization: 0.5,
  availableLiquidity: 1_000_000,
  ltv: 0.75,
  liquidationThreshold: 0.78,
  liquidationBonus: 0.05,
  supplyCap: null,
  borrowCap: null,
  reserveFactor: 0.1,
  isActive: true,
  isFrozen: false,
  isPaused: false,
  borrowingEnabled: true,
  usageAsCollateralEnabled: true,
  aToken: addr(2),
  variableDebtToken: addr(3),
  oracleSource: addr(4),
  irm: null,
  incentivesApr: null,
  incentivesBorrowApr: null,
  supplyPoints: [],
  borrowPoints: [],
};
const pool = (key: string, protocol: string, chainId: number) => ({
  key,
  protocol,
  name: key,
  chainId,
  pool: addr(9),
  addressesProvider: addr(8),
  dataProvider: addr(7),
  oracle: addr(6),
  blockNumber: 100,
  blockTimestamp: 1_760_000_000,
  totalSuppliedUsd: 2_000_000,
  totalBorrowedUsd: 1_000_000,
  reserves: [reserve],
});

const collateral = {
  asset: addr(20),
  symbol: 'WETH',
  decimals: 18,
  priceFeed: addr(21),
  priceUsd: 3000,
  borrowCollateralFactor: 0.8,
  liquidateCollateralFactor: 0.85,
  liquidationPenalty: 0.05,
  supplyCap: 1000,
  totalSupplied: 10,
  totalSuppliedUsd: 30000,
};
const comet = {
  key: 'usdc',
  chainId: 1,
  comet: addr(30),
  name: 'Compound USDC',
  symbol: 'cUSDCv3',
  sourceUrl: 'https://example.com',
  checkedAt: '2026-12-15',
  blockNumber: 200,
  blockTimestamp: 1_760_000_000,
  base: {
    address: addr(1),
    symbol: 'USDC',
    decimals: 6,
    priceFeed: addr(5),
    priceUsd: 1,
    priceSource: 'Chainlink',
  },
  supplyApr: 0.03,
  borrowApr: 0.04,
  supplyApy: 0.031,
  borrowApy: 0.041,
  utilization: 0.6,
  totalSupplied: 5_000_000,
  totalBorrowed: 3_000_000,
  totalSuppliedUsd: 5_000_000,
  totalBorrowedUsd: 3_000_000,
  availableLiquidity: 2_000_000,
  baseBorrowMin: 100,
  reserves: 1,
  targetReserves: 2,
  storeFrontPriceFactor: 0.5,
  irm: {
    supplyKink: 0.9,
    supplySlopeLow: 0.03,
    supplySlopeHigh: 0.5,
    supplyBase: 0,
    borrowKink: 0.9,
    borrowSlopeLow: 0.04,
    borrowSlopeHigh: 0.6,
    borrowBase: 0.01,
  },
  paused: null,
  collaterals: [collateral],
};

const cToken = (role: 'lend' | 'collateral', n: number) => ({
  address: addr(n),
  symbol: `c${role}`,
  name: `Curvance ${role}`,
  decimals: 6,
  asset: {
    address: addr(n + 100),
    symbol: role === 'lend' ? 'AUSD' : 'wsrUSD',
    decimals: 6,
    priceUsd: 1,
    priceError: null,
    expiry: null,
  },
  role,
  totalAssets: 3_000_000,
  totalAssetsUsd: 3_000_000,
  totalSupply: 3_000_000,
  exchangeRate: 1,
  collateralPosted: 0,
  collateralPostedUsd: 0,
  collateralCap: role === 'collateral' ? 5_000_000 : 0,
  debtCap: role === 'lend' ? 4_000_000 : 0,
  debt: role === 'lend' ? 1_000_000 : 0,
  debtUsd: role === 'lend' ? 1_000_000 : 0,
  liquidity: 2_000_000,
  liquidityUsd: 2_000_000,
  utilization: role === 'lend' ? 0.33 : null,
  interestFee: 0.1,
  accrualPeriod: 600,
  storedBorrowApr: 0.05,
  storedRateEnd: 1_760_000_000,
  borrowApr: role === 'lend' ? 0.05 : null,
  borrowApy: role === 'lend' ? 0.051 : null,
  supplyApr: role === 'lend' ? 0.02 : null,
  supplyApy: role === 'lend' ? 0.021 : null,
  maxLtv: role === 'collateral' ? 0.9 : 0,
  liquidationLtv: 0.93,
  hardLiquidationLtv: 0.95,
  liquidationBonus: 0.02,
  liquidationBonusMax: 0.05,
  closeFactor: 0.3,
  mintPaused: false,
  collateralizationPaused: false,
  borrowPaused: false,
  vaultHeld: [],
});
const curvance = toCurvanceData(
  {
    fetchedAt: NOW,
    chainId: 143,
    registry: addr(40),
    oracleManager: addr(41),
    blockNumber: 300,
    blockTimestamp: 1_760_000_000,
    markets: [
      {
        manager: addr(42),
        name: 'wsrUSD | AUSD',
        redeemPaused: false,
        liquidationPaused: false,
        transferPaused: false,
        expiry: null,
        holdPeriod: 0,
        tokens: [cToken('collateral', 50), cToken('lend', 51)],
      },
    ],
  },
  NOW,
  Date.parse(NOW),
);

const euler = {
  slug: `euler-1-${addr(60)}`,
  chainId: 1,
  address: addr(60),
  name: 'USDC in Prime',
  assetSymbol: 'USDC',
  assetAddress: addr(1),
  entity: 'Euler DAO',
  supplyApy: 0.03,
  borrowApy: 0.05,
  utilization: 0.6,
  suppliedUsd: 4_000_000,
  borrowedUsd: 2_400_000,
  liquidityUsd: 1_600_000,
  maxBorrowLtv: 0.87,
  collateralSymbols: ['WETH'],
  small: false,
  onchain: false,
  priceSource: null,
  blockNumber: null,
};

const aave = toAaveData(pool('aave-core', 'aave', 1) as never, NOW, new Set());
const spark = toAaveData(pool('sparklend', 'spark', 1) as never, NOW, new Set());
const tydroEuro = toAaveData(pool('tydro-euro', 'tydro', 57073) as never, NOW, new Set());
const comp = toCompoundData({ fetchedAt: NOW, markets: [comet] } as never, NOW);

/** One row per protocol, as the API builds it. */
export const ROWS = {
  tydro: rawAaveReserve(tydroEuro.reserves[0]!),
  aave: rawAavePoolReserve(aave.reserves[0]!),
  spark: rawAavePoolReserve(spark.reserves[0]!),
  compound: rawCometMarket(comp.markets[0]!),
  euler: rawEulerMarket(euler),
  curvance: rawCurvanceMarket(curvance.rows[0]!, 300),
};

describe('market rows of every platform', () => {
  test('each protocol has a row that validates against the Market schema', () => {
    expect(Object.keys(ROWS).toSorted()).toEqual(
      MARKET_PROTOCOL_IDS.filter((p) => p !== 'morpho').toSorted(),
    );
    for (const [protocol, row] of Object.entries(ROWS)) {
      const json = JSON.parse(JSON.stringify(licenseMarket(row).dto));
      const r = Market.safeParse(json);
      if (!r.success) throw new Error(`${protocol}: ${JSON.stringify(r.error.issues.slice(0, 4))}`);
      expect(r.data).toEqual(json);
      expect(json.protocol).toBe(protocol);
    }
  });

  test('ids and urls', () => {
    expect(ROWS.aave.id).toBe(`aave-core-${addr(1)}`);
    expect(ROWS.aave.url).toBe(`https://bearinginsider.com/markets/aave/aave-core-${addr(1)}`);
    expect(ROWS.spark.protocol).toBe('spark');
    expect(ROWS.tydro.id).toBe(`tydro-euro-${addr(1)}`);
    expect(ROWS.compound.id).toBe(`1:${addr(30)}`);
    expect(ROWS.compound.url).toBe(`https://bearinginsider.com/markets/compound/1-${addr(30)}`);
    expect(ROWS.euler.id).toBe(`1:${addr(60)}`);
    expect(ROWS.euler.url).toBe(`https://bearinginsider.com/vaults/euler-1-${addr(60)}`);
    expect(ROWS.curvance.id).toBe(`143:${addr(51)}`);
    expect(ROWS.curvance.url).toBe(`https://bearinginsider.com/markets/curvance/143-${addr(51)}`);
  });

  test('Euler figures read on-chain are returned; a CoinGecko price withholds the USD amounts', () => {
    const chain = { ...euler, onchain: true, blockNumber: 24_000_000 };
    const on = licenseEulerMarket({
      ...chain,
      priceSource: 'Euler oracle router 0x83b3…7136, USDC/USD',
    });
    expect(on.dto.supplyUsd).toBe(4_000_000);
    expect(on.dto.supplyApy).toBe(0.03);
    expect((on.dto as { maxBorrowLtv?: number }).maxBorrowLtv).toBe(0.87);
    expect(on.dto.withheld).toEqual([]);
    expect(on.gated).toEqual([]);
    const cg = licenseEulerMarket({
      ...chain,
      priceSource: "CoinGecko AUSD/USD (the vault's oracle gave no quote)",
    });
    expect(cg.dto.supplyUsd).toBeNull();
    expect(cg.dto.supplyApy).toBe(0.03);
    expect(cg.gated).toEqual(['coingecko']);
  });

  test('Euler API figures are withheld, on-chain platforms keep theirs', () => {
    const e = licenseEulerMarket(euler);
    expect(e.dto.supplyUsd).toBeNull();
    expect(e.dto.supplyApy).toBeNull();
    expect(e.dto.withheld).toContain('supplyUsd');
    expect(e.gated).toEqual(['euler-api']);
    for (const p of ['aave', 'spark', 'compound', 'curvance'] as const) {
      const l = licenseMarket(ROWS[p]);
      expect(l.dto.supplyUsd).not.toBeNull();
      expect(l.dto.withheld).toEqual([]);
      expect(l.dto.sources.length).toBeGreaterThan(0);
    }
  });
});

describe('Morpho licence by source', () => {
  test('price sources map to licence sources', () => {
    expect(morphoPriceSourceKey('Chainlink USDC/USD on Ethereum')).toBe('on-chain');
    expect(morphoPriceSourceKey('CoinGecko RLUSD/USD')).toBe('coingecko');
    // DEX pools read on-chain, also with a Chainlink EUR leg and as a market oracle's loan price.
    expect(
      morphoPriceSourceKey(
        'Uniswap v3 EURCV/USDC pool 0x1f195908f2ee7a6fc15d33b30c82298f568e805c on Ethereum',
      ),
    ).toBe('on-chain');
    expect(
      morphoPriceSourceKey(
        'Curve EUROP/EURC pool 0x7015d460019a67d1f0272a784bc18c47951d2ed1 on Ethereum × Chainlink EURC/USD',
      ),
    ).toBe('on-chain');
    expect(
      morphoPriceSourceKey(
        'Morpho market oracle (x in EURCV) × Uniswap v3 EURCV/USDC pool 0x1f19 on Ethereum',
      ),
    ).toBe('on-chain');
    expect(morphoPriceSourceKey('Morpho Read API (defillama)')).toBe('morpho-api');
    expect(morphoPriceSourceKey(null)).toBe('morpho-api');
    expect(
      morphoPriceSourceKey(
        'Morpho market oracle (wstETH in USDC) × Chainlink USDC/USD on Ethereum',
      ),
    ).toBe('on-chain');
    expect(
      morphoPriceSourceKey('Morpho market oracle (mTBILL in RLUSD) × CoinGecko RLUSD/USD'),
    ).toBe('coingecko');
  });

  test('an on-chain row with Chainlink prices withholds only createdAt', () => {
    const rules = morphoRules({
      onchain: true,
      loan: { priceSource: 'Chainlink USDC/USD on Ethereum' },
      collateral: {
        priceSource: 'Morpho market oracle (x in USDC) × Chainlink USDC/USD on Ethereum',
      },
    } as MorphoMarket);
    const gated = rules.filter((r) => r.sources.some((s) => s !== 'on-chain')).map((r) => r.path);
    expect(gated).toEqual(['createdAt']);
  });

  test('a market listed from CreateMarket logs has an on-chain createdAt: nothing withheld', () => {
    const rules = morphoRules({
      onchain: true,
      listedOnchain: true,
      loan: { priceSource: 'Chainlink USDC/USD on Ethereum' },
      collateral: {
        priceSource: 'Morpho market oracle (x in USDC) × Chainlink USDC/USD on Ethereum',
      },
    } as MorphoMarket);
    expect(rules.filter((r) => r.sources.some((s) => s !== 'on-chain'))).toEqual([]);
  });

  test('a CoinGecko loan price withholds the USD amounts, not the token amounts', () => {
    const rules = morphoRules({
      onchain: true,
      loan: { priceSource: 'CoinGecko AUSD/USD' },
      collateral: { priceSource: null },
    } as MorphoMarket);
    const of = (p: string) => rules.find((r) => r.path === p)!.sources;
    expect(of('supplyAssets')).toEqual(['on-chain']);
    expect(of('supplyUsd')).toEqual(['on-chain', 'coingecko']);
    expect(of('collateral.priceUsd')).toEqual(['morpho-api']);
  });
});
