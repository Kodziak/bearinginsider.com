import {
  AAVE_MARKETS_SOURCE,
  aaveSnapshotSchema,
  type AaveEarnProduct,
  type AaveMarket,
  type AaveReserve,
} from './aave';
import { ATOMA_VAULTS_SOURCE, atomaSnapshotSchema, type AtomaVault } from './atoma';
import { EULER_VAULTS_SOURCE, eulerSnapshotSchema, type EulerVault } from './euler';
import {
  buildEvent,
  type ControlField,
  type EventDetails,
  type EventKind,
  type EventSource,
  type FeeKind,
  type ProductEventDraft,
  type RiskParam,
  type SnapshotPair,
} from './events';
import {
  LAGOON_VAULTS_SOURCE,
  lagoonSnapshotSchema,
  lagoonVaultSlug,
  type LagoonVault,
} from './lagoon';
import { eulerVaultSlug } from './euler';
import type { ContractFacts } from './contract-facts';

/**
 * Change detection for providers whose APIs state no history: compare two consecutive stored
 * snapshots (api_snapshots) and emit an event per field that moved. Pure: the indexer pipeline
 * `snapshot-changes` loads the snapshots and stores the drafts.
 *
 * Rules that keep false events out:
 * - Only entities present in both snapshots are compared. A new or vanished vault is not a change
 *   here (a failed fetch would look the same).
 * - A field that is null in either snapshot because a detail call failed (Lagoon detailOk false,
 *   Atoma on-chain reads) is skipped, never read as "went to zero".
 * - Dedupe keys carry the id of the newer snapshot, so re-running over the same pair is a no-op.
 * - An Euler collateral still ramping its LTV is skipped until the ramp ends.
 */

export const SNAPSHOT_DIFF_SOURCES = [
  LAGOON_VAULTS_SOURCE,
  EULER_VAULTS_SOURCE,
  ATOMA_VAULTS_SOURCE,
  AAVE_MARKETS_SOURCE,
] as const;
export type SnapshotDiffSource = (typeof SNAPSHOT_DIFF_SOURCES)[number];

export const isSnapshotDiffSource = (s: string): s is SnapshotDiffSource =>
  (SNAPSHOT_DIFF_SOURCES as readonly string[]).includes(s);

const RATIO_EPS = 1e-9;
const sameRatio = (a: number | null, b: number | null) =>
  a === null || b === null ? a === b : Math.abs(a - b) <= RATIO_EPS;
const sameAmount = (a: number | null, b: number | null) =>
  a === null || b === null ? a === b : Math.abs(a - b) <= Math.max(1e-9, Math.abs(a) * 1e-9);
const bothSet = <T>(a: T | null | undefined, b: T | null | undefined): a is T =>
  a !== null && a !== undefined && b !== null && b !== undefined;

type Emit = <K extends EventKind>(
  kind: K,
  suffix: string,
  details: Omit<EventDetails<K>, 'observedBetween' | 'subject'>,
) => void;

interface Target {
  slug: string;
  chainId: number;
  address: string;
  source: EventSource;
  /** Named in the title when the product slug alone does not say what changed. */
  subject?: string;
}

function collector(
  pair: SnapshotPair<unknown>,
  t: Target,
): { out: ProductEventDraft[]; emit: Emit } {
  const out: ProductEventDraft[] = [];
  const observedBetween: [string, string] = [pair.prevAt.toISOString(), pair.at.toISOString()];
  const emit: Emit = (kind, suffix, details) => {
    out.push(
      buildEvent(
        kind,
        {
          dedupeKey: `${kind}:${t.slug}${suffix ? `:${suffix}` : ''}:${pair.snapshotId}`,
          productSlug: t.slug,
          chainId: t.chainId,
          address: t.address,
          at: pair.at,
          source: t.source,
        },
        { ...details, ...(t.subject ? { subject: t.subject } : {}), observedBetween } as never,
      ),
    );
  };
  return { out, emit };
}

function fee(emit: Emit, kind: FeeKind, from: number | null, to: number | null) {
  if (!sameRatio(from, to)) emit('fee-change', kind, { fee: kind, from, to });
}

function flag(
  emit: Emit,
  setting: string,
  label: string,
  from: boolean | null | undefined,
  to: boolean | null | undefined,
) {
  if (typeof from === 'boolean' && typeof to === 'boolean' && from !== to)
    emit('setting-change', setting, { setting, label, from, to });
}

function control(
  emit: Emit,
  field: ControlField,
  contract: string,
  from: string | null | undefined,
  to: string | null | undefined,
) {
  if (from === undefined || to === undefined) return;
  const f = from?.toLowerCase() ?? null;
  const n = to?.toLowerCase() ?? null;
  if (f !== n) emit('control-change', field, { field, from: f, to: n, contract });
}

function risk(
  emit: Emit,
  param: RiskParam,
  from: number | null,
  to: number | null,
  collateral?: { key: string; symbol: string | null },
) {
  if (sameRatio(from, to)) return;
  emit('risk-param-change', collateral ? `${param}:${collateral.key}` : param, {
    param,
    from,
    to,
    ...(collateral ? { collateralSymbol: collateral.symbol } : {}),
  });
}

/* ------------------------------------------------------------------------------------------ *
 * Lagoon
 * ------------------------------------------------------------------------------------------ */

export function diffLagoonVault(pair: SnapshotPair<LagoonVault>): ProductEventDraft[] {
  const { prev, cur } = pair;
  const slug = lagoonVaultSlug(cur.chainId, cur.address);
  const { out, emit } = collector(pair, {
    slug,
    chainId: cur.chainId,
    address: cur.address,
    source: 'lagoon-api',
  });

  const ids = (v: LagoonVault) => v.curators.map((c) => c.id).toSorted();
  if (ids(prev).join(',') !== ids(cur).join(',')) {
    const side = (v: LagoonVault) => ({
      id: ids(v).join(',') || 'none',
      name: v.curators.map((c) => c.name).join(', ') || 'none',
    });
    emit('curator-change', '', { from: side(prev), to: side(cur) });
  }

  // Everything below comes from the per-vault detail call, which can fail on its own.
  if (!prev.detailOk || !cur.detailOk) return out;
  fee(emit, 'management', prev.fees.management, cur.fees.management);
  fee(emit, 'performance', prev.fees.performance, cur.fees.performance);
  fee(emit, 'protocol', prev.fees.protocol, cur.fees.protocol);
  fee(emit, 'entry', prev.fees.entry, cur.fees.entry);
  fee(emit, 'exit', prev.fees.exit, cur.fees.exit);

  if (bothSet(prev.state, cur.state) && prev.state !== cur.state)
    emit('state-change', '', { from: prev.state, to: cur.state });
  if (
    typeof prev.paused === 'boolean' &&
    typeof cur.paused === 'boolean' &&
    prev.paused !== cur.paused
  ) {
    const kind = cur.paused ? 'paused' : 'unpaused';
    emit(kind, '', { scope: 'vault', contract: cur.address });
  }
  flag(emit, 'whitelist', 'Whitelist', prev.whitelist, cur.whitelist);
  flag(emit, 'async-only', 'Async-only mode', prev.asyncOnly, cur.asyncOnly);
  if (bothSet(prev.version, cur.version) && prev.version !== cur.version)
    emit('setting-change', 'version', {
      setting: 'version',
      label: 'Contract version',
      from: prev.version,
      to: cur.version,
    });
  return out;
}

/* ------------------------------------------------------------------------------------------ *
 * Euler
 * ------------------------------------------------------------------------------------------ */

export function diffEulerVault(pair: SnapshotPair<EulerVault>): ProductEventDraft[] {
  const { prev, cur } = pair;
  const { out, emit } = collector(pair, {
    slug: eulerVaultSlug(cur.chainId, cur.address),
    chainId: cur.chainId,
    address: cur.address,
    source: 'euler-api',
  });
  const symbol = cur.asset.symbol;

  if (bothSet(prev.governor, cur.governor))
    control(emit, 'governor', cur.address, prev.governor, cur.governor);
  for (const [limit, from, to] of [
    ['supply-cap', prev.supplyCap, cur.supplyCap],
    ['borrow-cap', prev.borrowCap, cur.borrowCap],
  ] as const) {
    if (!sameAmount(from, to))
      emit('limit-change', limit, { limit, from, to, assetSymbol: symbol });
  }
  if (bothSet(prev.interestFee, cur.interestFee))
    fee(emit, 'interest', prev.interestFee, cur.interestFee);
  if (prev.irm && cur.irm)
    control(emit, 'interest-rate-model', cur.address, prev.irm.address, cur.irm.address);
  control(emit, 'hook-target', cur.address, prev.hooks.target, cur.hooks.target);
  const ops = (v: EulerVault) => v.hooks.operations.toSorted().join(', ') || 'none';
  if (ops(prev) !== ops(cur))
    emit('setting-change', 'hooked-operations', {
      setting: 'hooked-operations',
      label: 'Hooked operations',
      from: ops(prev),
      to: ops(cur),
    });
  if (bothSet(prev.maxLiquidationDiscount, cur.maxLiquidationDiscount))
    risk(emit, 'max-liquidation-discount', prev.maxLiquidationDiscount, cur.maxLiquidationDiscount);
  flag(emit, 'socialize-debt', 'Bad debt socialisation', prev.socializeDebt, cur.socializeDebt);

  // An empty collateral list next to a filled one is more likely a failed read than a vault that
  // stopped accepting everything.
  if (cur.collaterals.length === 0 && prev.collaterals.length > 0) return out;
  const before = new Map(prev.collaterals.map((c) => [c.vault.toLowerCase(), c]));
  const after = new Map(cur.collaterals.map((c) => [c.vault.toLowerCase(), c]));
  for (const [key, c] of after) {
    if (c.ramping) continue;
    const was = before.get(key);
    const ref = { key, symbol: c.symbol };
    risk(emit, 'borrow-ltv', was?.borrowLtv ?? null, c.borrowLtv, ref);
    risk(emit, 'liquidation-ltv', was?.liquidationLtv ?? null, c.liquidationLtv, ref);
  }
  for (const [key, c] of before) {
    if (after.has(key)) continue;
    const ref = { key, symbol: c.symbol };
    risk(emit, 'borrow-ltv', c.borrowLtv, null, ref);
    risk(emit, 'liquidation-ltv', c.liquidationLtv, null, ref);
  }
  return out;
}

/* ------------------------------------------------------------------------------------------ *
 * Atoma
 * ------------------------------------------------------------------------------------------ */

export function diffAtomaVault(pair: SnapshotPair<AtomaVault>): ProductEventDraft[] {
  const { prev, cur } = pair;
  const { out, emit } = collector(pair, {
    slug: cur.slug,
    chainId: cur.chainId,
    address: cur.address,
    source: 'onchain-snapshot',
  });
  // A null here can be an unset value or a failed read; only a move between two numbers counts.
  if (
    bothSet(prev.maxTotalAssets, cur.maxTotalAssets) &&
    !sameAmount(prev.maxTotalAssets, cur.maxTotalAssets)
  )
    emit('limit-change', 'deposit-cap', {
      limit: 'deposit-cap',
      from: prev.maxTotalAssets,
      to: cur.maxTotalAssets,
      assetSymbol: cur.asset.symbol,
    });
  if (bothSet(prev.performanceFee, cur.performanceFee))
    fee(emit, 'performance', prev.performanceFee, cur.performanceFee);
  if (bothSet(prev.withdrawalFee, cur.withdrawalFee))
    fee(emit, 'withdrawal', prev.withdrawalFee, cur.withdrawalFee);
  if (prev.paused !== cur.paused)
    emit(cur.paused ? 'paused' : 'unpaused', '', { scope: 'vault', contract: cur.address });
  if (
    bothSet(prev.epochDurationSec, cur.epochDurationSec) &&
    prev.epochDurationSec !== cur.epochDurationSec
  )
    emit('setting-change', 'epoch-duration', {
      setting: 'epoch-duration',
      label: 'Epoch length',
      from: prev.epochDurationSec,
      to: cur.epochDurationSec,
      unit: 'seconds',
    });
  return out;
}

/* ------------------------------------------------------------------------------------------ *
 * Tydro (Aave v3 reserves) and Avant
 * ------------------------------------------------------------------------------------------ */

export const tydroReserveSlug = (protocol: string, chainId: number, asset: string) =>
  `${protocol}-${chainId}-${asset.toLowerCase()}`;
export const avantSlug = (symbol: string) => `avant-${symbol.toLowerCase()}`;

export function diffTydroReserve(
  pair: SnapshotPair<AaveReserve>,
  market: { protocol: string; chainId: number },
): ProductEventDraft[] {
  const { prev, cur } = pair;
  const { out, emit } = collector(pair, {
    slug: tydroReserveSlug(market.protocol, market.chainId, cur.asset),
    chainId: market.chainId,
    address: cur.asset.toLowerCase(),
    source: 'onchain-snapshot',
    subject: `${cur.symbol} reserve`,
  });
  for (const [limit, from, to] of [
    ['supply-cap', prev.supplyCap, cur.supplyCap],
    ['borrow-cap', prev.borrowCap, cur.borrowCap],
  ] as const) {
    if (!sameAmount(from, to))
      emit('limit-change', limit, { limit, from, to, assetSymbol: cur.symbol });
  }
  for (const [param, from, to] of [
    ['ltv', prev.ltv, cur.ltv],
    ['liquidation-threshold', prev.liquidationThreshold, cur.liquidationThreshold],
    ['liquidation-bonus', prev.liquidationBonus, cur.liquidationBonus],
  ] as const) {
    if (bothSet(from, to)) risk(emit, param, from, to);
  }
  if (bothSet(prev.reserveFactor, cur.reserveFactor))
    fee(emit, 'reserve-factor', prev.reserveFactor, cur.reserveFactor);
  if (prev.isFrozen !== cur.isFrozen)
    emit(cur.isFrozen ? 'frozen' : 'unfrozen', '', { scope: 'reserve' });
  if (prev.isPaused !== cur.isPaused)
    emit(cur.isPaused ? 'paused' : 'unpaused', '', {
      scope: 'reserve',
      contract: cur.asset.toLowerCase(),
    });
  flag(emit, 'active', 'Reserve activation', prev.isActive, cur.isActive);
  flag(emit, 'borrowing', 'Borrowing', prev.borrowingEnabled, cur.borrowingEnabled);
  flag(
    emit,
    'collateral',
    'Use as collateral',
    prev.usageAsCollateralEnabled,
    cur.usageAsCollateralEnabled,
  );
  if (prev.irm && cur.irm)
    control(emit, 'interest-rate-model', cur.asset, prev.irm.strategy, cur.irm.strategy);
  control(emit, 'oracle', cur.asset, prev.oracleSource, cur.oracleSource);
  return out;
}

export function diffAvantProduct(pair: SnapshotPair<AaveEarnProduct>): ProductEventDraft[] {
  const { prev, cur } = pair;
  const { out, emit } = collector(pair, {
    slug: avantSlug(cur.symbol),
    chainId: cur.chainId,
    address: cur.address.toLowerCase(),
    source: 'onchain-snapshot',
  });
  if (
    bothSet(prev.cooldownSeconds, cur.cooldownSeconds) &&
    prev.cooldownSeconds !== cur.cooldownSeconds
  )
    emit('setting-change', 'cooldown', {
      setting: 'cooldown',
      label: 'Cooldown',
      from: prev.cooldownSeconds,
      to: cur.cooldownSeconds,
      unit: 'seconds',
    });
  return out;
}

/* ------------------------------------------------------------------------------------------ *
 * Whole snapshots
 * ------------------------------------------------------------------------------------------ */

export interface StoredSnapshot {
  payload: unknown;
  at: Date;
  id: number;
}

const byKey = <T>(items: T[], key: (t: T) => string) => new Map(items.map((i) => [key(i), i]));

/**
 * Events for the change from `prev` to `cur` of one source. Returns null when either payload does
 * not parse (schema drift): the caller logs and moves on, nothing is guessed.
 */
export function diffSnapshots(
  source: SnapshotDiffSource,
  prev: StoredSnapshot,
  cur: StoredSnapshot,
): ProductEventDraft[] | null {
  const meta = { prevAt: prev.at, at: cur.at, snapshotId: cur.id };
  const pairs = <T>(a: T, b: T) => ({ prev: a, cur: b, ...meta });
  const out: ProductEventDraft[] = [];

  if (source === LAGOON_VAULTS_SOURCE) {
    const a = lagoonSnapshotSchema.safeParse(prev.payload);
    const b = lagoonSnapshotSchema.safeParse(cur.payload);
    if (!a.success || !b.success) return null;
    const before = byKey(a.data.vaults, (v) => `${v.chainId}:${v.address.toLowerCase()}`);
    for (const v of b.data.vaults) {
      const was = before.get(`${v.chainId}:${v.address.toLowerCase()}`);
      if (was) out.push(...diffLagoonVault(pairs(was, v)));
    }
  } else if (source === EULER_VAULTS_SOURCE) {
    const a = eulerSnapshotSchema.safeParse(prev.payload);
    const b = eulerSnapshotSchema.safeParse(cur.payload);
    if (!a.success || !b.success) return null;
    const before = byKey(a.data.vaults, (v) => `${v.chainId}:${v.address.toLowerCase()}`);
    for (const v of b.data.vaults) {
      const was = before.get(`${v.chainId}:${v.address.toLowerCase()}`);
      if (was) out.push(...diffEulerVault(pairs(was, v)));
    }
  } else if (source === ATOMA_VAULTS_SOURCE) {
    const a = atomaSnapshotSchema.safeParse(prev.payload);
    const b = atomaSnapshotSchema.safeParse(cur.payload);
    if (!a.success || !b.success) return null;
    const before = byKey(a.data.vaults, (v) => v.slug);
    for (const v of b.data.vaults) {
      const was = before.get(v.slug);
      if (was) out.push(...diffAtomaVault(pairs(was, v)));
    }
  } else {
    const a = aaveSnapshotSchema.safeParse(prev.payload);
    const b = aaveSnapshotSchema.safeParse(cur.payload);
    if (!a.success || !b.success) return null;
    // Several pools share a chain (Aave Core, Prime, EtherFi and Horizon on Ethereum): the
    // snapshot's market key tells them apart; rows from before it existed are Tydro only.
    const marketKey = (m: AaveMarket) => m.key ?? `${m.protocol}:${m.chainId}`;
    const before = byKey(a.data.markets, marketKey);
    for (const m of b.data.markets) {
      // Events are watched for Tydro only for now: the other pools have no product page to
      // attach them to, and their slug would not tell the pools apart.
      if (m.protocol !== 'tydro') continue;
      const was = before.get(marketKey(m)) ?? before.get(`${m.protocol}:${m.chainId}`);
      // An empty reserve list is a failed read, not a market with nothing in it.
      if (!was || m.reserves.length === 0 || was.reserves.length === 0) continue;
      const reserves = byKey(was.reserves, (r) => r.asset.toLowerCase());
      for (const r of m.reserves) {
        const old = reserves.get(r.asset.toLowerCase());
        if (old) out.push(...diffTydroReserve(pairs(old, r), m));
      }
    }
    const products = byKey(a.data.earn, (p) => `${p.chainId}:${p.address.toLowerCase()}`);
    for (const p of b.data.earn) {
      const old = products.get(`${p.chainId}:${p.address.toLowerCase()}`);
      if (old) out.push(...diffAvantProduct(pairs(old, p)));
    }
  }
  return out;
}

/* ------------------------------------------------------------------------------------------ *
 * Contract facts: the row before and after a check
 * ------------------------------------------------------------------------------------------ */

export interface FactsVersion {
  facts: ContractFacts;
  checkedAt: Date;
}

export interface FactsSubject {
  chainId: number;
  /** Lowercase. */
  address: string;
  /** Block of the new read. */
  blockNumber: number;
  /** Product the contract belongs to, null for shared contracts such as an admin Safe. */
  productSlug: string | null;
}

/** Most products one admin change is written to (a shared Safe controls many). */
export const FACTS_MAX_PRODUCTS = 25;

/**
 * Changes between the stored contract_facts row (`prev`) and the one a check just produced (`cur`).
 *
 * `slugsOf` maps an address to the products it belongs to: an admin Safe has no product of its own,
 * so its changes are written to every product that references it (admin facts `referencedBy`).
 * Idempotent: the dedupe key carries the previous row's checkedAt, which is the same on every
 * re-run until the row is overwritten.
 *
 * What is skipped, to keep false events out: any field named in either row's `unknown` list, a
 * proxy whose pattern could not be read, rows that changed kind or lost their code, and a value
 * that went from an address to null (a failed read looks the same as a removal). Morpho curator and
 * timelock are left to the morpho-api diff.
 */
export function diffContractFacts(
  prev: FactsVersion,
  cur: FactsVersion,
  who: FactsSubject,
  slugsOf: (chainId: number, address: string) => string[] = () => [],
): ProductEventDraft[] {
  const a = prev.facts;
  const b = cur.facts;
  if (a.kind !== b.kind) return [];
  if ('hasCode' in a && 'hasCode' in b && (!a.hasCode || !b.hasCode)) return [];

  const slugs =
    b.kind === 'admin'
      ? [...new Set(b.referencedBy.flatMap((r) => slugsOf(r.chainId, r.address)))]
      : who.productSlug
        ? [who.productSlug]
        : [];
  if (slugs.length === 0) return [];

  const prevMs = prev.checkedAt.getTime();
  const observedBetween: [string, string] = [
    prev.checkedAt.toISOString(),
    cur.checkedAt.toISOString(),
  ];
  const out: ProductEventDraft[] = [];
  const known = (field: string) => !a.unknown.includes(field) && !b.unknown.includes(field);

  const emit = <K extends EventKind>(
    kind: K,
    field: string,
    details: Omit<EventDetails<K>, 'observedBetween'>,
  ) => {
    for (const slug of slugs.slice(0, FACTS_MAX_PRODUCTS)) {
      out.push(
        buildEvent(
          kind,
          {
            dedupeKey: `${kind}:facts:${field}:${who.chainId}:${who.address}:${slug}:${prevMs}`,
            productSlug: slug,
            chainId: who.chainId,
            address: who.address,
            at: cur.checkedAt,
            blockNumber: who.blockNumber,
            source: 'contract-facts',
          },
          { ...details, observedBetween } as never,
        ),
      );
    }
  };
  const addr = (field: ControlField, name: string, from: string | null, to: string | null) => {
    // A null `from` is a field the previous check did not record: a first reading, not a change.
    if (from === to || from === null || to === null || !known(name)) return;
    emit('control-change', name, { field, from, to, contract: who.address });
  };

  if (a.kind === 'admin' && b.kind === 'admin') {
    if (a.type !== b.type)
      emit('setting-change', 'admin-type', {
        setting: 'admin-type',
        label: 'Admin account type',
        from: a.type,
        to: b.type,
      });
    if (
      a.safe &&
      b.safe &&
      (a.safe.threshold !== b.safe.threshold || a.safe.ownerCount !== b.safe.ownerCount)
    )
      emit('safe-change', 'safe', {
        safe: who.address,
        from: { threshold: a.safe.threshold, ownerCount: a.safe.ownerCount },
        to: { threshold: b.safe.threshold, ownerCount: b.safe.ownerCount },
      });
    if (a.timelock && b.timelock && a.timelock.minDelaySeconds !== b.timelock.minDelaySeconds)
      emit('timelock-change', 'timelock', {
        fromSeconds: a.timelock.minDelaySeconds,
        toSeconds: b.timelock.minDelaySeconds,
      });
    addr('owner', 'owner', a.owner, b.owner);
    addr('delegate', 'delegate', a.delegatedTo, b.delegatedTo);
    return out;
  }

  if ((a.kind === 'vault' || a.kind === 'token') && (b.kind === 'vault' || b.kind === 'token')) {
    addr('owner', 'owner', a.owner, b.owner);
    addr('pending-owner', 'pendingOwner', a.pendingOwner, b.pendingOwner);
    addr('access-control', 'accessControl', a.accessControl, b.accessControl);
    if (known('proxy') && a.proxy.pattern !== 'unknown' && b.proxy.pattern !== 'unknown') {
      if (known('proxy.admin')) addr('proxy-admin', 'proxy.admin', a.proxy.admin, b.proxy.admin);
      const readable = b.proxy.pattern !== 'eip1967-beacon' || known('proxy.beaconImplementation');
      if (
        readable &&
        a.proxy.implementation &&
        b.proxy.implementation &&
        a.proxy.implementation !== b.proxy.implementation
      )
        emit('implementation-change', 'implementation', {
          from: a.proxy.implementation,
          to: b.proxy.implementation,
          contract: who.address,
          pattern: b.proxy.pattern,
        });
    }
    if (a.morpho && b.morpho) {
      addr('guardian', 'morpho.guardian', a.morpho.guardian, b.morpho.guardian);
      addr(
        'skim-recipient',
        'morpho.skimRecipient',
        a.morpho.skimRecipient,
        b.morpho.skimRecipient,
      );
    }
  }
  return out;
}
