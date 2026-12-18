import { describe, expect, test } from 'bun:test';
import type { AccountableLoan } from './accountable';
import {
  PAUSED_TOPIC0,
  UNPAUSED_TOPIC0,
  detectAccountableChanges,
  detectConfigChanges,
  detectMorphoChanges,
  detectNavDrops,
  detectPauseEvents,
  detectSharePriceDrops,
  eventDetailsSchemas,
  eventTitle,
  EVENT_COVERAGE,
  EVENT_KINDS,
  EVENT_SOURCES,
  PROVIDER_EVENT_COVERAGE,
  formatCompact,
  detectApyDrop,
  isHeldBack,
  readCategory,
  isUnreliableStored,
  collapseNavDrops,
  type ConfigUpdate,
  type NavUpdate,
} from './events';
import { EVENT_SOURCE_IDS } from './api/common';
import type { MorphoVault, MorphoVaultAllocation } from './morpho-vaults';

const T0 = new Date('2026-12-01T00:00:00Z');
const T1 = new Date('2026-12-01T01:00:00Z');

const nav = (answer: bigint, block: number, logIndex = 0): NavUpdate => ({
  chainId: 1,
  address: '0xFEED',
  blockNumber: block,
  logIndex,
  txHash: `0xtx${block}`,
  at: new Date(T0.getTime() + block * 1000),
  answer,
});

describe('nav-drop', () => {
  const ctx = { productSlug: 'midas-x', startBlock: 100 };

  test('detects only decreases, with values and percent', () => {
    const events = detectNavDrops(
      [nav(104_000_000n, 1), nav(103_566_400n, 2), nav(103_600_000n, 3), nav(103_600_000n, 4)],
      null,
      ctx,
    );
    expect(events).toHaveLength(1);
    const e = events[0]!;
    expect(e.kind).toBe('nav-drop');
    expect(e.category).toBe('detected');
    expect(e.details).toMatchObject({ from: 1.04, to: 1.035664, coverageFromBlock: 100 });
    expect((e.details as { changePct: number }).changePct).toBeCloseTo(-0.4169, 3);
    expect(e.title).toBe('NAV fell 0.42% in one update');
    expect(e.dedupeKey).toBe('nav-drop:1:0xtx2:0');
    expect(e.address).toBe('0xfeed');
  });

  test('uses the previous update for the first row of a batch', () => {
    const events = detectNavDrops([nav(99_000_000n, 5)], nav(100_000_000n, 4), ctx);
    expect(events).toHaveLength(1);
    expect((events[0]!.details as { changePct: number }).changePct).toBeCloseTo(-1, 6);
    expect(detectNavDrops([nav(99_000_000n, 5)], null, ctx)).toHaveLength(0);
  });

  test('orders by block then log index regardless of input order', () => {
    const events = detectNavDrops([nav(98n, 2, 1), nav(100n, 2, 0)], null, ctx);
    expect(events).toHaveLength(1);
    expect(events[0]!.dedupeKey).toBe('nav-drop:1:0xtx2:1');
  });

  test('ignores drops in the set-up rounds of a feed', () => {
    const setup = { ...nav(100_000_000n, 3), roundId: '3' };
    const later = { ...nav(99_000_000n, 7), roundId: '7' };
    expect(
      detectNavDrops([setup], { ...nav(10_000_000_000_000n, 2), roundId: '2' }, ctx),
    ).toHaveLength(0);
    expect(detectNavDrops([later], setup, ctx)).toHaveLength(1);
  });
});

describe('config-change', () => {
  const ctx = { productSlug: 'midas-x', startBlock: 100 };
  const cfg = (event: ConfigUpdate['event'], value: string, block: number): ConfigUpdate => ({
    chainId: 1,
    address: '0xVAULT',
    blockNumber: block,
    logIndex: 0,
    txHash: `0xc${block}`,
    at: T0,
    event,
    role: 'midas.redemption_vault',
    value,
  });

  test('tracks old to new per parameter and skips repeats', () => {
    const events = detectConfigChanges(
      [cfg('SetInstantFee', '50', 1), cfg('SetInstantFee', '50', 2), cfg('SetInstantFee', '10', 3)],
      new Map(),
      ctx,
    );
    expect(events.map((e) => e.title)).toEqual([
      'Redemption vault instant fee set to 0.5%',
      'Redemption vault instant fee changed from 0.5% to 0.1%',
    ]);
  });

  test('seeds from the previously stored value', () => {
    const events = detectConfigChanges(
      [cfg('SetInstantDailyLimit', '5000000000000000000000000', 9)],
      new Map([['0xvault:SetInstantDailyLimit', '1000000000000000000000000']]),
      ctx,
    );
    expect(events[0]!.title).toBe('Redemption vault instant daily limit changed from 1M to 5M');
    expect(events[0]!.details).toMatchObject({
      param: 'instant-daily-limit',
      from: '1000000000000000000000000',
    });
  });
});

describe('pause events', () => {
  test('decodes pause and unpause from topic0 and ignores other topics', () => {
    const log = (topic0: string, i: number) => ({
      chainId: 1,
      address: '0xVAULT',
      blockNumber: i,
      logIndex: i,
      txHash: `0xp${i}`,
      at: T0,
      topic0,
      role: 'midas.deposit_vault' as const,
      data: '0x0000000000000000000000002acb4bdcbef02f81bf713b696ac26390d7f79a12',
    });
    const events = detectPauseEvents(
      [log(PAUSED_TOPIC0, 1), log(UNPAUSED_TOPIC0, 2), log('0xdead', 3)],
      { productSlug: 'p', startBlock: 1 },
    );
    expect(events.map((e) => [e.kind, e.category, e.title])).toEqual([
      ['paused', 'change', 'Deposit vault paused'],
      ['unpaused', 'change', 'Deposit vault unpaused'],
    ]);
    expect(events[0]!.details).toMatchObject({
      account: '0x2acb4bdcbef02f81bf713b696ac26390d7f79a12',
    });
  });
});

const loan = (over: Record<string, unknown> = {}): AccountableLoan =>
  ({
    id: 7,
    loan_name: 'Loan',
    loan_implementation: 'OPEN_TERM',
    chain_id: 143,
    loan_address: '0xLOAN',
    shares_address: '0xSHARES',
    asset_address: '0xA',
    asset_symbol: 'AUSD',
    asset_decimals: 6,
    tvl_in_usd: 1,
    apy_7d: null,
    apy_30d: null,
    net_apy: 8,
    performance_fee: 100000,
    total_return_all: null,
    company_name: null,
    is_paused: false,
    loan_state: 3,
    capacity: 200_000_000_000_000,
    ...over,
  }) as AccountableLoan;

const pairOf = <T>(prev: T, cur: T) => ({ prev, cur, prevAt: T0, at: T1, snapshotId: 42 });

describe('accountable changes', () => {
  test('no events when nothing changed', () => {
    expect(detectAccountableChanges(pairOf(loan(), loan()))).toEqual([]);
  });

  test('pause flips, state, capacity and fee', () => {
    const events = detectAccountableChanges(
      pairOf(
        loan(),
        loan({
          is_paused: true,
          loan_state: 4,
          capacity: 250_000_000_000_000,
          performance_fee: 30000,
        }),
      ),
    );
    expect(events.map((e) => e.kind).toSorted()).toEqual([
      'capacity-change',
      'fee-change',
      'paused',
      'state-change',
    ]);
    const byKind = Object.fromEntries(events.map((e) => [e.kind, e]));
    expect(byKind['paused']!.title).toBe('Vault paused');
    expect(byKind['paused']!.productSlug).toBe('accountable-7');
    expect(byKind['capacity-change']!.title).toBe('Capacity changed from 200M AUSD to 250M AUSD');
    expect(byKind['fee-change']!.title).toBe('Performance fee changed from 10% to 3%');
    expect(byKind['state-change']!.title).toBe('Loan state changed from 3 to 4');
    expect(byKind['paused']!.dedupeKey).toBe('paused:accountable-7:42');
    expect(byKind['paused']!.details).toMatchObject({
      observedBetween: [T0.toISOString(), T1.toISOString()],
    });
  });

  test('a field that was unknown before and has a value now is not a change', () => {
    const before = loan({ loan_state: null, capacity: null, performance_fee: null });
    expect(detectAccountableChanges(pairOf(before, loan()))).toEqual([]);
    const missing = loan();
    delete (missing as { loan_state?: number }).loan_state;
    delete (missing as { capacity?: number }).capacity;
    expect(detectAccountableChanges(pairOf(missing, loan({ loan_state: 4 })))).toEqual([]);
    expect(detectAccountableChanges(pairOf(loan(), before))).toEqual([]);
  });

  test('unpause is a change, not an incident', () => {
    const [e] = detectAccountableChanges(pairOf(loan({ is_paused: true }), loan()));
    expect(e!.kind).toBe('unpaused');
    expect(e!.category).toBe('change');
  });

  test('apy-drop is not emitted from a single pair', () => {
    const out = detectAccountableChanges(pairOf(loan({ net_apy: 10 }), loan({ net_apy: 1 })));
    expect(out.filter((e) => e.kind === 'apy-drop')).toHaveLength(0);
  });
});

const alloc = (id: string, share: number, cap: number | null = 100): MorphoVaultAllocation => ({
  marketId: id,
  loanSymbol: 'USDC',
  collateralSymbol: 'wstETH',
  supplyAssets: share * 1000,
  share,
  supplyCap: cap,
});

const vault = (over: Partial<MorphoVault> = {}): MorphoVault =>
  ({
    chainId: 1,
    address: '0xVAULT',
    version: 'v1',
    name: 'V',
    symbol: 'V',
    asset: { address: '0xusdc', symbol: 'USDC', decimals: 6, priceUsd: 1 },
    curator: { id: 'steakhouse', name: 'Steakhouse', imageUrl: null },
    totalAssets: 1000,
    tvlUsd: 1000,
    withdrawableAssets: null,
    sharePrice: 1,
    performanceFee: 0.1,
    managementFee: null,
    timelockSeconds: 86_400,
    apy: { d1: null, d7: null, d30: null, d90: null },
    history: [],
    allocations: [alloc('m1', 0.6), alloc('m2', 0.4)],
    createdAt: null,
    ...over,
  }) as MorphoVault;

describe('morpho changes', () => {
  test('nothing changed, amounts moved: no events', () => {
    const cur = vault({ allocations: [alloc('m1', 0.55), alloc('m2', 0.45)] });
    expect(detectMorphoChanges(pairOf(vault(), cur))).toEqual([]);
  });

  test('market added and removed, ignoring dust and hysteresis', () => {
    const prev = vault({ allocations: [alloc('m1', 0.6), alloc('m2', 0.4), alloc('m4', 0.0007)] });
    const cur = vault({
      allocations: [alloc('m1', 0.6), alloc('m3', 0.399), alloc('m4', 0.0012), alloc('m5', 0.0004)],
    });
    const events = detectMorphoChanges(pairOf(prev, cur));
    const kinds = events
      .map((e) => `${e.kind}:${(e.details as { marketId: string }).marketId}`)
      .toSorted();
    // m4 grew from 0.07% (above the exit share) to 0.12%: not "added". m5 is dust.
    expect(kinds).toEqual(['market-added:m3', 'market-removed:m2']);
    expect(events.find((e) => e.kind === 'market-added')!.title).toBe(
      'Added wstETH/USDC market, 39.9% of the vault',
    );
  });

  test('the first row with on-chain metadata: a value the API left null is no change', () => {
    const roles = {
      curator: '0xc',
      owner: '0xo',
      guardian: null,
      feeRecipient: null,
      managementFeeRecipient: null,
    };
    const capped = (cap: number | null) => [
      { ...alloc('m1', 0.6), supplyCap: cap },
      alloc('m2', 0.4),
    ];
    const apiRow = vault({ allocations: capped(null) });
    const cur = vault({ managementFee: 0, allocations: capped(5e6), roles });
    expect(detectMorphoChanges(pairOf(apiRow, cur))).toEqual([]);
    // A fee both sides know is compared, over the window since the API row it was carried from.
    const apiAt = new Date('2026-12-04T00:00:00Z');
    const raised = detectMorphoChanges({
      ...pairOf(
        apiRow,
        vault({ performanceFee: 0.5, managementFee: 0, allocations: capped(5e6), roles }),
      ),
      prevMetaAt: apiAt,
    });
    expect(raised.map((e) => [e.kind, e.source])).toEqual([['fee-change', 'on-chain']]);
    expect(raised[0]!.details).toMatchObject({
      from: 0.1,
      to: 0.5,
      observedBetween: [apiAt.toISOString(), T1.toISOString()],
    });
    // From then on, on-chain rows are compared hour to hour.
    const next = detectMorphoChanges(
      pairOf(
        cur,
        vault({ performanceFee: 0.4, managementFee: 0, allocations: capped(5e6), roles }),
      ),
    );
    expect(next.map((e) => [e.kind, e.source])).toEqual([['fee-change', 'on-chain']]);
  });

  test('an empty allocation list is treated as a failed fetch', () => {
    const events = detectMorphoChanges(pairOf(vault(), vault({ allocations: [] })));
    expect(events).toEqual([]);
  });

  test('cap, fee, timelock and curator changes', () => {
    const cur = vault({
      allocations: [alloc('m1', 0.6, null), alloc('m2', 0.4, 150)],
      performanceFee: 0.15,
      timelockSeconds: 172_800,
      curator: { id: 'gauntlet', name: 'Gauntlet', imageUrl: null },
    });
    const titles = detectMorphoChanges(pairOf(vault(), cur))
      .map((e) => e.title)
      .toSorted();
    expect(titles).toEqual(
      [
        'Curator changed from Steakhouse to Gauntlet',
        'Performance fee changed from 10% to 15%',
        'Supply cap on wstETH/USDC market changed from 100 USDC to 150 USDC',
        'Supply cap on wstETH/USDC market changed from 100 USDC to no cap',
        'Timelock changed from 1 day to 2 days',
      ].toSorted(),
    );
  });

  test('share price drops: threshold, dedupe key by vault and day', () => {
    const day = 86_400_000;
    const t = Date.parse('2026-11-01T00:00:00Z');
    const v = vault({
      history: [
        [t, 1],
        [t + day, 1.00005], // up
        [t + 2 * day, 1.00001], // down 0.004%: below threshold
        [t + 3 * day, 0.9901], // down ~0.99%
        [t + 4 * day, 0.9899], // down 0.02%
      ],
    });
    const events = detectSharePriceDrops(v);
    expect(events.map((e) => e.dedupeKey)).toEqual([
      'share-price-drop:morpho-1-0xvault:2026-11-04',
      'share-price-drop:morpho-1-0xvault:2026-11-05',
    ]);
    expect(events[0]!.title).toBe('Share price fell 0.99% in one day');
    expect(events[0]!.category).toBe('detected');
    expect(detectSharePriceDrops(vault({ history: [] }))).toEqual([]);
  });
});

describe('schemas and titles', () => {
  test('every kind has a details schema', () => {
    for (const kind of EVENT_KINDS) expect(eventDetailsSchemas[kind]).toBeDefined();
  });

  test('details are validated', () => {
    expect(() => eventTitle('nav-drop', { from: 1 } as never)).not.toThrow();
    expect(() =>
      eventDetailsSchemas['nav-drop'].parse({ from: 1, to: 'x', changePct: 0, feed: 'a' }),
    ).toThrow();
  });

  test('compact numbers', () => {
    expect(formatCompact(200_000_000)).toBe('200M');
    expect(formatCompact(12_500)).toBe('12.5K');
    expect(formatCompact(3.5)).toBe('3.5');
    expect(formatCompact(1_500_000_000)).toBe('1.5B');
  });
});

describe('new kinds and coverage', () => {
  test('titles', () => {
    const t = <K extends (typeof EVENT_KINDS)[number]>(k: K, d: object) =>
      eventTitle(k, d as never);
    expect(
      t('limit-change', { limit: 'supply-cap', from: 10e6, to: 25e6, assetSymbol: 'USDC' }),
    ).toBe('Supply cap raised from 10M to 25M USDC');
    expect(t('fee-change', { fee: 'performance', from: 0.1, to: 0.15 })).toBe(
      'Performance fee changed from 10% to 15%',
    );
    expect(
      t('fee-change', { fee: 'reserve-factor', from: 0.1, to: 0.15, subject: 'USDC reserve' }),
    ).toBe('USDC reserve: reserve factor changed from 10% to 15%');
    expect(
      t('risk-param-change', { param: 'ltv', from: 0.8, to: 0.75, subject: 'WETH reserve' }),
    ).toBe('WETH reserve: LTV changed from 80% to 75%');
    expect(
      t('safe-change', {
        safe: '0x1',
        from: { threshold: 2, ownerCount: 4 },
        to: { threshold: 3, ownerCount: 5 },
      }),
    ).toBe('Safe threshold changed from 2/4 to 3/5');
    expect(
      t('safe-change', {
        safe: '0x1',
        from: { threshold: 2, ownerCount: 4 },
        to: { threshold: 2, ownerCount: 5 },
      }),
    ).toBe('Safe signer count changed from 2/4 to 2/5');
    expect(
      t('implementation-change', {
        from: '0x' + 'a'.repeat(40),
        to: '0x' + 'b'.repeat(40),
        contract: '0x1',
      }),
    ).toBe('Implementation upgraded from 0xaaaa…aaaa to 0xbbbb…bbbb');
    expect(
      t('control-change', {
        field: 'owner',
        from: '0x' + 'a'.repeat(40),
        to: '0x' + '0'.repeat(40),
        contract: '0x1',
      }),
    ).toBe('Owner changed from 0xaaaa…aaaa to the zero address');
    expect(
      t('setting-change', { setting: 'whitelist', label: 'Whitelist', from: false, to: true }),
    ).toBe('Whitelist turned on');
    expect(t('frozen', { scope: 'reserve', subject: 'WETH reserve' })).toBe(
      'WETH reserve: reserve frozen',
    );
  });

  test('every source has coverage metadata and every provider points at known sources', () => {
    for (const s of EVENT_SOURCES) expect(EVENT_COVERAGE[s].label.length).toBeGreaterThan(0);
    for (const c of Object.values(PROVIDER_EVENT_COVERAGE))
      for (const s of c.sources) expect(EVENT_SOURCES).toContain(s);
  });
});

describe('detectApyDrop', () => {
  const ref = { id: 7, chainId: 1, address: '0xabc' };
  const at = (h: number) => new Date(Date.UTC(2026, 11, 5, h));
  const run = (apys: (number | null)[]) =>
    apys.map((apy, i) => ({ snapshotId: 100 + i, at: at(i), apy }));

  test('needs the baseline plus three low snapshots in a row', () => {
    expect(detectApyDrop(run([10, 2.4]), ref)).toBeNull();
    expect(detectApyDrop(run([10, 2.4, 0.7]), ref)).toBeNull();
    const e = detectApyDrop(run([10, 2.4, 0.7, 0.8]), ref)!;
    expect(e.kind).toBe('apy-drop');
    expect(e.category).toBe('detected');
    // stamped with the first low snapshot, keyed on it
    expect(e.at).toEqual(at(1));
    expect(e.dedupeKey).toBe('apy-drop:accountable-7:101');
    expect(e.details.confirmedSnapshots).toBe(3);
    expect(e.details.to).toBe(2.4);
  });

  test('a one-hour blip is noise', () => {
    expect(detectApyDrop(run([10, 2.4, 9.8, 10]), ref)).toBeNull();
    expect(detectApyDrop(run([10, 9.9, 2.4, 2.4]), ref)).toBeNull();
  });

  test('fires once for a sustained drop', () => {
    expect(detectApyDrop(run([10, 2, 2, 2]), ref)).not.toBeNull();
    expect(detectApyDrop(run([2, 2, 2, 2]), ref)).toBeNull();
  });

  test('keeps the 50% and 2pp thresholds', () => {
    expect(detectApyDrop(run([8, 4, 4, 4]), ref)).not.toBeNull();
    expect(detectApyDrop(run([8, 4.1, 4.1, 4.1]), ref)).toBeNull();
    expect(detectApyDrop(run([1.5, 0, 0, 0]), ref)).toBeNull();
    expect(detectApyDrop(run([8, null, null, null]), ref)).toBeNull();
  });
});

describe('hold-back, reclassification, nav collapse', () => {
  test('first 7 days of tracking are held back', () => {
    const start = new Date('2026-12-04T12:00:00Z');
    expect(isHeldBack('2026-12-11T11:59:00Z', start)).toBe(true);
    expect(isHeldBack('2026-12-11T12:01:00Z', start)).toBe(false);
    expect(isHeldBack('2026-12-05T00:00:00Z', null)).toBe(false);
  });

  test('the public API names every event source', () => {
    expect([...EVENT_SOURCE_IDS].toSorted()).toEqual([...EVENT_SOURCES].toSorted());
  });

  test('stored incidents that are not curated become detected', () => {
    expect(readCategory('incident', 'accountable-api')).toBe('detected');
    expect(readCategory('incident', 'on-chain')).toBe('detected');
    expect(readCategory('incident', 'curated')).toBe('incident');
    expect(readCategory('change', 'on-chain')).toBe('change');
  });

  test('unreliable stored rows', () => {
    expect(isUnreliableStored('control-change', { from: null })).toBe(true);
    expect(isUnreliableStored('control-change', { from: '0xabc' })).toBe(false);
    expect(isUnreliableStored('apy-drop', { from: 10, to: 2 })).toBe(true);
    expect(isUnreliableStored('apy-drop', { confirmedSnapshots: 3 })).toBe(false);
    expect(isUnreliableStored('nav-drop', { roundId: '3', changePct: -99.999 })).toBe(true);
    expect(isUnreliableStored('nav-drop', { roundId: '104', changePct: -2.07 })).toBe(false);
    expect(isUnreliableStored('nav-drop', { changePct: -2.07 })).toBe(false);
  });

  test('a run of nav drops of one feed collapses to the largest', () => {
    const mk = (id: number, at: string, pct: number, feed = 'f1', slug = 'midas-x') => ({
      id,
      kind: 'nav-drop',
      productSlug: slug,
      at,
      details: { changePct: pct, feed },
    });
    const out = collapseNavDrops([
      mk(1, '2026-02-04T12:41:47Z', -0.354),
      mk(2, '2026-02-04T12:42:47Z', -0.356),
      mk(3, '2026-02-04T12:51:11Z', -0.362),
      mk(4, '2026-02-05T13:37:47Z', -0.37),
      mk(5, '2026-02-05T13:38:47Z', -0.372),
      mk(6, '2026-02-05T13:38:50Z', -0.5, 'f2'),
    ]);
    expect(out.map((e) => e.id)).toEqual([3, 5, 6]);
    expect(out[0]!.merged?.count).toBe(3);
    expect(out[2]!.merged).toBeUndefined();
  });
});
