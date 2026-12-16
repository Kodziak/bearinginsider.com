import { describe, expect, test } from 'bun:test';
import { cooldownTerm, deriveTerms, type TermsInput } from './vault-terms';
import { navApy, rankByMagnitude, seriesMove } from './vault-changes';

const NOW = Date.parse('2026-12-05T12:00:00Z');
const DAY = 86_400_000;
const acc = (over: Partial<NonNullable<TermsInput['accountable']>> = {}): TermsInput => ({
  provider: 'accountable',
  capacityUsed: 0.2,
  accountable: {
    implementation: 'OPEN_TERM',
    maturesAt: null,
    permissionLevel: 0,
    canDeposit: true,
    isPaused: false,
    depositClosesAt: null,
    ...over,
  },
});

describe('exit', () => {
  test('Accountable decides by loan type, not by matures_at alone', () => {
    expect(deriveTerms(acc(), { now: NOW }).exit).toBe('open-ended');
    expect(deriveTerms(acc({ implementation: 'COLLATERAL_FIXED_TERM' }), { now: NOW }).exit).toBe(
      'fixed-term',
    );
    expect(deriveTerms(acc({ maturesAt: '2027-01-01T00:00:00Z' }), { now: NOW }).exit).toBe(
      'fixed-term',
    );
  });
  test('loan types without a stated exit stay unknown', () => {
    for (const implementation of ['EARLY_EXIT', 'LOOPING', 'YIELD_STRATEGY_V1_1'])
      expect(deriveTerms(acc({ implementation }), { now: NOW }).exit).toBe('unknown');
  });
  test('Midas is instant only with a recorded instant fee', () => {
    const v: TermsInput = { provider: 'midas', capacityUsed: null };
    expect(deriveTerms(v, { now: NOW }).exit).toBe('unknown');
    expect(deriveTerms(v, { now: NOW, midasInstantRedemption: true }).exit).toBe('instant');
  });
  test('Avant buckets the cooldown', () => {
    const earn = (cooldownSeconds: number | null): TermsInput => ({
      provider: 'avant',
      capacityUsed: null,
      earn: { cooldownSeconds },
    });
    expect(deriveTerms(earn(0), { now: NOW }).exit).toBe('instant');
    expect(deriveTerms(earn(604_800), { now: NOW }).exit).toBe('weekly');
    expect(deriveTerms(earn(null), { now: NOW }).exit).toBe('unknown');
    expect(cooldownTerm(86_400)).toBe('daily');
    expect(cooldownTerm(30 * 86_400)).toBe('monthly');
    expect(cooldownTerm(90 * 86_400)).toBe('unknown');
  });
  test('Morpho needs liquidity that can be withdrawn now', () => {
    const m = (w: number | null): TermsInput => ({
      provider: 'morpho',
      capacityUsed: null,
      morpho: { withdrawableAssets: w },
    });
    expect(deriveTerms(m(10), { now: NOW }).exit).toBe('instant');
    expect(deriveTerms(m(0), { now: NOW }).exit).toBe('unknown');
    expect(deriveTerms(m(null), { now: NOW }).exit).toBe('unknown');
  });
});

describe('access', () => {
  test('Accountable level maps as the Accountable app labels it', () => {
    expect(deriveTerms(acc({ permissionLevel: 0 }), { now: NOW }).access).toBe('permissionless');
    expect(deriveTerms(acc({ permissionLevel: 1 }), { now: NOW }).access).toBe('kyc');
    expect(deriveTerms(acc({ permissionLevel: 2 }), { now: NOW }).access).toBe('gated');
    expect(deriveTerms(acc({ permissionLevel: 7 }), { now: NOW }).access).toBe('level-7');
    expect(deriveTerms(acc({ permissionLevel: null }), { now: NOW }).access).toBe('unknown');
  });
  test('Midas is KYC, Morpho and Avant unknown', () => {
    expect(deriveTerms({ provider: 'midas', capacityUsed: null }, { now: NOW }).access).toBe('kyc');
    expect(deriveTerms({ provider: 'morpho', capacityUsed: null }, { now: NOW }).access).toBe(
      'unknown',
    );
  });
});

describe('status', () => {
  test('paused beats closed beats capped', () => {
    expect(deriveTerms(acc({ isPaused: true, canDeposit: false }), { now: NOW }).status).toBe(
      'paused',
    );
    expect(deriveTerms(acc({ canDeposit: false }), { now: NOW }).status).toBe('closed');
    expect(
      deriveTerms(acc({ depositClosesAt: new Date(NOW - DAY).toISOString() }), { now: NOW }).status,
    ).toBe('closed');
    expect(deriveTerms({ ...acc(), capacityUsed: 0.99 }, { now: NOW }).status).toBe('capped');
    expect(deriveTerms({ ...acc(), capacityUsed: 0.98 }, { now: NOW }).status).toBe('open');
  });
  test('open window with a future deadline is open', () => {
    const t = deriveTerms(acc({ depositClosesAt: new Date(NOW + DAY).toISOString() }), {
      now: NOW,
    });
    expect(t.status).toBe('open');
  });
  test('Accountable without can_deposit is unknown', () => {
    expect(deriveTerms(acc({ canDeposit: null }), { now: NOW }).status).toBe('unknown');
  });
  test('other providers are open unless capped', () => {
    expect(deriveTerms({ provider: 'midas', capacityUsed: null }, { now: NOW }).status).toBe(
      'open',
    );
    expect(deriveTerms({ provider: 'morpho', capacityUsed: 1 }, { now: NOW }).status).toBe(
      'capped',
    );
  });
});

describe('changes', () => {
  const series = [0, 10, 20, 30].map((d, i) => ({ t: NOW - (30 - d) * DAY, v: 100 + i * 10 }));
  test('seriesMove takes both ends from the series and never invents a base', () => {
    expect(seriesMove(series, 10)).toMatchObject({ from: 120, to: 130, abs: 10 });
    expect(seriesMove(series, 30)).toMatchObject({ from: 100, to: 130 });
    expect(seriesMove(series, 40)).toBeNull();
    expect(seriesMove([], 7)).toBeNull();
  });
  test('rel is null on a zero base', () => {
    expect(
      seriesMove(
        [
          { t: 0, v: 0 },
          { t: 8 * DAY, v: 5 },
        ],
        7,
      )?.rel,
    ).toBeNull();
  });
  test('navApy annualises over the actual span', () => {
    const nav = [
      { t: NOW - 30 * DAY, v: 1 },
      { t: NOW, v: 1.0041 },
    ];
    expect(navApy(nav, 30)).toBeCloseTo(1.0041 ** (365 / 30) - 1, 6);
    expect(navApy(nav, 90)).toBeNull();
  });
  test('rankByMagnitude sorts by size and drops empties', () => {
    expect(rankByMagnitude([-5, 3, null, 9], (x) => x, 2)).toEqual([9, -5]);
  });
});

describe('Atoma and Lagoon terms', () => {
  const atoma = (over: Partial<NonNullable<TermsInput['atoma']>> = {}): TermsInput => ({
    provider: 'atoma',
    capacityUsed: 0.3,
    atoma: { epochDurationSec: 3 * 86_400, paused: false, ...over },
  });
  const lagoon = (over: Partial<NonNullable<TermsInput['lagoon']>> = {}): TermsInput => ({
    provider: 'lagoon',
    capacityUsed: null,
    lagoon: { paused: false, whitelist: false, state: 'Open', ...over },
  });

  test('Atoma exit comes from the epoch length, in the closest bucket', () => {
    expect(deriveTerms(atoma(), { now: NOW }).exit).toBe('weekly');
    expect(deriveTerms(atoma({ epochDurationSec: 86_400 }), { now: NOW }).exit).toBe('daily');
    expect(deriveTerms(atoma({ epochDurationSec: null }), { now: NOW }).exit).toBe('unknown');
  });

  test('Atoma status follows the pause flag and the cap', () => {
    expect(deriveTerms(atoma(), { now: NOW }).status).toBe('open');
    expect(deriveTerms(atoma({ paused: true }), { now: NOW }).status).toBe('paused');
    expect(deriveTerms({ ...atoma(), capacityUsed: 1 }, { now: NOW }).status).toBe('capped');
  });

  test('Lagoon exit stays unknown: an observed average is not a stated period', () => {
    expect(deriveTerms(lagoon(), { now: NOW }).exit).toBe('unknown');
  });

  test('Lagoon access and status come from the API flags', () => {
    expect(deriveTerms(lagoon(), { now: NOW }).access).toBe('permissionless');
    expect(deriveTerms(lagoon({ whitelist: true }), { now: NOW }).access).toBe('gated');
    expect(deriveTerms(lagoon({ whitelist: null }), { now: NOW }).access).toBe('unknown');
    expect(deriveTerms(lagoon({ paused: true }), { now: NOW }).status).toBe('paused');
    expect(deriveTerms(lagoon({ state: 'Closed' }), { now: NOW }).status).toBe('closed');
  });
});

const NOW_E = Date.parse('2026-12-05T00:00:00Z');
const euler = (
  over: Partial<NonNullable<TermsInput['euler']>> = {},
  capacityUsed: number | null = 0.4,
): TermsInput => ({
  provider: 'euler',
  capacityUsed,
  euler: { hooks: { target: null, operations: [] }, cash: 1000, supplyCap: 5000, ...over },
});

describe('Euler terms', () => {
  test('instant exit up to cash, unknown when withdrawals are hooked or cash is zero', () => {
    expect(deriveTerms(euler(), { now: NOW_E }).exit).toBe('instant');
    expect(
      deriveTerms(euler({ hooks: { target: '0xh00k', operations: ['withdraw'] } }), { now: NOW_E })
        .exit,
    ).toBe('unknown');
    expect(deriveTerms(euler({ cash: 0 }), { now: NOW_E }).exit).toBe('unknown');
  });
  test('access from deposit hooks', () => {
    expect(deriveTerms(euler(), { now: NOW_E }).access).toBe('permissionless');
    expect(
      deriveTerms(euler({ hooks: { target: '0xh00k', operations: ['deposit', 'mint'] } }), {
        now: NOW_E,
      }).access,
    ).toBe('unknown');
  });
  test('a hooked operation with no hook target is disabled', () => {
    const off = euler({ hooks: { target: null, operations: ['deposit', 'withdraw'] } });
    expect(deriveTerms(off, { now: NOW_E }).exit).toBe('unknown');
    expect(deriveTerms(off, { now: NOW_E }).status).toBe('closed');
  });
  test('status from the supply cap', () => {
    expect(deriveTerms(euler(), { now: NOW_E }).status).toBe('open');
    expect(deriveTerms(euler({ supplyCap: 0 }, null), { now: NOW_E }).status).toBe('closed');
    expect(deriveTerms(euler({}, 0.995), { now: NOW_E }).status).toBe('capped');
  });

  describe('upshift', () => {
    const upshift = (requiresKyc: boolean | null): TermsInput => ({
      provider: 'upshift',
      capacityUsed: null,
      upshift: { requiresKyc },
    });
    test('KYC flag, never a claimed exit', () => {
      const yes = deriveTerms(upshift(true), { now: NOW });
      expect(yes.access).toBe('kyc');
      expect(yes.exit).toBe('unknown');
      expect(yes.status).toBe('open');
      expect(deriveTerms(upshift(false), { now: NOW }).access).toBe('unknown');
      expect(deriveTerms(upshift(null), { now: NOW }).access).toBe('unknown');
    });
  });
});

describe('exit from reviewed facts and provider rules', () => {
  const NOW2 = Date.parse('2026-12-15T12:00:00Z');
  test('Upshift: Stellar vaults take the longer of two stated terms, an EVM vault needs its reviewed lag', () => {
    const u = (over: NonNullable<TermsInput['upshift']>): TermsInput => ({
      provider: 'upshift',
      capacityUsed: null,
      upshift: over,
    });
    const stellar = deriveTerms(u({ requiresKyc: false, kind: 'stellar' }), { now: NOW2 });
    expect(stellar.exit).toBe('daily');
    expect(stellar.exitBasis).toContain('docs say');
    const evm = deriveTerms(
      u({ requiresKyc: false, kind: 'evm', address: '0x74AD2F789ED583DBD141BBDAFC673FE1F033718B' }),
      { now: NOW2 },
    );
    expect(evm.exit).toBe('weekly');
    expect(evm.exitBasis).toContain('lagDuration');
    expect(
      deriveTerms(u({ requiresKyc: false, kind: 'evm', address: '0x1' }), { now: NOW2 }).exit,
    ).toBe('unknown');
  });
  test('Nest: the stated settlement time, with the schedule against TVL', () => {
    const t = deriveTerms(
      {
        provider: 'nest',
        capacityUsed: null,
        nest: {
          slug: 'nest-opal-vault',
          tvlUsd: 100,
          liquiditySchedule: [
            { date: '2026-12-16', businessDays: 1, usd: 20 },
            { date: '2027-03-17', businessDays: 60, usd: 100 },
          ],
        },
      },
      { now: NOW2 },
    );
    expect(t.exit).toBe('weekly');
    expect(t.exitBasis).toContain('20% of TVL by 1 business day, all by 60 business days');
    expect(
      deriveTerms(
        {
          provider: 'nest',
          capacityUsed: null,
          nest: { slug: 'nest-acrdx-vault', tvlUsd: 1, liquiditySchedule: [] },
        },
        { now: NOW2 },
      ).exit,
    ).toBe('unknown');
    expect(
      deriveTerms(
        {
          provider: 'nest',
          capacityUsed: null,
          nest: { slug: 'nest-onre-vault', tvlUsd: 1, liquiditySchedule: [] },
        },
        { now: NOW2 },
      ).exit,
    ).toBe('monthly');
  });
  test('Ember: the stated period, the instant exit, and tags that close the door', () => {
    const e = (over: object = {}): TermsInput => ({
      provider: 'ember',
      capacityUsed: 0.5,
      ember: {
        withdrawalDays: null,
        withdrawalText: 'Up to 7 days',
        withdrawalsDisabled: false,
        withdrawalAllowlist: false,
        deprecated: false,
        kycRequired: false,
        isPrivate: false,
        instant: null,
        chains: [{ status: 'active' }, { status: 'paused' }],
        ...over,
      } as NonNullable<TermsInput['ember']>,
    });
    const at = (over?: object) => deriveTerms(e(over), { now: NOW2 });
    expect(at()).toMatchObject({ exit: 'weekly', status: 'open', access: 'unknown' });
    expect(at({ instant: { fee: 0.001, holdback: 0.1 } }).exitBasis).toContain(
      'pays 90% now for a 0.1% fee',
    );
    expect(at({ withdrawalText: 'Quarterly' })).toMatchObject({
      exit: 'unknown',
      exitBasis: 'Ember API: withdrawal period “Quarterly”',
    });
    expect(at({ withdrawalsDisabled: true, deprecated: true })).toMatchObject({
      exit: 'unknown',
      status: 'closed',
    });
    expect(at({ chains: [{ status: 'paused' }] }).status).toBe('paused');
    expect(at({ kycRequired: true }).access).toBe('kyc');
    expect(at({ isPrivate: true }).access).toBe('gated');
  });
  test('Wildcat: the withdrawal cycle, a fixed term, access and closed or delinquent state', () => {
    const w = (over: object = {}): TermsInput => ({
      provider: 'wildcat',
      capacityUsed: 0.5,
      wildcat: {
        isClosed: false,
        isDelinquent: false,
        withdrawalCycleSeconds: 86_400,
        access: { fixedTermEnd: null, mode: 'open' },
        ...over,
      },
    });
    const at = (over?: object) => deriveTerms(w(over), { now: NOW2 });
    expect(at()).toMatchObject({ exit: 'daily', access: 'permissionless', status: 'open' });
    expect(at({ withdrawalCycleSeconds: 7 * 86_400 }).exit).toBe('weekly');
    expect(at({ withdrawalCycleSeconds: null }).exit).toBe('unknown');
    expect(
      at({ access: { fixedTermEnd: new Date(NOW2 + 86_400_000).toISOString(), mode: 'open' } })
        .exit,
    ).toBe('fixed-term');
    expect(
      at({ access: { fixedTermEnd: new Date(NOW2 - 86_400_000).toISOString(), mode: 'open' } })
        .exit,
    ).toBe('daily');
    expect(at({ access: { fixedTermEnd: null, mode: 'credential' } }).access).toBe('gated');
    expect(at({ access: { fixedTermEnd: null, mode: null } }).access).toBe('unknown');
    expect(at({ isClosed: true }).status).toBe('closed');
    expect(at({ isDelinquent: true }).status).toBe('unknown');
  });
  test('Kamino: instant while the vault or a reserve has free liquidity', () => {
    const k = (availableUsd: number | null, utilization: number | null): TermsInput => ({
      provider: 'kamino',
      capacityUsed: null,
      kamino: { availableUsd, allocations: [{ ratio: 1, utilization }] },
    });
    expect(deriveTerms(k(0, 0.88), { now: NOW2 }).exit).toBe('instant');
    expect(deriveTerms(k(5, 1), { now: NOW2 }).exit).toBe('instant');
    expect(deriveTerms(k(0, 1), { now: NOW2 }).exit).toBe('unknown');
    expect(deriveTerms(k(null, null), { now: NOW2 }).exit).toBe('unknown');
  });
});

describe('on-chain savings tokens', () => {
  const now = Date.parse('2026-12-15T00:00:00Z');
  const v = (provider: string, key: string, liquidityAssets: number | null = null) => ({
    provider,
    capacityUsed: null,
    onchain: { key, liquidityAssets, cooldownSeconds: null },
  });

  test('sUSDS is instant and permissionless from its contract', () => {
    const t = deriveTerms(v('sky', 'sky-susds'), { now });
    expect(t.exit).toBe('instant');
    expect(t.access).toBe('permissionless');
  });

  test('sUSDe takes the longer of docs (up to 7 days) and contract (0)', () => {
    const t = deriveTerms(v('ethena', 'ethena-susde'), { now });
    expect(t.exit).toBe('weekly');
    expect(t.exitBasis).toMatch(/cooldownDuration\(\) read 0/);
  });

  test('Spark V2 is instant only while the vault holds idle liquidity; sUSDC is not reviewed', () => {
    expect(deriveTerms(v('spark', 'spark-spusdc', 10), { now }).exit).toBe('instant');
    expect(deriveTerms(v('spark', 'spark-spusdc', 0), { now }).exit).toBe('unknown');
    const s = deriveTerms(v('spark', 'spark-susdc', 10), { now });
    expect(s.exit).toBe('unknown');
    expect(s.access).toBe('unknown');
  });

  test('Maple: up to 30 days is monthly, deposits gated', () => {
    const t = deriveTerms(v('maple', 'maple-syrupusdc', 1), { now });
    expect(t.exit).toBe('monthly');
    expect(t.access).toBe('gated');
  });

  test('Centrifuge has no reviewed exit', () => {
    expect(deriveTerms(v('centrifuge', 'centrifuge-jtrsy'), { now }).exit).toBe('unknown');
  });
});

describe('Concrete', () => {
  const concrete = (state: 'open' | 'whitelist' | 'closed' | 'paused' | 'full' | 'unknown') =>
    ({
      slug: 'concrete-x',
      provider: 'concrete',
      concrete: {
        access: { state, basis: 'read' },
        exit: { queueActive: true, exitHook: false },
      },
    }) as unknown as TermsInput;
  test('exit is never stated: it is by epoch', () => {
    expect(deriveTerms(concrete('open'), { now: NOW }).exit).toBe('unknown');
  });
  test('a whitelist is gated access', () => {
    expect(deriveTerms(concrete('whitelist'), { now: NOW }).access).toBe('gated');
  });
  test('open is not claimed as open access', () => {
    expect(deriveTerms(concrete('open'), { now: NOW }).access).toBe('unknown');
    expect(deriveTerms(concrete('unknown'), { now: NOW }).access).toBe('unknown');
  });
  test('status follows the contract', () => {
    expect(deriveTerms(concrete('paused'), { now: NOW }).status).toBe('paused');
    expect(deriveTerms(concrete('closed'), { now: NOW }).status).toBe('closed');
    expect(deriveTerms(concrete('full'), { now: NOW }).status).toBe('capped');
    expect(deriveTerms(concrete('unknown'), { now: NOW }).status).toBe('unknown');
  });
});
