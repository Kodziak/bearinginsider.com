import { expect, test } from 'bun:test';
import {
  compareToBenchmark,
  couponEquivalentToApy,
  latestTbill,
  parseTbillCsv,
  type ComparableYield,
} from './benchmark';

const HEADER =
  'Date,"4 WEEKS BANK DISCOUNT","4 WEEKS COUPON EQUIVALENT","6 WEEKS BANK DISCOUNT","6 WEEKS COUPON EQUIVALENT","8 WEEKS BANK DISCOUNT","8 WEEKS COUPON EQUIVALENT","13 WEEKS BANK DISCOUNT","13 WEEKS COUPON EQUIVALENT","17 WEEKS BANK DISCOUNT","17 WEEKS COUPON EQUIVALENT","26 WEEKS BANK DISCOUNT","26 WEEKS COUPON EQUIVALENT","52 WEEKS BANK DISCOUNT","52 WEEKS COUPON EQUIVALENT"';

test('parseTbillCsv reads the 4, 8, 13, 26 and 52 week coupon-equivalent columns', () => {
  const rows = parseTbillCsv(
    [
      HEADER,
      '12/03/2026,4.11,4.18,4.10,4.18,4.16,4.25,4.22,4.32,4.31,4.43,4.37,4.53,4.49,4.71',
    ].join('\n'),
  );
  expect(rows).toEqual([
    { date: '2026-12-03', w4: 4.18, w8: 4.25, w13: 4.32, w26: 4.53, w52: 4.71 },
  ]);
});

test('parseTbillCsv maps empty cells to null and tolerates CRLF', () => {
  const rows = parseTbillCsv(
    [
      HEADER,
      '12/02/2026,,,,,,,4.30,4.31,,,4.40,4.41,,',
      '12/01/2026,4.11,4.18,4.10,4.18,4.16,4.25,4.22,4.32,4.31,4.43,4.37,4.53,4.49,4.71',
    ].join('\r\n'),
  );
  expect(rows[0]).toEqual({
    date: '2026-12-02',
    w4: null,
    w8: null,
    w13: 4.31,
    w26: 4.41,
    w52: null,
  });
  expect(rows[1]!.w13).toBe(4.32);
});

test('parseTbillCsv returns [] for a header-only file', () => {
  expect(parseTbillCsv(HEADER)).toEqual([]);
  expect(parseTbillCsv('')).toEqual([]);
});

test('parseTbillCsv throws when the 13-week column is missing', () => {
  const noW13 =
    'Date,"4 WEEKS COUPON EQUIVALENT","52 WEEKS COUPON EQUIVALENT"\n12/03/2026,4.18,4.71';
  expect(() => parseTbillCsv(noW13)).toThrow('13 WEEKS COUPON EQUIVALENT missing');
});

test('parseTbillCsv throws on a bad date', () => {
  const bad = [
    HEADER,
    '2026-12-03,4.11,4.18,4.10,4.18,4.16,4.25,4.22,4.32,4.31,4.43,4.37,4.53,4.49,4.71',
  ].join('\n');
  expect(() => parseTbillCsv(bad)).toThrow('bad date on row 1');
});

test('couponEquivalentToApy converts a 13-week coupon-equivalent to APY', () => {
  expect(couponEquivalentToApy(0.0432)).toBeCloseTo(0.04391, 4);
  expect(couponEquivalentToApy(0.0432)).toBeCloseTo(
    Math.pow(1 + (0.0432 * 91) / 365, 365 / 91) - 1,
    12,
  );
});

test('latestTbill picks the newest date with a 13-week quote, in any row order', () => {
  const latest = latestTbill([
    { date: '2026-12-01', w4: 4.1, w8: null, w13: 4.3, w26: null, w52: null },
    { date: '2026-12-04', w4: 4.2, w8: null, w13: null, w26: null, w52: null },
    { date: '2026-12-03', w4: 4.1, w8: null, w13: 4.32, w26: null, w52: null },
  ]);
  expect(latest).toMatchObject({ date: '2026-12-03', w13: 4.32 });
  expect(latestTbill([])).toBeNull();
});

const BENCH = 0.0439;
const yld = (over: Partial<ComparableYield>): ComparableYield => ({
  base: null,
  total: null,
  incentives: [],
  incentivesTracked: true,
  ...over,
});

test('compareToBenchmark: non-USD product is not comparable', () => {
  expect(compareToBenchmark(yld({ base: 0.06, total: 0.06 }), BENCH, false).class).toBe(
    'not-comparable',
  );
});

test('compareToBenchmark: no yield is not comparable', () => {
  expect(compareToBenchmark(null, BENCH, true).class).toBe('not-comparable');
  expect(compareToBenchmark(yld({}), BENCH, true).class).toBe('not-comparable');
});

test('compareToBenchmark: base above the benchmark', () => {
  const r = compareToBenchmark(yld({ base: 0.06, total: 0.06 }), BENCH, true);
  expect(r.class).toBe('base-above');
  expect(r.baseSpread).toBeCloseTo(0.0161, 10);
});

test('compareToBenchmark: total beats the benchmark only through points', () => {
  const r = compareToBenchmark(
    yld({
      base: 0.0013,
      total: 0.141,
      incentives: [{ form: 'points', apy: 0.14, inTotal: true }],
    }),
    BENCH,
    true,
  );
  expect(r.class).toBe('incentives-carry');
  expect(r.reliesOnPoints).toBe(true);
});

test('compareToBenchmark: total below the benchmark', () => {
  expect(compareToBenchmark(yld({ base: 0.03, total: 0.035 }), BENCH, true).class).toBe('below');
});

test('compareToBenchmark: total known but base unknown is unsplit', () => {
  const r = compareToBenchmark(yld({ base: null, total: 0.08 }), BENCH, true);
  expect(r.class).toBe('total-above-unsplit');
  expect(r.baseSpread).toBeNull();
});

test('compareToBenchmark: incentives not tracked decides on the base alone', () => {
  const r = compareToBenchmark(
    yld({ base: 0.05, total: null, incentivesTracked: false }),
    BENCH,
    true,
  );
  expect(r.class).toBe('base-above');
  expect(r.totalSpread).toBeNull();
});

test('compareToBenchmark: untracked total with no base is not comparable', () => {
  const r = compareToBenchmark(
    yld({ base: null, total: 0.08, incentivesTracked: false }),
    BENCH,
    true,
  );
  expect(r.class).toBe('not-comparable');
});

test('compareToBenchmark: an incentive not in the total does not count as relying on points', () => {
  const r = compareToBenchmark(
    yld({
      base: 0.0013,
      total: 0.05,
      incentives: [{ form: 'points', apy: 0.14, inTotal: false }],
    }),
    BENCH,
    true,
  );
  expect(r.class).toBe('incentives-carry');
  expect(r.reliesOnPoints).toBe(false);
});
