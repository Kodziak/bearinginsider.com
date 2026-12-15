import type { AaveEMode, AaveReserve, MerklPoints } from '@bearing/core';
import { pct, usd } from '@/lib/format';

/**
 * Markets with less than this supplied are listed apart and their rates are not shown in tables:
 * on a few dollars one deposit moves utilization to 100% and the rate model runs to absurd APYs.
 */
export const MARKET_FLOOR_USD = 10_000;

/** APY as Morpho shows it. A full market on the rate ceiling runs to thousands of percent. */
export function fmtApy(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  if (v >= 10) return `${Math.round(v * 100).toLocaleString('en-US')}%`;
  if (v >= 0.1) return `${(v * 100).toFixed(1)}%`;
  return pct(v);
}

/** Loan-token amount without false precision: 12.3K, 4.56, 0.0071. */
export function fmtAmount(v: number): string {
  if (!Number.isFinite(v)) return '—';
  if (v === 0) return '0';
  if (Math.abs(v) >= 1_000) {
    return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(
      v,
    );
  }
  if (Math.abs(v) >= 1) return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return v.toLocaleString('en-US', { maximumSignificantDigits: 2 });
}

/**
 * USD for a market total. Never rounds a non-zero amount to "$0": under a dollar it shows cents,
 * under a cent "< $0.01". Without a price it falls back to the token amount.
 */
export function fmtMoney(usdValue: number | null, amount: number, symbol: string): string {
  if (usdValue === null) return `${fmtAmount(amount)} ${symbol}`;
  if (usdValue === 0 || usdValue >= 1) return usd(usdValue);
  if (usdValue < 0.01) return '< $0.01';
  return `$${usdValue.toFixed(2)}`;
}

/** Tooltip text with the exact token amount, and a note when there is no USD price. */
export function amountTitle(usdValue: number | null, amount: number, symbol: string): string {
  const native = `${amount.toLocaleString('en-US', { maximumSignificantDigits: 6 })} ${symbol}`;
  return usdValue === null ? `${native}. No USD price for ${symbol}.` : native;
}

/** Plain facts about a reserve's state, in the words the protocol uses. Empty when nothing is set. */
export function flagsOf(r: AaveReserve): string[] {
  const out: string[] = [];
  if (!r.isActive) out.push('Inactive');
  if (r.isPaused) out.push('Paused');
  if (r.isFrozen) out.push('Frozen');
  // Tydro turns borrowing and collateral on per e-mode category, not in the base configuration.
  if (!r.borrowingEnabled) {
    out.push(r.eModes?.some((e) => e.borrowable) ? 'Borrowable in e-mode' : 'Borrowing disabled');
  }
  if (!r.usageAsCollateralEnabled || r.ltv === 0) {
    const e = bestEModeLtv(r);
    out.push(e ? `LTV 0% (${eModeLtvText(e)})` : 'LTV 0%');
  }
  return out;
}

/** The e-mode category where this reserve backs the most borrowing, when it is collateral in one. */
export function bestEModeLtv(r: Pick<AaveReserve, 'eModes'>): AaveEMode | null {
  const c = (r.eModes ?? []).filter((e) => e.collateral && e.ltv > 0);
  return c.length ? c.reduce((a, b) => (b.ltv > a.ltv ? b : a)) : null;
}

/** "e-mode: up to 93% in LRT Main". */
export const eModeLtvText = (e: Pick<AaveEMode, 'ltv' | 'label'>) =>
  `e-mode: up to ${Math.round(e.ltv * 100)}% in ${e.label}`;

/** "714 Tydro Ink Points a day" for one or more points campaigns; empty when there are none. */
export function pointsLabel(points: MerklPoints[] | undefined): string {
  return (points ?? [])
    .map((p) => `${Math.round(p.perDay).toLocaleString('en-US')} ${p.name} a day`)
    .join(', ');
}

export const POINTS_NOTE =
  'Live Merkl points campaign: the daily amount is shared by everyone eligible. Points have no market price, so no APR, and are not in the APY.';

/** "Dec 4, 2026, 23:55 UTC" from an ISO time or ms. */
export function utcStamp(at: string | number): string {
  const d = new Date(at);
  return `${d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}, ${d.toLocaleString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' })} UTC`;
}

/** "4 days ago", "3 hours ago", "just now": how old a source time is against a reference time. */
export function ageText(at: string | number, now: number): string {
  const ms = Math.max(0, now - new Date(at).getTime());
  const h = ms / 3_600_000;
  if (h < 1) return 'less than an hour ago';
  if (h < 48) return `${Math.floor(h)} ${Math.floor(h) === 1 ? 'hour' : 'hours'} ago`;
  return `${Math.floor(h / 24)} days ago`;
}

/** Older than this and a source is called out as not current. */
export const STALE_AFTER_MS = 6 * 3_600_000;
export const isOld = (at: string | number, now: number) =>
  now - new Date(at).getTime() > STALE_AFTER_MS;

/**
 * What a Tydro reserve's state means, in plain words. Separate from flagsOf, whose strings other
 * tables match by prefix.
 */
export function reserveNotes(
  r: Pick<
    AaveReserve,
    | 'borrowingEnabled'
    | 'eModes'
    | 'ltv'
    | 'usageAsCollateralEnabled'
    | 'liquidationThreshold'
    | 'totalBorrowedUsd'
    | 'symbol'
  >,
): { newBorrows: string | null; collateral: string | null } {
  const borrowedText = r.totalBorrowedUsd > 0 ? `${usd(r.totalBorrowedUsd)} still borrowed` : null;
  const borrowable = r.eModes?.some((e) => e.borrowable);
  const newBorrows = r.borrowingEnabled
    ? null
    : borrowable
      ? `New borrows are off in the base configuration and allowed in e-mode${borrowedText ? `; ${borrowedText}` : ''}`
      : `New borrows disabled${borrowedText ? `; ${borrowedText}` : ''}`;
  const lt = `${Math.round(r.liquidationThreshold * 100)}%`;
  const e = bestEModeLtv(r);
  const collateral =
    !r.usageAsCollateralEnabled || r.ltv === 0
      ? e
        ? `Backs no new borrows on its own (LTV 0%); in ${e.label} e-mode it backs up to ${Math.round(e.ltv * 100)}%. Liquidation threshold ${lt}`
        : `Can't be used as collateral for new borrows; liquidation threshold ${lt}, which applies to positions already open`
      : null;
  return { newBorrows, collateral };
}
