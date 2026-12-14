import { describe, expect, test } from 'bun:test';
import { decode, encode } from './shared-cache';

describe('shared cache codec', () => {
  test('round-trips JSON, Date, Map, Set, NaN and Infinity', () => {
    const v = {
      a: 1,
      s: 'x',
      n: null,
      nan: Number.NaN,
      inf: [Infinity, -Infinity, 2],
      d: new Date('2026-12-12T10:00:00Z'),
      m: new Map([['k', { at: new Date(0) }]]),
      set: new Set([1, 2]),
      deep: { list: [{ y: { base: Number.NaN, total: 0.05 } }] },
    };
    const out = decode<typeof v>(encode(v));
    expect(out.a).toBe(1);
    expect(out.nan).toBeNaN();
    expect(out.inf).toEqual([Infinity, -Infinity, 2]);
    expect(out.d).toEqual(v.d);
    expect(out.m.get('k')?.at).toEqual(new Date(0));
    expect([...out.set]).toEqual([1, 2]);
    expect(out.deep.list[0]!.y.base).toBeNaN();
    expect(out.deep.list[0]!.y.total).toBe(0.05);
  });
});
