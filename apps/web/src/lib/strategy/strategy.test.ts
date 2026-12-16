import { describe, expect, test } from 'bun:test';
import { openCatalog } from './catalog';
import { decodeLink, encodeLink, readSaved, readStrategy, writeSaved } from './codec';
import * as edit from './edit';
import {
  COMPARE_ROWS,
  LIST_FIGURES,
  nearestLiquidation,
  runOf,
  startsWith,
} from '../../components/strategies/figures';
import { PLAN_VIEW, planOfState } from './link';
import { canConnect, closesCircle, loopLeverage, run } from './engine';
import type { Arrow, Box, CatalogWire, Place, Strategy, Token } from './model';

const tok = (
  key: string,
  usd: number | null,
  family: Token['family'],
  product?: Token['product'],
): Token => ({
  key,
  symbol: key.split(':')[1]!,
  chain: Number(key.split(':')[0]),
  family,
  logo: null,
  usd,
  priceAt: null,
  priceSource: null,
  ...(product ? { product } : {}),
});
const place = (
  id: string,
  token: string,
  apy: number | null,
  more: Partial<Place> = {},
): Place => ({
  id,
  kind: 'vault',
  token,
  name: id,
  detail: '',
  href: '/',
  logo: null,
  apy,
  apyLabel: null,
  apyNote: null,
  unranked: null,
  rewardsApr: null,
  exit: null,
  access: null,
  tvlUsd: null,
  roomUsd: null,
  roomLabel: null,
  slug: null,
  source: 's',
  asOf: null,
  ...more,
});
const wire: CatalogWire = {
  now: 0,
  tokens: [
    tok('1:WBTC', 50_000, 'BTC'),
    tok('1:USDC', 1, 'USD'),
    tok('10:USDC', 1, 'USD'),
    tok('1:WETH', 2_000, 'ETH'),
    tok('1:NOPX', null, 'OTHER'),
    tok('1:sUSDx', 1.2, 'USD', {
      slug: 'x',
      name: 'X',
      apy: 0.08,
      apyLabel: '30d',
      asOf: null,
      source: 's',
    }),
  ],
  places: [
    place('vault:usdc', '1:USDC', 0.1, {
      roomUsd: 100_000,
      roomLabel: 'Room under the deposit cap',
    }),
    place('vault:x', '1:USDC', 0.08, { slug: 'x', rewardsApr: 0.01 }),
    place('reserve:wbtc', '1:WBTC', 0.01, { kind: 'supply' }),
    place('vault:norate', '1:USDC', null),
  ],
  pools: [
    {
      key: 'core',
      name: 'Core',
      source: 's',
      asOf: '2026-12-16T00:00:00Z',
      collateral: [
        ['1:WBTC', '0xb', 'reserve:wbtc', '/m/wbtc', 0.7, 0.75, 0.01, 0],
        ['1:WETH', '0xe', 'reserve:weth', '/m/weth', 0.8, 0.83, 0.02, 1],
      ],
      debt: [
        ['1:USDC', '0xc', 0.05, 1_000_000, 1],
        ['1:WETH', '0xe', 0.03, 5_000_000, 0],
      ],
      eModes: [['Test', 0.9, 0.93, [0], [1]]],
    },
  ],
  pairs: [
    {
      id: 'morpho:x',
      venue: 'Morpho',
      href: '/',
      collateral: '1:sUSDx',
      reserve: null,
      loan: '1:USDC',
      maxLtv: 0.86,
      liqLtv: 0.86,
      eMode: null,
      borrowKey: 'b:morpho:x',
      supplyKey: null,
      borrowApy: 0.04,
      supplyApy: 0,
      availableUsd: 10_000,
      source: 's',
      asOf: null,
    },
  ],
  loops: [
    {
      id: 'loop:x',
      token: '1:USDC',
      name: 'X looped',
      detail: '',
      href: '/',
      logo: null,
      venue: 'Morpho',
      earnKey: 'v:x',
      borrowKey: 'b:morpho:x',
      collateralApy: 0.08,
      borrowApy: 0.04,
      maxLtv: 0.86,
      liqLtv: 0.86,
      availableUsd: 1e6,
      exit: null,
      source: 's',
      asOf: null,
    },
  ],
};
const cat = openCatalog(wire);
const at = { x: 0, y: 0, label: 'b' };
const USDC_LOAN = 'pool:core:0xb:0xc';

const S = (
  boxes: Box[],
  arrows: [string, string, number, ('pct' | 'amount')?][],
  prices = {},
): Strategy => ({
  id: 's',
  name: 'S',
  createdAt: 0,
  updatedAt: 0,
  boxes,
  arrows: arrows.map(([from, to, value, mode], i): Arrow => ({
    id: `a${i}`,
    from,
    to,
    value,
    mode: mode ?? 'pct',
  })),
  prices,
  seenPrices: {},
});
const start = (amount = 10, token = '1:WBTC'): Box => ({
  ...at,
  id: 'start',
  kind: 'start',
  token,
  amount,
});
const dep = (id: string, p: string, apy: number | null = null): Box => ({
  ...at,
  id,
  kind: 'deposit',
  place: p,
  apy,
  seen: null,
});
const bor = (id: string, pair: string, ltv: number): Box => ({
  ...at,
  id,
  kind: 'borrow',
  pair,
  ltv,
  borrowApy: null,
  seen: null,
});
const near = (a: number | null | undefined, b: number, digits = 6) =>
  expect(a!).toBeCloseTo(b, digits);

describe('catalog', () => {
  test('a pool pair takes the highest LTV it allows, and isolated collateral only isolated loans', () => {
    const ids = Object.fromEntries(cat.pairsFor('1:WBTC').map((p) => [p.id, p]));
    expect(ids[USDC_LOAN]!.maxLtv).toBe(0.7);
    expect(ids['pool:core:0xb:0xe']).toMatchObject({ maxLtv: 0.9, liqLtv: 0.93, eMode: 'Test' });
    expect(cat.pairsFor('1:WETH').map((p) => p.id)).toEqual(['pool:core:0xe:0xc']);
  });
  test('deposits back loans through their reserve or their shares', () => {
    expect(cat.pairsForPlace(cat.places.get('reserve:wbtc')!).length).toBe(2);
    expect(cat.pairsForPlace(cat.places.get('vault:x')!).map((p) => p.id)).toEqual(['morpho:x']);
    expect(cat.pairsForPlace(cat.places.get('vault:usdc')!)).toEqual([]);
  });
});

describe('run', () => {
  /** 10 WBTC: half pledged for a USDC loan at 40%, the loan deposited at 10%. */
  const plan = S(
    [start(), bor('loan', USDC_LOAN, 0.4), dep('yield', 'vault:usdc')],
    [
      ['start', 'loan', 0.5],
      ['loan', 'yield', 1],
    ],
  );
  const r = run(plan, cat);

  test('money flows through a loan into a deposit', () => {
    expect(r.startUsd).toBe(500_000);
    near(r.boxes.get('loan')!.debtUnits, 100_000);
    near(r.boxes.get('yield')!.out, 100_000);
    near(r.valueAt(0), 500_000);
    expect(r.boxes.get('start')!.rest).toBe(5);
    expect(r.freeUsd).toBe(250_000);
  });
  test('a year: the deposit, the interest and what the pool pays on the collateral', () => {
    near(r.valueAt(365), 500_000 + 10_000 - 5_000 + 250_000 * 0.01, 4);
    near(r.borrowCostAt(365), 5_000, 4);
    near(r.netApy, 7_500 / 500_000);
  });
  test('liquidation price on both sides', () => {
    const l = r.loans[0]!;
    near(l.ltv, 0.4);
    near(l.buffer, 1 - 0.4 / 0.75);
    near(l.liqCollateralPrice, 50_000 * (0.4 / 0.75), 4);
    near(l.liqLoanPrice, 0.75 / 0.4);
    expect(l.liqDay).toBeNull();
  });
  test('a changed price moves the value and the loan, and stays apart from the yield', () => {
    const x = run({ ...plan, prices: { '1:WBTC': 40_000 } }, cat);
    near(x.openingEffectUsd, -100_000);
    near(x.loans[0]!.ltv, 0.5);
    near(x.loans[0]!.liqCollateralPrice, 50_000 * (0.4 / 0.75), 4);
    near(x.boxes.get('loan')!.debtUnits, 100_000);
  });
  test('depositing in the reserve first gives the same year as pledging the token directly', () => {
    const viaReserve = run(
      S(
        [
          start(),
          dep('res', 'reserve:wbtc'),
          bor('loan', USDC_LOAN, 0.4),
          dep('yield', 'vault:usdc'),
        ],
        [
          ['start', 'res', 0.5],
          ['res', 'loan', 1],
          ['loan', 'yield', 1],
        ],
      ),
      cat,
    );
    near(viaReserve.valueAt(365), r.valueAt(365), 4);
    near(viaReserve.loans[0]!.ltv, 0.4);
  });
  test('shares keep earning while they back a loan', () => {
    const x = run(
      S(
        [start(10_000, '1:USDC'), dep('v', 'vault:x'), bor('loan', 'morpho:x', 0.5)],
        [
          ['start', 'v', 1],
          ['v', 'loan', 1],
        ],
      ),
      cat,
    );
    // 8% on 10,000, less 4% on the 5,000 borrowed, which lies unused.
    near(x.valueAt(365) - x.valueAt(0), 800 - 200, 6);
    near(x.rewardsUsd, 100);
    near(x.freeUsd, 5_000);
  });
  test('arrows never carry more than there is', () => {
    const x = run(
      S(
        [start(), dep('a', 'reserve:wbtc'), dep('b', 'reserve:wbtc')],
        [
          ['start', 'a', 8, 'amount'],
          ['start', 'b', 0.5],
        ],
      ),
      cat,
    );
    expect(x.boxes.get('a')!.out).toBe(8);
    expect(x.boxes.get('b')!.out).toBe(2);
    expect(x.boxes.get('start')!.issues.map((i) => i.kind)).toEqual(['over']);
  });
  test('says what does not fit, and keeps the step', () => {
    const x = run(S([start(150_000, '1:USDC'), dep('a', 'vault:usdc')], [['start', 'a', 1]]), cat);
    near(x.boxes.get('a')!.overUsd, 50_000);
    expect(x.boxes.get('a')!.issues[0]!.kind).toBe('room');
  });
  test('never borrows above the maximum', () => {
    const x = run(S([start(1), bor('l', USDC_LOAN, 0.95)], [['start', 'l', 1]]), cat);
    near(x.boxes.get('l')!.debtUnits, 35_000);
    expect(x.boxes.get('l')!.issues.some((i) => i.kind === 'ltv')).toBe(true);
  });
  test('a swap takes its cost, at prices we hold', () => {
    const conv: Box = { ...at, id: 'c', kind: 'convert', token: '1:USDC', cost: 0.01 };
    const x = run(S([start(1), conv], [['start', 'c', 1]]), cat);
    near(x.boxes.get('c')!.out, 49_500);
    near(x.swapCostUsd, 500);
    near(x.openingEffectUsd, -500);
    expect(x.netApy).toBe(0);
  });
  test('a swap into product shares earns the product’s yield', () => {
    const conv: Box = { ...at, id: 'c', kind: 'convert', token: '1:sUSDx', cost: 0 };
    const x = run(S([start(1200, '1:USDC'), conv], [['start', 'c', 1]]), cat);
    near(x.netApy, 0.08);
  });
  test('drafts and places that left the data are not counted', () => {
    const x = run(
      S(
        [start(100, '1:USDC'), dep('draft', 'vault:x'), dep('gone', 'vault:nope')],
        [['start', 'gone', 0.5]],
      ),
      cat,
    );
    expect(x.boxes.get('draft')!.counted).toBe(false);
    expect(x.boxes.get('gone')!.issues.map((i) => i.kind)).toEqual(['gone']);
    near(x.valueAt(365), 100);
  });
  test('no rate counts as zero and says so; a typed one is used', () => {
    const one = (apy: number | null) =>
      run(S([start(100, '1:USDC'), dep('a', 'vault:norate', apy)], [['start', 'a', 1]]), cat);
    expect(one(null).netApy).toBe(0);
    expect(one(null).boxes.get('a')!.issues[0]!.kind).toBe('no-rate');
    near(one(0.2).netApy, 0.2);
  });
  test('a token without a price uses the typed one', () => {
    const p = S([start(10, '1:NOPX')], []);
    expect(run(p, cat).startUsd).toBe(0);
    expect(run({ ...p, prices: { '1:NOPX': 3 } }, cat).startUsd).toBe(30);
  });
  test('an empty plan has no figures and no NaN', () => {
    const x = run(S([], []), cat);
    expect([x.startUsd, x.valueAt(365), x.netApy]).toEqual([0, 0, null]);
  });
});

describe('loops', () => {
  const loop = (ltv: number, repeats: number): Box => ({
    ...at,
    id: 'l',
    kind: 'loop',
    loop: 'loop:x',
    ltv,
    repeats,
    apy: null,
    borrowApy: null,
    seen: null,
  });
  test('leverage adds up the repeats', () => {
    expect(loopLeverage(0.5, 1)).toBe(1.5);
    expect(loopLeverage(0.5, 3)).toBe(1.875);
  });
  test('net APY is leverage × collateral − (leverage − 1) × borrow', () => {
    const x = run(S([start(1000, '1:USDC'), loop(0.5, 1)], [['start', 'l', 1]]), cat);
    near(x.netApy, 1.5 * 0.08 - 0.5 * 0.04);
    near(x.loans[0]!.ltv, 1 / 3);
    near(x.loans[0]!.buffer, 1 - 1 / 3 / 0.86);
  });
  test('interest alone can reach the threshold', () => {
    const b = { ...loop(0.85, 30), apy: 0, borrowApy: 1 } as Box;
    const x = run(S([start(1000, '1:USDC'), b], [['start', 'l', 1]]), cat);
    expect(x.loans[0]!.liqDay).toBeGreaterThan(0);
  });
});

describe('canConnect', () => {
  const boxes: Box[] = [
    start(),
    dep('usdc', 'vault:usdc'),
    dep('wbtc', 'reserve:wbtc'),
    bor('loan', USDC_LOAN, 0.4),
    { ...at, id: 'far', kind: 'convert', token: '10:USDC', cost: 0 },
    { ...at, id: 'hold', kind: 'hold' },
  ];
  const s = S(boxes, [['start', 'wbtc', 0.5]]);
  const can = (a: string, b: string, plan = s) => canConnect(plan, cat, a, b);

  test('the same token joins directly', () => {
    expect(can('start', 'loan').ok).toBe(true);
    expect(can('loan', 'usdc').ok).toBe(true);
    expect(can('wbtc', 'loan').ok).toBe(true);
  });
  test('another token or chain offers a box between', () => {
    expect(can('start', 'usdc')).toMatchObject({ ok: false, via: { key: '1:USDC' } });
    expect(can('far', 'usdc')).toMatchObject({ ok: false, via: { key: '1:USDC' } });
  });
  test('senseless arrows are refused with a reason', () => {
    for (const [a, b] of [
      ['usdc', 'wbtc'],
      ['hold', 'usdc'],
      ['usdc', 'start'],
      ['start', 'start'],
      ['start', 'wbtc'],
      ['usdc', 'loan'],
    ] as const) {
      const c = can(a, b);
      expect(c.ok).toBe(false);
      if (!c.ok) expect([c.via, c.text.length > 10]).toEqual([null, true]);
    }
  });
  test('no circles', () => {
    const c = S(boxes, [['far', 'loan', 1]]);
    expect(closesCircle(c.arrows, 'loan', 'far')).toBe(true);
    expect(can('loan', 'far', c).ok).toBe(false);
  });
});

describe('editing', () => {
  const s0 = S([start()], []);
  test('a box with an arrow takes what is free', () => {
    const share = edit.freeShare(s0, cat, 'start');
    const b = edit.depositBox(cat.places.get('reserve:wbtc')!, 5, edit.spotAfter(s0, 'start'));
    const s = edit.addBox(s0, b, 'start', share);
    expect(s.arrows[0]).toMatchObject({ from: 'start', to: b.id, mode: 'pct', value: 1 });
    expect(edit.freeShare(s, cat, 'start')).toBe(0);
    expect(edit.remove(s, [b.id]).arrows).toEqual([]);
  });
  test('a swap goes between two boxes', () => {
    const s = S([start(), dep('v', 'vault:usdc')], []);
    const n = edit.addVia(s, 'start', 'v', cat.tokens.get('1:USDC')!, 0.5);
    expect(n.boxes.length).toBe(3);
    near(run(n, cat).boxes.get('v')!.out, 250_000);
  });
  test('the tidy layout covers no box with another', () => {
    const ids = Array.from({ length: 9 }, (_, i) => `v${i}`);
    const s = edit.tidy(
      S(
        [
          start(),
          bor('loan', USDC_LOAN, 0.4),
          ...ids.map((i) => dep(i, 'vault:usdc')),
          { ...start(), id: 'two' },
        ],
        [
          ['start', 'loan', 0.5],
          ...ids.slice(0, 5).map((i): [string, string, number] => ['loan', i, 0.1]),
          ['two', 'loan', 0.1],
        ],
      ),
    );
    for (const a of s.boxes)
      for (const b of s.boxes)
        if (a !== b)
          expect(Math.abs(a.x - b.x) >= edit.BOX_W || Math.abs(a.y - b.y) >= edit.BOX_H).toBe(true);
  });
  test('the stacked list shows every box once', () => {
    const s = S(
      [start(), bor('loan', USDC_LOAN, 0.4), dep('v', 'vault:usdc'), dep('d', 'vault:x')],
      [
        ['start', 'loan', 1],
        ['loan', 'v', 1],
      ],
    );
    expect(edit.stacked(s).map((x) => [x.box.id, x.depth])).toEqual([
      ['start', 0],
      ['loan', 1],
      ['v', 2],
      ['d', 0],
    ]);
  });
});

describe('storage and links', () => {
  const s: Strategy = {
    ...S(
      [start(), bor('loan', USDC_LOAN, 0.4), dep('v', 'vault:usdc', 0.03)],
      [
        ['start', 'loan', 0.5],
        ['loan', 'v', 1000, 'amount'],
      ],
      { '1:WBTC': 40_000 },
    ),
    name: 'Zażółć 🚀',
  };
  test('a link gives the same plan back', () => {
    expect(decodeLink(`#${encodeLink(s)}`)).toEqual(s);
    expect(encodeLink(s)).toMatch(/^plan=[\w-]+$/);
  });
  test('storage gives the same list back', () => {
    expect(readSaved(writeSaved({ list: [s], open: 's' }))).toEqual({ list: [s], open: 's' });
  });
  test('broken text gives nothing', () => {
    for (const t of [null, '', '{', '[]', '{"list":3}']) expect(readSaved(t).list).toEqual([]);
    for (const h of ['', '#', '#plan=', '#plan=%%%', '#plan=e30']) expect(decodeLink(h)).toBeNull();
  });
  test('bad parts are dropped, arrows to nowhere and circles with them', () => {
    const bad = {
      ...s,
      boxes: [
        ...s.boxes,
        { id: 'q', kind: 'evil', x: 0, y: 0 },
        { ...start(), id: 'n', amount: 'x' },
      ],
      arrows: [
        ...s.arrows,
        { id: 'z', from: 'v', to: 'q', mode: 'pct', value: 1 },
        { id: 'y', from: 'v', to: 'loan', mode: 'pct', value: 1 },
      ],
      prices: { a: -1, b: Infinity, c: 2 },
    };
    const got = readStrategy(bad)!;
    expect(got.boxes.map((b) => b.id)).toEqual(['start', 'loan', 'v']);
    expect(got.prices).toEqual({ c: 2 });
    expect(Number.isFinite(run(got, cat).valueAt(365))).toBe(true);
    expect(run(got, cat).boxes.size).toBe(3);
  });
});

describe('the list of strategies', () => {
  const loan = S(
    [start(), bor('loan', USDC_LOAN, 0.4), dep('v', 'vault:usdc', 0.03)],
    [
      ['start', 'loan', 0.5],
      ['loan', 'v', 1000, 'amount'],
    ],
    { '1:WBTC': 40_000 },
  );
  test('a plan on screen is named by the history entry, nothing else', () => {
    expect(planOfState({ [PLAN_VIEW]: 'abc123' })).toBe('abc123');
    for (const v of [
      null,
      undefined,
      'x',
      {},
      { [PLAN_VIEW]: 3 },
      { [PLAN_VIEW]: 'A B' },
      { [PLAN_VIEW]: '' },
    ])
      expect(planOfState(v)).toBeNull();
  });
  test('saved plans of the first version still read, with their order and open plan', () => {
    const old = JSON.stringify({ v: 1, list: [loan, { ...loan, id: 'second' }], open: 'second' });
    const got = readSaved(old);
    expect(got.list.map((x) => x.id)).toEqual([loan.id, 'second']);
    expect(got.open).toBe('second');
  });
  test('a row and a comparison show the same figure', () => {
    const r = runOf(loan, cat);
    const row = (name: string) => COMPARE_ROWS.find((x) => x.name === name)!.of(r);
    expect(LIST_FIGURES.apy(r)).toBe(row('Total net APY'));
    expect(LIST_FIGURES.earned365(r)).toBe(row('Earned in 365 days'));
    expect(LIST_FIGURES.nearest(r)).toBe(row('Nearest liquidation'));
    expect(nearestLiquidation(r)).toMatch(/ fall$|^Over the threshold$/);
  });
  test('a plan without a loan has no liquidation, and a plan is run once per catalog', () => {
    const plain = S([start(), dep('v', 'vault:usdc', 0.03)], [], {});
    expect(nearestLiquidation(runOf(plain, cat))).toBe('No loan');
    expect(runOf(plain, cat)).toBe(runOf(plain, cat));
    expect(runOf({ ...plain }, cat)).not.toBe(runOf(plain, cat));
  });
  test('what it starts with comes from the start boxes alone', () => {
    expect(startsWith(loan)).toMatch(/^[\d.,]+ \w+$/);
    expect(startsWith({ ...loan, boxes: [] })).toBe('');
  });
});
