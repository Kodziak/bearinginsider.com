import { describe, expect, test } from 'bun:test';
import {
  compoundPeriodReturn,
  lagoonBaseRow,
  lagoonDetailSchema,
  lagoonListItemSchema,
  lagoonUnits,
  lagoonSpan,
  lagoonStartReading,
  lagoonValuationSpan,
  lagoonWindowDays,
  lagoonWindowStart,
  lagoonVaultSlug,
  slotAddress,
  slotState,
  slotUint,
  toLagoonVault,
  units,
  withLagoonOnchain,
  type LagoonOnchain,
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

describe('storage words', () => {
  test('addresses, integers and state', () => {
    // Syntropia USDC on 2026-12-18: roles.safe and FeeManager.highWaterMark.
    expect(slotAddress('0x0000000000000000000000003dab62f33e7032bd33c532808092d033887eb456')).toBe(
      '0x3dab62f33e7032bd33c532808092d033887eb456',
    );
    expect(slotAddress(`0x${'0'.repeat(64)}`)).toBeNull();
    expect(slotAddress(null)).toBeNull();
    expect(slotUint('0x0000000000000000000000000000000000000000000000000000000000110b10')).toBe(
      1116944n,
    );
    expect(slotState(`0x${'0'.repeat(63)}1`)).toBe('Closing');
    expect(slotState(`0x${'0'.repeat(63)}9`)).toBeNull();
    expect(units(1116944n, 6)).toBeCloseTo(1.116944, 9);
  });
});

describe('windows from the daily on-chain share price', () => {
  const day = (d: string, p: number) => ({ day: d, sharePrice: p });
  const hist = [day('2026-11-10', 1.0), day('2026-11-18', 1.01), day('2026-12-11', 1.02)];
  const now = Date.parse('2026-12-18T12:00:00Z') / 1000;
  test('newest day at least the window before', () => {
    expect(lagoonWindowStart(hist, now, 30)).toEqual(day('2026-11-18', 1.01));
    expect(lagoonWindowStart(hist, now, 7)).toEqual(day('2026-12-11', 1.02));
    expect(lagoonWindowStart(hist.slice(2), now, 30)).toBeNull();
    // A vault younger than the window starts from its first price.
    expect(lagoonWindowStart(hist.slice(2), now, 30, true)).toEqual(day('2026-12-11', 1.02));
  });
  test('compounded over the real days; nothing when no valuation settled in the window', () => {
    const s = lagoonSpan(1.02, day('2026-11-18', 1.01), now, true);
    expect(s.days).toBeCloseTo(30.5, 6);
    expect(s.ret).toBeCloseTo(0.0099, 4);
    expect(s.apy).toBeCloseTo(compoundPeriodReturn(1.02 / 1.01 - 1, 30.5)!, 10);
    expect(lagoonSpan(1.02, day('2026-11-18', 1.01), now, false).apy).toBeNull();
    const before = Date.parse('2026-11-17T00:00:00Z') / 1000;
    expect(lagoonSpan(1.02, day('2026-11-18', 1.01), now, true, before).ret).toBeNull();
    expect(lagoonSpan(1.02, day('2026-12-15', 1.01), now, true).apy).toBeNull(); // 3.5 days
  });
});

describe('withLagoonOnchain', () => {
  const now = Date.parse('2026-12-18T12:00:00Z') / 1000;
  const oc: LagoonOnchain = {
    blockNumber: 1,
    blockTime: now,
    name: 'Sandbox',
    symbol: 'syn',
    decimals: 18,
    asset: { address: '0xa0b8', symbol: 'USDC', decimals: 6 },
    totalAssets: 1_000_000,
    totalSupply: 900_000,
    sharePrice: 1.12,
    highWaterMark: 1.13,
    fees: { management: 0.01, performance: 0.1, entry: 0, exit: 0, protocol: 0.1 },
    pendingDeposits: 5,
    pendingRedemptions: 0,
    lastValuationAt: now - 86_400,
    owner: null,
    safe: null,
    valuationManager: null,
    whitelistManager: null,
    feeReceiver: null,
    feeRegistry: null,
    silo: null,
    state: 'Open',
    paused: false,
    whitelist: true,
    asyncOnly: null,
    version: 'v0.5.0',
    priceUsd: 0.999,
    priceSource: 'Chainlink USDC/USD',
    priceAt: null,
    // Valuation times: Dec 10 and Nov 17, 00:00 UTC; the latest valuation is Dec 17, 12:00.
    from7d: { day: '2026-12-11', sharePrice: 1.118, at: Date.parse('2026-12-10T00:00:00Z') / 1000 },
    from30d: { day: '2026-11-18', sharePrice: 1.11, at: Date.parse('2026-11-17T00:00:00Z') / 1000 },
    window7dDays: null,
    apy7d: null,
  };
  test('figures from the contract, display fields from the API', () => {
    const api = toLagoonVault(item, detail(), NOW);
    const v = withLagoonOnchain(api, oc);
    expect(v.name).toBe('Syntropia USDC');
    expect(v.curators).toEqual(api.curators);
    expect(v.extras).toEqual(api.extras);
    expect(v.tvlUsd).toBeCloseTo(999_000, 6);
    expect(v.sharePrice).toBe(1.12);
    expect(v.highWaterMark).toBe(1.13);
    expect(v.return30d).toBeCloseTo(1.12 / 1.11 - 1, 10);
    expect(v.window30dDays).toBeCloseTo(30.5, 6);
    expect(v.apy30d).toBeCloseTo(compoundPeriodReturn(1.12 / 1.11 - 1, 30.5)!, 10);
    expect(v.returnSinceInception).toBeCloseTo(0.12, 10);
    expect(v.fees.protocol).toBe(0.1);
    expect(v.whitelist).toBe(true);
    expect(v.onchain?.window7dDays).toBeCloseTo(7.5, 6);
    expect(v.onchain?.apy7d).toBeCloseTo(compoundPeriodReturn(1.12 / 1.118 - 1, 7.5)!, 10);
  });
  test('under seven days between valuations: Lagoon’s 30-day figure stays', () => {
    const api = toLagoonVault(item, detail(), NOW);
    const short = withLagoonOnchain(api, {
      ...oc,
      from30d: { day: '2026-12-14', sharePrice: 1.11, at: now - 5 * 86_400 },
    });
    expect(short.apy30d).toBe(api.apy30d);
    expect(short.window30dDays).toBe(api.window30dDays);
    expect(short.onchain?.apy30d).toBeNull();
  });
  test('no price: TVL unknown; no read: API row', () => {
    const api = toLagoonVault(item, detail(), NOW);
    expect(withLagoonOnchain(api, { ...oc, priceUsd: null }).tvlUsd).toBeNull();
    const none = withLagoonOnchain(api, null);
    expect(none.onchain).toBeNull();
    expect(none.apy30d).toBe(api.apy30d);
  });
});

describe('valuation windows', () => {
  const t = (iso: string) => Date.parse(iso) / 1000;
  const row = (day: string, sharePrice: number, block: number) => ({ day, sharePrice, block });
  // Weekly valuations: the price steps on Nov 13, Nov 20, Nov 27 and Dec 17.
  const hist = [
    row('2026-11-12', 1.0, 100),
    row('2026-11-13', 1.01, 101),
    row('2026-11-17', 1.01, 105),
    row('2026-11-18', 1.01, 106),
    row('2026-11-20', 1.02, 108),
    row('2026-12-17', 1.05, 135),
  ];
  const endAt = t('2026-12-17T10:00:00Z');

  test('the window starts at the newest reading at or before the cutoff', () => {
    // Cutoff Nov 17 10:00: the Nov 17 reading (00:00) is the newest at or before it.
    expect(lagoonStartReading(hist, endAt, 30)?.block).toBe(105);
    expect(lagoonStartReading(hist, endAt, 7)?.block).toBe(108);
    // A vault younger than the window starts from its first reading.
    expect(lagoonStartReading(hist.slice(4), endAt, 30)?.block).toBe(108);
    expect(lagoonStartReading([], endAt, 30)).toBeNull();
  });

  test('APY between the two valuations, none under seven days', () => {
    const from = { sharePrice: 1.02, at: t('2026-11-19T15:00:00Z') };
    const s = lagoonValuationSpan(1.05, from, endAt, true);
    const days = (endAt - from.at) / 86_400;
    expect(s.days).toBeCloseTo(days, 10);
    expect(s.apy).toBeCloseTo(compoundPeriodReturn(1.05 / 1.02 - 1, days)!, 10);
    expect(
      lagoonValuationSpan(1.05, { ...from, at: endAt - 6 * 86_400 }, endAt, true).apy,
    ).toBeNull();
    expect(lagoonValuationSpan(1.05, from, endAt, false).apy).toBeNull();
    expect(lagoonValuationSpan(1.05, { sharePrice: 1.02 }, endAt, true).ret).toBeNull();
  });
});

describe('lagoonBaseRow', () => {
  const contract = {
    name: 'Sandbox',
    symbol: 'sbx',
    decimals: 18,
    asset: { address: '0xa0b8', symbol: 'USDC', decimals: 6 },
  };
  test('registry name, curators and category over the contract name', () => {
    const r = lagoonBaseRow({
      chainId: 42161,
      address: '0x0182',
      contract,
      registry: {
        name: 'DACM LIT Strategy',
        curators: [{ id: 'dacm', name: 'DACM', url: 'https://dacm.io' }],
        category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
        assetClass: 'usd',
      },
      item: null,
      detail: null,
    });
    expect(r.name).toBe('DACM LIT Strategy');
    expect(r.curators.map((c) => c.name)).toEqual(['DACM']);
    expect(r.strategyCategory?.key).toBe('market_neutral_crypto');
    expect(r.asset.category).toBe('usd');
    expect(r.detailOk).toBe(false);
  });
  test('a vault the registry does not know: contract name, no curator, no category', () => {
    const r = lagoonBaseRow({
      chainId: 1,
      address: '0xabc',
      contract,
      registry: null,
      item: null,
      detail: null,
    });
    expect(r.name).toBe('Sandbox');
    expect(r.curators).toEqual([]);
    expect(r.strategyCategory).toBeNull();
    expect(r.asset.symbol).toBe('USDC');
  });
});
