import { describe, expect, test } from 'bun:test';
import fixture from './blockhouse.fixture.json';
import {
  BLOCKHOUSE_ADDRESSES,
  BLOCKHOUSE_BEDROCK,
  BLOCKHOUSE_ROYCO,
  BLOCKHOUSE_VAULTS_SOURCE,
  blockhousePriceMoved,
  blockhouseSnapshotSchema,
  blockhouseSlug,
  toRoycoMarket,
  toRoycoTranche,
  type RoycoMarketReads,
  type RoycoTrancheReads,
} from './blockhouse';
import { PARETO_VAULTS } from './pareto';
import { diffSnapshots } from './snapshot-diff';
import { deriveTerms, type TermsInput } from './vault-terms';

// The pipeline's dry run of 2026-12-18 (block 26,657,8xx), histories trimmed to 40 days.
const snap = blockhouseSnapshotSchema.parse(fixture);
const senior = snap.tranches.find((t) => t.kind === 'senior')!;
const junior = snap.tranches.find((t) => t.kind === 'junior')!;

describe('list', () => {
  test('addresses are lowercase hex and unique', () => {
    for (const a of BLOCKHOUSE_ADDRESSES) expect(a).toMatch(/^0x[0-9a-f]{40}$/);
    expect(new Set(BLOCKHOUSE_ADDRESSES).size).toBe(BLOCKHOUSE_ADDRESSES.length);
  });
  test('the Bedrock vault is not also a Pareto vault: no double count', () => {
    const pareto = new Set(
      PARETO_VAULTS.flatMap((v) => [v.vault, v.aa, v.bb, v.strategy].map((a) => a.toLowerCase())),
    );
    for (const a of BLOCKHOUSE_ADDRESSES) expect(pareto.has(a)).toBe(false);
    expect(PARETO_VAULTS.some((v) => v.key === BLOCKHOUSE_BEDROCK.key)).toBe(false);
  });
  test('slugs', () => {
    expect(snap.base!.slug).toBe(blockhouseSlug('bedrock'));
    expect(snap.tranches.map((t) => t.slug)).toEqual(
      BLOCKHOUSE_ROYCO.tranches.map((t) => blockhouseSlug(t.key)),
    );
  });
});

describe('snapshot', () => {
  test('parses, with the base vault, the market and both tranches', () => {
    expect(snap.base).not.toBeNull();
    expect(snap.market).not.toBeNull();
    expect(snap.tranches).toHaveLength(2);
    expect(snap.errors).toEqual([]);
  });
  test('the market holds nearly all Bedrock shares: the tranches wrap the vault', () => {
    const held = snap.market!.collateralHeld!;
    expect(held / snap.base!.totalSupply!).toBeGreaterThan(0.99);
  });
  test('tranche NAVs add up to the market’s NAV of its collateral', () => {
    const sum = senior.navUsdc! + junior.navUsdc!;
    expect(Math.abs(sum - snap.market!.collateralNav!) / sum).toBeLessThan(0.01);
  });
  test('coverage is junior over the collateral and above the minimum', () => {
    const m = snap.market!;
    expect(m.coverage).toBeCloseTo(m.juniorNav! / m.collateralNav!, 9);
    expect(m.coverage!).toBeGreaterThanOrEqual(m.minCoverage!);
  });
  test('the oracle price is the Bedrock share price', () => {
    expect(snap.market!.collateralPrice).toBeCloseTo(snap.base!.sharePrice!, 6);
    expect(snap.market!.priceStale).toBe(false);
    expect(snap.market!.priceMaxAgeSec).toBe(32 * 86_400);
  });
});

const claims = (nav: bigint, collateral: bigint) => ({
  collateralAssets: collateral.toString(),
  lptAssets: '0',
  stShares: '0',
  nav: nav.toString(),
});
const reads = (over: Partial<RoycoTrancheReads> = {}): RoycoTrancheReads => ({
  name: 'Senior',
  symbol: 'sr',
  totalSupply: (100n * 10n ** 18n).toString(),
  totalAssets: claims(101n * 10n ** 18n, 99n * 10n ** 18n),
  perShare: claims(101n * 10n ** 16n, 99n * 10n ** 16n),
  paused: false,
  maxDeposit: (5n * 10n ** 18n).toString(),
  config: {
    enabled: true,
    depositDelaySeconds: 300,
    depositExpirySeconds: 1,
    redemptionDelaySeconds: 86_400,
    redemptionExpirySeconds: 1,
    gateByOracleUpdate: false,
  },
  ...over,
});
const at = { block: 1, blockAt: '2026-12-18T00:00:00Z' };
const usd = { price: 0.9998, source: 'Chainlink USDC / USD on Ethereum', at: at.blockAt };
const none = { history: [], tvlHistory: [], gaps: [] };

describe('toRoycoTranche', () => {
  const cfg = BLOCKHOUSE_ROYCO.tranches[0];
  test('NAV in USDC, price per token, TVL at the USDC price', () => {
    const t = toRoycoTranche(cfg, reads(), at, usd, none);
    expect(t.navUsdc).toBe(101);
    expect(t.sharePrice).toBe(1.01);
    expect(t.collateralPerShare).toBe(0.99);
    expect(t.tvlUsd).toBeCloseTo(101 * 0.9998, 9);
    expect(t.maxDeposit).toBe(5);
    expect(t.missing).toEqual([]);
  });
  test('a near-maximum maxDeposit is no bound, not a number', () => {
    const t = toRoycoTranche(cfg, reads({ maxDeposit: (10n ** 59n).toString() }), at, usd, none);
    expect(t.maxDeposit).toBeNull();
    expect(t.missing).toEqual([]);
  });
  test('reverted NAV reads keep the tranche, with no NAV and no TVL', () => {
    const t = toRoycoTranche(cfg, reads({ totalAssets: null, perShare: null }), at, usd, none);
    expect(t.navUsdc).toBeNull();
    expect(t.tvlUsd).toBeNull();
    expect(t.missing).toEqual(['totalAssets', 'perShare']);
  });
  test('no USDC price, no TVL', () => {
    expect(toRoycoTranche(cfg, reads(), at, null, none).tvlUsd).toBeNull();
  });
});

describe('toRoycoMarket', () => {
  const r: RoycoMarketReads = {
    paused: false,
    entryPointPaused: false,
    preview: {
      marketState: 0,
      collateralNAV: (100n * 10n ** 18n).toString(),
      stEffectiveNAV: (80n * 10n ** 18n).toString(),
      jtEffectiveNAV: (20n * 10n ** 18n).toString(),
      jtImpermanentLoss: '0',
      coverageUtilizationWAD: (99n * 10n ** 16n).toString(),
      minCoverageWAD: (2n * 10n ** 17n).toString(),
      coverageLiquidationUtilizationWAD: (2n * 10n ** 18n).toString(),
    },
    oracle: (101n * 10n ** 16n).toString(),
    oracleStale: null,
    oracleMaxAge: '2764800',
    collateralHeld: (99n * 10n ** 18n).toString(),
  };
  test('coverage, minimum and utilization as ratios', () => {
    const m = toRoycoMarket(r);
    expect(m.coverage).toBe(0.2);
    expect(m.minCoverage).toBe(0.2);
    expect(m.coverageUtilization).toBe(0.99);
    expect(m.collateralPrice).toBe(1.01);
    expect(m.priceStale).toBe(false);
    expect(m.priceMaxAgeSec).toBe(2_764_800);
  });
  test('a stale-price revert says so; another failure is unknown', () => {
    const stale = toRoycoMarket({ ...r, oracle: null, preview: null, oracleStale: true });
    expect(stale.priceStale).toBe(true);
    expect(stale.collateralPrice).toBeNull();
    expect(stale.missing).toEqual(['preview', 'oracle']);
    expect(toRoycoMarket({ ...r, oracle: null }).priceStale).toBeNull();
  });
});

describe('price moved', () => {
  test('the tranche NAV steps when a Bedrock cycle settles', () => {
    expect(blockhousePriceMoved(senior.history, 30)).toBe(true);
  });
  test('a flat NAV has not moved', () => {
    const flat: [number, number][] = [
      [Date.parse('2026-11-01'), 1.0018],
      [Date.parse('2026-12-01'), 1.0018],
    ];
    expect(blockhousePriceMoved(flat, 30)).toBe(false);
  });
});

describe('change log', () => {
  const T0 = new Date('2026-12-18T15:00:00Z');
  const T1 = new Date('2026-12-18T15:15:00Z');
  // oxlint-disable-next-line typescript/no-explicit-any
  type Json = Record<string, any>;
  const run = (mutate: (p: Json) => void) => {
    const after = structuredClone(fixture) as Json;
    mutate(after);
    return diffSnapshots(
      BLOCKHOUSE_VAULTS_SOURCE,
      { payload: fixture, at: T0, id: 1 },
      { payload: after, at: T1, id: 2 },
    );
  };
  test('identical snapshots give no events', () => expect(run(() => {})).toEqual([]));
  test('an unparseable payload gives null', () => {
    const good = { payload: fixture, at: T1, id: 2 };
    expect(
      diffSnapshots(BLOCKHOUSE_VAULTS_SOURCE, { payload: {}, at: T0, id: 1 }, good),
    ).toBeNull();
  });
  test('a tranche pause', () => {
    const out = run((p) => (p.tranches[0].paused = true))!;
    expect(out).toHaveLength(1);
    expect(out[0]!.kind).toBe('state-change');
    expect(out[0]!.productSlug).toBe('blockhouse-senior');
  });
  test('a market pause reaches both tranches', () => {
    const out = run((p) => (p.market.paused = true))!;
    expect(out.map((e) => e.productSlug).toSorted()).toEqual([
      'blockhouse-junior',
      'blockhouse-senior',
    ]);
  });
  test('the oracle refusing a stale price, on both tranches', () => {
    const out = run((p) => (p.market.priceStale = true))!;
    expect(out).toHaveLength(2);
    expect(out[0]!.title).toContain('refused as stale');
  });
  test('a longer redemption delay', () => {
    const out = run((p) => (p.tranches[1].requests.redemptionDelaySec = 172_800))!;
    expect(out).toHaveLength(1);
    expect(out[0]!.kind).toBe('setting-change');
    expect(out[0]!.productSlug).toBe('blockhouse-junior');
  });
  test('a change on the Bedrock vault goes to its own page', () => {
    const out = run((p) => (p.base.performanceFee = 0.2))!;
    expect(out).toHaveLength(1);
    expect(out[0]!.productSlug).toBe('blockhouse-bedrock');
  });
});

describe('terms', () => {
  const ctx = { now: Date.parse('2026-12-18T15:00:00Z') };
  const input = (over: Partial<NonNullable<TermsInput['royco']>> = {}): TermsInput => ({
    provider: 'blockhouse',
    capacityUsed: null,
    royco: {
      paused: senior.paused,
      requests: senior.requests,
      market: snap.market,
      bedrockCycleSec: 1_846_800 + 3_600,
      ...over,
    },
  });
  test('KYC: entered with Bedrock shares, behind Keyring', () => {
    expect(deriveTerms(input(), ctx).access).toBe('kyc');
  });
  test('exit is the redemption delay plus a Bedrock cycle', () => {
    const t = deriveTerms(input(), ctx);
    expect(t.exit).toBe('monthly');
    expect(t.exitBasis).toContain('24 hours');
  });
  test('open, paused, closed by a stale oracle price', () => {
    expect(deriveTerms(input(), ctx).status).toBe('open');
    expect(deriveTerms(input({ paused: true }), ctx).status).toBe('paused');
    const stale = deriveTerms(input({ market: { ...snap.market!, priceStale: true } }), ctx);
    expect(stale.status).toBe('closed');
    expect(stale.statusBasis).toContain('older than its limit');
  });
  test('the Bedrock vault through Blockhouse is KYC and says no US persons', () => {
    const t = deriveTerms(
      {
        provider: 'blockhouse',
        capacityUsed: null,
        pareto: {
          defaulted: snap.base!.defaulted,
          epoch: snap.base!.epoch,
          midEpochDeposits: snap.base!.midEpochDeposits,
          wallet: snap.base!.wallet,
          earlyExit: snap.base!.earlyExit,
        },
      },
      ctx,
    );
    expect(t.access).toBe('kyc');
    expect(t.accessBasis).toContain('US persons');
  });
});
