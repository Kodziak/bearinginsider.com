import { describe, expect, test } from 'bun:test';
import { placeLabels, type ScaleCategory } from './yield-scale';

const W = 128;
const cat = (key: string, median: number): ScaleCategory => ({
  key,
  label: key,
  median,
  count: 5,
  tvl: 1,
});

/** Checks every rule a layout must keep; returns the first broken one. */
function broken(pins: { c: ScaleCategory; x: number }[], tbillX: number, width: number) {
  const { placed, tbill, rows } = placeLabels(pins, tbillX, width);
  if (rows > 6) return 'too many rows';
  const all = [
    ...placed.map((p) => ({ x: p.x, side: p.side, row: p.row })),
    { x: tbillX, side: tbill.side, row: tbill.row },
  ];
  const box = (a: (typeof all)[number]) =>
    a.side === 'right' ? [a.x + 7, a.x + 7 + W] : [a.x - 7 - W, a.x - 7];
  for (const a of all) {
    const ba = box(a);
    if (ba[0]! < 0 || ba[1]! > width) return 'outside';
    for (const b of all) {
      if (a === b) continue;
      const bb = box(b);
      if (a.row === b.row && ba[0]! < bb[1]! + 8 && bb[0]! < ba[1]! + 8) return 'boxes overlap';
      // b's stem reaches rows 0..b.row; it must not run through a's box on those rows.
      if (b.row >= a.row && b.x > ba[0]! - 4 && b.x < ba[1]! + 4) return 'stem through label';
    }
  }
  return null;
}

const xOf = (v: number, width: number, max = 12) => 8 + ((v * 100) / max) * (width - 16);

describe('placeLabels', () => {
  // The overview on 2026-12-08: leveraged yield and DeFi strategy 0.49 pp apart, next to the T-bill.
  const live = [
    cat('lending', 0.0387),
    cat('leveraged', 0.0518),
    cat('strategy', 0.0567),
    cat('basis', 0.072),
    cat('private-credit', 0.0763),
  ];
  for (const width of [600, 760, 900, 1100, 1300, 1600, 1880]) {
    test(`live categories at ${width}px keep every rule`, () => {
      const pins = live.map((c) => ({ c, x: xOf(c.median, width) }));
      expect(broken(pins, xOf(0.0444, width), width)).toBeNull();
    });
  }

  test('random category sets keep every rule', () => {
    let seed = 7;
    let crowded = 0;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    for (let n = 0; n < 300; n++) {
      const width = 600 + Math.floor(rnd() * 1300);
      const k = 3 + Math.floor(rnd() * 5);
      const pins = Array.from({ length: k }, (_, i) => {
        const c = cat(`c${i}`, 0.02 + rnd() * 0.08);
        return { c, x: xOf(c.median, width) };
      });
      const r = broken(pins, xOf(0.02 + rnd() * 0.04, width), width);
      if (r === 'too many rows') crowded++;
      else if (r !== null) throw new Error(`${r} at ${width}px`);
    }
    // Seven or more pins packed into a narrow box may have no valid layout; that must stay rare.
    expect(crowded).toBeLessThan(15);
  });
});
