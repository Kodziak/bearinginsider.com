import {
  leverageUsed,
  leveragedNetApy,
  liquidationBuffer,
  maxInvestment,
  maxLeverage,
} from '@bearing/core';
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

/** Why a row sits in the lower group, or null when it is usable. */
export function unusableReason(r: LeverageRow, f: Figures): string | null {
  if (r.availableUsd < USABLE_LIQUIDITY_USD) return 'Under $50K available to borrow';
  if (f.net === null) return 'No collateral APY for this basis';
  if (f.net <= 0) return 'Net APY is not positive';
  return null;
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
