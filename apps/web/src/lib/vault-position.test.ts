import { describe, expect, test } from 'bun:test';
import type { VaultSummary } from './data';
import { headlineApy, positionOf } from './vault-position';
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
