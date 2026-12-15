import { describe, expect, test } from 'bun:test';
import {
  COMET_MARKETS,
  buildCometMarket,
  cometMarketSchema,
  cometRateAt,
  cometRateToApr,
  cometRateToApy,
  cometUsdPrice,
  type RawComet,
} from './compound';

describe('comet rates', () => {
  test('per-second rate to APR and APY', () => {
    // 1e18 scale: 1.585e9 per second ~ 5% a year simple.
    const perSecond = 1_585_489_599n;
    expect(cometRateToApr(perSecond)).toBeCloseTo(0.05, 6);
    expect(cometRateToApy(perSecond)).toBeCloseTo(Math.expm1(0.05), 6);
    expect(cometRateToApr(0n)).toBe(0);
  });

  test('kinked model matches the rate the cUSDCv3 Comet returned (Ethereum, 2026-12-15)', () => {
    // Dry run of 2026-12-15: utilization 0.6482536616, getSupplyRate and getBorrowRate gave
    // 2.33371318% and 3.30071902% APR; the stored curve parameters must reproduce them.
    const u = 0.6482536616498016;
    const supply = { kink: 0.9, slopeLow: 0.035999999986896, slopeHigh: 3.19599999999648, base: 0 };
    const borrow = {
      kink: 0.9,
      slopeLow: 0.027777999977136,
      slopeHigh: 3.5999999999825762,
      base: 0.014999999976144,
    };
    expect(cometRateAt(u, supply)).toBeCloseTo(0.02333713180392, 9);
    expect(cometRateAt(u, borrow)).toBeCloseTo(0.033007190161824, 9);
    expect(cometRateAt(0.95, supply)).toBeCloseTo(
      0.9 * supply.slopeLow + 0.05 * supply.slopeHigh,
      12,
    );
  });
});

describe('comet prices', () => {
  test('USD from a base-quoted market: price / base price x base USD', () => {
    // cWETHv3 prices in ETH: weETH 1.1105 ETH, base 1.0, ETH at $1,387.13.
    expect(cometUsdPrice(111_054_449n, 100_000_000n, 1387.13)).toBeCloseTo(1540.4, 0);
  });
  test('missing or zero inputs give null, never 0', () => {
    expect(cometUsdPrice(null, 1n, 1)).toBeNull();
    expect(cometUsdPrice(1n, 0n, 1)).toBeNull();
    expect(cometUsdPrice(1n, 1n, null)).toBeNull();
  });
});

const raw = (over: Partial<RawComet> = {}): RawComet => ({
  def: COMET_MARKETS[0]!,
  blockNumber: 100n,
  blockTimestamp: 1_797_000_000n,
  name: 'Compound USDC',
  symbol: 'cUSDCv3',
  base: { address: '0xa', symbol: 'USDC', decimals: 6, priceFeed: '0xf' },
  basePriceRaw: 100_000_000n,
  baseUsd: 1,
  baseUsdSource: 'own feed',
  utilization: 650_000_000_000_000_000n,
  supplyRate: 740_000_000n,
  borrowRate: 1_046_000_000n,
  totalSupply: 1_000_000_000_000n,
  totalBorrow: 650_000_000_000n,
  baseBorrowMin: 100_000_000n,
  reserves: 5_000_000_000n,
  targetReserves: null,
  storeFrontPriceFactor: null,
  irm: null,
  paused: { supply: false, transfer: false, withdraw: false, absorb: false, buy: false },
  collaterals: [
    {
      asset: '0xc',
      symbol: 'WETH',
      decimals: 18,
      priceFeed: '0xp',
      priceRaw: 138_713_160_000n,
      borrowCollateralFactor: 830_000_000_000_000_000n,
      liquidateCollateralFactor: 900_000_000_000_000_000n,
      liquidationFactor: 950_000_000_000_000_000n,
      supplyCap: 0n,
      totalSupplyAsset: 2n * 10n ** 18n,
    },
  ],
  ...over,
});

describe('buildCometMarket', () => {
  test('totals, factors, penalty and a closed cap', () => {
    const m = buildCometMarket(raw());
    expect(cometMarketSchema.safeParse(m).success).toBe(true);
    expect(m.totalSupplied).toBe(1_000_000);
    expect(m.totalBorrowedUsd).toBe(650_000);
    expect(m.availableLiquidity).toBe(350_000);
    expect(m.utilization).toBeCloseTo(0.65, 12);
    const c = m.collaterals[0]!;
    expect(c.borrowCollateralFactor).toBeCloseTo(0.83, 12);
    expect(c.liquidationPenalty).toBeCloseTo(0.05, 12);
    // Comet: a cap of 0 means no new supply, kept as 0 (Aave's 0 = no cap does not apply).
    expect(c.supplyCap).toBe(0);
    expect(c.totalSuppliedUsd).toBeCloseTo(2 * 1387.1316, 3);
  });

  test('no USD price leaves USD figures null', () => {
    const m = buildCometMarket(raw({ baseUsd: null }));
    expect(m.totalSuppliedUsd).toBeNull();
    expect(m.collaterals[0]!.priceUsd).toBeNull();
  });

  test('the reviewed list has one entry per chain and key', () => {
    const ids = COMET_MARKETS.map((m) => `${m.chainId}:${m.key}`);
    expect(new Set(ids).size).toBe(ids.length);
    expect(COMET_MARKETS.filter((m) => m.quote === 'base').every((m) => m.usdRef)).toBe(true);
  });
});
