import { describe, expect, test } from 'bun:test';
import fixture from './wildcat.fixture.json';
import {
  mergeWildcatHistory,
  parseWildcatSlug,
  toWildcatMarket,
  wildcatAprToApy,
  wildcatCapacityUsed,
  wildcatDelinquentFor,
  wildcatOpenForDeposits,
  wildcatReserveHeld,
  wildcatSeries,
  wildcatSlug,
  wildcatUsdPerUnit,
  type WildcatRaw,
} from './wildcat';

// Raw reads of five markets (four on Ethereum, one on Plasma) at one block, see wildcat-markets.ts.
const raws = fixture.raws as unknown as WildcatRaw[];
const none = { at: null, block: null };
const build = (i: number, over: Partial<Parameters<typeof toWildcatMarket>[1]> = {}) =>
  toWildcatMarket(raws[i]!, {
    usdPerUnit: 1,
    delinquentSince: none,
    created: none,
    history: [],
    ...over,
  });

describe('toWildcatMarket', () => {
  test('supply is what lenders are owed, held is what the market holds, never summed', () => {
    const m = build(0);
    expect(m.name).toBe('Wintermute Trading USD Coin');
    expect(m.supply).toBeCloseTo(59_030_499.574845, 3);
    expect(m.held).toBeCloseTo(1_723_191.489618, 3);
    expect(m.supplyUsd).toBeCloseTo(m.supply, 6);
    expect(m.heldUsd).toBeCloseTo(m.held, 6);
    // unclaimed withdrawals and protocol fees sit inside held, so the reserve is less than held
    const { reserve, share } = wildcatReserveHeld(m);
    expect(reserve).toBeCloseTo(m.held - m.unclaimed - m.protocolFees, 6);
    expect(reserve).toBeLessThan(m.held);
    expect(share).toBeCloseTo(reserve / m.supply, 9);
  });

  test('rate, scale factor and fees read from the state', () => {
    const m = build(0);
    expect(m.apr).toBeCloseTo(0.085, 9);
    expect(m.protocolFee).toBeCloseTo(0.05, 9);
    expect(m.delinquencyFee).toBeCloseTo(0.05, 9);
    expect(m.graceSeconds).toBe(172_800);
    expect(m.withdrawalCycleSeconds).toBe(86_400);
    expect(m.scaleFactor).toBeGreaterThan(1.19);
    expect(m.scaleFactor).toBeLessThan(1.2);
    expect(m.lastAccrual).toBe(new Date(1_797_433_559 * 1000).toISOString());
  });

  test('access: open through the shared provider, fixed term end and flags from the hooks', () => {
    expect(build(0).access).toMatchObject({
      mode: 'open',
      template: 'open-term',
      minimumDeposit: 1000,
    });
    const kinto = build(2);
    expect(kinto.access).toMatchObject({
      template: 'fixed-term',
      withdrawalRequiresAccess: true,
      transfersDisabled: true,
      fixedTermEnd: new Date(1_759_215_600 * 1000).toISOString(),
    });
  });

  test('no price: USD figures are null, units stay', () => {
    const m = build(0, { usdPerUnit: null });
    expect(m.supplyUsd).toBeNull();
    expect(m.heldUsd).toBeNull();
    expect(m.supply).toBeGreaterThan(0);
  });

  test('delinquentSince only carries over while the market is delinquent', () => {
    const since = { at: '2025-09-30T07:27:00.000Z', block: 1 };
    expect(build(0, { delinquentSince: since }).delinquentSince).toBeNull();
    const selini = build(1, { delinquentSince: since });
    expect(selini.isDelinquent).toBe(selini.delinquentSince !== null);
  });
});

describe('rates', () => {
  test('apr to apy compounds per second', () => {
    expect(wildcatAprToApy(0)).toBe(0);
    expect(wildcatAprToApy(0.085)).toBeCloseTo(0.08871, 4);
    expect(wildcatAprToApy(0.1)).toBeGreaterThan(0.1);
  });
});

describe('history', () => {
  const DAY = 86_400_000;
  test('one reading per UTC day, the later one wins, old days drop out', () => {
    const t0 = Date.UTC(2026, 11, 1, 6);
    let h = mergeWildcatHistory([], t0, 1.1);
    h = mergeWildcatHistory(h, t0 + 3_600_000, 1.1001);
    expect(h).toEqual([[t0 + 3_600_000, 1.1001]]);
    h = mergeWildcatHistory(h, t0 + DAY, 1.1003);
    expect(h).toHaveLength(2);
    h = mergeWildcatHistory(h, t0 + 200 * DAY, 1.2, 120);
    expect(h).toEqual([[t0 + 200 * DAY, 1.2]]);
  });
  test('series feeds the apy code as nav points', () => {
    expect(wildcatSeries({ history: [[5, 1.5]] })).toEqual([{ t: 5, nav: 1.5 }]);
  });
});

describe('open for deposits and capacity', () => {
  const base = { isClosed: false, isDelinquent: false, capacity: 100, supply: 50 };
  test('closed, delinquent, no cap or a full cap are not open', () => {
    expect(wildcatOpenForDeposits(base)).toBe(true);
    expect(wildcatOpenForDeposits({ ...base, isClosed: true })).toBe(false);
    expect(wildcatOpenForDeposits({ ...base, isDelinquent: true })).toBe(false);
    expect(wildcatOpenForDeposits({ ...base, capacity: 0 })).toBe(false);
    expect(wildcatOpenForDeposits({ ...base, supply: 99 })).toBe(false);
  });
  test('capacity used', () => {
    expect(wildcatCapacityUsed(base)).toBe(0.5);
    expect(wildcatCapacityUsed({ capacity: 0, supply: 5 })).toBeNull();
    expect(wildcatCapacityUsed({ capacity: 10, supply: 50 })).toBe(1);
  });
});

describe('delinquency, slugs and prices', () => {
  test('time since delinquent', () => {
    const now = Date.parse('2025-10-01T07:27:00Z');
    expect(
      wildcatDelinquentFor({ isDelinquent: true, delinquentSince: '2025-09-30T07:27:00Z' }, now),
    ).toBe(86_400);
    expect(wildcatDelinquentFor({ isDelinquent: false, delinquentSince: null }, now)).toBeNull();
    expect(wildcatDelinquentFor({ isDelinquent: true, delinquentSince: null }, now)).toBeNull();
  });
  test('slug round trip', () => {
    const a = '0xC9499006a149C553d18171747ED19Aa7C6Dd19E2';
    const slug = wildcatSlug(1, a);
    expect(slug).toBe(`wildcat-1-${a.toLowerCase()}`);
    expect(parseWildcatSlug(slug)).toEqual({ chainId: 1, address: a.toLowerCase() });
    expect(parseWildcatSlug('wildcat-x')).toBeNull();
    expect(parseWildcatSlug('ember-1-0x1')).toBeNull();
  });
  test('usd per unit: stablecoins at one, priced assets from the list, others none', () => {
    expect(wildcatUsdPerUnit('USDC', [])).toBe(1);
    expect(wildcatUsdPerUnit('WETH', [{ key: 'ETH', usd: 3000 }])).toBe(3000);
    expect(wildcatUsdPerUnit('WETH', [])).toBeNull();
    expect(wildcatUsdPerUnit('NOPE', [])).toBeNull();
  });
});
