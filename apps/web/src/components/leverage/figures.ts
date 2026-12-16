import {
  leverageUsed,
  leveragedNetApy,
  liquidationBuffer,
  maxInvestment,
  maxLeverage,
} from '@bearing/core/rates';
import type { LeverageRow } from '@/lib/leverage';

/** Below this much available to borrow a row cannot be used at any size worth listing first. */
export const USABLE_LIQUIDITY_USD = 50_000;

export type BorrowMode = 'worst' | 'spot';

export interface Figures {
  leverage: number;
  capped: boolean;
  atMax: boolean;
  /** The most leverage the market's max LTV allows, 1 ÷ (1 − LTV). Null when it has no limit. */
  cap: number | null;
  /** The collateral APY basis this figure set was computed on: 'headline', '7d' or '30d'. */
  basis: string;
  collateralApyUsed: number | null;
  /** Borrow APY the net figure uses, and which basis that is. */
  borrowUsed: number;
  borrowBasis: 'spot' | 'average' | 'spot only';
  net: number | null;
  /** Borrow APY at which net APY is zero at this leverage: collateral APY × L ÷ (L − 1). */
  breakEven: number | null;
  buffer: number | null;
  maxInvest: number | null;
}

export function figures(
  r: LeverageRow,
  choice: number | 'max',
  basis: string,
  mode: BorrowMode,
): Figures {
  const used = leverageUsed(choice, r.maxLtv);
  const c = r.collateralApy;
  const collateralApyUsed = basis === '7d' ? c.d7 : basis === '30d' ? c.d30 : c.headline;
  const avg = r.borrowAvg;
  const worse = mode === 'worst' && avg !== null && avg.rate > r.borrowApy;
  const borrowUsed = worse ? avg.rate : r.borrowApy;
  const cap = maxLeverage(r.maxLtv);
  return {
    ...used,
    cap: Number.isFinite(cap) ? cap : null,
    basis,
    collateralApyUsed,
    borrowUsed,
    borrowBasis: avg === null ? 'spot only' : worse ? 'average' : 'spot',
    net: leveragedNetApy(used.leverage, collateralApyUsed, borrowUsed),
    breakEven:
      collateralApyUsed !== null && used.leverage > 1 && Number.isFinite(used.leverage)
        ? (collateralApyUsed * used.leverage) / (used.leverage - 1)
        : null,
    buffer: liquidationBuffer(used.leverage, r.liquidationLtv),
    maxInvest: maxInvestment(used.leverage, r.availableUsd),
  };
}

/** Below this much available to borrow nobody can enter the loop now: the row leaves the list. */
export const NO_LIQUIDITY_USD = 1_000;

/**
 * Where a row is listed. 'usable' rows are ranked; 'thin' ones (under $50K to borrow, or a net APY
 * that is not positive) follow them; 'no-apy' rows have no collateral APY, so no net APY at all;
 * 'no-liquidity' rows have under NO_LIQUIDITY_USD to borrow and sit in a collapsed group.
 */
export type Group = 'usable' | 'thin' | 'no-apy' | 'no-liquidity';

export function groupOf(r: LeverageRow, f: Figures): Group {
  if (r.availableUsd < NO_LIQUIDITY_USD) return 'no-liquidity';
  if (f.collateralApyUsed === null) return 'no-apy';
  return unusableReason(r, f) === null ? 'usable' : 'thin';
}

const BASIS_WORDS: Record<string, string> = { '7d': '7-day', '30d': '30-day' };

/** Why a row is not in the ranked group, or null when it is. */
export function unusableReason(r: LeverageRow, f: Figures): string | null {
  if (r.availableUsd < NO_LIQUIDITY_USD) return 'Under $1,000 available to borrow now';
  if (f.collateralApyUsed === null) {
    const why = BASIS_WORDS[f.basis]
      ? `no ${BASIS_WORDS[f.basis]} price change stored for ${r.collateral.productName}`
      : r.collateralApyMissing
        ? r.collateralApyMissing.charAt(0).toLowerCase() + r.collateralApyMissing.slice(1)
        : `${r.collateral.productName} has no net APY yet`;
    return `No collateral APY: ${why}`;
  }
  if (r.availableUsd < USABLE_LIQUIDITY_USD) return 'Under $50K available to borrow';
  if (f.net !== null && f.net <= 0) return 'Net APY is not positive';
  return null;
}

/** What a position of `amount` (your own money) needs at the row's leverage, and whether it fits. */
export interface SizeFit {
  amount: number;
  /** Borrow needed: amount × (L − 1). */
  borrow: number;
  /** Total collateral bought: amount × L. */
  position: number;
  fits: boolean;
}

export function sizeFit(amount: number | null, f: Figures, availableUsd: number): SizeFit | null {
  if (amount === null || !(amount > 0) || !Number.isFinite(f.leverage)) return null;
  const borrow = amount * (f.leverage - 1);
  return { amount, borrow, position: amount * f.leverage, fits: borrow <= availableUsd };
}

/**
 * A typed amount in dollars: "250000", "250,000", "$250k", "1.5m". Null when it is not a positive
 * number. Rounded to whole dollars.
 */
export function parseAmount(text: string): number | null {
  const m = text
    .trim()
    .toLowerCase()
    .replace(/[$,\s_]/g, '')
    .match(/^(\d+(?:\.\d+)?|\.\d+)([kmb])?$/);
  if (!m) return null;
  const v = Number(m[1]) * (m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : m[2] === 'b' ? 1e9 : 1);
  return Number.isFinite(v) && v >= 1 && v <= 1e12 ? Math.round(v) : null;
}

/** 2 → "2×", 1.5 → "1.5×", 4.347 → "4.35×". */
export const fmtX = (v: number) => `${Number(v.toFixed(2))}×`;

/** The grid the stepper moves on: 1, 1.5, 2, ... up to the market's cap, then the cap itself. */
export function stepLeverage(current: number, dir: 1 | -1, cap: number | null): number {
  const eps = 1e-9;
  if (dir === 1) {
    const next = Math.floor(current * 2 + eps) / 2 + 0.5;
    return cap !== null && next > cap - eps ? cap : next;
  }
  const prev = Math.ceil(current * 2 - eps) / 2 - 0.5;
  return Math.max(1, prev);
}
