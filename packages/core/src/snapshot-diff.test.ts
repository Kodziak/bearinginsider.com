import { describe, expect, test } from 'bun:test';
import fixture from './snapshot-diff.fixture.json';
import { aaveSnapshotSchema } from './aave';
import { atomaSnapshotSchema } from './atoma';
import { eulerSnapshotSchema } from './euler';
import { lagoonSnapshotSchema } from './lagoon';
import { eventDetailsSchemas } from './events';
import {
  diffContractFacts,
  diffSnapshots,
  isSnapshotDiffSource,
  tydroReserveSlug,
  type StoredSnapshot,
} from './snapshot-diff';

// Trimmed from real hourly snapshots of 2026-12-05 (api_snapshots), kept in full schema shape.
const clone = <T>(v: T): T => structuredClone(v);
const T0 = new Date('2026-12-05T10:00:00Z');
const T1 = new Date('2026-12-05T11:00:00Z');
const snap = (payload: unknown, at: Date, id: number): StoredSnapshot => ({ payload, at, id });

// Fixtures are mutated freely in tests; typing every snapshot shape here adds nothing.
// oxlint-disable-next-line typescript/no-explicit-any
type Json = Record<string, any>;
const run = (
  source: Parameters<typeof diffSnapshots>[0],
  before: Json,
  mutate: (p: Json) => void,
) => {
  const after = clone(before);
  mutate(after);
  return diffSnapshots(source, snap(before, T0, 10), snap(after, T1, 11));
};

describe('fixtures', () => {
  test('are valid snapshots', () => {
    expect(lagoonSnapshotSchema.safeParse(fixture.lagoon).success).toBe(true);
    expect(eulerSnapshotSchema.safeParse(fixture.euler).success).toBe(true);
    expect(atomaSnapshotSchema.safeParse(fixture.atoma).success).toBe(true);
    expect(aaveSnapshotSchema.safeParse(fixture.aave).success).toBe(true);
  });
  test('isSnapshotDiffSource', () => {
    expect(isSnapshotDiffSource('lagoon:vaults')).toBe(true);
    expect(isSnapshotDiffSource('morpho:vaults')).toBe(false);
  });
});

describe('no change', () => {
  for (const [source, payload] of [
    ['lagoon:vaults', fixture.lagoon],
    ['euler:vaults', fixture.euler],
    ['atoma:vaults', fixture.atoma],
    ['aave:markets', fixture.aave],
  ] as const) {
    test(`${source}: identical snapshots give no events`, () => {
      expect(run(source, payload as Json, () => {})).toEqual([]);
    });
  }
  test('a moving price or TVL is not a change', () => {
    const out = run('lagoon:vaults', fixture.lagoon, (p) => {
      p.vaults[0].tvlUsd *= 1.5;
      p.vaults[0].sharePrice += 0.01;
    });
    expect(out).toEqual([]);
  });
  test('unparseable payloads return null', () => {
    expect(diffSnapshots('lagoon:vaults', snap({}, T0, 1), snap(fixture.lagoon, T1, 2))).toBeNull();
  });
});

describe('Lagoon', () => {
  test('performance fee change', () => {
    const [e, ...rest] = run('lagoon:vaults', fixture.lagoon, (p) => {
      p.vaults[0].fees.performance = 0.15;
      p.vaults[0].fees.entry = 0;
    })!;
    expect(rest).toEqual([]);
    expect(e!.kind).toBe('fee-change');
    expect(e!.category).toBe('change');
    expect(e!.source).toBe('lagoon-api');
    expect(e!.title).toBe('Performance fee changed from 0% to 15%');
  });

  const onchain = (v: Json) => ({
    blockNumber: 1,
    blockTime: 1,
    name: v.name,
    symbol: v.symbol,
    decimals: 18,
    asset: { address: v.asset.address, symbol: v.asset.symbol, decimals: v.asset.decimals },
    totalAssets: 1,
    totalSupply: 1,
    sharePrice: 1,
    highWaterMark: 1,
    fees: { ...v.fees },
    pendingDeposits: 0,
    pendingRedemptions: 0,
    lastValuationAt: 1,
    owner: '0x1111111111111111111111111111111111111111',
    safe: null,
    valuationManager: null,
    whitelistManager: null,
    feeReceiver: null,
    feeRegistry: null,
    silo: null,
    state: 'Open',
    paused: false,
    whitelist: false,
    asyncOnly: null,
    version: 'v0.5.0',
    priceUsd: 1,
    priceSource: 'test',
    priceAt: null,
    from7d: null,
    from30d: null,
    window7dDays: null,
    apy7d: null,
  });

  test('contract reads on both sides: on-chain source; the switch from API rows is not a change', () => {
    const before = clone(fixture.lagoon) as Json;
    before.vaults[0].onchain = onchain(before.vaults[0]);
    const out = run('lagoon:vaults', before, (p) => {
      p.vaults[0].fees.performance = 0.15;
      p.vaults[0].onchain.owner = '0x2222222222222222222222222222222222222222';
      p.vaults[0].curators = [{ id: 'other', name: 'Other', url: null }];
    })!;
    const by = Object.fromEntries(out.map((e) => [e.kind, e.source]));
    expect(by).toEqual({
      'curator-change': 'lagoon-api',
      'fee-change': 'onchain-snapshot',
      'control-change': 'onchain-snapshot',
    });
    // API row before, contract reads after: fees that differ by source are not reported.
    const switched = run('lagoon:vaults', fixture.lagoon, (p) => {
      p.vaults[0].onchain = onchain(p.vaults[0]);
      p.vaults[0].fees.protocol = 0.1234;
    })!;
    expect(switched).toEqual([]);
  });

  test('a fee that was unknown and now has a value is not a change', () => {
    const before = clone(fixture.lagoon) as Json;
    before.vaults[0].onchain = onchain(before.vaults[0]);
    before.vaults[0].fees.protocol = null;
    before.vaults[0].onchain.fees.protocol = null;
    const out = run('lagoon:vaults', before, (p) => {
      p.vaults[0].fees.protocol = 0.1;
      p.vaults[0].onchain.fees.protocol = 0.1;
    })!;
    expect(out).toEqual([]);
    // A known fee that moves still is.
    const moved = run('lagoon:vaults', before, (p) => {
      p.vaults[0].fees.performance = 0.3;
    })!;
    expect(moved.map((e) => e.kind)).toEqual(['fee-change']);
    // A known fee whose read failed this hour is not a change either.
    const after = clone(before) as Json;
    after.vaults[0].fees.protocol = 0.1;
    after.vaults[0].onchain.fees.protocol = 0.1;
    const lost = run('lagoon:vaults', after, (p) => {
      p.vaults[0].fees.protocol = null;
      p.vaults[0].onchain.fees.protocol = null;
    })!;
    expect(lost).toEqual([]);
  });

  test('fee, state, pause, whitelist, version, async-only, curators', () => {
    const out = run('lagoon:vaults', fixture.lagoon, (p) => {
      const v = p.vaults[0];
      v.fees.management = 0.02;
      v.state = 'Closing';
      v.paused = true;
      v.whitelist = !v.whitelist;
      v.asyncOnly = !v.asyncOnly;
      v.version = 'v0.6.0';
      v.curators = [{ id: 'other', name: 'Other', url: null }];
    })!;
    const kinds: string[] = out.map((e) => e.kind).toSorted();
    expect(kinds).toEqual(
      [
        'curator-change',
        'fee-change',
        'paused',
        'setting-change',
        'setting-change',
        'setting-change',
        'state-change',
      ].toSorted(),
    );
    const titles = out.map((e) => e.title);
    expect(titles).toContain('Management fee changed from 0% to 2%');
    expect(titles).toContain('Vault state changed from Open to Closing');
    expect(titles).toContain('Vault paused');
    expect(titles).toContain('Contract version changed from v0.5.0 to v0.6.0');
    expect(titles.some((t) => t.startsWith('Curator changed from '))).toBe(true);
    expect(out.find((e) => e.kind === 'paused')!.category).toBe('detected');
    for (const e of out) {
      expect(e.productSlug).toMatch(/^lagoon-1-0x/);
      expect(e.at).toEqual(T1);
      expect(e.details.observedBetween).toEqual([T0.toISOString(), T1.toISOString()]);
      expect(e.dedupeKey.endsWith(':11')).toBe(true);
    }
  });

  test('the dedupe keys within one snapshot are unique and stable across re-runs', () => {
    const mutate = (p: Json) => {
      p.vaults[0].fees.management = 0.02;
      p.vaults[0].fees.performance = 0.3;
      p.vaults[0].fees.exit = 0.01;
    };
    const a = run('lagoon:vaults', fixture.lagoon, mutate)!;
    const b = run('lagoon:vaults', fixture.lagoon, mutate)!;
    expect(a.map((e) => e.dedupeKey)).toEqual(b.map((e) => e.dedupeKey));
    expect(new Set(a.map((e) => e.dedupeKey)).size).toBe(3);
  });

  test('detail fields are skipped when a detail call failed', () => {
    const out = run('lagoon:vaults', fixture.lagoon, (p) => {
      const v = p.vaults[0];
      v.detailOk = false;
      v.fees = { management: null, performance: null, protocol: null, entry: null, exit: null };
      v.state = null;
      v.paused = null;
      v.whitelist = null;
    });
    expect(out).toEqual([]);
  });

  test('a vault only in the new snapshot is not an event', () => {
    const out = run('lagoon:vaults', fixture.lagoon, (p) => {
      p.vaults.push({
        ...clone(p.vaults[0]),
        address: '0xdeadbeef00000000000000000000000000000001',
      });
    });
    expect(out).toEqual([]);
  });
});

describe('Euler', () => {
  const v0 = fixture.euler.vaults[0]!;

  test('supply cap raised and borrow cap removed', () => {
    const out = run('euler:vaults', fixture.euler, (p) => {
      p.vaults[0].supplyCap = 25_000_000;
      p.vaults[0].borrowCap = null;
    })!;
    const titles = out.map((e) => e.title);
    expect(titles).toContain('Supply cap set to 25M USDC, was uncapped');
    expect(out.every((e) => e.kind === 'limit-change' && e.source === 'euler-api')).toBe(true);
  });

  test('a change between two on-chain reads is an on-chain event', () => {
    const base = clone(fixture.euler) as Json;
    for (const v of base.vaults) v.onchainAt = '2026-12-18T15:00:00.000Z';
    const out = run('euler:vaults', base, (p) => (p.vaults[0].supplyCap = 25_000_000))!;
    expect(out.length).toBeGreaterThan(0);
    expect(out.every((e) => e.source === 'onchain-snapshot')).toBe(true);
  });

  test('raised and lowered wording', () => {
    const base = clone(fixture.euler) as Json;
    base.vaults[0].supplyCap = 10_000_000;
    const up = run('euler:vaults', base, (p) => (p.vaults[0].supplyCap = 25_000_000))!;
    expect(up[0]!.title).toBe('Supply cap raised from 10M to 25M USDC');
    const down = run('euler:vaults', base, (p) => (p.vaults[0].supplyCap = 5_000_000))!;
    expect(down[0]!.title).toBe('Supply cap lowered from 10M to 5M USDC');
    const removed = run('euler:vaults', base, (p) => (p.vaults[0].supplyCap = null))!;
    expect(removed[0]!.title).toBe('Supply cap removed, was 10M USDC');
  });

  test('governor, interest fee, irm, hooks', () => {
    const out = run('euler:vaults', fixture.euler, (p) => {
      const v = p.vaults[0];
      v.governor = '0x1111111111111111111111111111111111111111';
      v.interestFee = 0.2;
      v.irm = { address: '0x2222222222222222222222222222222222222222', type: 'kinky' };
      v.hooks = {
        target: '0x3333333333333333333333333333333333333333',
        operations: ['deposit', 'withdraw'],
      };
    })!;
    expect(out.map((e) => e.kind as string).toSorted()).toEqual(
      [
        'control-change',
        'control-change',
        'control-change',
        'fee-change',
        'setting-change',
      ].toSorted(),
    );
    expect(out.map((e) => e.title)).toContain('Interest fee changed from 10% to 20%');
    expect(out.map((e) => e.title)).toContain(
      'Hooked operations changed from none to deposit, withdraw',
    );
    expect(
      out.find((e) => e.dedupeKey.startsWith('control-change:') && e.title.startsWith('Governor'))!
        .title,
    ).toBe(
      `Governor changed from ${v0.governor!.slice(0, 6)}…${v0.governor!.slice(-4)} to 0x1111…1111`,
    );
  });

  test('collateral LTV changes, additions and removals', () => {
    const out = run('euler:vaults', fixture.euler, (p) => {
      const c = p.vaults[0].collaterals;
      c[0].borrowLtv = 0.8;
      const removed = c.pop();
      c.push({
        ...removed,
        vault: '0xabc0000000000000000000000000000000000abc',
        symbol: 'NEW',
        borrowLtv: 0.5,
        liquidationLtv: 0.6,
      });
    })!;
    const titles = out.map((e) => e.title);
    expect(
      titles.some((t) => /^Borrow LTV for \S+ collateral changed from \d+% to 80%$/.test(t)),
    ).toBe(true);
    expect(titles).toContain('Borrow LTV for NEW collateral set to 50%');
    expect(titles.some((t) => /^Borrow LTV for \S+ collateral removed, was \d+%$/.test(t))).toBe(
      true,
    );
    expect(out.every((e) => e.kind === 'risk-param-change')).toBe(true);
  });

  test('a collateral that is ramping is skipped; an emptied list is treated as a failed read', () => {
    const ramping = run('euler:vaults', fixture.euler, (p) => {
      p.vaults[0].collaterals[0].borrowLtv = 0.1;
      p.vaults[0].collaterals[0].ramping = true;
    });
    expect(ramping).toEqual([]);
    const emptied = run('euler:vaults', fixture.euler, (p) => (p.vaults[0].collaterals = []));
    expect(emptied).toEqual([]);
  });
});

describe('Atoma', () => {
  test('deposit cap, fees, pause, epoch', () => {
    const out = run('atoma:vaults', fixture.atoma, (p) => {
      const v = p.vaults[0];
      v.maxTotalAssets = 5_000_000;
      v.performanceFee = 0.25;
      v.withdrawalFee = 0.01;
      v.paused = true;
      v.epochDurationSec = 86_400;
    })!;
    const titles = out.map((e) => e.title);
    expect(titles).toContain('Deposit cap raised from 2M to 5M USDC');
    expect(titles).toContain('Performance fee changed from 20% to 25%');
    expect(titles).toContain('Withdrawal fee changed from 0.5% to 1%');
    expect(titles).toContain('Vault paused');
    expect(titles).toContain('Epoch length changed from 3 days to 1 day');
    expect(
      out.every((e) => e.source === 'onchain-snapshot' && e.productSlug === 'atoma-index'),
    ).toBe(true);
  });

  test('null reads are not changes', () => {
    const out = run('atoma:vaults', fixture.atoma, (p) => {
      p.vaults[0].maxTotalAssets = null;
      p.vaults[0].performanceFee = null;
      p.vaults[0].epochDurationSec = null;
    });
    expect(out).toEqual([]);
  });
});

describe('Tydro and Avant', () => {
  test('reserve caps and risk parameters', () => {
    const out = run('aave:markets', fixture.aave, (p) => {
      const r = p.markets[0].reserves[0];
      r.supplyCap = 20_000;
      r.borrowCap = null;
      r.ltv = 0.75;
      r.liquidationThreshold = 0.8;
      r.reserveFactor = 0.2;
    })!;
    const titles = out.map((e) => e.title);
    expect(titles).toContain('WETH reserve: supply cap raised from 13.5K to 20K WETH');
    expect(titles).toContain('WETH reserve: borrow cap removed, was 8200 WETH');
    expect(titles).toContain('WETH reserve: LTV changed from 0% to 75%');
    expect(titles).toContain('WETH reserve: liquidation threshold changed from 83% to 80%');
    expect(titles).toContain('WETH reserve: reserve factor changed from 15% to 20%');
    for (const e of out) {
      expect(e.productSlug).toBe(
        tydroReserveSlug('tydro', 57073, fixture.aave.markets[0]!.reserves[0]!.asset),
      );
      expect(e.chainId).toBe(57073);
    }
  });

  test('frozen, paused and switches', () => {
    const out = run('aave:markets', fixture.aave, (p) => {
      const r = p.markets[0].reserves[0];
      r.isFrozen = true;
      r.isPaused = true;
      r.borrowingEnabled = true;
      r.usageAsCollateralEnabled = false;
    })!;
    const titles = out.map((e) => e.title);
    expect(titles).toContain('WETH reserve: reserve frozen');
    expect(titles).toContain('WETH reserve: reserve paused');
    expect(titles).toContain('WETH reserve: borrowing turned on');
    expect(titles).toContain('WETH reserve: use as collateral turned off');
    expect(out.find((e) => e.kind === 'paused')!.category).toBe('detected');
    expect(
      run('aave:markets', fixture.aave, (p) => {
        p.markets[0].reserves[0].isFrozen = false;
      }),
    ).toEqual([]);
  });

  test('a market with an empty reserve list is skipped', () => {
    expect(run('aave:markets', fixture.aave, (p) => (p.markets[0].reserves = []))).toEqual([]);
  });

  test('IRM strategy and oracle source', () => {
    const out = run('aave:markets', fixture.aave, (p) => {
      p.markets[0].reserves[1].irm.strategy = '0x4444444444444444444444444444444444444444';
      p.markets[0].reserves[1].oracleSource = '0x5555555555555555555555555555555555555555';
    })!;
    expect(out.map((e) => e.kind)).toEqual(['control-change', 'control-change']);
    expect(out[0]!.title).toMatch(
      /^\S+ reserve: interest rate model changed from 0x\w{4}…\w{4} to 0x4444…4444$/,
    );
  });

  test('pools sharing a chain are told apart and only Tydro is watched', () => {
    // First run after the pool list grew: the old row has no market keys, the new one has
    // Tydro keyed plus two Ethereum pools that list the same asset with different settings.
    const pool = (key: string, cap: number) => {
      const m = clone(fixture.aave.markets[0]!) as Json;
      m.key = key;
      m.protocol = 'aave';
      m.chainId = 1;
      m.reserves[0].supplyCap = cap;
      return m;
    };
    const grow = (p: Json) => {
      p.markets[0].key = 'tydro-ink';
      p.markets.push(pool('aave-core', 1_000), pool('aave-horizon', 2_000));
    };
    expect(run('aave:markets', fixture.aave, grow)).toEqual([]);

    const before = clone(fixture.aave) as Json;
    grow(before);
    const out = run('aave:markets', before, (p) => {
      p.markets[1].reserves[0].supplyCap = 5_000;
      p.markets[2].reserves[0].isFrozen = true;
      p.markets[0].reserves[0].isFrozen = true;
    })!;
    expect(out.map((e) => e.title)).toEqual(['WETH reserve: reserve frozen']);
    expect(out[0]!.chainId).toBe(57073);
  });

  test('Avant cooldown', () => {
    const out = run('aave:markets', fixture.aave, (p) => {
      p.earn[0].cooldownSeconds = 172_800;
    })!;
    expect(out).toHaveLength(1);
    expect(out[0]!.title).toBe('Cooldown changed from 1 day to 2 days');
    expect(out[0]!.productSlug).toBe('avant-savkbtc');
    expect(out[0]!.details.unit).toBe('seconds');
  });
});

describe('details validate', () => {
  test('every produced event has details that parse against its kind', () => {
    const outs = [
      run('lagoon:vaults', fixture.lagoon, (p) => {
        p.vaults[0].fees.performance = 0.4;
        p.vaults[0].state = 'Closed';
      }),
      run('aave:markets', fixture.aave, (p) => (p.markets[0].reserves[0].isFrozen = true)),
    ].flatMap((o) => o!);
    expect(outs.length).toBeGreaterThan(0);
    for (const e of outs) expect(() => eventDetailsSchemas[e.kind].parse(e.details)).not.toThrow();
  });
});

describe('contract facts diff', () => {
  const A = (n: string) => `0x${n.repeat(40)}`;
  const vault = (over: Json = {}): Json => ({
    kind: 'vault',
    version: 1,
    role: 'midas.token',
    hasCode: true,
    standards: { erc20: null, erc4626: null, erc7540: null, erc165: null },
    proxy: { pattern: 'eip1967', implementation: A('1'), admin: A('2'), beacon: null },
    owner: A('3'),
    pendingOwner: null,
    accessControl: A('4'),
    paused: false,
    morpho: null,
    sourcify: { contract: { match: 'full', verifiedAt: null }, implementation: null },
    controllers: [],
    unknown: [],
    evidence: {},
    ...over,
  });
  const admin = (over: Json = {}): Json => ({
    kind: 'admin',
    version: 1,
    type: 'safe',
    hasCode: true,
    delegatedTo: null,
    safe: { threshold: 2, ownerCount: 4, summary: '2 of 4', version: '1.4.1' },
    timelock: null,
    owner: null,
    referencedBy: [{ chainId: 1, address: A('a'), relation: 'owner' }],
    unknown: [],
    evidence: {},
    ...over,
  });
  const P0 = new Date('2026-12-05T06:00:00Z');
  const P1 = new Date('2026-12-05T12:00:00Z');
  const diff = (
    a: Json,
    b: Json,
    who = { chainId: 1, address: A('9'), blockNumber: 99, productSlug: 'midas-x' as string | null },
  ) =>
    diffContractFacts(
      { facts: a as never, checkedAt: P0 },
      { facts: b as never, checkedAt: P1 },
      who,
      (c, addr) => (addr === A('a') ? ['midas-a', 'midas-b'] : []),
    );

  test('unchanged facts give nothing', () => {
    expect(diff(vault(), vault())).toEqual([]);
    expect(diff(admin(), admin())).toEqual([]);
  });

  test('proxy implementation upgrade', () => {
    const [e, ...rest] = diff(
      vault(),
      vault({ proxy: { pattern: 'eip1967', implementation: A('5'), admin: A('2'), beacon: null } }),
    );
    expect(rest).toEqual([]);
    expect(e!.kind).toBe('implementation-change');
    expect(e!.title).toBe('Implementation upgraded from 0x1111…1111 to 0x5555…5555');
    expect(e!.source).toBe('contract-facts');
    expect(e!.productSlug).toBe('midas-x');
    expect(e!.at).toEqual(P1);
    expect(e!.blockNumber).toBe(99);
    expect(e!.details.observedBetween).toEqual([P0.toISOString(), P1.toISOString()]);
    expect(e!.dedupeKey).toBe(
      `implementation-change:facts:implementation:1:${A('9')}:midas-x:${P0.getTime()}`,
    );
    // same inputs, same key: re-running after a crash cannot duplicate
    expect(
      diff(
        vault(),
        vault({
          proxy: { pattern: 'eip1967', implementation: A('5'), admin: A('2'), beacon: null },
        }),
      )[0]!.dedupeKey,
    ).toBe(e!.dedupeKey);
  });

  test('a field with no earlier value gives no control-change', () => {
    const out = diff(vault({ pendingOwner: null }), vault({ pendingOwner: A('7') }));
    expect(out.filter((e) => e.kind === 'control-change')).toHaveLength(0);
  });

  test('owner, pending owner and proxy admin', () => {
    const out = diff(
      vault({ pendingOwner: A('4') }),
      vault({
        owner: A('6'),
        pendingOwner: A('7'),
        proxy: { pattern: 'eip1967', implementation: A('1'), admin: A('8'), beacon: null },
      }),
    );
    expect(out.map((e) => e.title).toSorted()).toEqual([
      'Owner changed from 0x3333…3333 to 0x6666…6666',
      'Pending owner changed from 0x4444…4444 to 0x7777…7777',
      'Proxy admin changed from 0x2222…2222 to 0x8888…8888',
    ]);
  });

  test('Safe threshold and signer count go to every product that references it', () => {
    const out = diff(
      admin(),
      admin({ safe: { threshold: 3, ownerCount: 5, summary: '3 of 5', version: '1.4.1' } }),
      {
        chainId: 1,
        address: A('b'),
        blockNumber: 7,
        productSlug: null,
      },
    );
    expect(out.map((e) => e.productSlug)).toEqual(['midas-a', 'midas-b']);
    expect(out[0]!.title).toBe('Safe threshold changed from 2/4 to 3/5');
    expect(new Set(out.map((e) => e.dedupeKey)).size).toBe(2);
  });

  test('admin without a known product writes nothing; timelock delay and type changes are kept', () => {
    expect(
      diffContractFacts(
        { facts: admin() as never, checkedAt: P0 },
        {
          facts: admin({
            safe: { threshold: 1, ownerCount: 1, summary: '', version: null },
          }) as never,
          checkedAt: P1,
        },
        { chainId: 1, address: A('b'), blockNumber: 1, productSlug: null },
      ),
    ).toEqual([]);
    const out = diff(
      admin({ type: 'timelock', safe: null, timelock: { minDelaySeconds: 86_400 } }),
      admin({ type: 'timelock', safe: null, timelock: { minDelaySeconds: 172_800 } }),
      { chainId: 1, address: A('b'), blockNumber: 1, productSlug: null },
    );
    expect(out[0]!.title).toBe('Timelock changed from 1 day to 2 days');
  });

  test('skips what could not be read, and values that went to null', () => {
    expect(diff(vault(), vault({ owner: null }))).toEqual([]);
    expect(diff(vault(), vault({ owner: A('6'), unknown: ['owner'] }))).toEqual([]);
    expect(
      diff(
        vault(),
        vault({ proxy: { pattern: 'unknown', implementation: null, admin: null, beacon: null } }),
      ),
    ).toEqual([]);
    expect(
      diff(
        vault(),
        vault({
          proxy: { pattern: 'eip1967', implementation: A('5'), admin: A('2'), beacon: null },
          unknown: ['proxy'],
        }),
      ),
    ).toEqual([]);
    expect(diff(vault(), vault({ hasCode: false, owner: A('6') }))).toEqual([]);
    expect(diff(vault(), admin())).toEqual([]);
  });

  test('Morpho guardian changes are kept, curator and timelock are left to the API diff', () => {
    const m = (guardian: string, curator: string, timelockSeconds: number) => ({
      version: 'v1',
      timelockSeconds,
      guardian,
      curator,
      skimRecipient: null,
    });
    const out = diff(
      vault({ morpho: m(A('1'), A('2'), 0) }),
      vault({ morpho: m(A('5'), A('6'), 86_400) }),
    );
    expect(out.map((e) => e.title)).toEqual(['Guardian changed from 0x1111…1111 to 0x5555…5555']);
  });
});
