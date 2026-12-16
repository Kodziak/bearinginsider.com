import { describe, expect, test } from 'bun:test';
import fixture from './curvance.fixture.json';
import { diffSnapshots } from './snapshot-diff';
import {
  CURVANCE_MARKETS_SOURCE,
  buildCurvanceToken,
  curvanceRateToApr,
  curvanceRateToApy,
  curvanceSnapshotSchema,
  lenderGrowthPerPeriod,
  liquidationLtv,
  type RawCurvanceToken,
} from './curvance';

const snap = curvanceSnapshotSchema.parse(fixture);
const market = (name: string) => snap.markets.find((m) => m.name === name)!;

describe('curvance rates', () => {
  // Reads at Monad block 131,309,225 (2026-12-16) of the wsrUSD | USDC market's cUSDC
  // (0x7f779f7f5316f6164dc5a25422a5ee51504b284a): the rate model returned a borrow rate of
  // 1,680,457,405 and a supply rate of 1,406,407,627 per second (1e18).
  const borrow = 1_680_457_405n;
  const totalAssets = 45_307_623.915917;
  const debt = 42_132_019.139553;
  const fee = 0.1;

  test('per-second rate to APR and APY (period compounding)', () => {
    expect(curvanceRateToApr(borrow)).toBeCloseTo(0.052993, 5);
    // 600 s periods: the compounded figure is a little above the simple one.
    const apy = curvanceRateToApy(borrow, 600);
    expect(apy).toBeGreaterThan(curvanceRateToApr(borrow));
    expect(apy).toBeCloseTo(Math.expm1(0.052993), 3);
  });

  test('lender rate matches the rate model supplyRate to 0.5%', () => {
    const g = lenderGrowthPerPeriod(borrow, debt, totalAssets, fee, 600)!;
    const perSecond = g / 600;
    // The model divides by assets held plus debt (less a tiny reserve); we divide by totalAssets.
    expect(perSecond / (1_406_407_627 / 1e18)).toBeGreaterThan(0.995);
    expect(perSecond / (1_406_407_627 / 1e18)).toBeLessThan(1.005);
  });

  test('no assets, no rate', () => {
    expect(lenderGrowthPerPeriod(borrow, 0, 0, fee, 600)).toBeNull();
  });

  test('liquidation LTV is 1 / collateral requirement', () => {
    expect(liquidationLtv(10300)).toBeCloseTo(0.970874, 6);
    expect(liquidationLtv(0)).toBe(0);
  });
});

describe('curvance snapshot (real reads, 2026-12-16)', () => {
  test('parses and keeps the chain and block', () => {
    expect(snap.chainId).toBe(143);
    expect(snap.blockNumber).toBeGreaterThan(131_000_000);
  });

  test('collateral-only tokens earn nothing: no rate, not a lend token', () => {
    const m = market('wsrUSD | USDC');
    const collateral = m.tokens.find((t) => t.symbol === 'cwsrUSD')!;
    expect(collateral.role).toBe('collateral');
    expect(collateral.supplyApy).toBeNull();
    expect(collateral.borrowApy).toBeNull();
    expect(collateral.debt).toBe(0);
    const lend = m.tokens.find((t) => t.symbol === 'cUSDC')!;
    expect(lend.role).toBe('lend');
    expect(lend.supplyApy!).toBeGreaterThan(0.04);
    expect(lend.supplyApy!).toBeLessThan(lend.borrowApy!);
    expect(lend.maxLtv).toBe(0.95);
    expect(lend.liquidationLtv).toBeGreaterThan(lend.maxLtv);
  });

  test('both tokens of the eBTC market lend, and the market is paused', () => {
    const m = market('eBTC | WBTC');
    expect(m.tokens.every((t) => t.role === 'lend')).toBe(true);
    expect(m.redeemPaused).toBe(true);
    expect(m.liquidationPaused).toBe(true);
    const wbtc = m.tokens.find((t) => t.symbol === 'cWBTC')!;
    expect(wbtc.debt / wbtc.totalAssets).toBeGreaterThan(0.999);
  });

  test('a principal-token market carries its maturity', () => {
    expect(market('PT-reUSD-10DEC2026 | USDC').expiry).toBe(1796860800);
    expect(market('wsrUSD | USDC').expiry).toBeNull();
  });

  test('Earn vault deposits are reported per token, inside totalAssets', () => {
    const t = market('savUSD | AUSD').tokens.find((x) => x.symbol === 'cAUSD')!;
    const held = t.vaultHeld.reduce((a, v) => a + v.assets, 0);
    expect(held).toBeGreaterThan(3_000_000);
    expect(held).toBeLessThan(t.totalAssets);
  });
});

describe('building a token', () => {
  const raw = (over: Partial<RawCurvanceToken> = {}): RawCurvanceToken => ({
    address: '0xa',
    symbol: 'cX',
    name: 'Curvance X',
    decimals: 6,
    asset: {
      address: '0xb',
      symbol: 'X',
      decimals: 6,
      priceRaw: 10n ** 18n,
      priceError: 0,
      expiry: null,
    },
    totalAssets: 1_000_000_000n,
    totalSupply: 1_000_000_000n,
    marketCollateralPosted: 0n,
    marketOutstandingDebt: 0n,
    assetsHeld: 1_000_000_000n,
    interestFee: 1000n,
    vestingPeriod: 600n,
    vestingRate: 0n,
    vestingEnd: 1n,
    predictedRate: 0n,
    collateralCap: 0n,
    debtCap: 0n,
    collRatio: 9000n,
    collReqSoft: 10500n,
    collReqHard: 10400n,
    liqIncBase: 10125n,
    liqIncMax: 10150n,
    closeFactorBase: 4000n,
    actions: { mint: false, collateralization: false, borrow: false },
    vaultShares: [],
    ...over,
  });

  test('an oracle error code removes the USD price instead of using it', () => {
    const t = buildCurvanceToken(raw({ asset: { ...raw().asset, priceError: 2 } }));
    expect(t.asset.priceUsd).toBeNull();
    expect(t.totalAssetsUsd).toBeNull();
  });

  test('a token with a debt cap and no debt is a lend token with a zero rate, not a missing one', () => {
    const t = buildCurvanceToken(raw({ debtCap: 5n * 10n ** 12n }));
    expect(t.role).toBe('lend');
    expect(t.supplyApy).toBe(0);
  });

  test('assetsHeld reverting leaves liquidity unknown, not zero', () => {
    const t = buildCurvanceToken(raw({ assetsHeld: null, predictedRate: null, debtCap: 1n }));
    expect(t.liquidity).toBeNull();
    expect(t.supplyApy).toBeNull();
  });
});

describe('curvance change log', () => {
  const T0 = new Date('2026-12-16T10:00:00Z');
  const T1 = new Date('2026-12-16T11:00:00Z');
  const run = (mutate: (p: typeof fixture) => void) => {
    const after = structuredClone(fixture);
    mutate(after);
    return diffSnapshots(
      CURVANCE_MARKETS_SOURCE,
      { payload: fixture, at: T0, id: 1 },
      { payload: after, at: T1, id: 2 },
    )!;
  };

  test('no change, no events (a rising exchange rate or rate is not a change)', () => {
    expect(run(() => {})).toEqual([]);
    expect(
      run((p) => {
        for (const m of p.markets)
          for (const t of m.tokens) {
            t.exchangeRate *= 1.001;
            t.borrowApy = (t.borrowApy ?? 0) + 0.01;
          }
      }),
    ).toEqual([]);
  });

  test('a market manager pause is one event for the market', () => {
    const out = run((p) => {
      p.markets.find((m) => m.name === 'wsrUSD | USDC')!.redeemPaused = true;
    });
    expect(out.map((e) => e.kind)).toEqual(['setting-change']);
    expect(out[0]!.productSlug).toStartWith('curvancemarket-143-');
  });

  test('a lowered collateral cap and a lower borrow limit are reported', () => {
    const out = run((p) => {
      const t = p.markets.find((m) => m.name === 'wsrUSD | USDC')!.tokens[0]!;
      t.collateralCap = t.collateralCap / 2;
      t.maxLtv = 0.9;
    });
    expect(out.map((e) => e.kind).toSorted()).toEqual(['limit-change', 'risk-param-change']);
  });
});
