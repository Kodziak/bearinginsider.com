import { describe, expect, test } from 'bun:test';
import {
  premiumOf,
  premiumText,
  type DexPrice,
  type RefPrice,
  type Session,
} from './equity-price-rule';

const ref: RefPrice = { value: 100, at: '2026-12-15T15:00:00Z', label: 'Backed’s quote' };
const dex: DexPrice = {
  value: 101,
  at: '2026-12-15T15:10:00Z',
  block: 1,
  chainId: 196,
  pool: '0xpool',
  fee: 500,
  quoteSymbol: 'USDC',
  wrapped: true,
  traded: '0xwrap',
  quoteBalance: 50_000,
};
const open: Session = {
  period: 'market',
  at: '2026-12-15T14:55:00Z',
  endsAt: '2026-12-15T21:00:00Z',
};

describe('premiumOf', () => {
  test('both prices close in time, in the regular session: premium, dated by the older one', () => {
    const p = premiumOf(ref, dex, open, false);
    expect(p.value).toBeCloseTo(0.01, 10);
    expect(p.at).toBe('2026-12-15T15:00:00.000Z');
  });

  test('a reference alone never gives a premium', () => {
    expect(premiumOf(ref, null, open, false).value).toBeNull();
    expect(premiumOf(null, dex, open, false).reason).toBe('The issuer gives no reference price');
  });

  test('more than 30 minutes apart: none', () => {
    const late = { ...dex, at: '2026-12-15T15:31:00Z' };
    expect(premiumOf(ref, late, open, false).reason).toMatch(/30 minutes/);
  });

  test('closed or extended session: none, and says which', () => {
    expect(premiumOf(ref, dex, { ...open, period: 'closed' }, false).reason).toBe(
      "The underlying's exchange was closed",
    );
    expect(premiumOf(ref, dex, { ...open, period: 'extended' }, false).reason).toMatch(/extended/);
  });

  test('session read after the prices, or ended before them: not known', () => {
    expect(premiumOf(ref, dex, { ...open, at: '2026-12-15T15:05:00Z' }, false).value).toBeNull();
    expect(premiumOf(ref, dex, { ...open, endsAt: '2026-12-15T15:05:00Z' }, false).reason).toMatch(
      /not known/,
    );
    expect(premiumOf(ref, dex, null, false).reason).toMatch(/not known/);
  });

  test('halted or undated reference: none', () => {
    expect(premiumOf(ref, dex, open, true).value).toBeNull();
    expect(premiumOf({ ...ref, at: null }, dex, open, false).value).toBeNull();
  });

  test('premiumText signs', () => {
    expect(premiumText(0.0042)).toBe('+0.42%');
    expect(premiumText(-0.011)).toBe('−1.10%');
  });
});
