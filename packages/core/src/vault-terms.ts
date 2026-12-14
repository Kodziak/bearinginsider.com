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
  /** Upshift: the API's requires_kyc flag. Only vaults with status active are in the snapshot. */
  upshift?: { requiresKyc: boolean | null };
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
  // a display buffer on an on-chain lag the API does not give, so no exit speed is stated.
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
