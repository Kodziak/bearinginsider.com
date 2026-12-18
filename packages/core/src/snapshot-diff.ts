import {
  AAVE_MARKETS_SOURCE,
  aaveSnapshotSchema,
  type AaveEarnProduct,
  type AaveMarket,
  type AaveReserve,
} from './aave';
import { ATOMA_VAULTS_SOURCE, atomaSnapshotSchema, type AtomaVault } from './atoma';
import { CURVANCE_MARKETS_SOURCE, curvanceSnapshotSchema, type CurvanceMarket } from './curvance';
import {
  EMBER_CHAIN_KEYS,
  EMBER_VAULTS_SOURCE,
  emberSnapshotSchema,
  emberVaultSlug,
  type EmberVault,
} from './ember';
import { EULER_VAULTS_SOURCE, eulerSnapshotSchema, type EulerVault } from './euler';
import { PARETO_VAULTS_SOURCE, paretoSnapshotSchema, type ParetoVault } from './pareto';
import {
  WILDCAT_MARKETS_SOURCE,
  wildcatSlug,
  wildcatSnapshotSchema,
  type WildcatMarket,
} from './wildcat';
import { CONCRETE_VAULTS_SOURCE, concreteSnapshotSchema, type ConcreteVault } from './concrete';
import {
  BLOCKHOUSE_VAULTS_SOURCE,
  blockhouseSnapshotSchema,
  type RoycoMarket,
  type RoycoTranche,
} from './blockhouse';
import {
  buildEvent,
  dailySharePriceDrops,
  normalAddress,
  NAV_DROP_INCIDENT_PCT,
  SHARE_PRICE_DROP_MIN,
  type ControlField,
  formatNumber,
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
import {
  KAMINO_VAULTS_SOURCE,
  kaminoSnapshotSchema,
  kaminoVaultSlug,
  SOLANA_CHAIN_ID,
  type KaminoVault,
} from './kamino';
import {
  NEST_CHAIN_KEYS,
  NEST_VAULTS_SOURCE,
  nestSnapshotSchema,
  nestVaultSlug,
  PLUME_CHAIN_ID,
  type NestVault,
} from './nest';
import {
  ONCHAIN_VAULTS_SOURCE,
  onchainProduct,
  onchainSnapshotSchema,
  type OnchainReading,
} from './onchain-vaults';
import {
  UPSHIFT_VAULTS_SOURCE,
  upshiftSnapshotSchema,
  upshiftVaultSlug,
  type UpshiftVault,
} from './upshift';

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
  KAMINO_VAULTS_SOURCE,
  UPSHIFT_VAULTS_SOURCE,
  NEST_VAULTS_SOURCE,
  EMBER_VAULTS_SOURCE,
  ONCHAIN_VAULTS_SOURCE,
  PARETO_VAULTS_SOURCE,
  WILDCAT_MARKETS_SOURCE,
  CURVANCE_MARKETS_SOURCE,
  CONCRETE_VAULTS_SOURCE,
  BLOCKHOUSE_VAULTS_SOURCE,
] as const;
export type SnapshotDiffSource = (typeof SNAPSHOT_DIFF_SOURCES)[number];

export const isSnapshotDiffSource = (s: string): s is SnapshotDiffSource =>
  (SNAPSHOT_DIFF_SOURCES as readonly string[]).includes(s);

const RATIO_EPS = 1e-9;
/** A governance rate is stored as a compounded APY: half a hundredth of a point is the same rate. */
const RATE_EPS = 5e-5;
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
  const f = from ? normalAddress(from) : null;
  const n = to ? normalAddress(to) : null;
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
  const target = { slug, chainId: cur.chainId, address: cur.address };
  // Curators come from our registry (mapped from Lagoon's list); every other field is a contract read once both snapshots
  // have one (`onchain`), else the API's per-vault call.
  const api = collector(pair, { ...target, source: 'lagoon-api' });
  const chain = !!prev.onchain && !!cur.onchain;
  const figures = chain ? collector(pair, { ...target, source: 'onchain-snapshot' }) : api;

  const ids = (v: LagoonVault) => v.curators.map((c) => c.id).toSorted();
  if (ids(prev).join(',') !== ids(cur).join(',')) {
    const side = (v: LagoonVault) => ({
      id: ids(v).join(',') || 'none',
      name: v.curators.map((c) => c.name).join(', ') || 'none',
    });
    api.emit('curator-change', '', { from: side(prev), to: side(cur) });
  }

  // The first snapshot with contract reads after API-only ones switches source: values that differ
  // only by source (Lagoon rounds fees, words its state) are not changes.
  if (!!prev.onchain !== !!cur.onchain) return api.out;
  // API-only rows: everything below comes from the per-vault detail call, which can fail on its own.
  if (!chain && (!prev.detailOk || !cur.detailOk)) return api.out;
  const { emit } = figures;
  // Only a known fee that moved is a change: one that was unknown (unread, or not stated) and now
  // has a value, or the reverse (a storage read that failed this hour), is not.
  for (const kind of ['management', 'performance', 'protocol', 'entry', 'exit'] as const)
    if (bothSet(prev.fees[kind], cur.fees[kind])) fee(emit, kind, prev.fees[kind], cur.fees[kind]);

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
  if (chain && bothSet(prev.onchain!.owner, cur.onchain!.owner))
    control(emit, 'owner', cur.address, prev.onchain!.owner, cur.onchain!.owner);
  return chain ? [...api.out, ...figures.out] : api.out;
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
    // Both sides read from the vault contract: an on-chain change. Otherwise one side is Euler's
    // API figures (snapshots before 2026-12-18, or a chain whose read failed).
    source: prev.onchainAt && cur.onchainAt ? 'onchain-snapshot' : 'euler-api',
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
 * Kamino, Upshift, Nest, Ember and the savings tokens read on-chain
 * ------------------------------------------------------------------------------------------ */

/** Daily history is checked this far back, as the Morpho rule does. */
const DAILY_HISTORY_MS = 90 * 86_400_000;
/** Funds marked to market move down on ordinary days: the Midas NAV threshold applies to them. */
const NAV_DROP_MIN = NAV_DROP_INCIDENT_PCT / 100;

export function diffKaminoVault(pair: SnapshotPair<KaminoVault>): ProductEventDraft[] {
  const { prev, cur } = pair;
  const { out, emit } = collector(pair, {
    slug: kaminoVaultSlug(cur.address),
    chainId: SOLANA_CHAIN_ID,
    address: cur.address,
    // Fees, admins and tokens per share are chain reads on snapshots since 2026-12-18.
    source: cur.chain ? 'onchain-snapshot' : 'kamino-api',
  });
  if (bothSet(prev.performanceFee, cur.performanceFee))
    fee(emit, 'performance', prev.performanceFee, cur.performanceFee);
  if (bothSet(prev.managementFee, cur.managementFee))
    fee(emit, 'management', prev.managementFee, cur.managementFee);
  if (bothSet(prev.admin, cur.admin))
    control(emit, 'vault-admin', cur.address, prev.admin, cur.admin);
  if (bothSet(prev.allocationAdmin, cur.allocationAdmin))
    control(emit, 'allocation-admin', cur.address, prev.allocationAdmin, cur.allocationAdmin);
  // The API gives no dated daily series with the snapshot, so the two readings are compared.
  const from = prev.tokensPerShare;
  const to = cur.tokensPerShare;
  if (bothSet(from, to) && from > 0 && to! > 0 && to! < from * (1 - SHARE_PRICE_DROP_MIN))
    emit('share-price-drop', '', {
      from,
      to: to!,
      changePct: ((to! - from) / from) * 100,
      fromAt: pair.prevAt.toISOString(),
      toAt: pair.at.toISOString(),
    });
  return out;
}

/** A list as one line of text for a setting-change; order does not count as a change. */
const listValue = (xs: readonly (string | number)[]) =>
  [...new Set(xs.map(String))].toSorted().join(', ') || 'none';

export function diffUpshiftVault(pair: SnapshotPair<UpshiftVault>): ProductEventDraft[] {
  const { prev, cur } = pair;
  const { out, emit } = collector(pair, {
    slug: upshiftVaultSlug(cur.chainId, cur.address),
    chainId: cur.chainId,
    address: cur.address,
    source: 'upshift-api',
  });
  // An empty list is "not named", which a partial answer also gives: only a move between two
  // named lists is a change.
  if (prev.strategists.length > 0 && cur.strategists.length > 0) {
    const a = listValue(prev.strategists);
    const b = listValue(cur.strategists);
    if (a !== b) emit('curator-change', '', { from: { id: a, name: a }, to: { id: b, name: b } });
  }
  flag(
    emit,
    'instant-redemption-paused',
    'Instant redemption pause (RWA)',
    prev.instantRedeem?.paused,
    cur.instantRedeem?.paused,
  );
  if (
    bothSet(prev.withdrawalMarginSec, cur.withdrawalMarginSec) &&
    prev.withdrawalMarginSec !== cur.withdrawalMarginSec
  )
    emit('setting-change', 'withdrawal-buffer', {
      setting: 'withdrawal-buffer',
      label: 'Display buffer on the withdrawal period',
      from: prev.withdrawalMarginSec,
      to: cur.withdrawalMarginSec,
      unit: 'seconds',
    });
  flag(emit, 'kyc-required', 'KYC requirement', prev.requiresKyc, cur.requiresKyc);
  // Contract reads (EVM vaults on chains we read): compared only when both runs read the vault.
  const a = prev.onchain;
  const b = cur.onchain;
  if (a && b) {
    const target = {
      slug: upshiftVaultSlug(cur.chainId, cur.address),
      chainId: cur.chainId,
      address: cur.address,
      source: 'onchain-snapshot',
    } as const;
    const chain = collector(pair, target);
    flag(chain.emit, 'deposits-paused', 'Deposits paused', a.depositsPaused, b.depositsPaused);
    flag(
      chain.emit,
      'withdrawals-paused',
      'Withdrawals paused',
      a.withdrawalsPaused,
      b.withdrawalsPaused,
    );
    if (bothSet(a.lagSeconds, b.lagSeconds) && a.lagSeconds !== b.lagSeconds)
      chain.emit('setting-change', 'withdrawal-lag', {
        setting: 'withdrawal-lag',
        label: 'Withdrawal period (lagDuration)',
        from: a.lagSeconds,
        to: b.lagSeconds,
        unit: 'seconds',
      });
    if (a.fees && b.fees) {
      if (bothSet(a.fees.management, b.fees.management))
        fee(chain.emit, 'management', a.fees.management, b.fees.management);
      if (bothSet(a.fees.performance, b.fees.performance))
        fee(chain.emit, 'performance', a.fees.performance, b.fees.performance);
      if (bothSet(a.fees.withdrawal, b.fees.withdrawal))
        fee(chain.emit, 'withdrawal', a.fees.withdrawal, b.fees.withdrawal);
    }
    if (bothSet(a.depositCap, b.depositCap) && !sameAmount(a.depositCap, b.depositCap))
      chain.emit('limit-change', 'deposit-cap', {
        limit: 'deposit-cap',
        from: a.depositCap,
        to: b.depositCap,
        assetSymbol: b.asset.symbol ?? '',
      });
    out.push(...chain.out);
    // The daily share price, as for Nest and Ember: the NAV threshold, as most of these vaults
    // carry an operator-reported valuation.
    const since = pair.at.getTime() - DAILY_HISTORY_MS;
    out.push(
      ...dailySharePriceDrops(
        b.history.filter(([t]) => t >= since),
        target,
        NAV_DROP_MIN,
      ),
    );
  }
  return out;
}

/** Nest's API keys that are not the chain's name. */
const NEST_KEY_NAME: Record<string, string> = { mainnet: 'Ethereum', bsc: 'BNB Chain' };
const NEST_CHAIN_NAME = new Map<number, string>([
  ...Object.entries(NEST_CHAIN_KEYS).map(
    ([key, id]) => [id, NEST_KEY_NAME[key] ?? key[0]!.toUpperCase() + key.slice(1)] as const,
  ),
  [SOLANA_CHAIN_ID, 'Solana'],
]);
const chainName = (id: number) => NEST_CHAIN_NAME.get(id) ?? `chain ${id}`;
const ratioText = (r: number) => `${formatNumber(r * 100)}%`;

export function diffNestVault(pair: SnapshotPair<NestVault>): ProductEventDraft[] {
  const { prev, cur } = pair;
  const target = {
    slug: nestVaultSlug(cur.slug),
    chainId: PLUME_CHAIN_ID,
    address: cur.address,
    source: 'nest-api',
  } as const;
  const { out, emit } = collector(pair, target);
  // The accountant and teller are found on Plume since round 2 (`onchain` on both snapshots).
  const contracts =
    prev.onchain && cur.onchain
      ? collector(pair, { ...target, source: 'onchain-snapshot' } as const)
      : { out, emit };
  if (bothSet(prev.accountant, cur.accountant))
    control(contracts.emit, 'accountant', cur.address, prev.accountant, cur.accountant);
  if (bothSet(prev.teller, cur.teller))
    control(contracts.emit, 'teller', cur.address, prev.teller, cur.teller);
  if (contracts.out !== out) out.push(...contracts.out);
  for (const [setting, label, from, to] of [
    ['chains', 'Chains', prev.chains.map(chainName), cur.chains.map(chainName)],
    ['deposit-assets', 'Accepted deposit assets', prev.depositAssets, cur.depositAssets],
  ] as const) {
    if (from.length === 0 || to.length === 0) continue;
    const a = listValue(from);
    const b = listValue(to);
    if (a !== b) emit('setting-change', setting, { setting, label, from: a, to: b });
  }
  if (bothSet(prev.targetApy, cur.targetApy) && !sameRatio(prev.targetApy, cur.targetApy))
    emit('setting-change', 'target-apy', {
      setting: 'target-apy',
      label: 'Target APY',
      from: ratioText(prev.targetApy),
      to: ratioText(cur.targetApy!),
    });
  // Read on Plume (both snapshots carry `onchain`): fees and pause flags.
  const onchainTarget = { ...target, source: 'onchain-snapshot' } as const;
  const a = prev.onchain;
  const b = cur.onchain;
  if (a && b) {
    const chain = collector(pair, onchainTarget);
    if (bothSet(a.managementFee, b.managementFee))
      fee(chain.emit, 'management', a.managementFee, b.managementFee);
    if (bothSet(a.performanceFee, b.performanceFee))
      fee(chain.emit, 'performance', a.performanceFee, b.performanceFee);
    flag(
      chain.emit,
      'accountant-paused',
      'Accountant paused',
      a.accountantPaused,
      b.accountantPaused,
    );
    flag(chain.emit, 'teller-paused', 'Teller paused', a.tellerPaused, b.tellerPaused);
    out.push(...chain.out);
  }
  const since = pair.at.getTime() - DAILY_HISTORY_MS;
  // Daily prices from the accountant's rate updates on Plume, else from Nest's API.
  const onchainFrom = cur.historyOnchainFrom ?? Number.POSITIVE_INFINITY;
  out.push(
    ...dailySharePriceDrops(
      cur.history.filter(([t]) => t >= since),
      since >= onchainFrom ? onchainTarget : target,
      NAV_DROP_MIN,
    ),
  );
  return out;
}

const EMBER_CHAIN_NAME = new Map<number, string>(
  Object.entries(EMBER_CHAIN_KEYS).map(([key, id]) => [
    id,
    key === 'bsc' ? 'BNB Chain' : key[0]!.toUpperCase() + key.slice(1),
  ]),
);
const yesNo = (b: boolean) => (b ? 'yes' : 'no');

export function diffEmberVault(pair: SnapshotPair<EmberVault>): ProductEventDraft[] {
  const { prev, cur } = pair;
  const main = cur.chains[0];
  if (!main) return [];
  const target = {
    slug: emberVaultSlug(cur.symbol),
    chainId: main.chainId,
    address: main.address,
    source: 'ember-api',
  } as const;
  const { out, emit } = collector(pair, target);
  if (bothSet(prev.performanceFee, cur.performanceFee))
    fee(emit, 'performance', prev.performanceFee, cur.performanceFee);
  if (bothSet(prev.managementFee, cur.managementFee))
    fee(emit, 'management', prev.managementFee, cur.managementFee);
  if (bothSet(prev.redemptionFee, cur.redemptionFee))
    fee(emit, 'exit', prev.redemptionFee, cur.redemptionFee);
  // An empty list is "not named", as for Upshift: only a move between two named lists counts.
  if (prev.managers.length > 0 && cur.managers.length > 0) {
    const a = listValue(prev.managers);
    const b = listValue(cur.managers);
    if (a !== b) emit('curator-change', '', { from: { id: a, name: a }, to: { id: b, name: b } });
  }
  const text = (setting: string, label: string, from: string | null, to: string | null) => {
    if (bothSet(from, to) && from !== to)
      emit('setting-change', setting, { setting, label, from, to: to! });
  };
  const chain = (id: number) => EMBER_CHAIN_NAME.get(id) ?? `chain ${id}`;
  text(
    'chains',
    'Chains',
    listValue(prev.chains.map((c) => chain(c.chainId))),
    listValue(cur.chains.map((c) => chain(c.chainId))),
  );
  const before = byKey(prev.chains, (c) => String(c.chainId));
  for (const c of cur.chains) {
    const was = before.get(String(c.chainId));
    if (!was) continue;
    const on = chain(c.chainId);
    text(`status-${c.chainId}`, `State on ${on}`, was.status, c.status);
    if (was.onchain && c.onchain) {
      // The contract's own pause flags, as read on-chain.
      const read = collector(pair, {
        ...target,
        chainId: c.chainId,
        address: c.address,
        subject: on,
        source: 'onchain-snapshot',
      });
      flag(
        read.emit,
        `deposits-paused-${c.chainId}`,
        `Deposits paused on ${on}`,
        was.onchain.depositsPaused,
        c.onchain.depositsPaused,
      );
      flag(
        read.emit,
        `withdrawals-paused-${c.chainId}`,
        `Withdrawals paused on ${on}`,
        was.onchain.withdrawalsPaused,
        c.onchain.withdrawalsPaused,
      );
      out.push(...read.out);
    }
    if (bothSet(was.cap, c.cap) && !sameAmount(was.cap, c.cap)) {
      // The cap belongs to one chain's contract: the event names the chain and carries its address.
      const cap = collector(pair, {
        ...target,
        chainId: c.chainId,
        address: c.address,
        subject: on,
      });
      cap.emit('limit-change', `deposit-cap:${c.chainId}`, {
        limit: 'deposit-cap',
        from: was.cap,
        to: c.cap,
        assetSymbol: cur.deposit.symbol,
      });
      out.push(...cap.out);
    }
  }
  const period = (v: EmberVault) =>
    v.withdrawalText ?? (v.withdrawalDays === null ? null : `${v.withdrawalDays} days`);
  text('withdrawal-period', 'Withdrawal period', period(prev), period(cur));
  text('private', 'Private vault', yesNo(prev.isPrivate), yesNo(cur.isPrivate));
  text('deprecated', 'Deprecated', yesNo(prev.deprecated), yesNo(cur.deprecated));
  text(
    'withdrawals-disabled',
    'Withdrawals disabled',
    yesNo(prev.withdrawalsDisabled),
    yesNo(cur.withdrawalsDisabled),
  );
  if (bothSet(prev.targetApy, cur.targetApy) && !sameRatio(prev.targetApy, cur.targetApy))
    text('target-apy', 'Target APY', ratioText(prev.targetApy), ratioText(cur.targetApy!));
  const since = pair.at.getTime() - DAILY_HISTORY_MS;
  out.push(
    ...dailySharePriceDrops(
      cur.history.filter(([t]) => t >= since),
      target,
      NAV_DROP_MIN,
    ),
  );
  return out;
}

export function diffParetoVault(pair: SnapshotPair<ParetoVault>): ProductEventDraft[] {
  const { prev, cur } = pair;
  const target = {
    slug: cur.slug,
    chainId: cur.chainId,
    address: cur.address,
    source: 'onchain-snapshot',
  } as const;
  const { out, emit } = collector(pair, target);
  // paused() is true while an epoch runs and says nothing: only the borrower default flag is a state.
  if (typeof prev.defaulted === 'boolean' && typeof cur.defaulted === 'boolean')
    if (prev.defaulted !== cur.defaulted)
      emit('state-change', 'defaulted', {
        from: prev.defaulted ? 'defaulted' : 'not defaulted',
        to: cur.defaulted ? 'defaulted' : 'not defaulted',
      });
  if (bothSet(prev.performanceFee, cur.performanceFee))
    fee(emit, 'performance', prev.performanceFee, cur.performanceFee);
  if (bothSet(prev.managementFee, cur.managementFee))
    fee(emit, 'management', prev.managementFee, cur.managementFee);
  // A limit of none is null: a move between none and a number counts, an unread value does not.
  if (prev.limit !== cur.limit && !sameAmount(prev.limit, cur.limit))
    emit('limit-change', 'deposit-cap', {
      limit: 'deposit-cap',
      from: prev.limit,
      to: cur.limit,
      assetSymbol: cur.asset.symbol,
    });
  const text = (setting: string, label: string, from: string | null, to: string | null) => {
    if (bothSet(from, to) && from !== to)
      emit('setting-change', setting, { setting, label, from, to });
  };
  text(
    'early-exit',
    'Early exit after a rate drop',
    prev.earlyExit ? yesNo(prev.earlyExit.enabled) : null,
    cur.earlyExit ? yesNo(cur.earlyExit.enabled) : null,
  );
  text(
    'mid-epoch-deposits',
    'Deposits while an epoch runs',
    prev.midEpochDeposits === null ? null : yesNo(prev.midEpochDeposits),
    cur.midEpochDeposits === null ? null : yesNo(cur.midEpochDeposits),
  );
  // The wallet check contract: a move to or from none (null) is a change of who can deposit.
  text(
    'wallet-check',
    'Wallet check contract',
    prev.wallet.keyring ?? 'none',
    cur.wallet.keyring ?? 'none',
  );
  const since = pair.at.getTime() - DAILY_HISTORY_MS;
  out.push(
    ...dailySharePriceDrops(
      cur.history.filter(([t]) => t >= since),
      target,
      NAV_DROP_MIN,
    ),
  );
  return out;
}

/**
 * A Wildcat market between two hourly reads. Watched: the rate the borrower set, the reserve ratio,
 * the penalty rate and grace period, the withdrawal cycle, the protocol fee, the deposit cap, who
 * can deposit, and whether the market is delinquent or closed. The scale factor only grows, so a
 * share price drop cannot occur and is not watched.
 */
export function diffWildcatMarket(pair: SnapshotPair<WildcatMarket>): ProductEventDraft[] {
  const { prev, cur } = pair;
  const target = {
    slug: wildcatSlug(cur.chainId, cur.address),
    chainId: cur.chainId,
    address: cur.address,
    source: 'wildcat-onchain',
  } as const;
  const { out, emit } = collector(pair, target);
  const setting = (
    key: string,
    label: string,
    from: string | number | null,
    to: string | number | null,
  ) => {
    if (bothSet(from, to) && from !== to)
      emit('setting-change', key, { setting: key, label, from, to });
  };
  const yes = (b: boolean) => (b ? 'yes' : 'no');
  if (!sameRatio(prev.apr, cur.apr))
    setting('apr', 'Annual rate set by the borrower', ratioText(prev.apr), ratioText(cur.apr));
  if (!sameRatio(prev.reserveRatio, cur.reserveRatio))
    setting(
      'reserve-ratio',
      'Reserve ratio',
      ratioText(prev.reserveRatio),
      ratioText(cur.reserveRatio),
    );
  if (!sameRatio(prev.delinquencyFee, cur.delinquencyFee))
    setting(
      'penalty-rate',
      'Penalty rate',
      ratioText(prev.delinquencyFee),
      ratioText(cur.delinquencyFee),
    );
  fee(emit, 'protocol', prev.protocolFee, cur.protocolFee);
  if (prev.graceSeconds !== cur.graceSeconds)
    emit('setting-change', 'grace-period', {
      setting: 'grace-period',
      label: 'Grace period',
      from: prev.graceSeconds,
      to: cur.graceSeconds,
      unit: 'seconds',
    });
  if (prev.withdrawalCycleSeconds !== cur.withdrawalCycleSeconds)
    emit('setting-change', 'withdrawal-cycle', {
      setting: 'withdrawal-cycle',
      label: 'Withdrawal cycle',
      from: prev.withdrawalCycleSeconds,
      to: cur.withdrawalCycleSeconds,
      unit: 'seconds',
    });
  if (!sameAmount(prev.capacity, cur.capacity))
    emit('limit-change', 'deposit-cap', {
      limit: 'deposit-cap',
      from: prev.capacity,
      to: cur.capacity,
      assetSymbol: cur.asset.symbol,
    });
  if (prev.isDelinquent !== cur.isDelinquent)
    setting('delinquent', 'Delinquent', yes(prev.isDelinquent), yes(cur.isDelinquent));
  if (prev.isClosed !== cur.isClosed)
    setting('closed', 'Market closed', yes(prev.isClosed), yes(cur.isClosed));
  if (bothSet(prev.access.mode, cur.access.mode))
    setting('access', 'Who can deposit', prev.access.mode, cur.access.mode);
  return out;
}

export function diffConcreteVault(pair: SnapshotPair<ConcreteVault>): ProductEventDraft[] {
  const { prev, cur } = pair;
  const target = {
    slug: cur.slug,
    chainId: cur.chainId,
    address: cur.address,
    source: 'onchain-snapshot',
  } as const;
  const { out, emit } = collector(pair, target);
  if (
    typeof prev.paused === 'boolean' &&
    typeof cur.paused === 'boolean' &&
    prev.paused !== cur.paused
  )
    emit('state-change', 'paused', {
      from: prev.paused ? 'paused' : 'not paused',
      to: cur.paused ? 'paused' : 'not paused',
    });
  if (bothSet(prev.performanceFee, cur.performanceFee))
    fee(emit, 'performance', prev.performanceFee, cur.performanceFee);
  if (bothSet(prev.managementFee, cur.managementFee))
    fee(emit, 'management', prev.managementFee, cur.managementFee);
  // Deposit limit: a move between none (null) and a number counts, an unread value does not.
  const a = prev.limits;
  const b = cur.limits;
  if (
    a.depositUnlimited !== null &&
    b.depositUnlimited !== null &&
    (a.depositUnlimited !== b.depositUnlimited || !sameAmount(a.depositMax, b.depositMax))
  )
    emit('limit-change', 'deposit-cap', {
      limit: 'deposit-cap',
      from: a.depositUnlimited ? null : a.depositMax,
      to: b.depositUnlimited ? null : b.depositMax,
      assetSymbol: cur.asset.symbol,
    });
  const text = (setting: string, label: string, from: string | null, to: string | null) => {
    if (bothSet(from, to) && from !== to)
      emit('setting-change', setting, { setting, label, from, to });
  };
  text('deposit-access', 'Who can deposit', prev.access.state, cur.access.state);
  text(
    'deposit-hook',
    'Deposit hook contract',
    prev.hooks ? (prev.hooks.target ?? 'none') : null,
    cur.hooks ? (cur.hooks.target ?? 'none') : null,
  );
  text(
    'withdrawal-queue',
    'Withdrawal queue',
    prev.exit.queueActive === null ? null : yesNo(prev.exit.queueActive),
    cur.exit.queueActive === null ? null : yesNo(cur.exit.queueActive),
  );
  text(
    'accounting-expired',
    'Strategy accounting expired',
    yesNo(prev.accountingExpired),
    yesNo(cur.accountingExpired),
  );
  const since = pair.at.getTime() - DAILY_HISTORY_MS;
  out.push(
    ...dailySharePriceDrops(
      cur.history.filter(([t]) => t >= since),
      target,
      NAV_DROP_MIN,
    ),
  );
  return out;
}

/**
 * A Royco tranche of Blockhouse's vault, with the market it is part of: pause flags (tranche,
 * market, EntryPoint), the market state, requests on or off, the request delays, the minimum
 * junior coverage and daily NAV drops. Coverage itself moves with every deposit: not an event.
 */
export function diffRoycoTranche(
  pair: SnapshotPair<RoycoTranche & { market: RoycoMarket | null }>,
): ProductEventDraft[] {
  const { prev, cur } = pair;
  const target = {
    slug: cur.slug,
    chainId: cur.chainId,
    address: cur.address,
    source: 'onchain-snapshot',
  } as const;
  const { out, emit } = collector(pair, target);
  const paused = (key: string, a: boolean | null | undefined, b: boolean | null | undefined) => {
    if (typeof a === 'boolean' && typeof b === 'boolean' && a !== b)
      emit('state-change', key, {
        from: a ? 'paused' : 'not paused',
        to: b ? 'paused' : 'not paused',
      });
  };
  paused('paused', prev.paused, cur.paused);
  paused('market-paused', prev.market?.paused, cur.market?.paused);
  paused('entrypoint-paused', prev.market?.entryPointPaused, cur.market?.entryPointPaused);
  const stale = (v: boolean | null | undefined) =>
    v === true ? 'refused as stale' : v === false ? 'accepted' : null;
  const [fromStale, toStale] = [stale(prev.market?.priceStale), stale(cur.market?.priceStale)];
  if (fromStale && toStale && fromStale !== toStale)
    emit('state-change', 'oracle-price', { from: fromStale, to: toStale });
  const text = (setting: string, label: string, from: string | null, to: string | null) => {
    if (bothSet(from, to) && from !== to)
      emit('setting-change', setting, { setting, label, from, to });
  };
  const num = (v: number | null | undefined) => (v == null ? null : String(v));
  text('market-state', 'Market state', num(prev.market?.state), num(cur.market?.state));
  text(
    'requests',
    'Deposit and redemption requests',
    prev.requests ? yesNo(prev.requests.enabled) : null,
    cur.requests ? yesNo(cur.requests.enabled) : null,
  );
  text(
    'redemption-delay',
    'Redemption delay (seconds)',
    num(prev.requests?.redemptionDelaySec),
    num(cur.requests?.redemptionDelaySec),
  );
  text(
    'deposit-delay',
    'Deposit delay (seconds)',
    num(prev.requests?.depositDelaySec),
    num(cur.requests?.depositDelaySec),
  );
  text(
    'min-coverage',
    'Minimum junior coverage',
    num(prev.market?.minCoverage),
    num(cur.market?.minCoverage),
  );
  const since = pair.at.getTime() - DAILY_HISTORY_MS;
  out.push(
    ...dailySharePriceDrops(
      cur.history.filter(([t]) => t >= since),
      target,
      NAV_DROP_MIN,
    ),
  );
  return out;
}

export function diffOnchainProduct(pair: SnapshotPair<OnchainReading>): ProductEventDraft[] {
  const { prev, cur } = pair;
  const target = {
    slug: cur.key,
    chainId: cur.chainId,
    address: cur.address,
    source: 'onchain-snapshot',
  } as const;
  const { out, emit } = collector(pair, target);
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
  // Only a rate governance sets (ssr, vsr) is a setting; Fluid's supply rate moves by itself.
  if (
    onchainProduct(cur.key)?.rate &&
    prev.currentRate &&
    cur.currentRate &&
    Math.abs(prev.currentRate.value - cur.currentRate.value) > RATE_EPS
  )
    emit('setting-change', 'rate', {
      setting: 'rate',
      // "Sky Savings Rate (ssr), set by Sky governance": the title needs the name only.
      label: cur.currentRate.label.split(',')[0]!,
      from: ratioText(prev.currentRate.value),
      to: ratioText(cur.currentRate.value),
    });
  if (typeof prev.paused === 'boolean' && typeof cur.paused === 'boolean')
    if (prev.paused !== cur.paused)
      emit(cur.paused ? 'paused' : 'unpaused', '', { scope: 'vault', contract: cur.address });
  const since = pair.at.getTime() - DAILY_HISTORY_MS;
  out.push(
    ...dailySharePriceDrops(
      cur.history.filter((p) => p.t >= since).map((p) => [p.t, p.nav] as const),
      target,
      // A lending or savings token only falls on a loss; a fund's NAV also falls with the market.
      onchainProduct(cur.key)?.price.kind === 'erc4626' ? SHARE_PRICE_DROP_MIN : NAV_DROP_MIN,
    ),
  );
  return out;
}

/* ------------------------------------------------------------------------------------------ *
 * Curvance markets
 * ------------------------------------------------------------------------------------------ */

/** Event slug of a Curvance cToken. Not `curvance-…`: that prefix belongs to the Earn vault product. */
export const curvanceMarketSlug = (chainId: number, token: string) =>
  `curvancemarket-${chainId}-${token.toLowerCase()}`;

export function diffCurvanceMarket(
  pair: SnapshotPair<CurvanceMarket>,
  chainId: number,
): ProductEventDraft[] {
  const { prev, cur } = pair;
  const out: ProductEventDraft[] = [];
  const before = new Map(prev.tokens.map((t) => [t.address.toLowerCase(), t]));
  for (const t of cur.tokens) {
    const was = before.get(t.address.toLowerCase());
    if (!was) continue;
    const { out: drafts, emit } = collector(pair, {
      slug: curvanceMarketSlug(chainId, t.address),
      chainId,
      address: t.address.toLowerCase(),
      source: 'onchain-snapshot',
      subject: `${t.asset.symbol} in the ${cur.name} market`,
    });
    for (const [limit, from, to] of [
      ['supply-cap', was.collateralCap, t.collateralCap],
      ['borrow-cap', was.debtCap, t.debtCap],
    ] as const) {
      if (!sameAmount(from, to))
        emit('limit-change', limit, { limit, from, to, assetSymbol: t.asset.symbol });
    }
    // Risk limits are set per token as collateral: they move when governance sets them.
    for (const [param, from, to] of [
      ['ltv', was.maxLtv, t.maxLtv],
      ['liquidation-threshold', was.liquidationLtv, t.liquidationLtv],
      ['liquidation-bonus', was.liquidationBonus, t.liquidationBonus],
    ] as const) {
      if (bothSet(from, to)) risk(emit, param, from, to);
    }
    if (bothSet(was.interestFee, t.interestFee))
      fee(emit, 'reserve-factor', was.interestFee, t.interestFee);
    flag(emit, 'deposits', 'Deposits', !was.mintPaused, !t.mintPaused);
    flag(
      emit,
      'collateral-posts',
      'Posting as collateral',
      !was.collateralizationPaused,
      !t.collateralizationPaused,
    );
    flag(emit, 'borrowing', 'Borrowing', !was.borrowPaused, !t.borrowPaused);
    out.push(...drafts);
  }
  // The market manager's switches apply to both tokens: one event per market, on the first token.
  const first = cur.tokens[0];
  if (first) {
    const { out: drafts, emit } = collector(pair, {
      slug: curvanceMarketSlug(chainId, first.address),
      chainId,
      address: first.address.toLowerCase(),
      source: 'onchain-snapshot',
      subject: `${cur.name} market`,
    });
    flag(emit, 'redemptions', 'Redemptions', !prev.redeemPaused, !cur.redeemPaused);
    flag(emit, 'liquidations', 'Liquidations', !prev.liquidationPaused, !cur.liquidationPaused);
    flag(emit, 'transfers', 'Transfers', !prev.transferPaused, !cur.transferPaused);
    out.push(...drafts);
  }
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
  } else if (source === KAMINO_VAULTS_SOURCE) {
    const a = kaminoSnapshotSchema.safeParse(prev.payload);
    const b = kaminoSnapshotSchema.safeParse(cur.payload);
    if (!a.success || !b.success) return null;
    const before = byKey(a.data.vaults, (v) => v.address);
    for (const v of b.data.vaults) {
      const was = before.get(v.address);
      if (was) out.push(...diffKaminoVault(pairs(was, v)));
    }
  } else if (source === UPSHIFT_VAULTS_SOURCE) {
    const a = upshiftSnapshotSchema.safeParse(prev.payload);
    const b = upshiftSnapshotSchema.safeParse(cur.payload);
    if (!a.success || !b.success) return null;
    const before = byKey(a.data.vaults, (v) => `${v.chainId}:${v.address}`);
    for (const v of b.data.vaults) {
      const was = before.get(`${v.chainId}:${v.address}`);
      if (was) out.push(...diffUpshiftVault(pairs(was, v)));
    }
  } else if (source === NEST_VAULTS_SOURCE) {
    const a = nestSnapshotSchema.safeParse(prev.payload);
    const b = nestSnapshotSchema.safeParse(cur.payload);
    if (!a.success || !b.success) return null;
    const before = byKey(a.data.vaults, (v) => v.slug);
    for (const v of b.data.vaults) {
      const was = before.get(v.slug);
      if (was) out.push(...diffNestVault(pairs(was, v)));
    }
  } else if (source === EMBER_VAULTS_SOURCE) {
    const a = emberSnapshotSchema.safeParse(prev.payload);
    const b = emberSnapshotSchema.safeParse(cur.payload);
    if (!a.success || !b.success) return null;
    const before = byKey(a.data.vaults, (v) => v.id);
    for (const v of b.data.vaults) {
      const was = before.get(v.id);
      if (was) out.push(...diffEmberVault(pairs(was, v)));
    }
  } else if (source === PARETO_VAULTS_SOURCE) {
    const a = paretoSnapshotSchema.safeParse(prev.payload);
    const b = paretoSnapshotSchema.safeParse(cur.payload);
    if (!a.success || !b.success) return null;
    const before = byKey(a.data.vaults, (v) => v.key);
    for (const v of b.data.vaults) {
      const was = before.get(v.key);
      if (was) out.push(...diffParetoVault(pairs(was, v)));
    }
  } else if (source === WILDCAT_MARKETS_SOURCE) {
    const a = wildcatSnapshotSchema.safeParse(prev.payload);
    const b = wildcatSnapshotSchema.safeParse(cur.payload);
    if (!a.success || !b.success) return null;
    const before = byKey(a.data.markets, (m) => `${m.chainId}:${m.address}`);
    for (const m of b.data.markets) {
      const was = before.get(`${m.chainId}:${m.address}`);
      if (was) out.push(...diffWildcatMarket(pairs(was, m)));
    }
  } else if (source === BLOCKHOUSE_VAULTS_SOURCE) {
    const a = blockhouseSnapshotSchema.safeParse(prev.payload);
    const b = blockhouseSnapshotSchema.safeParse(cur.payload);
    if (!a.success || !b.success) return null;
    // The Bedrock vault is a Pareto vault: the Pareto diff, under its own slug.
    if (a.data.base && b.data.base) out.push(...diffParetoVault(pairs(a.data.base, b.data.base)));
    const before = byKey(a.data.tranches, (t) => t.key);
    for (const t of b.data.tranches) {
      const was = before.get(t.key);
      if (was)
        out.push(
          ...diffRoycoTranche(
            pairs({ ...was, market: a.data.market }, { ...t, market: b.data.market }),
          ),
        );
    }
  } else if (source === CONCRETE_VAULTS_SOURCE) {
    const a = concreteSnapshotSchema.safeParse(prev.payload);
    const b = concreteSnapshotSchema.safeParse(cur.payload);
    if (!a.success || !b.success) return null;
    const before = byKey(a.data.vaults, (v) => v.key);
    for (const v of b.data.vaults) {
      const was = before.get(v.key);
      if (was) out.push(...diffConcreteVault(pairs(was, v)));
    }
  } else if (source === ONCHAIN_VAULTS_SOURCE) {
    const a = onchainSnapshotSchema.safeParse(prev.payload);
    const b = onchainSnapshotSchema.safeParse(cur.payload);
    if (!a.success || !b.success) return null;
    const before = byKey(a.data.products, (p) => p.key);
    for (const p of b.data.products) {
      const was = before.get(p.key);
      if (was) out.push(...diffOnchainProduct(pairs(was, p)));
    }
  } else if (source === CURVANCE_MARKETS_SOURCE) {
    const a = curvanceSnapshotSchema.safeParse(prev.payload);
    const b = curvanceSnapshotSchema.safeParse(cur.payload);
    if (!a.success || !b.success) return null;
    const before = byKey(a.data.markets, (m) => m.manager.toLowerCase());
    // A market carried forward after a failed read is the same object twice: no change in it.
    for (const m of b.data.markets) {
      const was = before.get(m.manager.toLowerCase());
      if (was) out.push(...diffCurvanceMarket(pairs(was, m), b.data.chainId));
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
