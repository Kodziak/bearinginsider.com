import { eulerHookState } from './euler';

/** Where an Euler vault's hooks and caps were read: the vault contract, or Euler's API before. */
const eulerBasis = (e: { onchainAt?: string | null } | undefined) =>
  e?.onchainAt ? 'Vault contract' : 'Euler API';
/**
 * Redemption terms, access and deposit status of a vault, derived from facts a source states.
 * A value that cannot be derived is 'unknown'; nothing here guesses. Pure: `now` is a parameter.
 */

export type ExitTerm =
  'instant' | 'daily' | 'weekly' | 'monthly' | 'open-ended' | 'fixed-term' | 'unknown';

/** 'level-N' is Accountable's permissionLevel as the API reports it (see PERMISSION_LEVELS). */
export type AccessTerm = 'kyc' | 'permissionless' | 'gated' | `level-${number}` | 'unknown';

export type StatusTerm = 'open' | 'capped' | 'paused' | 'closed' | 'unknown';

/**
 * What Accountable's permissionLevel means, as its own app labels it (yield.accountable.capital
 * front-end, checked 2026-12-05): 0 Permissionless, 1 KYC Required, 2 Whitelist.
 * An unlisted level is shown as the raw number.
 */
export const PERMISSION_LEVELS: Record<number, 'permissionless' | 'kyc' | 'gated'> = {
  0: 'permissionless',
  1: 'kyc',
  2: 'gated',
};
const PERMISSION_LABEL: Record<number, string> = {
  0: 'Permissionless',
  1: 'KYC required',
  2: 'Whitelist',
};

/** Share of capacity used from which a vault counts as capped. */
export const CAPPED_AT = 0.99;

const DAY_S = 86_400;

/**
 * Exit facts read once by hand from a primary source, where the data we store does not carry them.
 * Each states its source and the day it was checked. Re-check when a vault's terms change.
 */
export interface ReviewedExit {
  /** Typical settlement or withdrawal period in days, as the source states it. */
  days?: number;
  /** A calendar rule instead of a period (Nest: monthly processing). */
  exit?: ExitTerm;
  basis: string;
  source: string;
  checkedAt: string;
}

/**
 * Nest: `redemptionPolicy` in the page data of app.plume.org (Plume's own app for Nest vaults),
 * by Nest slug. expectedSettlementDays is what the app shows as the typical redemption time.
 */
export const NEST_REVIEWED_EXIT: Record<string, ReviewedExit> = Object.fromEntries(
  (
    [
      ['nest-opal-vault', 4],
      ['nest-treasury-vault', 4],
      ['nest-basis-vault', 4],
      ['nest-wisdom-vault', 4],
      ['nest-scope-vault', 4],
      ['nbitget1', 3],
      ['plume-factor-vault', 10],
      ['nest-acrdx-vault', 90],
      ['nest-goldfinch-vault', 90],
    ] as const
  ).map(([slug, days]) => [
    slug,
    {
      days,
      basis: `Plume app: redemptions typically settle in ${days} days`,
      source: `https://app.plume.org/vaults/${slug}`,
      checkedAt: '2026-12-15',
    },
  ]),
);
NEST_REVIEWED_EXIT['nest-onre-vault'] = {
  exit: 'monthly',
  basis: 'Plume app: redemptions process in the first week of each calendar month',
  source: 'https://app.plume.org/vaults/nest-onre-vault',
  checkedAt: '2026-12-15',
};

/**
 * Upshift EVM vaults: the withdrawal period is `lagDuration()` on the vault contract (Upshift docs,
 * docs.upshift.finance/vault-architecture/risk-controls: a request becomes claimable after it, and
 * claimable redemptions are processed daily). Read with eth_call, by lowercased vault address.
 */
export const UPSHIFT_REVIEWED_LAG: Record<string, ReviewedExit> = {
  '0x74ad2f789ed583dbd141bbdafc673fe1f033718b': {
    days: 3,
    basis:
      'Vault contract lagDuration() is 3 days; Upshift processes claimable redemptions daily (Upshift docs)',
    source:
      'https://etherscan.io/address/0x74ad2f789ed583dbd141bbdafc673fe1f033718b#readProxyContract',
    checkedAt: '2026-12-15',
  },
};

/**
 * On-chain savings tokens: exit facts by provider (or product key, which wins), each read from the
 * source named. 'liquidity' terms apply only while the product's liquidity view is above zero.
 */
export const ONCHAIN_REVIEWED_EXIT: Record<
  string,
  ReviewedExit & { access?: AccessTerm; accessBasis?: string; whileLiquid?: boolean }
> = {
  sky: {
    exit: 'instant',
    basis:
      'sUSDS contract (SUsds.sol): maxWithdraw is the holder’s whole balance, no queue or cooldown; Sky docs: no fees on this route',
    source: 'https://github.com/sky-ecosystem/sdai/blob/susds/src/SUsds.sol',
    checkedAt: '2026-12-15',
    access: 'permissionless',
    accessBasis: 'sUSDS contract: deposit and mint have no allowlist',
  },
  ethena: {
    // Contract and docs disagree, so the longer of the two is the term (as for Upshift Stellar).
    days: 7,
    basis:
      'Ethena docs: the unstaking cooldown is dynamic, currently 1 to 7 days, set by governance; the staking contract’s cooldownDuration() read 0 on 2026-12-15',
    source: 'https://docs.ethena.fi/video-guides/how-to-stake-usde',
    checkedAt: '2026-12-15',
  },
  spark: {
    exit: 'instant',
    whileLiquid: true,
    basis:
      'Spark docs: withdrawals are instant up to the idle balance in the vault; larger ones go through the Savings Vault Intents flow',
    source: 'https://docs.spark.finance/dev/savings/spark-vaults-v2',
    checkedAt: '2026-12-15',
    access: 'permissionless',
    accessBasis: 'Spark Vault V2 contract: maxDeposit is unlimited and deposit has no role check',
  },
  maple: {
    days: 30,
    basis:
      'Maple docs: withdrawal requests join a first-in, first-out queue, typically processed in under 2 days, up to 30 days depending on liquidity',
    source: 'https://docs.maple.finance/integrate/ethereum-mainnet/smart-contract-integration',
    checkedAt: '2026-12-15',
    access: 'gated',
    accessBasis:
      'Maple docs: deposits go through SyrupRouter with authorization by PoolPermissionManager',
  },
  fluid: {
    exit: 'instant',
    whileLiquid: true,
    basis:
      'Fluid: withdrawals are instant up to the amount withdrawable under Fluid Liquidity’s withdrawal limit, which expands over time',
    source: 'https://docs.fluid.instadapp.io/fluid-integration/lending/read/lending-tokens.html',
    checkedAt: '2026-12-15',
  },
  circle: {
    exit: 'instant',
    basis:
      'Circle: subscriptions and redemptions settle atomically in real time (T+0) through the Teller, for eligible onboarded holders',
    source: 'https://developers.circle.com/tokenized/usyc/overview',
    checkedAt: '2026-12-15',
    access: 'kyc',
    accessBasis:
      'Circle: USYC is available only to entities that are not U.S. Persons (Regulation S), and eligibility restrictions apply',
  },
};

/** Products whose provider entry above does not apply: sUSDC is Spark Vault V1, not V2. */
const ONCHAIN_NOT_REVIEWED = new Set(['spark-susdc']);
const onchainReviewed = (v: TermsInput) =>
  v.onchain && !ONCHAIN_NOT_REVIEWED.has(v.onchain.key)
    ? (ONCHAIN_REVIEWED_EXIT[v.onchain.key] ?? ONCHAIN_REVIEWED_EXIT[v.provider])
    : undefined;

/** Days to the exit bucket they fit in (same buckets as a cooldown). */
const daysTerm = (days: number) => cooldownTerm(Math.round(days * DAY_S));

/** "30% of TVL by 4 business days, all by 60": the schedule against the vault's TVL. */
function scheduleText(
  s: { businessDays: number | null; usd: number }[],
  tvl: number | null,
): string | null {
  if (!tvl || tvl <= 0 || s.length === 0) return null;
  const first = s[0]!;
  const full = s.find((x) => x.usd >= tvl * 0.999);
  const share = (x: { usd: number }) => `${Math.min(100, Math.round((x.usd / tvl) * 100))}%`;
  const bd = (x: { businessDays: number | null }) =>
    x.businessDays === null
      ? 'a stated date'
      : `${x.businessDays} business day${x.businessDays === 1 ? '' : 's'}`;
  return full && full !== first
    ? `Nest API schedule commits ${share(first)} of TVL by ${bd(first)}, all by ${bd(full)}`
    : `Nest API schedule commits ${share(first)} of TVL by ${bd(first)}`;
}

/**
 * Ember states the withdrawal period as days or as text ("Up to 7 days", "2 Weeks", "Monthly",
 * "Quarterly"). The text is read for a number and a unit, nothing else.
 */
export function emberExitDays(v: {
  withdrawalDays: number | null;
  withdrawalText: string | null;
}): number | null {
  if (v.withdrawalText) {
    const t = v.withdrawalText.trim().toLowerCase();
    const named = { daily: 1, weekly: 7, biweekly: 14, monthly: 30, quarterly: 90 }[t];
    if (named) return named;
    const m = /^(?:up to )?(\d+)\s*(d|days?|weeks?|months?)$/.exec(t);
    if (m) return Number(m[1]) * (m[2]!.startsWith('w') ? 7 : m[2]!.startsWith('m') ? 30 : 1);
    return null;
  }
  return v.withdrawalDays;
}

/** The fields of a vault summary that terms are derived from (structural, so tests need no app types). */
export interface TermsInput {
  provider: string;
  capacityUsed: number | null;
  accountable?: {
    implementation: string;
    maturesAt: string | null;
    permissionLevel: number | null;
    canDeposit: boolean | null;
    isPaused: boolean | null;
    depositClosesAt: string | null;
  };
  morpho?: { withdrawableAssets: number | null };
  earn?: { cooldownSeconds: number | null };
  /** Atoma: withdrawal epoch length and pause flag read from the vault contract. */
  atoma?: { epochDurationSec: number | null; paused: boolean };
  /** Lagoon: flags and state as Lagoon's API states them. */
  lagoon?: { paused: boolean | null; whitelist: boolean | null; state: string | null };
  /**
   * Upshift: the API's requires_kyc flag, and which chain family the vault is on. Only vaults with
   * status active are in the snapshot.
   */
  upshift?: {
    requiresKyc: boolean | null;
    kind?: string;
    address?: string;
    chainId?: number;
    /** Contract reads, on EVM vaults on chains we read (upshift-onchain.ts). */
    onchain?: {
      block: number;
      lagSeconds: number | null;
      depositsPaused: boolean | null;
      withdrawalsPaused: boolean | null;
      depositCap: number | null;
      totalAssets: number | null;
    } | null;
  };
  /** Kamino Earn: the balance the vault holds uninvested, and the reserves it lends to. */
  kamino?: {
    availableUsd: number | null;
    allocations: { ratio: number; utilization: number | null }[];
  };
  /** Nest: its own slug, TVL and the liquidity schedule its API states. */
  nest?: {
    slug: string;
    tvlUsd: number | null;
    liquiditySchedule: { date: string; businessDays: number | null; usd: number }[];
  };
  /** Ember: the withdrawal period, tags and per-chain state its API states. */
  ember?: {
    withdrawalDays: number | null;
    withdrawalText: string | null;
    withdrawalsDisabled: boolean;
    withdrawalAllowlist: boolean;
    isPrivate: boolean;
    kycRequired: boolean;
    deprecated: boolean;
    chains: { status: string | null; onchain?: { depositsPaused: boolean | null } | null }[];
    instant: { fee: number; holdback: number } | null;
  };
  /** Pareto: epoch state and switches read from the vault contract. */
  pareto?: {
    defaulted: boolean | null;
    epoch: {
      running: boolean | null;
      endsAt: string | null;
      durationSec: number | null;
      bufferSec: number | null;
    };
    midEpochDeposits: boolean | null;
    wallet: { keyring: string | null };
    earlyExit: { enabled: boolean; aprDropPp: number | null } | null;
  };
  /**
   * Euler: operations routed through the vault's hook contract, the assets withdrawable now (cash)
   * and the supply cap (null: none, 0: deposits closed).
   */
  euler?: {
    hooks: { target: string | null; operations: string[] };
    cash: number | null;
    supplyCap: number | null;
    /** Set when the vault was read from its contract (else Euler's API figures). */
    onchainAt?: string | null;
  };
  /**
   * On-chain savings tokens (onchain-vaults: Sky, Ethena, Spark, Maple, Fluid, Circle, Centrifuge):
   * the product key, the liquidity a view gives for exit (null: none read) and a cooldown read
   * from the contract (Ethena).
   */
  onchain?: { key: string; liquidityAssets: number | null; cooldownSeconds: number | null };
  /** Wildcat: state and hooks read from the market contract. */
  wildcat?: {
    isClosed: boolean;
    isDelinquent: boolean;
    withdrawalCycleSeconds: number | null;
    access: {
      /** ISO time before which the hooks refuse withdrawal requests (fixed-term markets). */
      fixedTermEnd: string | null;
      mode: 'open' | 'credential' | null;
    };
  };
  /**
   * Blockhouse's Royco tranches: pause flags, request settings and the Bedrock vault's cycle, which
   * a redemption (paid in Bedrock shares) still has to pass.
   */
  royco?: {
    paused: boolean | null;
    requests: { enabled: boolean; redemptionDelaySec: number } | null;
    market: {
      paused: boolean | null;
      entryPointPaused: boolean | null;
      /** The market's oracle refuses Bedrock's price as older than its limit. */
      priceStale?: boolean | null;
    } | null;
    /** The Bedrock vault's epoch plus its buffer, in seconds; null when unread. */
    bedrockCycleSec: number | null;
  };
  /** Concrete: access, pause and queue state read from the vault contract (see concreteAccess). */
  concrete?: {
    access: {
      state: 'paused' | 'closed' | 'whitelist' | 'role' | 'full' | 'open' | 'unknown';
      basis: string;
    };
    exit: { queueActive: boolean | null; exitHook: boolean };
  };
}

export interface TermsContext {
  /** Epoch ms. */
  now: number;
  /** Midas: a SetInstantFee event is on record for the product's redemption vault. */
  midasInstantRedemption?: boolean;
}

export interface Terms {
  exit: ExitTerm;
  /** What the exit value rests on, one plain phrase. Null when unknown. */
  exitBasis: string | null;
  access: AccessTerm;
  accessBasis: string | null;
  status: StatusTerm;
  statusBasis: string | null;
}

/** Cooldown in seconds to the redemption bucket it fits in. Null: longer than a month or unread. */
export function cooldownTerm(seconds: number | null): ExitTerm {
  if (seconds === null || seconds < 0) return 'unknown';
  if (seconds === 0) return 'instant';
  if (seconds <= DAY_S) return 'daily';
  if (seconds <= 7 * DAY_S) return 'weekly';
  if (seconds <= 31 * DAY_S) return 'monthly';
  return 'unknown';
}

function exitOf(v: TermsInput, ctx: TermsContext): Pick<Terms, 'exit' | 'exitBasis'> {
  const unknown = { exit: 'unknown', exitBasis: null } as const;
  const a = v.accountable;
  if (a) {
    // matures_at is null on every fixed-term loan seen so far, so the loan type decides, not the date.
    if (a.maturesAt || a.implementation === 'COLLATERAL_FIXED_TERM')
      return { exit: 'fixed-term', exitBasis: 'Accountable loan type: fixed term' };
    if (a.implementation === 'OPEN_TERM')
      return { exit: 'open-ended', exitBasis: 'Accountable loan type: open term' };
    return unknown;
  }
  if (v.provider === 'midas')
    return ctx.midasInstantRedemption
      ? { exit: 'instant', exitBasis: 'Instant redemption set in the redemption vault contract' }
      : unknown;
  if (v.earn) {
    const exit = cooldownTerm(v.earn.cooldownSeconds);
    return exit === 'unknown'
      ? unknown
      : { exit, exitBasis: 'Cooldown read from the share token contract' };
  }
  if (v.atoma) {
    const exit = cooldownTerm(v.atoma.epochDurationSec);
    return exit === 'unknown'
      ? unknown
      : { exit, exitBasis: 'Withdrawal epoch length read from the vault contract' };
  }
  // Lagoon: ERC-7540 requests are settled by the curator. The API gives an observed average
  // settlement time, not a promised period, so the exit stays unknown.
  // Upshift: instant_redeem_config is the swap path of RWA holders, and withdrawal_margin_seconds is
  // a display buffer on an on-chain lag the API does not give. Stellar vaults are instant-redeem
  // per Upshift's docs, 24 hours per its app; an EVM vault's lag comes from a contract read (UPSHIFT_REVIEWED_LAG).
  if (v.upshift) {
    if (v.upshift.kind === 'stellar')
      return {
        // The app and the docs disagree, so the longer of the two is the term.
        exit: daysTerm(1),
        exitBasis:
          "Upshift's app states 24 hours for the Stellar vault; its docs say Stellar vaults redeem instantly, up to the vault's local balance (checked 2026-12-15)",
      };
    const o = v.upshift.onchain;
    if (o?.withdrawalsPaused === true)
      return {
        exit: 'unknown',
        exitBasis: `Vault contract: withdrawalsPaused() is true (block ${o.block})`,
      };
    // A lag of 0 on a lending pool does not say a redemption is paid at once: left unknown.
    if (o && o.lagSeconds !== null && o.lagSeconds > 0) {
      const exit = cooldownTerm(o.lagSeconds);
      const days = Number((o.lagSeconds / DAY_S).toFixed(2));
      return {
        exit,
        exitBasis: `Vault contract: lagDuration() is ${days} ${days === 1 ? 'day' : 'days'} before a redemption can be claimed (read on-chain, block ${o.block}); Upshift processes claimable redemptions daily (Upshift docs)`,
      };
    }
    const lag = v.upshift.address ? UPSHIFT_REVIEWED_LAG[v.upshift.address.toLowerCase()] : null;
    if (lag?.days !== undefined) {
      const exit = daysTerm(lag.days);
      return exit === 'unknown'
        ? unknown
        : { exit, exitBasis: `${lag.basis} (checked ${lag.checkedAt})` };
    }
    return unknown;
  }
  // Nest: the settlement time Plume's app states, with the liquidity schedule the API commits to.
  if (v.nest) {
    const r = NEST_REVIEWED_EXIT[v.nest.slug];
    const sched = scheduleText(v.nest.liquiditySchedule, v.nest.tvlUsd);
    if (r) {
      const exit = r.exit ?? (r.days !== undefined ? daysTerm(r.days) : 'unknown');
      if (exit !== 'unknown')
        return {
          exit,
          exitBasis: `${r.basis} (checked ${r.checkedAt})${sched ? `; ${sched}` : ''}`,
        };
    }
    return unknown;
  }
  if (v.royco) {
    const r = v.royco;
    if (!r.requests || r.bedrockCycleSec === null) return unknown;
    const hours = Math.round(r.requests.redemptionDelaySec / 3_600);
    const days = Math.round((r.bedrockCycleSec / DAY_S) * 10) / 10;
    return {
      exit: cooldownTerm(r.requests.redemptionDelaySec + r.bedrockCycleSec),
      exitBasis: `Royco EntryPoint: a redemption request executes after ${hours} hours and pays Bedrock vault shares, which leave that vault by a request between cycles, paid once the next ${days}-day cycle has settled`,
    };
  }
  if (v.pareto) {
    const p = v.pareto;
    if (p.epoch.durationSec === null || p.epoch.durationSec <= 0) return unknown;
    const total = p.epoch.durationSec + (p.epoch.bufferSec ?? 0);
    const days = Math.round((total / DAY_S) * 10) / 10;
    const early =
      p.earlyExit?.enabled && p.earlyExit.aprDropPp !== null
        ? `; a conditional early exit is on, for a fall of more than ${p.earlyExit.aprDropPp} ${p.earlyExit.aprDropPp === 1 ? 'percentage point' : 'percentage points'} in the stated rate`
        : '';
    return {
      exit: cooldownTerm(total),
      exitBasis: `Vault contract: a withdrawal is requested between epochs and claimed once the next epoch has settled; the epoch is ${days} days with its buffer${early}`,
    };
  }
  if (v.wildcat) {
    const w = v.wildcat;
    const end = w.access.fixedTermEnd ? Date.parse(w.access.fixedTermEnd) : NaN;
    if (Number.isFinite(end) && end > ctx.now)
      return {
        exit: 'fixed-term',
        exitBasis: `Market hooks: withdrawal requests are refused until ${w.access.fixedTermEnd!.slice(0, 10)}`,
      };
    if (w.withdrawalCycleSeconds === null) return unknown;
    return {
      exit: cooldownTerm(w.withdrawalCycleSeconds),
      exitBasis:
        'Market contract: a withdrawal request is paid when its cycle ends, as far as the market’s reserves cover it; what they do not cover waits in a queue paid first-in first-out',
    };
  }
  if (v.concrete) {
    const c = v.concrete.exit;
    return {
      exit: 'unknown',
      exitBasis:
        c.queueActive === false
          ? 'Vault contract: the withdrawal queue is off, so withdrawals are not queued by epoch; how long they take is not read'
          : `Vault contract: withdrawals are queued by epoch and claimed after an operator processes the epoch; nothing on-chain sets how often${c.exitHook ? ', and a hook runs on withdrawal and redemption' : ''}`,
    };
  }
  if (v.ember) {
    const e = v.ember;
    if (e.withdrawalsDisabled)
      return { exit: 'unknown', exitBasis: 'Ember tags the vault “Withdrawal Disabled”' };
    const days = emberExitDays(e);
    const stated =
      e.withdrawalText ??
      (e.withdrawalDays === null
        ? null
        : `${e.withdrawalDays} ${e.withdrawalDays === 1 ? 'day' : 'days'}`);
    if (stated === null) return unknown;
    const pctOf = (r: number) => `${Number((r * 100).toFixed(2))}%`;
    const notes = [
      `Ember API: withdrawal period “${stated}”`,
      e.instant
        ? `an instant exit through Ember Atomic pays ${pctOf(1 - e.instant.holdback)} now for a ${pctOf(e.instant.fee)} fee, while it has capacity`
        : null,
      e.withdrawalAllowlist ? 'Ember’s API marks withdrawals as restricted' : null,
    ].filter((x) => x !== null);
    // Longer than a month has no bucket: the basis still says what Ember states.
    return { exit: days === null ? 'unknown' : daysTerm(days), exitBasis: notes.join('; ') };
  }
  // Kamino Earn: the kvault program pays a withdrawal from the vault's uninvested balance, then from
  // a reserve it lends to, as far as that reserve has free liquidity (Kamino-Finance/kvault,
  // operations/vault_operations.rs, withdraw).
  if (v.kamino) {
    const held = (v.kamino.availableUsd ?? 0) > 0;
    const free = v.kamino.allocations.some(
      (x) => x.ratio > 0 && x.utilization !== null && x.utilization < 1,
    );
    return held || free
      ? {
          exit: 'instant',
          exitBasis:
            'Kamino vault program: paid from the uninvested balance, then from reserves up to their free liquidity',
        }
      : unknown;
  }
  // Euler: an EVK vault is ERC-4626. Withdrawals are immediate up to the cash the vault holds,
  // unless the governor routes withdraw/redeem through a hook contract (which can restrict them).
  if (v.euler) {
    // A hooked operation calls the hook contract; with no hook target EVK disables it outright.
    if (eulerHookState(v.euler.hooks, ['withdraw', 'redeem']) !== 'free') return unknown;
    return v.euler.cash !== null && v.euler.cash > 0
      ? {
          exit: 'instant',
          exitBasis: 'ERC-4626 withdrawal, up to the cash the vault holds (not lent out)',
        }
      : unknown;
  }
  if (v.onchain) {
    const r = onchainReviewed(v);
    if (!r) return unknown;
    if (r.whileLiquid && !((v.onchain.liquidityAssets ?? 0) > 0)) return unknown;
    const exit = r.exit ?? (r.days !== undefined ? daysTerm(r.days) : 'unknown');
    return exit === 'unknown'
      ? unknown
      : { exit, exitBasis: `${r.basis} (checked ${r.checkedAt})` };
  }
  if (v.morpho) {
    const w = v.morpho.withdrawableAssets;
    return w !== null && w > 0
      ? { exit: 'instant', exitBasis: 'ERC-4626 withdrawal, up to the liquidity withdrawable now' }
      : unknown;
  }
  return unknown;
}

function accessOf(v: TermsInput): Pick<Terms, 'access' | 'accessBasis'> {
  const a = v.accountable;
  if (a && a.permissionLevel !== null) {
    const known = PERMISSION_LEVELS[a.permissionLevel];
    return {
      access: known ?? `level-${a.permissionLevel}`,
      accessBasis: known
        ? `Accountable app: ${PERMISSION_LABEL[a.permissionLevel]} (permissionLevel ${a.permissionLevel})`
        : `Accountable permissionLevel ${a.permissionLevel} (not a level the app labels)`,
    };
  }
  if (v.lagoon && v.lagoon.whitelist !== null)
    return v.lagoon.whitelist
      ? { access: 'gated', accessBasis: 'Lagoon API: whitelist is activated' }
      : { access: 'permissionless', accessBasis: 'Lagoon API: whitelist is not activated' };
  if (v.upshift && v.upshift.requiresKyc !== null)
    return v.upshift.requiresKyc
      ? { access: 'kyc', accessBasis: 'Upshift API: requires_kyc is true' }
      : {
          access: 'unknown',
          accessBasis:
            'Upshift API: requires_kyc is false, which says no KYC check, not that every address can deposit',
        };
  if (v.royco)
    return {
      access: 'kyc',
      accessBasis:
        'Blockhouse docs: Pareto requires a Keyring identity check before a deposit, and a tranche is entered with Bedrock vault shares; not offered to US persons. The tranche contract itself is not read for a wallet check',
    };
  if (v.pareto && v.provider === 'blockhouse')
    return v.pareto.wallet.keyring !== null
      ? {
          access: 'kyc',
          accessBasis:
            'Vault contract: deposits and withdrawal requests check the wallet against a Keyring credential policy (isWalletAllowed); Blockhouse’s docs add that the vault is not offered to US persons',
        }
      : {
          access: 'unknown',
          accessBasis:
            'Vault contract: no wallet checker is set; Blockhouse’s docs still describe a Keyring check and no US persons',
        };
  if (v.pareto)
    return v.pareto.wallet.keyring !== null
      ? {
          access: 'kyc',
          accessBasis:
            'Vault contract: deposits and withdrawal requests check the wallet against a Keyring credential policy (isWalletAllowed); Pareto’s docs describe credential and entity review before access',
        }
      : {
          access: 'unknown',
          accessBasis:
            'Vault contract: no wallet checker is set, so isWalletAllowed lets every wallet through; Pareto’s docs still describe onboarding in its app',
        };
  if (v.wildcat?.access.mode) {
    return v.wildcat.access.mode === 'open'
      ? {
          access: 'permissionless',
          accessBasis:
            'Market hooks: deposits need no credential, or a provider gives one to an address that never used Wildcat; sanctioned addresses are refused',
        }
      : {
          access: 'gated',
          accessBasis:
            'Market hooks: deposits need a credential from a provider that does not issue one to an arbitrary address',
        };
  }
  if (v.concrete) {
    const a = v.concrete.access.state;
    return a === 'whitelist' || a === 'role'
      ? { access: 'gated', accessBasis: `Vault contract: ${v.concrete.access.basis}` }
      : { access: 'unknown', accessBasis: `Vault contract: ${v.concrete.access.basis}` };
  }
  if (v.ember) {
    if (v.ember.kycRequired)
      return { access: 'kyc', accessBasis: 'Ember tags the vault “Kyc_Required”' };
    if (v.ember.isPrivate) return { access: 'gated', accessBasis: 'Ember marks the vault private' };
    return {
      access: 'unknown',
      accessBasis:
        'Ember’s API states no KYC requirement for the vault, which does not say that every address can deposit',
    };
  }
  if (v.euler) {
    const state = eulerHookState(v.euler.hooks, ['deposit', 'mint']);
    if (state === 'disabled')
      return {
        access: 'unknown',
        accessBasis: `${eulerBasis(v.euler)}: deposits are disabled (hooked with no hook target)`,
      };
    return state === 'hooked'
      ? {
          access: 'unknown',
          accessBasis: `${eulerBasis(v.euler)}: deposits go through a hook contract, which can restrict them`,
        }
      : {
          access: 'permissionless',
          accessBasis: `${eulerBasis(v.euler)}: no hook on deposit or mint, so any address can deposit`,
        };
  }
  if (v.provider === 'midas')
    return {
      access: 'kyc',
      accessBasis: 'Midas primary minting and redemption need Midas onboarding (KYC)',
    };
  if (v.onchain) {
    const r = onchainReviewed(v);
    if (r?.access) return { access: r.access, accessBasis: r.accessBasis ?? null };
  }
  return { access: 'unknown', accessBasis: null };
}

function statusOf(v: TermsInput, ctx: TermsContext): Pick<Terms, 'status' | 'statusBasis'> {
  const a = v.accountable;
  if (a) {
    if (a.isPaused) return { status: 'paused', statusBasis: 'Accountable API: is_paused' };
    const closesAt = a.depositClosesAt ? Date.parse(a.depositClosesAt) : NaN;
    if (a.canDeposit === false || closesAt <= ctx.now)
      return {
        status: 'closed',
        statusBasis:
          a.canDeposit === false
            ? 'Accountable API: can_deposit is false'
            : 'Deposit window has closed',
      };
    if (a.canDeposit === null) return { status: 'unknown', statusBasis: null };
    if (v.capacityUsed !== null && v.capacityUsed >= CAPPED_AT)
      return { status: 'capped', statusBasis: 'Capacity used is 99% or more' };
    return { status: 'open', statusBasis: 'Accountable API: can_deposit is true' };
  }
  if (v.atoma?.paused) return { status: 'paused', statusBasis: 'Vault contract: paused() is true' };
  if (v.lagoon?.paused) return { status: 'paused', statusBasis: 'Lagoon API: the vault is paused' };
  if (v.lagoon?.state && /^closed$/i.test(v.lagoon.state))
    return { status: 'closed', statusBasis: 'Lagoon API: vault state is closed' };
  if (v.royco) {
    const r = v.royco;
    if (r.paused === true || r.market?.paused === true || r.market?.entryPointPaused === true)
      return {
        status: 'paused',
        statusBasis: 'Royco contracts: the tranche, the market or the EntryPoint is paused',
      };
    if (r.market?.priceStale === true)
      return {
        status: 'closed',
        statusBasis:
          'Royco market: its oracle refuses the Bedrock share price as older than its limit, so the market’s accounting reverts until the Bedrock cycle settles',
      };
    if (r.requests === null || r.paused === null) return { status: 'unknown', statusBasis: null };
    if (!r.requests.enabled)
      return {
        status: 'closed',
        statusBasis: 'Royco EntryPoint: requests are off for this tranche',
      };
    return {
      status: 'open',
      statusBasis:
        'Royco EntryPoint: deposit requests are on; the market takes deposits only while junior coverage stays above its minimum',
    };
  }
  if (v.pareto) {
    const p = v.pareto;
    if (p.defaulted === true)
      return {
        status: 'closed',
        statusBasis:
          'Vault contract: defaulted() is true; Pareto’s docs say deposits and withdrawal requests are then paused',
      };
    if (p.epoch.running === null) return { status: 'unknown', statusBasis: null };
    if (v.capacityUsed !== null && v.capacityUsed >= CAPPED_AT)
      return { status: 'capped', statusBasis: 'Capacity used is 99% or more' };
    if (p.epoch.running && p.midEpochDeposits !== true)
      return {
        status: 'closed',
        statusBasis: `Vault contract: an epoch is running${p.epoch.endsAt ? ` until ${p.epoch.endsAt.slice(0, 10)}` : ''} and the vault takes deposits only between epochs`,
      };
    return {
      status: 'open',
      statusBasis: p.epoch.running
        ? 'Vault contract: the vault takes deposits while an epoch runs, subject to the wallet check'
        : 'Vault contract: no epoch is running, so the deposit window is open, subject to the wallet check',
    };
  }
  if (v.wildcat?.isClosed)
    return { status: 'closed', statusBasis: 'Market contract: the borrower has closed the market' };
  if (v.wildcat?.isDelinquent)
    return {
      status: 'unknown',
      statusBasis: 'Market contract: delinquent (reserves below the required ratio)',
    };
  if (v.concrete) {
    const a = v.concrete.access.state;
    if (a === 'paused')
      return { status: 'paused', statusBasis: 'Vault contract: paused() is true' };
    if (a === 'closed')
      return { status: 'closed', statusBasis: `Vault contract: ${v.concrete.access.basis}` };
    if (a === 'full')
      return { status: 'capped', statusBasis: `Vault contract: ${v.concrete.access.basis}` };
    // A whitelist or role gate is access, not state: the vault itself takes deposits.
    return a === 'open'
      ? { status: 'open', statusBasis: `Vault contract: ${v.concrete.access.basis}` }
      : a === 'unknown'
        ? { status: 'unknown', statusBasis: `Vault contract: ${v.concrete.access.basis}` }
        : {
            status: 'open',
            statusBasis:
              'Vault contract: not paused, below its limit; the deposit hook admits listed addresses only',
          };
  }
  if (v.ember) {
    // A chain whose contract has deposits paused is paused, whatever the API's status says.
    const states = v.ember.chains.map((c) =>
      c.onchain?.depositsPaused === true ? 'paused' : (c.status?.toLowerCase() ?? null),
    );
    if (states.length > 0 && states.every((s) => s === 'paused'))
      return {
        status: 'paused',
        statusBasis: 'Ember API and vault contracts: the vault is paused on every chain',
      };
    if (v.ember.deprecated)
      return {
        status: 'closed',
        statusBasis: 'Ember tags the vault “Deprecated”, which blocks deposits in its app',
      };
    if (v.capacityUsed === null || v.capacityUsed < CAPPED_AT)
      return states.includes('active')
        ? {
            status: 'open',
            statusBasis: `Ember API: active${states.includes('paused') ? ' on at least one chain, paused on another' : ''}, below its deposit cap`,
          }
        : { status: 'unknown', statusBasis: null };
  }
  if (v.wildcat && (v.capacityUsed === null || v.capacityUsed < CAPPED_AT))
    return v.capacityUsed === null
      ? { status: 'closed', statusBasis: 'Market contract: the deposit cap is zero' }
      : { status: 'open', statusBasis: 'Market contract: not closed, below its deposit cap' };
  if (v.euler?.supplyCap === 0)
    return { status: 'closed', statusBasis: `${eulerBasis(v.euler)}: the supply cap is zero` };
  if (v.euler && eulerHookState(v.euler.hooks, ['deposit', 'mint']) === 'disabled')
    return {
      status: 'closed',
      statusBasis: `${eulerBasis(v.euler)}: deposits are disabled (hooked with no hook target)`,
    };
  if (v.capacityUsed !== null && v.capacityUsed >= CAPPED_AT)
    return { status: 'capped', statusBasis: 'Capacity used is 99% or more' };
  if (v.euler)
    return {
      status: 'open',
      statusBasis: `${eulerBasis(v.euler)}: below the supply cap (pause state is not read)`,
    };
  if (v.atoma) return { status: 'open', statusBasis: 'Vault contract: not paused, below its cap' };
  if (v.onchain && v.provider === 'spark' && onchainReviewed(v))
    return {
      status: 'open',
      statusBasis:
        'Spark docs: the Vault V2 contract has no pause; its maxDeposit is unlimited (contract)',
    };
  if (v.upshift?.onchain) {
    const o = v.upshift.onchain;
    if (o.depositsPaused === true)
      return {
        status: 'paused',
        statusBasis: `Vault contract: depositsPaused() is true (block ${o.block})`,
      };
    if (
      o.depositCap !== null &&
      o.depositCap > 0 &&
      o.totalAssets !== null &&
      o.totalAssets >= o.depositCap * CAPPED_AT
    )
      return {
        status: 'capped',
        statusBasis: 'Vault contract: total assets are 99% or more of depositCap()',
      };
    if (o.depositsPaused === false)
      return {
        status: 'open',
        statusBasis: `Vault contract: deposits are not paused${o.depositCap !== null ? ', below depositCap()' : ''}; Upshift API: status is active`,
      };
  }
  if (v.upshift)
    return {
      status: 'open',
      statusBasis: 'Upshift API: status is active, which its docs define as accepting deposits',
    };
  return {
    status: 'open',
    statusBasis: 'No cap reached and no pause reported (pause state is not read for this provider)',
  };
}

export function deriveTerms(v: TermsInput, ctx: TermsContext): Terms {
  return { ...exitOf(v, ctx), ...accessOf(v), ...statusOf(v, ctx) };
}
