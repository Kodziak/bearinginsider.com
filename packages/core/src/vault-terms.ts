import { eulerHookState } from './euler';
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
  upshift?: { requiresKyc: boolean | null; kind?: string; address?: string; chainId?: number };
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
  /**
   * Euler: operations routed through the vault's hook contract, the assets withdrawable now (cash)
   * and the supply cap (null: none, 0: deposits closed).
   */
  euler?: {
    hooks: { target: string | null; operations: string[] };
    cash: number | null;
    supplyCap: number | null;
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
  if (v.euler) {
    const state = eulerHookState(v.euler.hooks, ['deposit', 'mint']);
    if (state === 'disabled')
      return {
        access: 'unknown',
        accessBasis: 'Euler API: deposits are disabled (hooked with no hook target)',
      };
    return state === 'hooked'
      ? {
          access: 'unknown',
          accessBasis: 'Euler API: deposits go through a hook contract, which can restrict them',
        }
      : {
          access: 'permissionless',
          accessBasis: 'Euler API: no hook on deposit or mint, so any address can deposit',
        };
  }
  if (v.provider === 'midas')
    return {
      access: 'kyc',
      accessBasis: 'Midas primary minting and redemption need Midas onboarding (KYC)',
    };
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
  if (v.euler?.supplyCap === 0)
    return { status: 'closed', statusBasis: 'Euler API: the supply cap is zero' };
  if (v.euler && eulerHookState(v.euler.hooks, ['deposit', 'mint']) === 'disabled')
    return {
      status: 'closed',
      statusBasis: 'Euler API: deposits are disabled (hooked with no hook target)',
    };
  if (v.capacityUsed !== null && v.capacityUsed >= CAPPED_AT)
    return { status: 'capped', statusBasis: 'Capacity used is 99% or more' };
  if (v.euler)
    return {
      status: 'open',
      statusBasis: 'Euler API: below the supply cap (pause state is not read)',
    };
  if (v.atoma) return { status: 'open', statusBasis: 'Vault contract: not paused, below its cap' };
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
