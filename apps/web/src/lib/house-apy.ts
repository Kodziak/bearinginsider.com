import { apy as trailingApy, type Apy } from '@bearing/core/rates';

/**
 * The house APY: one definition for every product we rank. The realised change of the product's
 * own share price or NAV over about 30 days, compounded to a year, after the fees taken in that
 * price, base yield only (no rewards). A product gets one only where we hold or read that price
 * series; everything else keeps its provider-reported figure in a separate column, with a method
 * badge, and stays out of rankings and medians.
 */
export interface HouseApy {
  /** Annualised, compounded, ratio. */
  apy: number;
  /** Days actually between the two readings. */
  days: number;
  /** Epoch ms of the start and end readings (for a window a provider states, the snapshot time). */
  fromT: number;
  toT: number;
}

/** Shortest and longest window that still counts as "about 30 days": the core apy 3-day tolerance. */
export const HOUSE_MIN_DAYS = 27;
export const HOUSE_MAX_DAYS = 33;
/** End reading older than this at load time: the figure describes the past, so no house APY. */
export const HOUSE_MAX_AGE_MS = 7 * 86_400_000;
/** Window end older than this shows in the stale tone: most windows end at a daily price, so a day is normal. */
export const HOUSE_STALE_MS = 2 * 86_400_000;

/**
 * A house APY from a window already computed from the product's own series. Null when the window
 * is not about 30 days or ends more than HOUSE_MAX_AGE_MS before `now`.
 */
export function houseFromSpan(
  span: Pick<Apy, 'apy' | 'actualDays' | 'fromT' | 'toT'> | null | undefined,
  now: number,
): HouseApy | null {
  if (!span || !Number.isFinite(span.apy)) return null;
  if (span.actualDays < HOUSE_MIN_DAYS || span.actualDays > HOUSE_MAX_DAYS) return null;
  if (now - span.toT > HOUSE_MAX_AGE_MS) return null;
  return { apy: span.apy, days: span.actualDays, fromT: span.fromT, toT: span.toT };
}

/**
 * A house APY from a window a provider states over its own share price (Lagoon, Kamino), ending at
 * the snapshot: `days` long, ending at `toT`.
 */
export function houseFromStated(
  apy: number | null,
  days: number | null,
  toT: number,
  now: number,
): HouseApy | null {
  if (apy === null || days === null) return null;
  return houseFromSpan({ apy, actualDays: days, fromT: toT - days * 86_400_000, toT }, now);
}

/**
 * A house APY from a daily share-price series (epoch ms, assets per share), measured to `now`:
 * the newest reading must sit within 3 days of `now`, so a series that stopped gives none rather
 * than a window that ended a week ago.
 */
export function houseFromSeries(
  points: { t: number; nav: number }[],
  now: number,
): HouseApy | null {
  if (points.length < 2) return null;
  const a = trailingApy(points, 30, { asOf: now });
  return a ? houseFromSpan(a, now) : null;
}

/** The house figure of a product, null when it has none. */
export const houseApyOf = (v: { houseApy?: HouseApy | null }) => v.houseApy?.apy ?? null;

/** The one APY a page states for a product: the house figure, else what its provider reports. */
export const statedApy = (v: { houseApy?: HouseApy | null; netApy: number | null }) =>
  houseApyOf(v) ?? v.netApy;

/**
 * How a product's provider-reported netApy is measured, for the badge beside it in tables:
 * 'house' (same as the house APY), 'spot' (a current rate), 'window-7d' (about 7 days),
 * 'short-window' (a realised window shorter than 27 days), 'old-window' (a realised 30-day window
 * that ended more than HOUSE_MAX_AGE_MS ago), 'reported' (as the provider states it; we cannot
 * check the window or fees).
 */
export type NetApyMethod =
  'house' | 'spot' | 'window-7d' | 'short-window' | 'old-window' | 'reported';

export const NET_APY_METHOD_LABEL: Record<NetApyMethod, string> = {
  house: '30d',
  spot: 'Spot',
  'window-7d': '7d',
  'short-window': 'Under 30d',
  'old-window': 'Out of date',
  reported: 'As reported',
};

/** One line on what each badge means, for the tooltip and the filter. */
export const NET_APY_METHOD_NOTE: Record<NetApyMethod, string> = {
  house:
    'Realised 30-day change of the share price or NAV, after fees, rewards not included: the house APY.',
  spot: 'The rate stated right now: from the interest rate model, or the rate a borrower set. Not a trailing average.',
  'window-7d': 'Realised over about 7 days, too short to compare with 30-day figures.',
  'short-window': 'Realised over fewer than 27 days, usually because the product is new.',
  'old-window':
    'A realised 30-day window that ended more than 7 days ago, because the price feed has not updated since.',
  reported:
    'As the provider’s API states it. We hold no price series to check its window or whether fees are deducted.',
};

export const NET_APY_METHOD_ORDER: NetApyMethod[] = [
  'house',
  'spot',
  'window-7d',
  'short-window',
  'old-window',
  'reported',
];
