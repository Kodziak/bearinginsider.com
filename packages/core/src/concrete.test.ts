import { describe, expect, test } from 'bun:test';
import fixture from './concrete.fixture.json';
import {
  CONCRETE_VAULTS,
  CONCRETE_VAULTS_SOURCE,
  MAX_UINT256,
  concreteAccess,
  concretePriceMoved,
  concreteSnapshotSchema,
  concreteVaultSlug,
  hookSteps,
} from './concrete';
import { diffSnapshots } from './snapshot-diff';

// Trimmed from a read of 2026-12-16 (three vaults, 40 days of history), kept in full schema shape.
const snap = concreteSnapshotSchema.parse(fixture);
const weeth = snap.vaults.find((v) => v.key === 'delta-weeth')!;
const rwa = snap.vaults.find((v) => v.key === 'rwa-usd1')!;

describe('list', () => {
  test('keys, addresses and slugs are unique', () => {
    expect(new Set(CONCRETE_VAULTS.map((v) => v.key)).size).toBe(CONCRETE_VAULTS.length);
    expect(new Set(CONCRETE_VAULTS.map((v) => v.address)).size).toBe(CONCRETE_VAULTS.length);
    for (const v of CONCRETE_VAULTS) expect(concreteVaultSlug(v.key)).toBe(`concrete-${v.key}`);
  });
  test('addresses are lowercase hex', () => {
    for (const v of CONCRETE_VAULTS) expect(v.address).toMatch(/^0x[0-9a-f]{40}$/);
  });
  test('every vault is on a chain we name', () => {
    for (const v of CONCRETE_VAULTS) expect([1, 42161, 988]).toContain(v.chainId);
  });
});

describe('snapshot', () => {
  test('parses', () => expect(snap.vaults).toHaveLength(3));
  test('a vault read without a price has no USD value and says why', () => {
    expect(weeth.tvlUsd).toBeNull();
    expect(weeth.noUsdReason).toBeTruthy();
  });
  test('a priced vault has TVL = total assets × the asset price', () => {
    expect(rwa.tvlUsd).toBeCloseTo(rwa.totalAssets! * rwa.assetUsd!.price, 3);
  });
});

describe('price moved', () => {
  const day = 86_400_000;
  const t0 = Date.UTC(2026, 10, 1);
  const flat = Array.from({ length: 40 }, (_, i) => [t0 + i * day, 1] as [number, number]);
  test('a price of exactly 1 on every day has not moved', () => {
    expect(concretePriceMoved(flat, 30)).toBe(false);
    expect(concretePriceMoved(weeth.history, 30)).toBe(false);
  });
  test('a step inside the window counts', () => {
    const h = flat.map(([t, p], i) => [t, i >= 35 ? 1.001 : p] as [number, number]);
    expect(concretePriceMoved(h, 30)).toBe(true);
  });
  test('a step before the window does not', () => {
    const h = flat.map(([t, p], i) => [t, i >= 3 ? 1.001 : p] as [number, number]);
    expect(concretePriceMoved(h, 30)).toBe(false);
  });
  test('rounding under 1e-9 does not count', () => {
    const h = flat.map(([t, p], i) => [t, i >= 35 ? p + 1e-11 : p] as [number, number]);
    expect(concretePriceMoved(h, 30)).toBe(false);
  });
  test('a moving vault in the fixture moved', () => {
    expect(concretePriceMoved(rwa.history, 30)).toBe(true);
  });
  test('no history has not moved', () => expect(concretePriceMoved([], 30)).toBe(false));
});

describe('hook flags', () => {
  test('decode', () => {
    expect(hookSteps(10n)).toEqual(['preDeposit', 'preMint']);
    expect(hookSteps(2228n)).toContain('preWithdraw');
    expect(hookSteps(2228n)).not.toContain('preDeposit');
  });
});

describe('access', () => {
  const hook = { target: '0x4f23b6f3e2d0b13e09139c6bca00af867b6cf2ab', flags: 10n };
  const base = {
    paused: false,
    depositLimits: { max: MAX_UINT256, min: 0n },
    totalAssets: 1_000_000n,
    hooks: null,
    hookRevert: undefined,
    depositRevert: undefined,
  };
  test('paused wins', () => {
    expect(concreteAccess({ ...base, paused: true }).state).toBe('paused');
  });
  test('a maximum deposit of 0 is closed, not open', () => {
    expect(concreteAccess({ ...base, depositLimits: { max: 0n, min: 0n } }).state).toBe('closed');
  });
  test('a hook that reverts NotWhitelisted is a whitelist', () => {
    const a = concreteAccess({ ...base, hooks: hook, hookRevert: '0xdf17e316' });
    expect(a.state).toBe('whitelist');
    expect(a.hookRevert).toBe('NotWhitelisted(address)');
    expect(concreteAccess({ ...base, hooks: hook, hookRevert: '0x5cdd750a' }).state).toBe(
      'whitelist',
    );
  });
  test('a role revert is a role gate', () => {
    expect(concreteAccess({ ...base, hooks: hook, hookRevert: '0xe2517d3f' }).state).toBe('role');
  });
  test('an unknown revert or an unrun hook is not established', () => {
    expect(concreteAccess({ ...base, hooks: hook, hookRevert: '0x12345678' }).state).toBe(
      'unknown',
    );
    expect(concreteAccess({ ...base, hooks: hook, hookRevert: undefined }).state).toBe('unknown');
  });
  test('the limit reached is full', () => {
    expect(
      concreteAccess({
        ...base,
        hooks: { target: '0x0000000000000000000000000000000000000000', flags: 0n },
        depositLimits: { max: 1_000_000n, min: 1n },
      }).state,
    ).toBe('full');
  });
  test('no hook getter and no proof of the deposit reaching the token is not open', () => {
    expect(concreteAccess({ ...base, depositLimits: { max: 5_000_000n, min: 1n } }).state).toBe(
      'unknown',
    );
  });
  test('no hook getter, a deposit that reaches the token transfer is open', () => {
    expect(
      concreteAccess({
        ...base,
        depositLimits: { max: 5_000_000n, min: 1n },
        depositRevert: '0xfb8f41b2',
      }).state,
    ).toBe('open');
  });
});

describe('change log', () => {
  const T0 = new Date('2026-12-16T10:00:00Z');
  const T1 = new Date('2026-12-16T11:00:00Z');
  type Json = Record<string, any>; // oxlint-disable-line typescript/no-explicit-any
  const run = (mutate: (v: Json) => void) => {
    const before = structuredClone(fixture) as Json;
    const after = structuredClone(fixture) as Json;
    mutate(after.vaults[1]);
    const out = diffSnapshots(
      CONCRETE_VAULTS_SOURCE,
      { payload: before, at: T0, id: 1 },
      { payload: after, at: T1, id: 2 },
    );
    if (!out) throw new Error('fixture did not parse');
    return out;
  };
  test('identical snapshots give no events', () => expect(run(() => {})).toEqual([]));
  test('an unparseable payload gives null', () => {
    const good = { payload: fixture, at: T1, id: 2 };
    expect(diffSnapshots(CONCRETE_VAULTS_SOURCE, { payload: {}, at: T0, id: 1 }, good)).toBeNull();
  });
  test('a performance fee change', () => {
    const [e, ...rest] = run((v) => (v.performanceFee = 0.25));
    expect(rest).toEqual([]);
    expect(e!.title).toContain('fee');
  });
  test('a pause', () => {
    const [e] = run((v) => (v.paused = true));
    expect(e!.kind).toBe('state-change');
  });
  test('a change of who can deposit', () => {
    const [e] = run((v) => (v.access.state = 'open'));
    expect(e!.kind).toBe('setting-change');
  });
  test('a deposit limit set where there was none', () => {
    const out = run((v) => {
      v.limits.depositUnlimited = false;
      v.limits.depositMax = 1_000_000;
    });
    expect(out.map((e) => e.kind)).toContain('limit-change');
  });
  test('an unread paused flag on either side gives nothing', () => {
    expect(run((v) => (v.paused = null))).toEqual([]);
  });
});
