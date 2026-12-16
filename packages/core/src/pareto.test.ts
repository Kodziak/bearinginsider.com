import { describe, expect, test } from 'bun:test';
import { diffSnapshots } from './snapshot-diff';
import { deriveTerms, type TermsInput } from './vault-terms';
import fixture from './pareto.fixture.json';
import {
  PARETO_NOT_READ,
  PARETO_VAULTS,
  paretoAprRatio,
  paretoConfig,
  paretoEpochState,
  paretoPriceMoved,
  paretoSnapshotSchema,
  paretoVaultSchema,
  toParetoVault,
  type ParetoReads,
} from './pareto';

/** Contract reads of four vaults at Ethereum block 26,643,129 (2026-12-16), as the pipeline made them. */
const reads = (key: string) => fixture.reads[key as keyof typeof fixture.reads] as ParetoReads;
const at = { block: fixture.block, blockAt: fixture.blockAt };
const usdc = { price: 0.9998, source: 'Chainlink USDC / USD on Ethereum', at: fixture.blockAt };
const make = (key: string, price = usdc) =>
  toParetoVault(paretoConfig(key)!, reads(key), at, price, {
    history: [],
    tvlHistory: [],
    gaps: [],
  });

describe('toParetoVault on real reads', () => {
  test('FalconX: TVL, price, stated rate and fees', () => {
    const v = make('falconx');
    expect(paretoVaultSchema.safeParse(v).success).toBe(true);
    expect(v.tvlAsset).toBeCloseTo(141_572_374.410166, 5);
    expect(v.tvlUsd).toBeCloseTo(141_572_374.410166 * 0.9998, 3);
    expect(v.sharePrice).toBeCloseTo(1.129592, 9);
    // getApr(AA) 8.070175438596491228 percent, as a ratio of a year.
    expect(v.statedApr).toBeCloseTo(0.08070175438596491, 12);
    expect(v.unscaledApr).toBeCloseTo(0.08, 12);
    // fee() is 0 and managementFee() is 200 of 100000: 0.2% a year.
    expect(v.performanceFee).toBe(0);
    expect(v.managementFee).toBeCloseTo(0.002, 12);
    expect(v.paused).toBe(true);
    expect(v.defaulted).toBe(false);
    expect(v.epoch.running).toBe(true);
    expect(v.epoch.endsAt).toBe('2026-12-30T10:20:11.000Z');
    expect(v.limit).toBeNull();
    expect(v.requestsOpen).toBe(false);
    expect(v.earlyExit).toEqual({ enabled: true, aprDropPp: 1 });
    expect(v.wallet.keyring).toBe('0x6a6a91c7c7c05f9f6b8bc9f6e5ea231e460450e3');
    // No junior capital: AA times its price is the vault value (the unit check).
    expect(v.juniorSupply).toBe(0);
    // The price is read at the deposit asset's 6 decimals, so the product is close, not equal.
    expect(Math.abs((v.totalSupply! * v.sharePrice!) / v.tvlAsset! - 1)).toBeLessThan(1e-5);
  });

  test('Fasanara: a stated rate of zero is read as zero, with the epoch before it', () => {
    const v = make('fasanara');
    expect(v.statedApr).toBe(0);
    expect(v.unscaledApr).toBe(0);
    expect(v.lastEpochApr).toBe(0);
    expect(v.lastEpochInterest).toBeCloseTo(4031.2, 6);
    expect(v.expectedEpochInterest).toBe(0);
    expect(v.performanceFee).toBeCloseTo(0.2, 12);
    expect(v.earlyExit?.enabled).toBe(false);
    expect(v.midEpochDeposits).toBe(false);
  });

  test('Bastion runs an older contract: no management fee and no junior flag are read, nothing else is lost', () => {
    const v = make('bastion');
    expect(v.managementFee).toBeNull();
    expect(v.juniorDepositsOpen).toBeNull();
    expect(v.missing).toEqual(['bbDepositEnabled', 'managementFee']);
    expect(v.performanceFee).toBeCloseTo(0.1, 12);
    expect(v.limit).toBe(16_000_000);
    expect(v.statedApr).toBeCloseTo(0.11091666666666666, 12);
  });

  test('Axiom: a WBTC vault is sized in WBTC and in USD at the price given', () => {
    const btc = { price: 40_000, source: 'Chainlink BTC / USD on Ethereum', at: fixture.blockAt };
    const v = make('axiom-wbtc', btc);
    expect(v.asset).toEqual({
      symbol: 'WBTC',
      address: '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599',
      decimals: 8,
    });
    expect(v.tvlAsset).toBeCloseTo(150.57485157, 8);
    expect(v.tvlUsd).toBeCloseTo(150.57485157 * 40_000, 3);
    expect(v.managementFee).toBeCloseTo(0.0025, 12);
  });

  test('a missing price leaves USD empty, not zero', () => {
    const v = make('falconx', null as never);
    expect(v.tvlUsd).toBeNull();
    expect(v.tvlAsset).not.toBeNull();
  });

  test('a failed read is null in the vault and named in missing', () => {
    const broken = { ...reads('falconx'), contractValue: null, apr: null } as ParetoReads;
    const v = toParetoVault(paretoConfig('falconx')!, broken, at, usdc, {
      history: [],
      tvlHistory: [],
      gaps: [],
    });
    expect(v.tvlAsset).toBeNull();
    expect(v.statedApr).toBeNull();
    expect(v.missing).toEqual(['contractValue', 'apr']);
  });

  test('a zero keyring means no wallet check', () => {
    const none = { ...reads('falconx'), keyring: '0x0000000000000000000000000000000000000000' };
    const v = toParetoVault(paretoConfig('falconx')!, none, at, usdc, {
      history: [],
      tvlHistory: [],
      gaps: [],
    });
    expect(v.wallet.keyring).toBeNull();
  });
});

describe('helpers', () => {
  test('rates are percent x 1e18', () => {
    expect(paretoAprRatio('10000000000000000000')).toBeCloseTo(0.1, 12);
    expect(paretoAprRatio(null)).toBeNull();
  });

  test('the config is unique and every key forms a slug', () => {
    expect(new Set(PARETO_VAULTS.map((v) => v.key)).size).toBe(PARETO_VAULTS.length);
    expect(new Set(PARETO_VAULTS.map((v) => v.vault.toLowerCase())).size).toBe(
      PARETO_VAULTS.length,
    );
    expect(PARETO_NOT_READ.vaults.length).toBe(4);
  });

  test('a window in which the price did not step has no figure', () => {
    const day = 86_400_000;
    const stepped: [number, number][] = [
      [0, 1.0],
      [10 * day, 1.0],
      [20 * day, 1.01],
      [30 * day, 1.01],
    ];
    expect(paretoPriceMoved(stepped, 15)).toBe(true);
    expect(paretoPriceMoved(stepped, 7)).toBe(false);
    expect(
      paretoPriceMoved(
        [
          [0, 1.0],
          [30 * day, 1.0],
        ],
        30,
      ),
    ).toBe(false);
  });

  test('fee drift between steps is not a step', () => {
    const day = 86_400_000;
    const drift: [number, number][] = [
      [0, 1.0],
      [10 * day, 1.006],
      [20 * day, 1.00599],
      [30 * day, 1.005985],
    ];
    expect(paretoPriceMoved(drift, 30)).toBe(true);
    expect(paretoPriceMoved(drift, 15)).toBe(false);
    expect(paretoPriceMoved(drift, 7)).toBe(false);
  });

  test('epoch state: defaulted wins, an epoch past its end is overdue, none running is between', () => {
    const base = {
      epoch: { running: true, endsAt: '2026-12-30T00:00:00.000Z', durationSec: 1, bufferSec: 0 },
      defaulted: false,
    };
    const t = Date.parse('2026-12-16T00:00:00Z');
    expect(paretoEpochState(base, t)).toBe('running');
    expect(paretoEpochState(base, Date.parse('2027-01-02T00:00:00Z'))).toBe('overdue');
    expect(paretoEpochState({ ...base, defaulted: true }, t)).toBe('defaulted');
    expect(paretoEpochState({ ...base, epoch: { ...base.epoch, running: false } }, t)).toBe(
      'between',
    );
    expect(paretoEpochState({ ...base, epoch: { ...base.epoch, running: null } }, t)).toBe(
      'unknown',
    );
  });

  test('a snapshot parses', () => {
    const snap = {
      fetchedAt: fixture.blockAt,
      listed: 7,
      floorUsd: 100_000,
      vaults: [make('falconx')],
      belowFloor: { vaults: 0, tvlUsd: 0 },
      errors: [],
    };
    expect(paretoSnapshotSchema.safeParse(snap).success).toBe(true);
  });
});

describe('change log', () => {
  const T0 = new Date('2026-12-16T10:00:00Z');
  const T1 = new Date('2026-12-16T11:00:00Z');
  const snap = (f: (v: ReturnType<typeof make>) => void) => {
    const v = structuredClone(make('falconx'));
    f(v);
    return {
      fetchedAt: fixture.blockAt,
      listed: 7,
      floorUsd: 100_000,
      vaults: [v],
      belowFloor: { vaults: 0, tvlUsd: 0 },
      errors: [],
    };
  };
  const diff = (f: (v: ReturnType<typeof make>) => void) =>
    diffSnapshots(
      'pareto:vaults',
      { payload: snap(() => {}), at: T0, id: 1 },
      { payload: snap(f), at: T1, id: 2 },
    )!;

  test('no change, no event; paused alone is not an event', () => {
    expect(diff(() => {})).toEqual([]);
    expect(diff((v) => (v.paused = false))).toEqual([]);
    expect(diff((v) => (v.epoch.running = false))).toEqual([]);
  });
  test('the default flag turning true is a change, not an incident', () => {
    const [e, ...rest] = diff((v) => (v.defaulted = true));
    expect(rest).toEqual([]);
    expect(e!.kind).toBe('state-change');
    expect(e!.category).toBe('change');
    expect(e!.title).toBe('Vault state changed from not defaulted to defaulted');
  });
  test('fee changes', () => {
    const [e] = diff((v) => (v.performanceFee = 0.1));
    expect(e!.title).toBe('Performance fee changed from 0% to 10%');
    expect(diff((v) => (v.managementFee = 0.005))[0]!.title).toBe(
      'Management fee changed from 0.2% to 0.5%',
    );
  });
  test('a fall in the share price of more than 0.25% is detected', () => {
    const base = snap(
      (v) =>
        (v.history = [
          [Date.parse('2026-12-15T23:59:00Z'), 1.1],
          [Date.parse('2026-12-16T09:59:00Z'), 1.0],
        ]),
    );
    const out = diffSnapshots(
      'pareto:vaults',
      { payload: snap(() => {}), at: T0, id: 1 },
      { payload: base, at: T1, id: 2 },
    )!;
    expect(out.map((e) => e.kind)).toEqual(['share-price-drop']);
  });
});

describe('terms', () => {
  const input = (key: string): TermsInput => {
    const v = make(key);
    return {
      provider: 'pareto',
      capacityUsed: v.limit && v.tvlAsset ? v.tvlAsset / v.limit : null,
      pareto: {
        defaulted: v.defaulted,
        epoch: v.epoch,
        midEpochDeposits: v.midEpochDeposits,
        wallet: v.wallet,
        earlyExit: v.earlyExit,
      },
    };
  };
  const ctx = { now: Date.parse('2026-12-16T12:00:00Z') };
  test('KYC through the wallet checker; no checker is not called KYC', () => {
    expect(deriveTerms(input('falconx'), ctx).access).toBe('kyc');
    const none = input('falconx');
    none.pareto!.wallet = { keyring: null };
    expect(deriveTerms(none, ctx).access).toBe('unknown');
  });
  test('an epoch that runs without mid-epoch deposits closes deposits until it ends', () => {
    const t = deriveTerms(input('fasanara'), ctx);
    expect(t.status).toBe('closed');
    expect(t.statusBasis).toContain('2026-12-21');
    expect(deriveTerms(input('falconx'), ctx).status).toBe('open');
  });
  test('a default closes the vault; epoch length buckets the exit', () => {
    const d = input('falconx');
    d.pareto!.defaulted = true;
    expect(deriveTerms(d, ctx).status).toBe('closed');
    expect(deriveTerms(input('fasanara'), ctx).exit).toBe('weekly');
    expect(deriveTerms(input('falconx'), ctx).exit).toBe('monthly');
  });
});
