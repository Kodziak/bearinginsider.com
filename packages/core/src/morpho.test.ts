import { describe, expect, test } from 'bun:test';
import {
  borrowApyAt,
  borrowRateAt,
  curveSamples,
  isAdaptiveCurveIrm,
  rateToApy,
  supplyApyAt,
  supplyRateAt,
  wadToNumber,
} from './morpho';

/**
 * Captured 2026-12-04 from the Morpho GraphQL API (blue-api.morpho.org, retiring 2027-01-31, so
 * used for fixtures only). utilization, rateAtTarget, borrowApy and supplyApy come from one
 * response per market, so they describe the same instant.
 */
const API_MARKETS = [
  {
    name: 'eth 0x015bffbe (below target)',
    u: 0.45803686240891556,
    r0: '31709791',
    borrow: 0.0006318969265105462,
    supply: 0.0002893825185969406,
    fee: 0,
  },
  {
    name: 'eth 0xeecbfa4b (above target)',
    u: 0.932872655478776,
    r0: '1707989599',
    borrow: 0.11291412504564628,
    supply: 0.10495045986722859,
    fee: 0,
  },
  {
    name: 'eth 0xa9abd614 (97.6%)',
    u: 0.9760834942257287,
    r0: '54411988',
    borrow: 0.005648462429176048,
    supply: 0.00551299922456924,
    fee: 0,
  },
  {
    name: 'eth 0xbe4c211a (full, max rate)',
    u: 0.9999997076121995,
    r0: '63419583967',
    borrow: 2979.9056914982207,
    supply: 2979.8987188110677,
    fee: 0,
  },
  {
    name: 'monad 0x3bb04e09 (91.9%)',
    u: 0.9188404013678455,
    r0: '807425453',
    borrow: 0.0406598111725398,
    supply: 0.03729911926841388,
    fee: 0,
  },
  {
    name: 'monad 0x823542f6 (89.1%)',
    u: 0.890712885769104,
    r0: '2672093839',
    borrow: 0.08721022179338753,
    supply: 0.07732050586525557,
    fee: 0,
  },
  {
    name: 'monad 0x1456e298 (14%)',
    u: 0.13976377952755906,
    r0: '31709791',
    borrow: 0.00036653695427526996,
    supply: 0.00005122050612533257,
    fee: 0,
  },
];

describe('curve reproduces the Morpho API', () => {
  for (const m of API_MARKETS) {
    test(m.name, () => {
      const r0 = wadToNumber(m.r0);
      expect(borrowApyAt(m.u, r0) / m.borrow).toBeCloseTo(1, 4);
      expect(supplyApyAt(m.u, r0, m.fee) / m.supply).toBeCloseTo(1, 4);
    });
  }
});

/**
 * `borrowRateView` on the IRM contracts, called with elapsed time 0 so no drift applies. Each row
 * is a market with the on-chain rateAtTarget below, 1e24 supply, borrow = u x supply.
 */
const ONCHAIN = [
  {
    chain: 1,
    irm: '0x870aC11D48B15DB9a138Cf899d20F13F79Ba00BC',
    r0: '5544113149',
    rows: [
      [0, '1386028287'],
      [0.25, '2541051859'],
      [0.5, '3696075432'],
      [0.8, '5082103719'],
      [0.9, '5544113148'],
      [0.95, '13860282872'],
      [0.99, '20513218651'],
      [1, '22176452595'],
    ],
  },
  {
    chain: 143,
    irm: '0x09475a3D6eA8c314c592b1a3799bDE044E2F400F',
    r0: '2141078701',
    rows: [
      [0, '535269250'],
      [0.25, '981327176'],
      [0.5, '1427385297'],
      [0.8, '1962655129'],
      [0.9, '2141078700'],
      [0.95, '5352703114'],
      [0.99, '7922008147'],
      [1, '8564335167'],
    ],
  },
] as const;

describe('curve reproduces the on-chain IRM', () => {
  for (const c of ONCHAIN) {
    test(`chain ${c.chain}`, () => {
      expect(isAdaptiveCurveIrm(c.chain, c.irm)).toBe(true);
      for (const [u, wad] of c.rows) {
        // WAD integers: the last digit of a 9-digit rate is rounding.
        expect(borrowRateAt(u, wadToNumber(c.r0)) / wadToNumber(wad)).toBeCloseTo(1, 5);
      }
    });
  }
});

describe('curve shape', () => {
  const r0 = 1e-9;
  test('multiples of the rate at target', () => {
    expect(borrowRateAt(0, r0) / r0).toBeCloseTo(0.25, 12);
    expect(borrowRateAt(0.9, r0) / r0).toBeCloseTo(1, 12);
    expect(borrowRateAt(0.95, r0) / r0).toBeCloseTo(2.5, 12);
    expect(borrowRateAt(1, r0) / r0).toBeCloseTo(4, 12);
  });
  test('inputs outside 0..1 are clamped', () => {
    expect(borrowRateAt(1.2, r0)).toBe(borrowRateAt(1, r0));
    expect(borrowRateAt(-0.1, r0)).toBe(borrowRateAt(0, r0));
  });
  test('curveSamples includes the kink and ends at 100%', () => {
    const s = curveSamples(r0, 0);
    expect(s.some((p) => p.utilization === 0.9)).toBe(true);
    expect(s[0]?.utilization).toBe(0);
    expect(s.at(-1)?.utilization).toBe(1);
    expect(s.every((p, i) => i === 0 || p.borrowApy > s[i - 1]!.borrowApy)).toBe(true);
  });
});

describe('docs example', () => {
  // docs.morpho.org/learn/concepts/blue/irm: rate 1512768697 -> 4.89% borrow, 4.14% supply at 85%, no fee.
  test('4.89% borrow and 4.14% supply', () => {
    const rate = wadToNumber('1512768697');
    expect(rateToApy(rate)).toBeCloseTo(0.0489, 4);
    expect(rateToApy(rate * 0.85)).toBeCloseTo(0.0414, 4);
  });
  test('fee scales the rate before compounding', () => {
    const r0 = 1e-9;
    expect(supplyRateAt(0.8, r0, 0.25)).toBeCloseTo(borrowRateAt(0.8, r0) * 0.8 * 0.75, 18);
    expect(supplyApyAt(0.8, r0, 1)).toBe(0);
  });
});

test('unknown IRMs have no curve', () => {
  expect(isAdaptiveCurveIrm(1, '0x0000000000000000000000000000000000000000')).toBe(false);
  expect(isAdaptiveCurveIrm(42161, '0x870aC11D48B15DB9a138Cf899d20F13F79Ba00BC')).toBe(false);
});
