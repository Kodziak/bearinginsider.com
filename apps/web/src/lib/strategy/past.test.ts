import { describe, expect, test } from 'bun:test';
import { openCatalog } from './catalog';
import { run } from './engine';
import type { Box, CatalogWire, Strategy } from './model';
import { isPastKey, pastKeys, pastResults, sinceAdded, type Past } from './past';
import { meanOver } from './past-mean';

const DAY = 86_400_000;
const token = (key: string, usd: number) => ({
  key,
  symbol: key.slice(2),
  chain: 1,
  family: 'USD' as const,
  logo: null,
  usd,
  priceAt: null,
  priceSource: null,
});
const rates = { source: 's', asOf: null, detail: '', href: '/', logo: null };
const wire: CatalogWire = {
  now: 20 * DAY,
  tokens: [token('1:WBTC', 50_000), token('1:USDC', 1)],
  places: [
    {
      ...rates,
      id: 'vault:y',
      kind: 'vault',
      token: '1:USDC',
      name: 'Y',
      apy: 0.1,
      apyLabel: null,
      apyNote: null,
      unranked: null,
      rewardsApr: null,
      exit: null,
      access: null,
      tvlUsd: null,
      roomUsd: null,
      roomLabel: null,
      slug: 'y',
    },
  ],
  pools: [],
  pairs: [
    {
      ...rates,
      id: 'p',
      venue: 'Morpho',
      collateral: '1:WBTC',
      reserve: null,
      loan: '1:USDC',
      maxLtv: 0.8,
      liqLtv: 0.8,
      eMode: null,
      borrowKey: 'b:morpho:p',
      supplyKey: null,
      borrowApy: 0.04,
      supplyApy: 0,
      availableUsd: 1e9,
    },
  ],
  loops: [],
};
const cat = openCatalog(wire);
const at = { x: 0, y: 0, label: 'b' };
const plan = (seenAt: number, apy: number | null = null): Strategy => ({
  id: 's',
  name: 'S',
  createdAt: 0,
  updatedAt: 0,
  prices: {},
  seenPrices: {},
  boxes: [
    { ...at, id: 'a', kind: 'start', token: '1:WBTC', amount: 2 },
    {
      ...at,
      id: 'b',
      kind: 'borrow',
      pair: 'p',
      ltv: 0.5,
      borrowApy: null,
      seen: { apy: 0, borrowApy: 0.02, at: seenAt },
    },
    { ...at, id: 'c', kind: 'deposit', place: 'vault:y', apy, seen: { apy: 0.06, at: seenAt } },
  ] satisfies Box[],
  arrows: [
    { id: '1', from: 'a', to: 'b', mode: 'pct', value: 1 },
    { id: '2', from: 'b', to: 'c', mode: 'pct', value: 1 },
  ],
});
const win = (rate: number) => ({ rate, from: 0, to: 1 });

describe('the plan in the past', () => {
  const s = plan(0, 0.5);
  const r = run(s, cat);
  const past: Past = {
    'v:y': { source: 's', since: 5, windows: { 7: win(0.2), 30: win(0.12), 365: win(0.12) } },
    'b:morpho:p': { source: 's', since: 7, windows: { 7: win(0.1), 365: win(0.03) } },
  };
  const [d7, d30, d90, d365] = pastResults(s, cat, r, past);

  test('asks for the rates of counted steps only, each once', () => {
    expect(pastKeys(r)).toEqual(['b:morpho:p', 'v:y']);
    expect(pastKeys(run({ ...s, arrows: [] }, cat))).toEqual([]);
    expect(pastKeys(r).every(isPastKey)).toBe(true);
    for (const bad of ['', 'v:', 'x:morpho:p', "b:morpho:p'; --", 'b:other:1'])
      expect(isPastKey(bad)).toBe(false);
  });
  test('uses the past rates, not the typed ones', () => {
    // 50,000 deposited at 12% with a 50,000 loan at 3%.
    expect(d365).toMatchObject({ ok: true });
    if (d365?.ok) {
      expect(d365.earned).toBeCloseTo(4_500, 4);
      expect(d365.interest).toBeCloseTo(1_500, 4);
      expect(d365.net).toBeCloseTo(0.045, 6);
    }
    if (d7?.ok) expect(d7.earned).toBeCloseTo(50_000 * (1.2 ** (7 / 365) - 1.1 ** (7 / 365)), 4);
  });
  test('names the steps without rates instead of guessing', () => {
    expect(d30).toEqual({ days: 30, ok: false, missing: [{ id: 'b', since: 7 }] });
    expect(d90).toEqual({
      days: 90,
      ok: false,
      missing: [
        { id: 'b', since: 7 },
        { id: 'c', since: 5 },
      ],
    });
  });
});

describe('since the steps were added', () => {
  test('nothing on the first day', () => {
    expect(sinceAdded(plan(20 * DAY + 5), cat, cat.now)).toBeNull();
  });
  test('the rates of that day, and the typed one on both sides', () => {
    const x = sinceAdded(plan(5 * DAY), cat, cat.now)!;
    // 50,000 at 6% less 2% then, on 100,000; 10% less 4% today.
    expect(x.before.netApy).toBeCloseTo(0.02, 6);
    expect(run(plan(5 * DAY), cat).netApy).toBeCloseTo(0.03, 6);
    expect(x).toMatchObject({ from: 5 * DAY, to: 5 * DAY, typed: 0, gone: 0 });
    const typed = sinceAdded(plan(5 * DAY, 0.5), cat, cat.now)!;
    expect(typed.typed).toBe(1);
    expect(typed.before.boxes.get('c')!.apy).toBe(0.5);
  });
});

describe('meanOver', () => {
  const now = 100 * DAY;
  test('weights by time, so hourly samples do not outweigh daily ones', () => {
    const points = [
      { t: 93 * DAY, v: 0.1 },
      ...Array.from({ length: 24 }, (_, h) => ({ t: 99 * DAY + (h * DAY) / 24, v: 0.8 })),
    ];
    expect(meanOver(points, 7, now)!.rate).toBeCloseTo((0.1 * 6 + 0.8) / 7, 6);
  });
  test('null when samples start too late, stop too early or are one', () => {
    expect(meanOver([{ t: 95 * DAY, v: 1 }, { t: 99.5 * DAY, v: 1 }], 7, now)).toBeNull(); // prettier-ignore
    expect(meanOver([{ t: 90 * DAY, v: 1 }, { t: 97 * DAY, v: 1 }], 7, now)).toBeNull(); // prettier-ignore
    expect(meanOver([{ t: 93 * DAY, v: 1 }], 7, now)).toBeNull();
  });
});
