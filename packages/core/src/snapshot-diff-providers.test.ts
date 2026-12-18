import { describe, expect, test } from 'bun:test';
import fixture from './snapshot-diff-providers.fixture.json';
import { diffSnapshots, type SnapshotDiffSource } from './snapshot-diff';

// Trimmed from the stored snapshots of 2026-12-15 (api_snapshots), kept in full schema shape.
const T0 = new Date('2026-12-15T10:00:00Z');
const T1 = new Date('2026-12-15T11:00:00Z');
// Fixtures are mutated freely in tests; typing every snapshot shape here adds nothing.
// oxlint-disable-next-line typescript/no-explicit-any
type Json = Record<string, any>;
const run = (source: SnapshotDiffSource, before: Json, mutate: (p: Json) => void) => {
  const after = structuredClone(before);
  mutate(after);
  const out = diffSnapshots(
    source,
    { payload: before, at: T0, id: 10 },
    { payload: after, at: T1, id: 11 },
  );
  if (!out) throw new Error('fixture did not parse');
  return out;
};

describe('no change', () => {
  for (const [source, payload] of [
    ['kamino:vaults', fixture.kamino],
    ['upshift:vaults', fixture.upshift],
    ['nest:vaults', fixture.nest],
    ['ember:vaults', fixture.ember],
    ['onchain:vaults', fixture.onchain],
  ] as const) {
    test(`${source}: identical snapshots give no events`, () => {
      expect(run(source, payload, () => {})).toEqual([]);
    });
    test(`${source}: an unparseable payload gives null`, () => {
      const good = { payload, at: T1, id: 2 };
      expect(diffSnapshots(source, { payload: {}, at: T0, id: 1 }, good)).toBeNull();
    });
  }
});

describe('Kamino', () => {
  const kamino = (f: (v: Json) => void) =>
    run('kamino:vaults', fixture.kamino, (p) => f(p.vaults[0]));
  test('fee change', () => {
    const [e, ...rest] = kamino((v) => (v.performanceFee = 0.15));
    expect(rest).toEqual([]);
    expect(e!.title).toBe('Performance fee changed from 10% to 15%');
    expect(e!.source).toBe('kamino-api');
    const chain = run('kamino:vaults', fixture.kamino, (p) => {
      const v = p.vaults[0];
      v.chain = {
        slot: 1,
        readAt: '2026-12-18T15:00:00.000Z',
        tokenAvailable: 0,
        invested: 1,
        aum: 1,
        pendingFees: 0,
        sharesIssued: 1,
        sharesSupply: 1,
        cumulativeInterest: 0,
        depositCap: null,
        unallocated: { weight: 0, capTokens: null },
        price: null,
        reservesAsOf: null,
        farm: null,
      };
      v.performanceFee = 0.15;
    });
    expect(chain[0]!.source).toBe('onchain-snapshot');
  });
  test('an admin change keeps the case of Solana addresses', () => {
    const admin = 'JC8sPweHaHr1kWzAvykaAmLsWtSWhi3M4NnyYGRdxgkt';
    const [e] = kamino((v) => (v.admin = admin));
    expect(e!.details).toMatchObject({ field: 'vault-admin', to: admin });
    expect(e!.address).toBe(fixture.kamino.vaults[0]!.address);
  });
  test('a share price fall is detected, a missing reading is not a fall', () => {
    const [e] = kamino((v) => (v.tokensPerShare *= 0.99));
    expect(e!.category).toBe('detected');
    expect(e!.title).toBe('Share price fell 1% between two snapshots');
    expect(kamino((v) => (v.tokensPerShare = null))).toEqual([]);
    expect(kamino((v) => (v.tokensPerShare = 0))).toEqual([]);
  });
});

describe('Upshift', () => {
  test('strategist and withdrawal buffer', () => {
    const i = fixture.upshift.vaults.findIndex(
      (v) => v.strategists.length > 0 && v.withdrawalMarginSec !== null,
    );
    const out = run('upshift:vaults', fixture.upshift, (p) => {
      p.vaults[i].strategists = ['Someone else'];
      p.vaults[i].withdrawalMarginSec += 86_400;
    });
    expect(out.map((e) => e.kind).toSorted()).toEqual(['curator-change', 'setting-change']);
  });
  test('contract reads: pauses, lag, fees and cap, from the on-chain snapshot source', () => {
    const onchain = {
      family: 'tokenized-vault',
      implementation: null,
      implementationVerified: true,
      block: 1,
      blockAt: '2026-12-15T10:00:00.000Z',
      shareToken: '0x1',
      shareSymbol: 'x',
      shareDecimals: 6,
      asset: { address: '0x2', symbol: 'USDC', decimals: 6 },
      totalAssets: 100,
      totalSupply: 100,
      sharePrice: 1,
      navUpdatedAt: null,
      assetUsd: null,
      tvlUsd: null,
      depositCap: 1_000,
      maxSupply: null,
      maxDeposit: null,
      maxWithdrawal: null,
      depositsPaused: false,
      withdrawalsPaused: false,
      lagSeconds: 259_200,
      fees: { management: 0.005, performance: 0, withdrawal: 0, instantRedemption: 0.002 },
      history: [],
      historyGaps: [],
      historyFrom: null,
      errors: [],
    };
    const before = structuredClone(fixture.upshift) as Json;
    const i = before.vaults.findIndex((v: Json) => v.kind === 'evm');
    before.vaults[i].onchain = onchain;
    const out = run('upshift:vaults', before, (p) => {
      const o = p.vaults[i].onchain;
      o.depositsPaused = true;
      o.lagSeconds = 345_600;
      o.fees.management = 0.01;
      o.depositCap = 2_000;
    });
    expect(out.map((e) => e.kind).toSorted()).toEqual([
      'fee-change',
      'limit-change',
      'setting-change',
      'setting-change',
    ]);
    expect(new Set(out.map((e) => e.source))).toEqual(new Set(['onchain-snapshot']));
    // A vault read on-chain for the first time is not a change.
    expect(run('upshift:vaults', fixture.upshift, (p) => (p.vaults[i].onchain = onchain))).toEqual(
      [],
    );
  });
  test('an emptied strategist list is not a change', () => {
    expect(
      run('upshift:vaults', fixture.upshift, (p) => {
        for (const v of p.vaults) v.strategists = [];
      }),
    ).toEqual([]);
  });
});

describe('Nest', () => {
  test('a chain added names the chain', () => {
    const [e] = run('nest:vaults', fixture.nest, (p) => {
      p.vaults[0].chains = [98866];
      p.vaults[0].history = [];
    });
    expect(e!.details).toMatchObject({ setting: 'chains', to: 'Plume' });
  });
  test('only a daily fall of 0.25% or more is listed, once per day', () => {
    const nest = (ratio: number) =>
      run('nest:vaults', fixture.nest, (p) => {
        const h = p.vaults[0].history;
        h.at(-1)[1] = h.at(-2)[1] * ratio;
      });
    expect(nest(0.998)).toEqual([]);
    const [e] = nest(0.99);
    expect(e!.kind).toBe('share-price-drop');
    expect(e!.dedupeKey).toMatch(/^share-price-drop:nest-.*:\d{4}-\d{2}-\d{2}$/);
  });
  test('fees and pause flags read on Plume are on-chain events', () => {
    const onchain = {
      block: 1,
      readAt: '2026-12-15T10:00:00.000Z',
      family: 'hub',
      shareName: 'x',
      shareSymbol: 'x',
      decimals: 6,
      plumeSupply: 1,
      globalShares: 2,
      rate: 1.05,
      base: { address: '0x0', symbol: 'USDC', decimals: 6 },
      baseUsd: null,
      lastRateUpdate: null,
      accountantPaused: false,
      tellerPaused: null,
      managementFee: 0.005,
      performanceFee: 0.05,
      hurdleRate: 0,
    };
    const before = structuredClone(fixture.nest) as Json;
    before.vaults[0].onchain = onchain;
    const out = run('nest:vaults', before, (p) => {
      p.vaults[0].onchain.managementFee = 0.01;
      p.vaults[0].onchain.accountantPaused = true;
    });
    expect(out.map((e) => [e.kind, e.source])).toEqual([
      ['fee-change', 'onchain-snapshot'],
      ['setting-change', 'onchain-snapshot'],
    ]);
    expect(out[0]!.details).toMatchObject({ fee: 'management', from: 0.005, to: 0.01 });
    expect(out[1]!.details).toMatchObject({ setting: 'accountant-paused', to: true });
  });
});

describe('Ember', () => {
  const ember = (f: (v: Json) => void) => run('ember:vaults', fixture.ember, (p) => f(p.vaults[0]));
  test('a redemption fee is an exit fee', () => {
    const [e, ...rest] = ember((v) => (v.redemptionFee = 0.005));
    expect(rest).toEqual([]);
    expect(e!.details).toMatchObject({ fee: 'exit', to: 0.005 });
    expect(e!.source).toBe('ember-api');
  });
  test('managers; an emptied list is not a change', () => {
    expect(ember((v) => (v.managers = ['Someone else'])).map((e) => e.kind)).toEqual([
      'curator-change',
    ]);
    expect(ember((v) => (v.managers = []))).toEqual([]);
  });
  test('a deposit cap is the one of its chain, with that chain’s address', () => {
    const i = fixture.ember.vaults[0]!.chains.length - 1;
    const c = fixture.ember.vaults[0]!.chains[i]!;
    const [e, ...rest] = ember((v) => (v.chains[i].cap = 123));
    expect(rest).toEqual([]);
    expect(e!).toMatchObject({ kind: 'limit-change', chainId: c.chainId, address: c.address });
  });
  test('state on a chain, withdrawals disabled, withdrawal period', () => {
    const out = ember((v) => {
      v.chains[0].status = 'paused';
      v.withdrawalsDisabled = !v.withdrawalsDisabled;
      v.withdrawalText = 'Quarterly';
    });
    expect(out.every((e) => e.kind === 'setting-change')).toBe(true);
    expect(out.length).toBe(3);
  });
  test('only a daily fall of 0.25% or more is listed, once per day', () => {
    const fall = (ratio: number) =>
      ember((v) => (v.history.at(-1)[1] = v.history.at(-2)[1] * ratio));
    expect(fall(0.998)).toEqual([]);
    expect(fall(0.9).map((e) => e.kind)).toEqual(['share-price-drop']);
  });
});

describe('savings tokens read on-chain', () => {
  const product = (key: string, f: (v: Json) => void) =>
    run('onchain:vaults', fixture.onchain, (p) => f(p.products.find((x: Json) => x.key === key)));
  test('a governance rate change', () => {
    const [e, ...rest] = product('sky-susds', (v) => (v.currentRate.value += 0.0025));
    expect(rest).toEqual([]);
    expect(e!.title).toStartWith('Sky Savings Rate (ssr) changed from ');
  });
  test('cooldown', () => {
    const [e] = product('ethena-susde', (v) => (v.cooldownSeconds = 604_800));
    expect(e!.title).toContain('7 days');
  });
  test('a lending token is watched from 0.01%, a fund from 0.25%', () => {
    const fall = (ratio: number) => (v: Json) =>
      (v.history.at(-1).nav = v.history.at(-2).nav * ratio);
    expect(product('sky-susds', fall(0.999)).map((e) => e.kind)).toEqual(['share-price-drop']);
    expect(product('centrifuge-jaaa', fall(0.999))).toEqual([]);
    expect(product('centrifuge-jaaa', fall(0.99)).map((e) => e.kind)).toEqual(['share-price-drop']);
  });
});

describe('Wildcat', () => {
  const wildcat = (f: (v: Json) => void) =>
    run('wildcat:markets', fixture.wildcat, (p) => f(p.markets[0]));
  test('identical snapshots give no events', () => {
    expect(run('wildcat:markets', fixture.wildcat, () => {})).toEqual([]);
    expect(
      diffSnapshots(
        'wildcat:markets',
        { payload: {}, at: T0, id: 1 },
        { payload: fixture.wildcat, at: T1, id: 2 },
      ),
    ).toBeNull();
  });
  test('the rate the borrower set', () => {
    const [e, ...rest] = wildcat((v) => (v.apr = v.apr + 0.01));
    expect(rest).toEqual([]);
    expect(e!).toMatchObject({ kind: 'setting-change', source: 'wildcat-onchain', chainId: 1 });
    expect(e!.details).toMatchObject({ setting: 'apr' });
  });
  test('delinquent, closed and the deposit cap', () => {
    const out = wildcat((v) => {
      v.isDelinquent = !v.isDelinquent;
      v.isClosed = !v.isClosed;
      v.capacity += 1_000_000;
    });
    expect(out.map((e) => e.kind).sort()).toEqual([
      'limit-change',
      'setting-change',
      'setting-change',
    ]);
  });
  test('a protocol fee change is a fee change; a missing access reading is not a change', () => {
    const [e, ...rest] = wildcat((v) => (v.protocolFee = 0.1));
    expect(rest).toEqual([]);
    expect(e!.kind).toBe('fee-change');
    expect(wildcat((v) => (v.access.mode = null))).toEqual([]);
  });
});
