import { describe, expect, test } from 'bun:test';
import {
  AAVE_MARKETS,
  aaveEModeSchema,
  debtCeilingToUsd,
  aaveSnapshotSchema,
  bonusToRatio,
  bpsToRatio,
  buildAaveReserve,
  capToNull,
  rayAprToApy,
  aaveRayToNumber,
  sharePriceApy,
  type RawAaveReserve,
} from './aave';

describe('ray math', () => {
  test('ray to number', () => {
    expect(aaveRayToNumber(10n ** 27n)).toBe(1);
    expect(aaveRayToNumber('45000000000000000000000000')).toBeCloseTo(0.045, 12);
    expect(aaveRayToNumber(0n)).toBe(0);
  });

  test('APR to APY compounds per second', () => {
    // 5% APR -> 5.1267% APY (e^0.05 - 1 for continuous, per-second is within 1e-9 of it).
    const apy = rayAprToApy(5n * 10n ** 25n);
    expect(apy).toBeCloseTo(Math.expm1(0.05), 8);
    expect(apy).toBeGreaterThan(0.05);
    expect(rayAprToApy(0n)).toBe(0);
  });

  test('matches a live Tydro USDe supply rate', () => {
    // liquidityRate 6867492257810702 ray = 6.87e-12 APR: APY equals APR to 12 digits.
    expect(rayAprToApy('6867492257810702')).toBeCloseTo(6.867e-12, 15);
  });
});

describe('config helpers', () => {
  test('bps, bonus and caps', () => {
    expect(bpsToRatio(8300)).toBe(0.83);
    expect(bonusToRatio(10750n)).toBeCloseTo(0.075, 12);
    expect(bonusToRatio(0n)).toBe(0);
    expect(capToNull(0n)).toBeNull();
    expect(capToNull(4950n)).toBe(4950);
  });

  test('share price APY', () => {
    const week = 7 * 86_400;
    // +0.1% in a week -> (1.001)^(365/7) - 1 = 5.34%
    expect(sharePriceApy(1.001, 1, week)).toBeCloseTo(0.0535, 3);
    expect(sharePriceApy(1, 1, week)).toBe(0);
    expect(sharePriceApy(1, 0, week)).toBeNull();
    expect(sharePriceApy(1, 1, 0)).toBeNull();
  });

  test('Avant senior APY from the 24-hour share-price change', () => {
    // savkBTC convertToAssets(1e18) read on Ink on 2026-12-18: now and exactly 86,400 s earlier.
    // Avant's app showed 2.72% at the time.
    expect(sharePriceApy(1.007846018806747, 1.007771955981087, 86_400)).toBeCloseTo(0.02719, 4);
  });
});

const raw: RawAaveReserve = {
  asset: '0x73E0C0d45E048D25Fc26Fa3159b0aA04BfA4Db98',
  symbol: 'kBTC',
  decimals: 8,
  priceRaw: 5_037_446_000_000n,
  baseCurrencyUnit: 100_000_000n,
  oracleSource: '0xCD4D9b45bEe25e429Ed010DfA8397E221f2D7Fce',
  aToken: '0xC712C3a5624de08EA593FB23270804B47942564e',
  variableDebtToken: '0x47D9b89775958F0b5c7734C5570565Ce575e7e94',
  totalAToken: 144_633_314_450n,
  totalVariableDebt: 12_468_326n,
  availableLiquidity: 144_000_000_000n,
  liquidityRate: 3_448_576_724_527_376_797_875n,
  variableBorrowRate: 80_007_662_769_856_759_588_758_727n,
  ltv: 8500n,
  liquidationThreshold: 8700n,
  liquidationBonus: 10500n,
  reserveFactor: 5000n,
  supplyCap: 4950n,
  borrowCap: 1n,
  usageAsCollateralEnabled: true,
  borrowingEnabled: false,
  isActive: true,
  isFrozen: false,
  isPaused: false,
  irm: null,
  incentivesApr: null,
  incentivesBorrowApr: null,
};

describe('reserve builder', () => {
  const r = buildAaveReserve(raw);
  test('amounts, usd and rates', () => {
    expect(r.priceUsd).toBeCloseTo(50374.46, 2);
    expect(r.totalSupplied).toBeCloseTo(1446.3331445, 6);
    expect(r.totalSuppliedUsd).toBeCloseTo(1446.3331445 * 50374.46, 0);
    expect(r.utilization).toBeCloseTo(12_468_326 / 144_633_314_450, 12);
    expect(r.borrowApy).toBeCloseTo(0.0833, 3);
    expect(r.ltv).toBe(0.85);
    expect(r.liquidationBonus).toBeCloseTo(0.05, 12);
    expect(r.supplyCap).toBe(4950);
  });

  test('snapshot schema accepts it and rejects NaN', () => {
    const ok = {
      fetchedAt: '2026-12-04T00:00:00.000Z',
      markets: [
        {
          protocol: 'tydro',
          chainId: 57073,
          pool: '0x2816cf15F6d2A220E789aA011D5EE4eB6c47FEbA',
          addressesProvider: '0x4172E6aAEC070ACB31aaCE343A58c93E4C70f44D',
          dataProvider: '0x96086C25d13943C80Ff9a19791a40Df6aFC08328',
          oracle: '0x4758213271BFdC72224A7a8742dC865fC97756e1',
          blockNumber: 1,
          blockTimestamp: 1,
          totalSuppliedUsd: 1,
          totalBorrowedUsd: 0,
          reserves: [r],
        },
      ],
      earn: [],
    };
    expect(aaveSnapshotSchema.safeParse(ok).success).toBe(true);
    const bad = structuredClone(ok);
    bad.markets[0]!.reserves[0]!.priceUsd = Number.NaN;
    expect(aaveSnapshotSchema.safeParse(bad).success).toBe(false);
  });
});

describe('e-mode', () => {
  test('is optional on a reserve, so snapshots stored before it parse', () => {
    expect(
      aaveEModeSchema.safeParse({
        id: 2,
        label: 'Stablecoins',
        ltv: 0.9,
        liquidationThreshold: 0.92,
        liquidationBonus: 0.04,
        collateral: true,
        borrowable: false,
      }).success,
    ).toBe(true);
  });
});

describe('more than Tydro', () => {
  test('a Tydro-only snapshot stored before market keys still parses', () => {
    // Shape of an aave:markets row from before AAVE_MARKETS: no key, name, failed or debt ceiling.
    const old = {
      fetchedAt: '2026-12-14T10:40:00.000Z',
      markets: [
        {
          protocol: 'tydro',
          chainId: 57073,
          pool: '0x2816cf15F6d2A220E789aA011D5EE4eB6c47FEbA',
          addressesProvider: '0x4172E6aAEC070ACB31aaCE343A58c93E4C70f44D',
          dataProvider: '0x1',
          oracle: '0x2',
          blockNumber: 1,
          blockTimestamp: 1,
          totalSuppliedUsd: 1,
          totalBorrowedUsd: 0,
          reserves: [],
        },
      ],
      earn: [],
    };
    const parsed = aaveSnapshotSchema.safeParse(old);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.markets[0]?.key).toBeUndefined();
    expect(parsed.data?.failed).toBeUndefined();
  });

  test('the reviewed pool list: unique keys, Tydro first, sourced addresses', () => {
    const keys = AAVE_MARKETS.map((m) => m.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(AAVE_MARKETS[0]?.protocol).toBe('tydro');
    for (const m of AAVE_MARKETS.filter((x) => x.protocol !== 'tydro')) {
      expect(m.sourceUrl).toMatch(/^https:\/\/github\.com\//);
      expect(m.pool).toMatch(/^0x[0-9a-fA-F]{40}$/);
    }
  });

  test('isolation-mode debt ceiling is stored in cents; 0 is not isolated', () => {
    expect(debtCeilingToUsd(0n)).toBeNull();
    expect(debtCeilingToUsd(500_000_000n)).toBe(5_000_000);
  });
});
