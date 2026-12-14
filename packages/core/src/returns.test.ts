import { describe, expect, test } from 'bun:test';
import {
  afterLastRebase,
  apy,
  dailyIndex,
  monthlyReturns,
  periodicReturns,
  rateToIndex,
} from './returns';

const DAY = 86_400_000;
const d = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const noon = (iso: string) => d(iso) + 12 * 3_600_000;

/** One observation per day from `start`, compounding at `daily`. */
function steady(start: string, days: number, daily: number, nav0 = 1) {
  return Array.from({ length: days + 1 }, (_, i) => ({
    t: d(start) + i * DAY,
    nav: nav0 * (1 + daily) ** i,
  }));
}

describe('dailyIndex', () => {
  test('keeps the last observation of each UTC day', () => {
    const r = dailyIndex([
      { t: d('2026-01-01') + 3_600_000, nav: 1.0 },
      { t: d('2026-01-01') + 7_200_000, nav: 1.1 },
      { t: d('2026-01-02') + 1, nav: 1.2 },
    ]);
    expect(r.points.map((p) => p.nav)).toEqual([1.1, 1.2]);
    expect(r.gaps).toEqual([]);
  });
  test('reports gaps, never fills them', () => {
    const r = dailyIndex([
      { t: d('2026-01-01'), nav: 1 },
      { t: d('2026-01-05'), nav: 1.01 },
      { t: d('2026-01-06'), nav: 1.02 },
    ]);
    expect(r.points).toHaveLength(3);
    expect(r.gaps).toEqual([{ from: d('2026-01-02'), to: d('2026-01-04'), days: 3 }]);
  });
  test('sorts input and drops invalid navs', () => {
    const r = dailyIndex([
      { t: d('2026-01-02'), nav: 1.1 },
      { t: d('2026-01-01'), nav: 1 },
      { t: d('2026-01-03'), nav: NaN },
      { t: d('2026-01-04'), nav: 0 },
    ]);
    expect(r.points.map((p) => p.nav)).toEqual([1, 1.1]);
  });
  test('empty and single point', () => {
    expect(dailyIndex([]).points).toEqual([]);
    expect(dailyIndex([{ t: 1, nav: 1 }]).gaps).toEqual([]);
  });
});

describe('apy', () => {
  test('constant daily growth annualises to (1+g)^365 - 1', () => {
    const s = steady('2026-01-01', 60, 0.0001);
    const r = apy(s, 30)!;
    expect(r.actualDays).toBe(30);
    expect(r.apy).toBeCloseTo(1.0001 ** 365 - 1, 10);
  });
  test('uses actual elapsed time when the start is a few days early', () => {
    const s = [
      { t: d('2026-01-01'), nav: 1 },
      { t: d('2026-02-01'), nav: 1.01 }, // 31 days
    ];
    const r = apy(s, 30)!;
    expect(r.actualDays).toBe(31);
    expect(r.apy).toBeCloseTo(1.01 ** (365 / 31) - 1, 12);
  });
  test('null when no observation near the window start', () => {
    const s = [
      { t: d('2026-01-01'), nav: 1 },
      { t: d('2026-03-01'), nav: 1.02 },
      { t: d('2026-03-02'), nav: 1.021 },
    ];
    expect(apy(s, 7)).toBeNull(); // nothing on or just before Feb 23
  });
  test('null when history is shorter than the window, single point, empty', () => {
    expect(apy(steady('2026-01-01', 10, 0.001), 30)).toBeNull();
    expect(apy([{ t: 1, nav: 1 }], 7)).toBeNull();
    expect(apy([], 7)).toBeNull();
  });
  test('null when the latest observation is stale against asOf', () => {
    const s = steady('2026-01-01', 60, 0.0001);
    expect(apy(s, 7, { asOf: d('2026-06-01') })).toBeNull();
  });
  test('NAV drop gives a negative apy', () => {
    const s = [
      { t: d('2026-01-01'), nav: 1 },
      { t: d('2026-01-31'), nav: 0.99 },
    ];
    expect(apy(s, 30)!.apy).toBeLessThan(0);
  });
});

describe('monthlyReturns', () => {
  test('known answer with partial inception and current months', () => {
    const s = [
      { t: noon('2026-01-15'), nav: 100 },
      { t: noon('2026-01-31'), nav: 101 },
      { t: noon('2026-02-28'), nav: 103.02 },
      { t: noon('2026-03-10'), nav: 104 },
    ];
    const m = monthlyReturns(s);
    expect(m.map((x) => [x.month, x.partial])).toEqual([
      [1, true],
      [2, false],
      [3, true],
    ]);
    expect(m[0]!.ret).toBeCloseTo(0.01, 12); // Jan 15 -> Jan 31
    expect(m[0]!.fromT).toBe(noon('2026-01-15'));
    expect(m[1]!.ret).toBeCloseTo(103.02 / 101 - 1, 12);
    expect(m[2]!.ret).toBeCloseTo(104 / 103.02 - 1, 12);
    expect(m[2]!.toT).toBe(noon('2026-03-10'));
  });
  test('a missing month is a null month, and the month after a gap is null too', () => {
    const s = [
      { t: noon('2026-01-31'), nav: 100 },
      { t: noon('2026-02-15'), nav: 100.5 },
      { t: noon('2026-04-30'), nav: 102 },
      { t: noon('2026-05-31'), nav: 103 },
    ];
    const m = monthlyReturns(s);
    const byMonth = Object.fromEntries(m.map((x) => [x.month, x.ret]));
    expect(byMonth[3]).toBeNull();
    expect(byMonth[4]).toBeNull(); // March has no observation to measure from
    expect(byMonth[5]).toBeCloseTo(103 / 102 - 1, 12);
  });
  test('NAV drop and single point', () => {
    const m = monthlyReturns([
      { t: noon('2026-01-01'), nav: 1 },
      { t: noon('2026-01-31'), nav: 0.98 },
      { t: noon('2026-02-28'), nav: 0.97 },
    ]);
    expect(m[0]!.ret).toBeCloseTo(-0.02, 12);
    expect(m[1]!.partial).toBe(false); // asOf is the last day of Feb
    expect(monthlyReturns([{ t: noon('2026-01-05'), nav: 1 }])[0]!.ret).toBeNull();
    expect(monthlyReturns([])).toEqual([]);
  });
});

const grow = (days: number) => 1.0002 ** days - 1;

describe('periodicReturns', () => {
  const s = steady('2025-01-01', 500, 0.0002);
  const asOf = s.at(-1)!.t; // 2026-05-16
  const r = periodicReturns(s, asOf);

  test('windows match known compounding', () => {
    expect(r.oneMonth!.ret).toBeCloseTo(grow(30), 10); // Apr 16 -> May 16
    expect(r.threeMonth!.ret).toBeCloseTo(grow(89), 10); // Feb 16 -> May 16
    expect(r.oneYear!.ret).toBeCloseTo(grow(365), 10);
    expect(r.ytd!.ret).toBeCloseTo(grow(136), 10); // Dec 31 -> May 16
    expect(r.sinceInception!.ret).toBeCloseTo(grow(500), 10);
    expect(r.sinceInceptionAnnualised!).toBeCloseTo(1.0002 ** 365 - 1, 10);
  });
  test('short history gives nulls', () => {
    const short = periodicReturns(steady('2026-05-01', 10, 0.001), d('2026-05-11'));
    expect(short.oneMonth).toBeNull();
    expect(short.threeMonth).toBeNull();
    expect(short.ytd).toBeNull();
    expect(short.oneYear).toBeNull();
    expect(short.sinceInception!.ret).toBeCloseTo(1.001 ** 10 - 1, 12);
    expect(short.sinceInceptionAnnualised).toBeNull();
  });
  test('stale series gives all nulls; empty and single point', () => {
    const stale = periodicReturns(s, asOf + 30 * DAY);
    expect(stale.sinceInception).toBeNull();
    expect(periodicReturns([], asOf).sinceInception).toBeNull();
    expect(periodicReturns([{ t: asOf, nav: 1 }], asOf).sinceInception).toBeNull();
  });
  test('a gap at the window start nulls that window only', () => {
    const gappy = s.filter((p) => p.t < d('2026-04-01') || p.t > d('2026-04-20'));
    const g = periodicReturns(gappy, asOf);
    expect(g.oneMonth).toBeNull(); // Apr 16 is inside the gap, nearest obs is 16 days away
    expect(g.threeMonth).not.toBeNull();
  });
  test('NAV drop gives a negative cumulative return', () => {
    const drop = [
      { t: d('2026-01-01'), nav: 1 },
      { t: d('2026-03-01'), nav: 0.9 },
    ];
    expect(periodicReturns(drop, d('2026-03-01')).sinceInception!.ret).toBeCloseTo(-0.1, 12);
  });
});

describe('rateToIndex', () => {
  test('compounds act/360 with weekend spans', () => {
    // Fri rate applies over Fri -> Mon (3 days), Mon rate over Mon -> Tue (1 day).
    const idx = rateToIndex([
      { t: d('2026-01-02'), rate: 0.036 }, // Fri
      { t: d('2026-01-05'), rate: 0.036 }, // Mon
      { t: d('2026-01-06'), rate: 0.036 }, // Tue
    ]);
    expect(idx[0]!.nav).toBe(1);
    expect(idx[1]!.nav).toBeCloseTo(1 + (0.036 * 3) / 360, 14);
    expect(idx[2]!.nav).toBeCloseTo((1 + (0.036 * 3) / 360) * (1 + 0.036 / 360), 14);
  });
  test('one year of flat 3.6% over 365 days is about 3.667%', () => {
    const rates = Array.from({ length: 366 }, (_, i) => ({
      t: d('2025-01-01') + i * DAY,
      rate: 0.036,
    }));
    const idx = rateToIndex(rates);
    expect(idx.at(-1)!.nav).toBeCloseTo((1 + 0.036 / 360) ** 365, 12);
  });
  test('plugs into periodicReturns and handles empty input', () => {
    const rates = Array.from({ length: 120 }, (_, i) => ({
      t: d('2026-01-01') + i * DAY,
      rate: 0.04,
    }));
    const p = periodicReturns(rateToIndex(rates), d('2026-04-30'));
    expect(p.oneMonth!.ret).toBeCloseTo((1 + 0.04 / 360) ** 31 - 1, 12);
    expect(rateToIndex([])).toEqual([]);
  });
});

describe('afterLastRebase', () => {
  test('cuts at a re-denomination and keeps only the later history', () => {
    const r = afterLastRebase([
      { t: d('2024-08-27'), nav: 112.06 },
      { t: d('2024-08-30'), nav: 112.14 },
      { t: d('2024-09-06'), nav: 1 },
      { t: d('2024-09-18'), nav: 1.0007 },
    ]);
    expect(r.rebasedAt).toBe(d('2024-09-06'));
    expect(r.series.map((p) => p.nav)).toEqual([1, 1.0007]);
  });
  test('ordinary series and empty input are untouched', () => {
    const s = steady('2026-01-01', 10, 0.001);
    expect(afterLastRebase(s).rebasedAt).toBeNull();
    expect(afterLastRebase(s).series).toHaveLength(11);
    expect(afterLastRebase([]).series).toEqual([]);
  });
});
