import { describe, expect, test } from 'bun:test';
import { num, pct, signed, signedPct, signedUsd, usd } from './format';

describe('pct', () => {
  test('negative zero and tiny negatives print without a sign', () => {
    expect(pct(-0)).toBe('0.00%');
    expect(pct(-0.00001)).toBe('0.00%');
    expect(pct(-0.00004, 2)).toBe('0.00%');
    expect(pct(-0.0004, 1)).toBe('0.0%');
  });
  test('values that round to a non-zero keep their sign', () => {
    expect(pct(-0.0001)).toBe('-0.01%');
    expect(pct(0.0493)).toBe('4.93%');
    expect(pct(-0.2493)).toBe('-24.93%');
  });
  test('missing or non-finite is a dash', () => {
    expect(pct(null)).toBe('—');
    expect(pct(undefined)).toBe('—');
    expect(pct(Number.NaN)).toBe('—');
    expect(pct(Infinity)).toBe('—');
    expect(pct(-Infinity)).toBe('—');
  });
});

describe('signedPct', () => {
  test('zero at this precision has no sign', () => {
    expect(signedPct(-0)).toBe('0.00%');
    expect(signedPct(0)).toBe('0.00%');
    expect(signedPct(-0.00001)).toBe('0.00%');
    expect(signedPct(0.00001)).toBe('0.00%');
  });
  test('signs', () => {
    expect(signedPct(0.0123)).toBe('+1.23%');
    expect(signedPct(-0.0123)).toBe('−1.23%');
  });
  test('dash for missing', () => {
    expect(signedPct(null)).toBe('—');
    expect(signedPct(Number.NaN)).toBe('—');
    expect(signedPct(Infinity)).toBe('—');
  });
});

describe('usd and signedUsd', () => {
  test('negative values under a dollar have no sign', () => {
    expect(usd(-0)).toBe('$0');
    expect(usd(-0.2)).toBe('$0');
    expect(signedUsd(-0.2)).toBe('$0');
    expect(signedUsd(-0)).toBe('$0');
  });
  test('normal values', () => {
    expect(usd(-86_200_000)).toBe('−$86.2M');
    expect(signedUsd(1_500_000)).toBe('+$1.5M');
    expect(signedUsd(-1_500_000)).toBe('−$1.5M');
    expect(usd(4_036_000_000)).toBe('$4.04B');
  });
  test('dash for missing', () => {
    expect(usd(null)).toBe('—');
    expect(usd(Number.NaN)).toBe('—');
    expect(usd(Infinity)).toBe('—');
    expect(signedUsd(undefined)).toBe('—');
    expect(signedUsd(Number.NaN)).toBe('—');
  });
});

describe('num', () => {
  test('dash for missing', () => {
    expect(num(null)).toBe('—');
    expect(num(Number.NaN)).toBe('—');
    expect(num(Infinity)).toBe('—');
    expect(num(1234.5, 1)).toBe('1,234.5');
  });
});

describe('signed', () => {
  test('zero at the precision has no sign', () => {
    expect(signed(-0.001, 2, ' pp')).toBe('0.00 pp');
    expect(signed(-0, 2, '%')).toBe('0.00%');
  });
  test('signs with U+2212', () => {
    expect(signed(-1.234, 2, ' pp')).toBe('−1.23 pp');
    expect(signed(0.5, 1, '%')).toBe('+0.5%');
    expect(signed(Number.NaN)).toBe('—');
  });
});
