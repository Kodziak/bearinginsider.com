import { describe, expect, test } from 'bun:test';
import type { VaultSummary } from './data';
import { headlineApy, onHeadline, positionOf, reportedApy, windowOf } from './vault-position';
import { pp } from './yield-sources';

const kamino = (over: Partial<VaultSummary> = {}): VaultSummary =>
  ({
    slug: 'kamino-a',
    provider: 'kamino',
    name: 'Sentora PYUSD',
    category: 'lending',
    denomination: 'USD',
    tvlUsd: 5_000_000,
    netApy: 0.0375,
    apySource: 'kamino-api',
    yield: {
      base: 0.0375,
      total: 0.0816,
      incentivesTracked: true,
      incentives: [{ name: 'Farm rewards', form: 'token', apy: 0.0441, inTotal: true }],
    },
    ...over,
  }) as unknown as VaultSummary;

const TBILL = 0.0444;

describe('vault headline', () => {
  // 2026-12-08: the Kamino page showed 3.75% next to "-0.69 pp vs T-bill" while the sentence said
  // "3.72 pp above T-bills". The big number, the pp chip and the sentence must share one value.
  test('headline, pp gap and sentence share one value', () => {
    const v = kamino();
    const pos = positionOf(v, [v], TBILL);
    // The base, the same number the vault list, compare and the API show; incentives are apart.
    expect(pos.headline).toBe(0.0375);
    expect(headlineApy(v)).toBe(pos.headline);
    expect(pos.tbillGap).toBeCloseTo(-0.0069, 6);
    expect(pp(pos.tbillGap)).toBe('−0.69 pp');
    expect(pos.sentence).toContain('0.69 pp below T-bills');
    expect(pos.window).toBe('realized 30d APY, after fees');
  });

  test('without tracked incentives the base is the headline everywhere', () => {
    const v = kamino({
      yield: { base: 0.0375, total: null, incentivesTracked: false, incentives: [] },
    } as unknown as Partial<VaultSummary>);
    const pos = positionOf(v, [v], TBILL);
    expect(pos.headline).toBe(0.0375);
    expect(pos.tbillGap).toBeCloseTo(-0.0069, 6);
    expect(pos.sentence).toContain('0.69 pp below T-bills');
  });

  test('no APY gives no headline and no gap', () => {
    const v = kamino({ netApy: null, yield: null, apySource: null });
    const pos = positionOf(v, [v], TBILL);
    expect(pos.headline).toBeNull();
    expect(pos.tbillGap).toBeNull();
  });

  test('non-USD products have no T-bill gap', () => {
    const v = kamino({ denomination: 'ETH' });
    expect(positionOf(v, [v], TBILL).tbillGap).toBeNull();
  });
});

describe('house APY headline', () => {
  const house = (apy: number) => ({ apy, days: 30, fromT: 0, toT: 30 * 86_400_000 });
  const acc = kamino({
    slug: 'accountable-a',
    provider: 'accountable',
    netApy: 0.1547,
    apySource: 'accountable-api',
    houseApy: house(0.2305),
    yield: { base: 0.1547, total: 0.1547, incentivesTracked: true, incentives: [] },
  } as unknown as Partial<VaultSummary>);

  test('the house figure is the headline, and the provider figure is stated apart', () => {
    expect(headlineApy(acc)).toBe(0.2305);
    expect(positionOf(acc, [acc], TBILL).headline).toBe(0.2305);
    expect(reportedApy(acc)).toBe(0.1547);
    expect(windowOf(acc)).toBe('realised 30d share-price APY, after fees');
  });

  test('incentives sit on top of the house figure', () => {
    const split = { ...acc, yield: { ...acc.yield!, base: 0.1, total: 0.12 } };
    expect(onHeadline(split)!.base).toBe(0.2305);
    expect(onHeadline(split)!.total).toBeCloseTo(0.2505, 6);
    const unsplit = {
      ...acc,
      yield: {
        base: null,
        total: 0.1547,
        incentivesTracked: true,
        incentives: [{ name: 'ACC', form: 'token', apy: 0.015, inTotal: true }],
      },
    } as unknown as VaultSummary;
    expect(onHeadline(unsplit)!.total).toBeCloseTo(0.2455, 6);
    // Without a house figure the provider's yield is returned as it is (no double counting).
    const v = kamino({ yield: unsplit.yield } as unknown as Partial<VaultSummary>);
    expect(onHeadline(v)).toBe(v.yield);
  });

  test('without a house figure the provider figure stays the headline', () => {
    const v = kamino();
    expect(headlineApy(v)).toBe(0.0375);
    expect(reportedApy(v)).toBeNull();
  });

  test('peers and their median use only products with a house figure', () => {
    const peer = (slug: string, apy: number | null) =>
      kamino({
        slug,
        netApy: 0.5,
        houseApy: apy === null ? null : house(apy),
      } as unknown as Partial<VaultSummary>);
    const all = [acc, peer('a', 0.04), peer('b', 0.05), peer('c', 0.06), peer('d', null)];
    const pos = positionOf(acc, all, TBILL);
    expect(pos.peers.map((p) => p.slug)).toEqual(['a', 'b', 'c']);
    expect(pos.median).toBe(0.05);
  });
});
