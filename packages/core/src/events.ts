import { z } from 'zod';
import type { AccountableLoan } from './accountable';
import { performanceFeeToRatio } from './accountable';
import { morphoVaultSlug, type MorphoVault, type MorphoVaultAllocation } from './morpho-vaults';

/**
 * Product events: an append-only log of incidents and changes per product (table product_events).
 * Everything here is pure: the `derive` pipeline feeds snapshots and logs in and writes the drafts
 * out. Titles are plain English, sentence case, no hype.
 *
 * Coverage, so the web can label events honestly:
 * - source `on-chain`: complete from the contract's registry start_block (details.coverageFromBlock).
 * - source `accountable-api`: only changes seen between two hourly snapshots, so "tracked since the
 *   first snapshot". details.observedBetween holds the two snapshot times the change falls between.
 * - source `morpho-api`: same as the Accountable API, except share-price-drop, which comes from
 *   the vault's 90-day daily history and so reaches back up to 90 days before the first snapshot.
 *   Morpho vault rows read on-chain (with `roles`) give the same changes with source `on-chain`.
 */

/**
 * incident: curated and documented by a source (only `curated` events); change: a fact that
 * changed; detected: found by an automatic rule and not verified by anyone. Rules never publish
 * incidents.
 */
export const EVENT_CATEGORIES = ['incident', 'change', 'detected'] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export const EVENT_KINDS = [
  'nav-drop',
  'share-price-drop',
  'apy-drop',
  'paused',
  'unpaused',
  'config-change',
  'state-change',
  'capacity-change',
  'fee-change',
  'timelock-change',
  'curator-change',
  'market-added',
  'market-removed',
  'cap-change',
  'limit-change',
  'risk-param-change',
  'setting-change',
  'control-change',
  'implementation-change',
  'safe-change',
  'frozen',
  'unfrozen',
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const EVENT_SOURCES = [
  'on-chain',
  'accountable-api',
  'morpho-api',
  'curated',
  'lagoon-api',
  'euler-api',
  'kamino-api',
  'upshift-api',
  'nest-api',
  'ember-api',
  'onchain-snapshot',
  'contract-facts',
  'wildcat-onchain',
] as const;
export type EventSource = (typeof EVENT_SOURCES)[number];

export interface EventCoverage {
  /** Short label for the source, as the web shows it. */
  label: string;
  /**
   * complete = every change since `from` is in the log; between-snapshots = only changes visible
   * between two stored snapshots; curated = hand-maintained.
   */
  basis: 'complete' | 'between-snapshots' | 'curated';
  /** One sentence on how a change gets into the log. */
  method: string;
}

/** How each source gets its events, so the UI can say what is and is not covered. */
export const EVENT_COVERAGE: Record<EventSource, EventCoverage> = {
  'on-chain': {
    label: 'On-chain logs',
    basis: 'complete',
    method: 'Decoded contract logs from the source start block.',
  },
  'accountable-api': {
    label: 'Accountable API',
    basis: 'between-snapshots',
    method: 'Difference between two hourly snapshots of the Accountable API.',
  },
  'morpho-api': {
    label: 'Morpho API',
    basis: 'between-snapshots',
    method: 'Difference between two hourly snapshots of the Morpho API.',
  },
  curated: {
    label: 'Curated',
    basis: 'curated',
    method: 'Entered by hand from a cited public source.',
  },
  'lagoon-api': {
    label: 'Lagoon API',
    basis: 'between-snapshots',
    method: 'Difference between two hourly snapshots of the Lagoon app API.',
  },
  'euler-api': {
    label: 'Euler API',
    basis: 'between-snapshots',
    method: 'Difference between two hourly snapshots of the Euler data API.',
  },
  'kamino-api': {
    label: 'Kamino API',
    basis: 'between-snapshots',
    method: 'Difference between two stored snapshots of the Kamino API.',
  },
  'upshift-api': {
    label: 'Upshift API',
    basis: 'between-snapshots',
    method: 'Difference between two stored snapshots of the Upshift API.',
  },
  'nest-api': {
    label: 'Nest API',
    basis: 'between-snapshots',
    method: 'Difference between two stored snapshots of the Nest API.',
  },
  'ember-api': {
    label: 'Ember API',
    basis: 'between-snapshots',
    method: 'Difference between two stored snapshots of the Ember API.',
  },
  'wildcat-onchain': {
    label: 'Wildcat contracts',
    basis: 'between-snapshots',
    method: 'Difference between two hourly reads of the Wildcat market contracts.',
  },
  'onchain-snapshot': {
    label: 'On-chain reads',
    basis: 'between-snapshots',
    method: 'Difference between two hourly snapshots of values read from the chain.',
  },
  'contract-facts': {
    label: 'Contract checks',
    basis: 'between-snapshots',
    method: 'Difference between two six-hourly contract checks (owner, implementation, Safe).',
  },
};

/** Share price falls read from a provider's daily history, as `tracks` words them. */
const DAILY_DROPS = 'share price drops of more than 0.01% in 90 days of daily history';
/** The same for funds whose NAV follows the market (NAV_DROP_INCIDENT_PCT). */
const DAILY_NAV_DROPS = 'share price drops of more than 0.25% in 90 days of daily history';

/** What the change log watches per provider. Fields not listed here are not tracked. */
export const PROVIDER_EVENT_COVERAGE: Record<string, { sources: EventSource[]; tracks: string[] }> =
  {
    midas: {
      sources: ['on-chain'],
      tracks: ['NAV drops', 'pauses', 'minimum amount, instant fee and daily limit'],
    },
    accountable: {
      sources: ['accountable-api'],
      tracks: ['pause state', 'loan state', 'capacity', 'performance fee', 'net APY drops'],
    },
    morpho: {
      sources: ['on-chain', 'morpho-api'],
      tracks: [
        'performance and management fee',
        'timelock',
        'curator',
        'markets added and removed',
        'market supply caps',
        'share price drops',
      ],
    },
    lagoon: {
      sources: ['onchain-snapshot', 'lagoon-api'],
      tracks: [
        'management, performance, protocol, entry and exit fees',
        'vault state and pause',
        'whitelist',
        'async-only mode',
        'owner',
        'curators',
        'contract version',
      ],
    },
    euler: {
      sources: ['onchain-snapshot', 'euler-api'],
      tracks: [
        'governor',
        'supply and borrow caps',
        'accepted collateral and LTVs',
        'interest fee',
        'interest rate model',
        'hooks',
        'liquidation discount and bad debt socialisation',
      ],
    },
    atoma: {
      sources: ['onchain-snapshot'],
      tracks: ['deposit cap', 'performance and withdrawal fee', 'pause state', 'epoch length'],
    },
    tydro: {
      sources: ['onchain-snapshot'],
      tracks: [
        'supply and borrow caps',
        'LTV, liquidation threshold and bonus',
        'reserve factor',
        'frozen, paused and active state',
        'borrowing and collateral switches',
        'interest rate strategy and oracle',
      ],
    },
    avant: {
      sources: ['onchain-snapshot'],
      tracks: ['cooldown'],
    },
    curvance: {
      sources: ['onchain-snapshot'],
      tracks: [
        'collateral and debt caps per token',
        'borrow limit, liquidation level and liquidation bonus per collateral',
        'interest fee',
        'deposit, collateral and borrow switches per token',
        'redemption, liquidation and transfer switches per market',
        'Earn vault hyAUSD: share price drops in 90 days of daily history',
      ],
    },
    kamino: {
      // Chain reads since 2026-12-18; earlier changes came from Kamino API snapshots.
      sources: ['onchain-snapshot', 'kamino-api'],
      tracks: [
        'performance and management fee',
        'vault admin and allocation admin',
        'share price drops of more than 0.01% between two snapshots',
      ],
    },
    upshift: {
      sources: ['upshift-api', 'onchain-snapshot'],
      tracks: [
        'strategists',
        'instant redemption pause (RWA)',
        'display buffer on the withdrawal period',
        'KYC requirement',
        'deposit and withdrawal pauses, withdrawal period (lagDuration), management, performance and withdrawal fees and deposit cap, read from the vault contract on chains we read',
        `${DAILY_NAV_DROPS}, read on-chain`,
      ],
    },
    nest: {
      sources: ['nest-api', 'onchain-snapshot'],
      tracks: [
        'accountant and teller contracts',
        'chains the share token is on',
        'accepted deposit assets',
        'target APY Nest states',
        'management and performance fee (read on Plume)',
        'accountant and teller pause (read on Plume)',
        DAILY_NAV_DROPS,
      ],
    },
    ember: {
      sources: ['ember-api', 'onchain-snapshot'],
      tracks: [
        'performance, management and redemption fee',
        'vault managers',
        'chains and the state of each',
        'deposit caps',
        'withdrawal period',
        'private, deprecated and withdrawals disabled marks',
        'target APY Ember states',
        'deposit and withdrawal pauses read from the vault contract on chains we read',
        DAILY_NAV_DROPS,
      ],
    },
    pareto: {
      sources: ['onchain-snapshot'],
      tracks: [
        'borrower default flag (defaulted)',
        'performance and management fee',
        'deposit limit',
        'early exit and mid-epoch deposit switches',
        'wallet check contract',
        DAILY_NAV_DROPS,
      ],
    },
    wildcat: {
      sources: ['wildcat-onchain'],
      tracks: [
        'annual rate set by the borrower',
        'reserve ratio, penalty rate and grace period',
        'withdrawal cycle',
        'protocol fee',
        'deposit cap',
        'who can deposit (open or credential)',
        'delinquent and closed state',
      ],
    },
    concrete: {
      sources: ['onchain-snapshot'],
      tracks: [
        'paused flag',
        'performance and management fee',
        'deposit limit',
        'who can deposit (hook, whitelist or role)',
        'deposit hook contract',
        'withdrawal queue on or off',
        'strategy accounting expired',
        DAILY_NAV_DROPS,
      ],
    },
    blockhouse: {
      sources: ['onchain-snapshot'],
      tracks: [
        'Bedrock vault: borrower default flag, fees, deposit limit, early exit and mid-cycle deposit switches, wallet check contract',
        'Senior and Junior: pause flags of the tranche, the Royco market and its EntryPoint',
        'market state, requests on or off, deposit and redemption delays',
        'minimum junior coverage',
        'the market oracle refusing a Bedrock price older than its limit, and accepting one again',
        DAILY_NAV_DROPS,
      ],
    },
    sky: { sources: ['onchain-snapshot'], tracks: ['Sky Savings Rate', DAILY_DROPS] },
    ethena: { sources: ['onchain-snapshot'], tracks: ['cooldown', DAILY_DROPS] },
    spark: { sources: ['onchain-snapshot'], tracks: ['Spark vault rate', DAILY_DROPS] },
    maple: { sources: ['onchain-snapshot'], tracks: [DAILY_DROPS] },
    fluid: { sources: ['onchain-snapshot'], tracks: [DAILY_DROPS] },
    circle: { sources: ['onchain-snapshot'], tracks: [DAILY_NAV_DROPS] },
    centrifuge: { sources: ['onchain-snapshot'], tracks: [DAILY_NAV_DROPS] },
    contracts: {
      sources: ['contract-facts'],
      tracks: [
        'owner and pending owner',
        'proxy implementation and admin',
        'guardian and skim recipient (Morpho)',
        'Safe threshold and signer count',
        'timelock delay',
      ],
    },
  };

export const EVENT_CATEGORY_OF_KIND: Record<EventKind, EventCategory> = {
  'nav-drop': 'detected',
  'share-price-drop': 'detected',
  'apy-drop': 'detected',
  paused: 'detected',
  unpaused: 'change',
  'config-change': 'change',
  'state-change': 'change',
  'capacity-change': 'change',
  'fee-change': 'change',
  'timelock-change': 'change',
  'curator-change': 'change',
  'market-added': 'change',
  'market-removed': 'change',
  'cap-change': 'change',
  'limit-change': 'change',
  'risk-param-change': 'change',
  'setting-change': 'change',
  'control-change': 'change',
  'implementation-change': 'change',
  'safe-change': 'change',
  frozen: 'change',
  unfrozen: 'change',
};

/** Midas NAV feeds report with 8 decimals. */
export const MIDAS_NAV_DECIMALS = 8;
/** Midas fees are in 1/100 of a percent (100 = 1%). */
const MIDAS_FEE_UNITS_PER_PERCENT = 100;
/** Midas min amounts and daily limits are 18-decimal fixed point. */
const MIDAS_AMOUNT_DECIMALS = 18;

/** Morpho: a market counts as part of a vault from this share of allocated assets. */
export const MORPHO_MARKET_MIN_SHARE = 0.001;
/** Hysteresis: a market is only "removed" once it falls under half the entry share (or vanishes). */
export const MORPHO_MARKET_EXIT_SHARE = MORPHO_MARKET_MIN_SHARE / 2;
/** Share price must fall by more than this ratio between two daily points (0.01%). */
export const SHARE_PRICE_DROP_MIN = 0.0001;
/** Accountable APY drop thresholds: relative and absolute (percentage points). */
export const APY_DROP_MIN_RELATIVE = 0.5;
export const APY_DROP_MIN_PP = 2;

/* ------------------------------------------------------------------------------------------ *
 * details schemas
 * ------------------------------------------------------------------------------------------ */

export const FEE_KINDS = [
  'performance',
  'management',
  'protocol',
  'entry',
  'exit',
  'interest',
  'withdrawal',
  'reserve-factor',
] as const;
export type FeeKind = (typeof FEE_KINDS)[number];

export const RISK_PARAMS = [
  'ltv',
  'liquidation-threshold',
  'liquidation-bonus',
  'borrow-ltv',
  'liquidation-ltv',
  'max-liquidation-discount',
] as const;
export type RiskParam = (typeof RISK_PARAMS)[number];

export const CONTROL_FIELDS = [
  'owner',
  'pending-owner',
  'proxy-admin',
  'guardian',
  'skim-recipient',
  'access-control',
  'governor',
  'interest-rate-model',
  'oracle',
  'hook-target',
  'delegate',
  'vault-admin',
  'allocation-admin',
  'accountant',
  'teller',
] as const;
export type ControlField = (typeof CONTROL_FIELDS)[number];

const coverage = {
  /** On-chain events: the source's start block. Everything from there on is indexed. */
  coverageFromBlock: z.number().int().optional(),
  /** Snapshot diffs: the change happened between these two snapshot times (ISO). */
  observedBetween: z.tuple([z.string(), z.string()]).optional(),
};

/** What the change is about when the product alone does not say (a Tydro reserve). */
const subject = { subject: z.string().optional() };

const num = z.number().finite();
const settingValue = z.union([z.string(), z.number().finite(), z.boolean()]).nullable();
const nullableNum = num.nullable();
const rawAmount = z.string().regex(/^\d+$/);

export const midasContractRoleSchema = z.enum([
  'midas.deposit_vault',
  'midas.redemption_vault',
  'midas.token',
]);
export type MidasEventRole = z.infer<typeof midasContractRoleSchema>;

export const eventDetailsSchemas = {
  'nav-drop': z.object({
    /** NAV per token before and after, in the denomination currency. */
    from: num,
    to: num,
    /** Signed percent change, e.g. -0.42. */
    changePct: num,
    feed: z.string(),
    roundId: z.string().optional(),
    ...coverage,
  }),
  'share-price-drop': z.object({
    from: num,
    to: num,
    changePct: num,
    /** ISO times of the two daily points. */
    fromAt: z.string(),
    toAt: z.string(),
    ...coverage,
  }),
  'apy-drop': z.object({
    /** Net APY in percent as the API reports it. */
    from: num,
    to: num,
    /** Relative change in percent (negative). */
    changePct: num,
    /** Absolute drop in percentage points (positive). */
    dropPp: num,
    /** Consecutive snapshots that stayed below the baseline before this was emitted. */
    confirmedSnapshots: z.number().int().optional(),
    ...coverage,
  }),
  paused: z.object({
    scope: z.enum(['contract', 'loan', 'vault', 'reserve']),
    contract: z.string().optional(),
    role: midasContractRoleSchema.optional(),
    account: z.string().optional(),
    ...subject,
    ...coverage,
  }),
  unpaused: z.object({
    scope: z.enum(['contract', 'loan', 'vault', 'reserve']),
    contract: z.string().optional(),
    role: midasContractRoleSchema.optional(),
    account: z.string().optional(),
    ...subject,
    ...coverage,
  }),
  'config-change': z.object({
    param: z.enum(['min-amount', 'instant-fee', 'instant-daily-limit']),
    /** Raw on-chain values as decimal strings. Null `from` = first value seen. */
    from: rawAmount.nullable(),
    to: rawAmount,
    role: midasContractRoleSchema,
    contract: z.string(),
    caller: z.string().optional(),
    ...coverage,
  }),
  'state-change': z.object({
    /** Accountable loan states are numbers, Lagoon vault states are words. */
    from: z.union([num, z.string()]).nullable(),
    to: z.union([num, z.string()]).nullable(),
    ...subject,
    ...coverage,
  }),
  'capacity-change': z.object({
    /** Raw units of the vault asset. */
    from: nullableNum,
    to: nullableNum,
    assetSymbol: z.string(),
    assetDecimals: z.number().int(),
    ...coverage,
  }),
  'fee-change': z.object({
    fee: z.enum(FEE_KINDS),
    /** Ratios (0.1 = 10%). */
    from: nullableNum,
    to: nullableNum,
    ...subject,
    ...coverage,
  }),
  'timelock-change': z.object({
    fromSeconds: nullableNum,
    toSeconds: nullableNum,
    ...coverage,
  }),
  'curator-change': z.object({
    from: z.object({ id: z.string(), name: z.string() }),
    to: z.object({ id: z.string(), name: z.string() }),
    ...subject,
    ...coverage,
  }),
  'market-added': z.object({
    marketId: z.string(),
    loanSymbol: z.string().nullable(),
    collateralSymbol: z.string().nullable(),
    /** Share of the vault's allocated assets now (0..1). */
    share: num,
    ...coverage,
  }),
  'market-removed': z.object({
    marketId: z.string(),
    loanSymbol: z.string().nullable(),
    collateralSymbol: z.string().nullable(),
    /** Share before it left (0..1). */
    previousShare: num,
    ...coverage,
  }),
  'cap-change': z.object({
    marketId: z.string(),
    loanSymbol: z.string().nullable(),
    collateralSymbol: z.string().nullable(),
    /** Supply cap in asset units, null = no cap. */
    from: nullableNum,
    to: nullableNum,
    assetSymbol: z.string(),
    ...coverage,
  }),
  'limit-change': z.object({
    limit: z.enum(['supply-cap', 'borrow-cap', 'deposit-cap']),
    /** Asset units (decimal-adjusted), null = no cap. */
    from: nullableNum,
    to: nullableNum,
    assetSymbol: z.string(),
    ...subject,
    ...coverage,
  }),
  'risk-param-change': z.object({
    param: z.enum(RISK_PARAMS),
    /** Ratios (0.8 = 80%). Null `from` = newly set, null `to` = removed. */
    from: nullableNum,
    to: nullableNum,
    /** The collateral the parameter belongs to, when it is per collateral (Euler). */
    collateralSymbol: z.string().nullable().optional(),
    ...subject,
    ...coverage,
  }),
  'setting-change': z.object({
    setting: z.string(),
    /** Sentence-case name of the setting, used in the title. */
    label: z.string(),
    from: settingValue,
    to: settingValue,
    unit: z.enum(['seconds']).optional(),
    ...subject,
    ...coverage,
  }),
  'control-change': z.object({
    field: z.enum(CONTROL_FIELDS),
    /** Addresses, EVM ones lowercase, null = none. */
    from: z.string().nullable(),
    to: z.string().nullable(),
    contract: z.string(),
    ...subject,
    ...coverage,
  }),
  'implementation-change': z.object({
    from: z.string().nullable(),
    to: z.string().nullable(),
    contract: z.string(),
    pattern: z.string().optional(),
    ...coverage,
  }),
  'safe-change': z.object({
    safe: z.string(),
    from: z.object({ threshold: z.number().int(), ownerCount: z.number().int() }).nullable(),
    to: z.object({ threshold: z.number().int(), ownerCount: z.number().int() }).nullable(),
    /** Set when one signer was added to or removed from the Safe. */
    signer: z.string().optional(),
    signerChange: z.enum(['added', 'removed']).optional(),
    ...coverage,
  }),
  frozen: z.object({ scope: z.literal('reserve'), ...subject, ...coverage }),
  unfrozen: z.object({ scope: z.literal('reserve'), ...subject, ...coverage }),
} satisfies Record<EventKind, z.ZodType>;

export type EventDetails<K extends EventKind> = z.infer<(typeof eventDetailsSchemas)[K]>;

export function parseEventDetails<K extends EventKind>(kind: K, details: unknown): EventDetails<K> {
  return eventDetailsSchemas[kind].parse(details) as EventDetails<K>;
}

/** A product_events row before insert (everything but id and recordedAt). */
export interface ProductEventDraft {
  dedupeKey: string;
  category: EventCategory;
  kind: EventKind;
  productSlug: string;
  chainId: number | null;
  address: string | null;
  at: Date;
  blockNumber: number | null;
  txHash: string | null;
  source: EventSource;
  title: string;
  details: Record<string, unknown>;
}

interface DraftBase {
  dedupeKey: string;
  productSlug: string;
  chainId?: number | null;
  address?: string | null;
  at: Date;
  blockNumber?: number | null;
  txHash?: string | null;
  source: EventSource;
}

/** A NAV decrease of at least this many percent is a detected drop; smaller ones are logged as changes. */
export const NAV_DROP_INCIDENT_PCT = 0.25;
/** Feed rounds up to this number are treated as set-up, never as an incident. */
export const NAV_SETUP_ROUNDS = 5;

/** True for a feed round that is still a set-up value (one feed went 100000 -> 1 at round 3). */
export const isSetupRound = (roundId: unknown): boolean => {
  const round = Number(roundId);
  return Number.isInteger(round) && round >= 1 && round <= NAV_SETUP_ROUNDS;
};

/**
 * Category from the kind, refined by size and source: Midas pauses single functions on-chain as
 * routine operations, so an on-chain pause is a change; a paused Accountable vault is `detected`.
 * A NAV dip under NAV_DROP_INCIDENT_PCT is a change. No rule ever yields `incident`: only curated
 * events (source `curated`) are incidents.
 */
function categoryOf(kind: EventKind, base: DraftBase, details: unknown): EventCategory {
  if (kind === 'paused' && base.source === 'on-chain') return 'change';
  if (kind === 'nav-drop') {
    if (isSetupRound((details as { roundId?: unknown }).roundId)) return 'change';
    const pct = Math.abs(Number((details as { changePct?: unknown }).changePct));
    if (Number.isFinite(pct) && pct < NAV_DROP_INCIDENT_PCT) return 'change';
  }
  return EVENT_CATEGORY_OF_KIND[kind];
}

/** EVM addresses lowercase; Solana and other base58 addresses are case-sensitive and kept. */
export const normalAddress = (a: string) => (/^0x/i.test(a) ? a.toLowerCase() : a);

/** Validates details, derives category and title. The one place drafts are built. */
export function buildEvent<K extends EventKind>(
  kind: K,
  base: DraftBase,
  details: EventDetails<K>,
): ProductEventDraft {
  const parsed = parseEventDetails(kind, details);
  return {
    dedupeKey: base.dedupeKey,
    category: categoryOf(kind, base, parsed),
    kind,
    productSlug: base.productSlug,
    chainId: base.chainId ?? null,
    address: base.address ? normalAddress(base.address) : null,
    at: base.at,
    blockNumber: base.blockNumber ?? null,
    txHash: base.txHash ?? null,
    source: base.source,
    title: eventTitle(kind, parsed),
    details: parsed,
  };
}

/* ------------------------------------------------------------------------------------------ *
 * formatting and titles
 * ------------------------------------------------------------------------------------------ */

/** 0.4237 -> "0.42", 12 -> "12", 0.004 -> "0.004". Keeps two significant decimals for small values. */
export function formatNumber(n: number, maxDecimals = 2): string {
  if (n === 0) return '0';
  const abs = Math.abs(n);
  const decimals =
    abs >= 1 ? maxDecimals : Math.min(6, Math.max(maxDecimals, 1 - Math.floor(Math.log10(abs))));
  return n.toFixed(decimals).replace(/\.?0+$/, '');
}

export function formatPct(pct: number): string {
  return `${formatNumber(Math.abs(pct))}%`;
}

/** 200_000_000 -> "200M", 12_500 -> "12.5K", 3.5 -> "3.5". */
export function formatCompact(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1e9) return `${formatNumber(n / 1e9)}B`;
  if (abs >= 1e6) return `${formatNumber(n / 1e6)}M`;
  if (abs >= 1e4) return `${formatNumber(n / 1e3)}K`;
  return formatNumber(n);
}

/** Raw integer string / 10^decimals as a number (precision loss is fine for display only). */
function unitsToDisplay(raw: string, decimals: number): number {
  const v = BigInt(raw);
  const base = 10n ** BigInt(decimals);
  return Number(v / base) + Number(v % base) / Number(base);
}

function marketLabel(d: { loanSymbol: string | null; collateralSymbol: string | null }): string {
  if (d.collateralSymbol && d.loanSymbol) return `${d.collateralSymbol}/${d.loanSymbol} market`;
  if (d.loanSymbol) return `${d.loanSymbol} idle market`;
  return 'unlabelled market';
}

const ROLE_LABEL: Record<MidasEventRole, string> = {
  'midas.deposit_vault': 'Deposit vault',
  'midas.redemption_vault': 'Redemption vault',
  'midas.token': 'Token',
};

function configValue(param: EventDetails<'config-change'>['param'], raw: string | null): string {
  if (raw === null) return 'unset';
  if (param === 'instant-fee') {
    return formatPct(Number(raw) / MIDAS_FEE_UNITS_PER_PERCENT);
  }
  return formatCompact(unitsToDisplay(raw, MIDAS_AMOUNT_DECIMALS));
}

const CONFIG_PARAM_LABEL = {
  'min-amount': 'minimum amount',
  'instant-fee': 'instant fee',
  'instant-daily-limit': 'instant daily limit',
} as const;

function duration(seconds: number | null): string {
  if (seconds === null) return 'unknown';
  if (seconds === 0) return 'none';
  if (seconds % 86_400 === 0) {
    const d = seconds / 86_400;
    return `${d} ${d === 1 ? 'day' : 'days'}`;
  }
  if (seconds % 3_600 === 0) {
    const h = seconds / 3_600;
    return `${h} ${h === 1 ? 'hour' : 'hours'}`;
  }
  return `${seconds} seconds`;
}

function ratioPct(r: number | null): string {
  return r === null ? 'unknown' : formatPct(r * 100);
}

const FEE_LABEL: Record<FeeKind, string> = {
  performance: 'Performance fee',
  management: 'Management fee',
  protocol: 'Protocol fee',
  entry: 'Entry fee',
  exit: 'Exit fee',
  interest: 'Interest fee',
  withdrawal: 'Withdrawal fee',
  'reserve-factor': 'Reserve factor',
};

const LIMIT_LABEL = {
  'supply-cap': 'Supply cap',
  'borrow-cap': 'Borrow cap',
  'deposit-cap': 'Deposit cap',
} as const;

const RISK_PARAM_LABEL: Record<RiskParam, string> = {
  ltv: 'LTV',
  'liquidation-threshold': 'Liquidation threshold',
  'liquidation-bonus': 'Liquidation bonus',
  'borrow-ltv': 'Borrow LTV',
  'liquidation-ltv': 'Liquidation LTV',
  'max-liquidation-discount': 'Maximum liquidation discount',
};

const CONTROL_LABEL: Record<ControlField, string> = {
  owner: 'Owner',
  'pending-owner': 'Pending owner',
  'proxy-admin': 'Proxy admin',
  guardian: 'Guardian',
  'skim-recipient': 'Skim recipient',
  'access-control': 'Access control contract',
  governor: 'Governor',
  'interest-rate-model': 'Interest rate model',
  oracle: 'Oracle',
  'hook-target': 'Hook target',
  delegate: 'Delegate',
  'vault-admin': 'Vault admin',
  'allocation-admin': 'Allocation admin',
  accountant: 'Accountant contract',
  teller: 'Teller contract',
};

/** 0xabcdef...1234 -> "0xabcd…1234"; the zero address is named. */
export function shortAddress(a: string | null): string {
  if (a === null) return 'none';
  if (/^0x0{40}$/i.test(a)) return 'the zero address';
  return a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;
}

function settingValueText(v: string | number | boolean | null, unit?: 'seconds'): string {
  if (v === null) return 'unset';
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  if (typeof v === 'number') return unit === 'seconds' ? duration(v) : formatNumber(v);
  return v;
}

/** "from X to Y"-style change sentence for a capped amount. */
function limitTitle(d: EventDetails<'limit-change'>): string {
  const label = LIMIT_LABEL[d.limit];
  const f = (v: number) => `${formatCompact(v)} ${d.assetSymbol}`;
  if (d.from === null && d.to === null) return `${label} unchanged`;
  if (d.from === null) return `${label} set to ${f(d.to!)}, was uncapped`;
  if (d.to === null) return `${label} removed, was ${f(d.from)}`;
  return `${label} ${d.to > d.from ? 'raised' : 'lowered'} from ${formatCompact(d.from)} to ${f(d.to)}`;
}

function riskTitle(d: EventDetails<'risk-param-change'>): string {
  const label = RISK_PARAM_LABEL[d.param];
  const where = d.collateralSymbol ? ` for ${d.collateralSymbol} collateral` : '';
  const f = (v: number) => formatPct(v * 100);
  if (d.from === null && d.to !== null) return `${label}${where} set to ${f(d.to)}`;
  if (d.to === null && d.from !== null) return `${label}${where} removed, was ${f(d.from)}`;
  return `${label}${where} changed from ${d.from === null ? 'unknown' : f(d.from)} to ${d.to === null ? 'unknown' : f(d.to)}`;
}

function controlTitle(d: EventDetails<'control-change'>): string {
  const label = CONTROL_LABEL[d.field];
  if (d.from === null) return `${label} set to ${shortAddress(d.to)}`;
  if (d.to === null) return `${label} removed, was ${shortAddress(d.from)}`;
  return `${label} changed from ${shortAddress(d.from)} to ${shortAddress(d.to)}`;
}

const safeText = (s: { threshold: number; ownerCount: number } | null) =>
  s === null ? 'unknown' : `${s.threshold}/${s.ownerCount}`;

/** Lowercases the first letter unless it starts an acronym ("LTV", "NAV"). */
const lowerFirst = (t: string) => (/^[A-Z][a-z]/.test(t) ? t[0]!.toLowerCase() + t.slice(1) : t);

/** Plain-English, sentence-case title for an event. */
export function eventTitle<K extends EventKind>(kind: K, details: EventDetails<K>): string {
  const base = baseTitle(kind, details);
  const who = (details as { subject?: string }).subject;
  return who ? `${who}: ${lowerFirst(base)}` : base;
}

function baseTitle<K extends EventKind>(kind: K, details: EventDetails<K>): string {
  const d = details as never;
  switch (kind) {
    case 'nav-drop': {
      const x = d as EventDetails<'nav-drop'>;
      return `NAV fell ${formatPct(x.changePct)} in one update`;
    }
    case 'share-price-drop': {
      const x = d as EventDetails<'share-price-drop'>;
      return `Share price fell ${formatPct(x.changePct)} ${x.observedBetween ? 'between two snapshots' : 'in one day'}`;
    }
    case 'apy-drop': {
      const x = d as EventDetails<'apy-drop'>;
      return `Net APY fell from ${formatPct(x.from)} to ${formatPct(x.to)}`;
    }
    case 'paused':
    case 'unpaused': {
      const x = d as EventDetails<'paused'>;
      const what =
        x.scope === 'loan' || x.scope === 'vault'
          ? 'Vault'
          : x.scope === 'reserve'
            ? 'Reserve'
            : x.role
              ? ROLE_LABEL[x.role]
              : 'Contract';
      return `${what} ${kind === 'paused' ? 'paused' : 'unpaused'}`;
    }
    case 'config-change': {
      const x = d as EventDetails<'config-change'>;
      const label = `${ROLE_LABEL[x.role]} ${CONFIG_PARAM_LABEL[x.param]}`;
      return x.from === null
        ? `${label} set to ${configValue(x.param, x.to)}`
        : `${label} changed from ${configValue(x.param, x.from)} to ${configValue(x.param, x.to)}`;
    }
    case 'state-change': {
      const x = d as EventDetails<'state-change'>;
      const what = typeof x.from === 'string' || typeof x.to === 'string' ? 'Vault' : 'Loan';
      return `${what} state changed from ${x.from ?? 'unknown'} to ${x.to ?? 'unknown'}`;
    }
    case 'capacity-change': {
      const x = d as EventDetails<'capacity-change'>;
      const f = (v: number | null) =>
        v === null ? 'none' : `${formatCompact(v / 10 ** x.assetDecimals)} ${x.assetSymbol}`;
      return `Capacity changed from ${f(x.from)} to ${f(x.to)}`;
    }
    case 'fee-change': {
      const x = d as EventDetails<'fee-change'>;
      return `${FEE_LABEL[x.fee]} changed from ${ratioPct(x.from)} to ${ratioPct(x.to)}`;
    }
    case 'timelock-change': {
      const x = d as EventDetails<'timelock-change'>;
      return `Timelock changed from ${duration(x.fromSeconds)} to ${duration(x.toSeconds)}`;
    }
    case 'curator-change': {
      const x = d as EventDetails<'curator-change'>;
      return `Curator changed from ${x.from.name} to ${x.to.name}`;
    }
    case 'market-added': {
      const x = d as EventDetails<'market-added'>;
      return `Added ${marketLabel(x)}, ${formatPct(x.share * 100)} of the vault`;
    }
    case 'market-removed': {
      const x = d as EventDetails<'market-removed'>;
      return `Removed ${marketLabel(x)}, was ${formatPct(x.previousShare * 100)} of the vault`;
    }
    case 'cap-change': {
      const x = d as EventDetails<'cap-change'>;
      const f = (v: number | null) =>
        v === null ? 'no cap' : `${formatCompact(v)} ${x.assetSymbol}`;
      return `Supply cap on ${marketLabel(x)} changed from ${f(x.from)} to ${f(x.to)}`;
    }
    case 'limit-change':
      return limitTitle(d as EventDetails<'limit-change'>);
    case 'risk-param-change':
      return riskTitle(d as EventDetails<'risk-param-change'>);
    case 'setting-change': {
      const x = d as EventDetails<'setting-change'>;
      if (typeof x.to === 'boolean') return `${x.label} turned ${x.to ? 'on' : 'off'}`;
      if (x.from === null) return `${x.label} set to ${settingValueText(x.to, x.unit)}`;
      return `${x.label} changed from ${settingValueText(x.from, x.unit)} to ${settingValueText(x.to, x.unit)}`;
    }
    case 'control-change':
      return controlTitle(d as EventDetails<'control-change'>);
    case 'implementation-change': {
      const x = d as EventDetails<'implementation-change'>;
      return x.from === null
        ? `Implementation set to ${shortAddress(x.to)}`
        : `Implementation upgraded from ${shortAddress(x.from)} to ${shortAddress(x.to)}`;
    }
    case 'safe-change': {
      const x = d as EventDetails<'safe-change'>;
      const thresholdMoved = x.from?.threshold !== x.to?.threshold;
      return `Safe ${thresholdMoved ? 'threshold' : 'signer count'} changed from ${safeText(x.from)} to ${safeText(x.to)}`;
    }
    case 'frozen':
      return 'Reserve frozen';
    case 'unfrozen':
      return 'Reserve unfrozen';
  }
}

/* ------------------------------------------------------------------------------------------ *
 * detectors (pure)
 * ------------------------------------------------------------------------------------------ */

export interface LogRef {
  chainId: number;
  address: string;
  blockNumber: number;
  logIndex: number;
  txHash: string;
  at: Date;
}

/** Order logs of one stream by chain position. */
export const compareLogs = (a: LogRef, b: LogRef) =>
  a.blockNumber - b.blockNumber || a.logIndex - b.logIndex;

export interface NavUpdate extends LogRef {
  /** Raw answer (MIDAS_NAV_DECIMALS decimals). */
  answer: bigint;
  roundId?: string;
}

interface OnChainCtx {
  productSlug: string;
  /** Registry start block of the source, stored as details.coverageFromBlock. */
  startBlock: number;
}

/**
 * NAV drops of one feed: every AnswerUpdated whose answer is below the one before it.
 * `prev` is the last update before `updates` (null at the very start). Events are returned for
 * `updates` only, in order.
 */
export function detectNavDrops(
  updates: NavUpdate[],
  prev: NavUpdate | null,
  ctx: OnChainCtx,
): ProductEventDraft[] {
  const out: ProductEventDraft[] = [];
  let last = prev;
  for (const u of updates.toSorted(compareLogs)) {
    // A drop in a feed's set-up rounds replaces a placeholder value and is not recorded.
    if (last && u.answer < last.answer && last.answer > 0n && !isSetupRound(u.roundId)) {
      const scale = 10 ** MIDAS_NAV_DECIMALS;
      // Percent from the raw integers, precise to 1e-6 of a percent.
      const changePct = Number(((u.answer - last.answer) * 100_000_000n) / last.answer) / 1_000_000;
      out.push(
        buildEvent(
          'nav-drop',
          {
            dedupeKey: `nav-drop:${u.chainId}:${u.txHash}:${u.logIndex}`,
            productSlug: ctx.productSlug,
            chainId: u.chainId,
            address: u.address,
            at: u.at,
            blockNumber: u.blockNumber,
            txHash: u.txHash,
            source: 'on-chain',
          },
          {
            from: Number(last.answer) / scale,
            to: Number(u.answer) / scale,
            changePct,
            feed: u.address.toLowerCase(),
            roundId: u.roundId,
            coverageFromBlock: ctx.startBlock,
          },
        ),
      );
    }
    last = u;
  }
  return out;
}

export const MIDAS_CONFIG_EVENTS = {
  SetMinAmount: 'min-amount',
  SetInstantFee: 'instant-fee',
  SetInstantDailyLimit: 'instant-daily-limit',
} as const;
export type MidasConfigEventName = keyof typeof MIDAS_CONFIG_EVENTS;

export interface ConfigUpdate extends LogRef {
  event: MidasConfigEventName;
  role: MidasEventRole;
  /** newAmount, newFee or newLimit as a decimal string. */
  value: string;
  caller?: string;
}

/**
 * Config changes of one or more vaults. `prev` holds the last known value per
 * `${address}:${event}` before `updates`. A repeated value is not a change and is skipped.
 */
export function detectConfigChanges(
  updates: ConfigUpdate[],
  prev: ReadonlyMap<string, string>,
  ctx: OnChainCtx,
): ProductEventDraft[] {
  const known = new Map(prev);
  const out: ProductEventDraft[] = [];
  for (const u of updates.toSorted(compareLogs)) {
    const key = `${u.address.toLowerCase()}:${u.event}`;
    const from = known.get(key) ?? null;
    known.set(key, u.value);
    if (from === u.value) continue;
    out.push(
      buildEvent(
        'config-change',
        {
          dedupeKey: `config-change:${u.chainId}:${u.txHash}:${u.logIndex}`,
          productSlug: ctx.productSlug,
          chainId: u.chainId,
          address: u.address,
          at: u.at,
          blockNumber: u.blockNumber,
          txHash: u.txHash,
          source: 'on-chain',
        },
        {
          param: MIDAS_CONFIG_EVENTS[u.event],
          from,
          to: u.value,
          role: u.role,
          contract: u.address.toLowerCase(),
          caller: u.caller?.toLowerCase(),
          coverageFromBlock: ctx.startBlock,
        },
      ),
    );
  }
  return out;
}

/** OpenZeppelin Pausable `Paused(address)` / `Unpaused(address)` topic0s (not in the indexed ABI). */
export const PAUSED_TOPIC0 = '0x62e78cea01bee320cd4e420270b5ea74000d11b0c9f74754ebdbfc544b05a258';
export const UNPAUSED_TOPIC0 = '0x5db9ee0a495bf2e6ff9c91a7834c1ba4fdd244a5e8aa4e537bd38aeae4b073aa';

export interface PauseLog extends LogRef {
  topic0: string;
  role: MidasEventRole;
  /** Raw log data (the account is the one 32-byte word). */
  data: string;
}

/** Pause and unpause events of Midas contracts from undecoded logs. Other topics are ignored. */
export function detectPauseEvents(logs: PauseLog[], ctx: OnChainCtx): ProductEventDraft[] {
  const out: ProductEventDraft[] = [];
  for (const l of logs.toSorted(compareLogs)) {
    const kind =
      l.topic0 === PAUSED_TOPIC0 ? 'paused' : l.topic0 === UNPAUSED_TOPIC0 ? 'unpaused' : null;
    if (!kind) continue;
    const account = l.data.length >= 66 ? `0x${l.data.slice(-40)}`.toLowerCase() : undefined;
    out.push(
      buildEvent(
        kind,
        {
          dedupeKey: `${kind}:${l.chainId}:${l.txHash}:${l.logIndex}`,
          productSlug: ctx.productSlug,
          chainId: l.chainId,
          address: l.address,
          at: l.at,
          blockNumber: l.blockNumber,
          txHash: l.txHash,
          source: 'on-chain',
        },
        {
          scope: 'contract',
          contract: l.address.toLowerCase(),
          role: l.role,
          account,
          coverageFromBlock: ctx.startBlock,
        },
      ),
    );
  }
  return out;
}

export interface SnapshotPair<T> {
  prev: T;
  cur: T;
  /** api_snapshots ids and fetch times of the two snapshots. */
  prevAt: Date;
  at: Date;
  snapshotId: number;
  /** Morpho: when the previous row's vault metadata was read (its API row), if older than prevAt. */
  prevMetaAt?: Date;
}

const observed = (p: { prevAt: Date; at: Date }): [string, string] => [
  p.prevAt.toISOString(),
  p.at.toISOString(),
];

export const accountableSlug = (loanId: number) => `accountable-${loanId}`;

const sameNullable = (a: number | null | undefined, b: number | null | undefined) =>
  (a ?? null) === (b ?? null);

type AccountableLoose = AccountableLoan & {
  is_paused?: boolean | null;
  loan_state?: number | null;
  capacity?: number | null;
};

/** Changes of one Accountable loan between two consecutive hourly snapshots. */
export function detectAccountableChanges(pair: SnapshotPair<AccountableLoan>): ProductEventDraft[] {
  const prev = pair.prev as AccountableLoose;
  const cur = pair.cur as AccountableLoose;
  const slug = accountableSlug(cur.id);
  const base = (kind: EventKind): DraftBase => ({
    dedupeKey: `${kind}:${slug}:${pair.snapshotId}`,
    productSlug: slug,
    chainId: cur.chain_id,
    address: cur.shares_address ?? cur.loan_address,
    at: pair.at,
    source: 'accountable-api',
  });
  const obs = { observedBetween: observed(pair) };
  const out: ProductEventDraft[] = [];

  if (
    typeof prev.is_paused === 'boolean' &&
    typeof cur.is_paused === 'boolean' &&
    prev.is_paused !== cur.is_paused
  ) {
    const kind = cur.is_paused ? 'paused' : 'unpaused';
    out.push(
      buildEvent(kind, base(kind), {
        scope: 'loan',
        contract: cur.loan_address.toLowerCase(),
        ...obs,
      }),
    );
  }
  // Only a known value that moved is a change: a field that was unknown (null or missing) and has
  // a value now, or the reverse, is not.
  if (
    !sameNullable(prev.loan_state, cur.loan_state) &&
    prev.loan_state != null &&
    cur.loan_state != null
  ) {
    out.push(
      buildEvent('state-change', base('state-change'), {
        from: prev.loan_state ?? null,
        to: cur.loan_state ?? null,
        ...obs,
      }),
    );
  }
  if (!sameNullable(prev.capacity, cur.capacity) && prev.capacity != null && cur.capacity != null) {
    out.push(
      buildEvent('capacity-change', base('capacity-change'), {
        from: prev.capacity ?? null,
        to: cur.capacity ?? null,
        assetSymbol: cur.asset_symbol,
        assetDecimals: cur.asset_decimals,
        ...obs,
      }),
    );
  }
  if (
    prev.performance_fee != null &&
    cur.performance_fee != null &&
    prev.performance_fee !== cur.performance_fee
  ) {
    out.push(
      buildEvent('fee-change', base('fee-change'), {
        fee: 'performance',
        from: performanceFeeToRatio(prev.performance_fee),
        to: performanceFeeToRatio(cur.performance_fee),
        ...obs,
      }),
    );
  }
  // APY drops are not decided from one pair: see detectApyDrops, which needs a run of snapshots.
  return out;
}

/** One snapshot's view of a loan's APY. */
export interface ApySample {
  snapshotId: number;
  at: Date;
  /** Net APY in percent, null when the API gave none. */
  apy: number | null;
}

/**
 * Snapshots in a row that must all stay below the baseline before an APY drop is emitted. The
 * Accountable API is read hourly, so 3 snapshots is about 2 to 3 hours. One or two low readings
 * are treated as noise (a feed hiccup, a vault still ramping up) and never stored.
 */
export const APY_DROP_CONFIRM_SNAPSHOTS = 3;
/** Samples a caller must supply: the baseline plus the confirming run. */
export const APY_DROP_WINDOW = APY_DROP_CONFIRM_SNAPSHOTS + 1;

/**
 * APY drop of one Accountable loan, judged at the newest sample of `samples` (oldest first, the
 * last APY_DROP_WINDOW snapshots). The oldest sample is the baseline; the drop is emitted when each
 * of the next APY_DROP_CONFIRM_SNAPSHOTS samples is lower than it by at least APY_DROP_MIN_PP and
 * APY_DROP_MIN_RELATIVE, and the sample after the baseline is the first one that fell (so a
 * sustained drop is emitted once, not on every later snapshot). The event is stamped with the time
 * of the first low snapshot, not the time of confirmation, and keyed on that snapshot's id.
 * Returns null when the rule does not fire. Category is `detected`, never an incident.
 */
export function detectApyDrop(
  samples: ApySample[],
  loan: { id: number; chainId: number; address: string },
): ProductEventDraft | null {
  if (samples.length < APY_DROP_WINDOW) return null;
  const w = samples.slice(-APY_DROP_WINDOW);
  const baseline = w[0]!;
  const p = baseline.apy;
  if (p === null || !(p > 0)) return null;
  const lows = w.slice(1);
  const fell = (v: number | null) =>
    v !== null && p - v >= APY_DROP_MIN_PP && (p - v) / p >= APY_DROP_MIN_RELATIVE;
  if (!lows.every((x) => fell(x.apy))) return null;
  const first = lows[0]!;
  const last = lows.at(-1)!;
  // The level the run settled at: the highest of the confirming readings, so a further slide
  // inside the run does not overstate the drop.
  const to = Math.max(...lows.map((x) => x.apy!));
  const slug = accountableSlug(loan.id);
  return buildEvent(
    'apy-drop',
    {
      dedupeKey: `apy-drop:${slug}:${first.snapshotId}`,
      productSlug: slug,
      chainId: loan.chainId,
      address: loan.address,
      at: first.at,
      source: 'accountable-api',
    },
    {
      from: p,
      to,
      changePct: ((to - p) / p) * 100,
      dropPp: p - to,
      confirmedSnapshots: lows.length,
      observedBetween: [baseline.at.toISOString(), last.at.toISOString()],
    },
  );
}

/* ------------------------------------------------------------------------------------------ *
 * hold-back, reclassification and de-duplication (shared by the indexer and the web app)
 * ------------------------------------------------------------------------------------------ */

/** Events seen by comparing snapshots are held back for this long after tracking started. */
export const TRACKING_HOLDBACK_MS = 7 * 86_400_000;

/**
 * True while an event observed from snapshots falls in the first TRACKING_HOLDBACK_MS of a
 * source's tracking. The first days are a baseline: fields appear for the first time, APIs settle,
 * and a diff against a half-filled snapshot looks like a change.
 */
export function isHeldBack(
  at: Date | string | number,
  trackingStart: Date | string | number | null,
) {
  if (trackingStart === null) return false;
  return new Date(at).getTime() < new Date(trackingStart).getTime() + TRACKING_HOLDBACK_MS;
}

/** Drops snapshot-observed drafts that fall in the hold-back window of their source. */
export function applyHoldback(drafts: ProductEventDraft[], trackingStart: Date | null) {
  return drafts.filter(
    (d) => !(Array.isArray(d.details.observedBetween) && isHeldBack(d.at, trackingStart)),
  );
}

/**
 * Category for a stored row, applied at read time so rows written before the rule change
 * are reclassified without a migration: only curated rows are incidents, every other stored
 * incident was found by a rule and is `detected`.
 */
export function readCategory(stored: string, source: string): EventCategory {
  if (stored === 'incident') return source === 'curated' ? 'incident' : 'detected';
  return stored === 'detected' ? 'detected' : 'change';
}

/**
 * Stored rows that should not be shown at all: a control-change whose earlier value is null is the
 * first reading of a field the facts check had not recorded before, not a change; an apy-drop
 * written before the confirmation rule has no `confirmedSnapshots` and was judged on one pair; a
 * nav-drop in a feed's first NAV_SETUP_ROUNDS rounds replaces a set-up value, not a NAV.
 */
export function isUnreliableStored(kind: string, details: Record<string, unknown>): boolean {
  if (kind === 'control-change') return details.from === null || details.from === undefined;
  if (kind === 'apy-drop') return typeof details.confirmedSnapshots !== 'number';
  if (kind === 'nav-drop') return isSetupRound(details.roundId);
  return false;
}

/** Updates of one feed closer together than this belong to one NAV movement. */
export const NAV_DEDUPE_WINDOW_MS = 6 * 3_600_000;

interface NavLike {
  kind: string;
  productSlug: string;
  at: string;
  details: Record<string, unknown>;
}

/**
 * Collapses a run of nav-drop events of one product and feed, each less than NAV_DEDUPE_WINDOW_MS
 * after the one before, into one: the largest drop of the run. `merged` is how many updates it
 * stands for; `mergedFrom` and `mergedTo` are the first and last update times. Order is kept and
 * other kinds pass through. Input may be in any order.
 */
export function collapseNavDrops<T extends NavLike>(
  events: T[],
): (T & { merged?: { count: number; from: string; to: string } })[] {
  const navs = events
    .filter((e) => e.kind === 'nav-drop')
    .toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const groups = new Map<T, T[]>();
  const keyOf = (e: T) => `${e.productSlug}|${String(e.details.feed ?? '')}`;
  const open = new Map<string, T[]>();
  for (const e of navs) {
    const k = keyOf(e);
    const run = open.get(k);
    const lastAt = run ? Date.parse(run.at(-1)!.at) : null;
    if (run && lastAt !== null && Date.parse(e.at) - lastAt < NAV_DEDUPE_WINDOW_MS) {
      run.push(e);
    } else {
      const fresh = [e];
      open.set(k, fresh);
      groups.set(e, fresh);
    }
  }
  const keep = new Map<T, { count: number; from: string; to: string }>();
  const drop = new Set<T>();
  for (const run of groups.values()) {
    if (run.length === 1) continue;
    const worst = run.reduce((a, b) =>
      Math.abs(Number(b.details.changePct)) > Math.abs(Number(a.details.changePct)) ? b : a,
    );
    for (const e of run) if (e !== worst) drop.add(e);
    keep.set(worst, { count: run.length, from: run[0]!.at, to: run.at(-1)!.at });
  }
  return events
    .filter((e) => !drop.has(e))
    .map((e) => {
      const m = keep.get(e);
      return m ? { ...e, merged: m } : e;
    });
}

const sameRatio = (a: number | null, b: number | null) =>
  a === null || b === null ? a === b : Math.abs(a - b) <= 1e-9;

const sameCap = (a: number | null, b: number | null) =>
  a === null || b === null ? a === b : Math.abs(a - b) <= Math.max(1e-9, Math.abs(a) * 1e-9);

/** Changes of one Morpho vault between two consecutive snapshots. */
export function detectMorphoChanges(pair: SnapshotPair<MorphoVault>): ProductEventDraft[] {
  const { prev, cur } = pair;
  const slug = morphoVaultSlug(cur.chainId, cur.address);
  const base = (kind: EventKind, suffix = ''): DraftBase => ({
    dedupeKey: `${kind}:${slug}${suffix}:${pair.snapshotId}`,
    productSlug: slug,
    chainId: cur.chainId,
    address: cur.address,
    at: pair.at,
    // Rows whose metadata was read on-chain carry the vault's roles.
    source: cur.roles ? 'on-chain' : 'morpho-api',
  });
  const obs = { observedBetween: observed(pair) };
  const out: ProductEventDraft[] = [];
  // The first row with on-chain metadata follows rows that carried the Read API's: a fee, timelock
  // or cap the API left null is a first reading there, not a change. A value both sides know is
  // compared, over the window since the API row the previous values came from (prevMetaAt).
  const metaSwitch = !prev.roles && !!cur.roles;
  const known = (a: number | null) => !metaSwitch || a !== null;
  const metaObs = metaSwitch
    ? { observedBetween: observed({ prevAt: pair.prevMetaAt ?? pair.prevAt, at: pair.at }) }
    : obs;

  if (known(prev.performanceFee) && !sameRatio(prev.performanceFee, cur.performanceFee)) {
    out.push(
      buildEvent('fee-change', base('fee-change', ':performance'), {
        fee: 'performance',
        from: prev.performanceFee,
        to: cur.performanceFee,
        ...metaObs,
      }),
    );
  }
  if (known(prev.managementFee) && !sameRatio(prev.managementFee, cur.managementFee)) {
    out.push(
      buildEvent('fee-change', base('fee-change', ':management'), {
        fee: 'management',
        from: prev.managementFee,
        to: cur.managementFee,
        ...metaObs,
      }),
    );
  }
  if (known(prev.timelockSeconds) && !sameRatio(prev.timelockSeconds, cur.timelockSeconds)) {
    out.push(
      buildEvent('timelock-change', base('timelock-change'), {
        fromSeconds: prev.timelockSeconds,
        toSeconds: cur.timelockSeconds,
        ...metaObs,
      }),
    );
  }
  if (prev.curator.id !== cur.curator.id) {
    out.push(
      buildEvent('curator-change', base('curator-change'), {
        from: { id: prev.curator.id, name: prev.curator.name },
        to: { id: cur.curator.id, name: cur.curator.name },
        ...metaObs,
      }),
    );
  }

  // An empty allocation list next to a non-empty one is a failed fetch, not a vault that left
  // every market: skip market and cap diffs rather than emit a removal of everything.
  if (cur.allocations.length === 0 && prev.allocations.length > 0) return out;
  if (prev.allocations.length === 0) return out;

  const prevBy = new Map(prev.allocations.map((a) => [a.marketId, a]));
  const curBy = new Map(cur.allocations.map((a) => [a.marketId, a]));
  const label = (a: MorphoVaultAllocation) => ({
    marketId: a.marketId,
    loanSymbol: a.loanSymbol,
    collateralSymbol: a.collateralSymbol,
  });

  for (const a of cur.allocations) {
    const before = prevBy.get(a.marketId);
    if (
      a.share >= MORPHO_MARKET_MIN_SHARE &&
      (!before || before.share < MORPHO_MARKET_EXIT_SHARE)
    ) {
      out.push(
        buildEvent('market-added', base('market-added', `:${a.marketId}`), {
          ...label(a),
          share: a.share,
          ...obs,
        }),
      );
    }
  }
  for (const b of prev.allocations) {
    const after = curBy.get(b.marketId);
    if (b.share >= MORPHO_MARKET_MIN_SHARE && (!after || after.share < MORPHO_MARKET_EXIT_SHARE)) {
      out.push(
        buildEvent('market-removed', base('market-removed', `:${b.marketId}`), {
          ...label(b),
          previousShare: b.share,
          ...obs,
        }),
      );
    }
  }
  // V2 caps were carried from the API row until the switch as well.
  const capObs = cur.version === 'v2' ? metaObs : obs;
  for (const a of cur.allocations) {
    const before = prevBy.get(a.marketId);
    if (before && known(before.supplyCap) && !sameCap(before.supplyCap, a.supplyCap)) {
      out.push(
        buildEvent('cap-change', base('cap-change', `:${a.marketId}`), {
          ...label(a),
          from: before.supplyCap,
          to: a.supplyCap,
          assetSymbol: cur.asset.symbol,
          ...capObs,
        }),
      );
    }
  }
  return out;
}

/**
 * Day-over-day share price drops from a vault's daily history (oldest first). The history repeats
 * in every snapshot, so the dedupe key is vault + day: a drop is stored once. This is how bad debt
 * or a loss realisation shows up in an ERC-4626 vault.
 */
export function detectSharePriceDrops(vault: MorphoVault): ProductEventDraft[] {
  return dailySharePriceDrops(vault.history, {
    slug: morphoVaultSlug(vault.chainId, vault.address),
    chainId: vault.chainId,
    address: vault.address,
    source: vault.roles ? 'on-chain' : 'morpho-api',
  });
}

/** The same rule over any daily share price history ([epoch ms, price] points, any order). */
export function dailySharePriceDrops(
  points: readonly (readonly [number, number])[],
  t: { slug: string; chainId: number; address: string; source: EventSource },
  /** Smallest fall that counts, as a ratio. */
  min = SHARE_PRICE_DROP_MIN,
): ProductEventDraft[] {
  const history = points.toSorted((a, b) => a[0] - b[0]);
  const out: ProductEventDraft[] = [];
  for (let i = 1; i < history.length; i++) {
    const [fromMs, from] = history[i - 1]!;
    const [toMs, to] = history[i]!;
    if (!(from > 0) || to >= from * (1 - min)) continue;
    const day = new Date(toMs).toISOString().slice(0, 10);
    out.push(
      buildEvent(
        'share-price-drop',
        {
          dedupeKey: `share-price-drop:${t.slug}:${day}`,
          productSlug: t.slug,
          chainId: t.chainId,
          address: t.address,
          at: new Date(toMs),
          source: t.source,
        },
        {
          from,
          to,
          changePct: ((to - from) / from) * 100,
          fromAt: new Date(fromMs).toISOString(),
          toAt: new Date(toMs).toISOString(),
        },
      ),
    );
  }
  return out;
}
