import { TVL_FLOOR_USD } from './floor';

/** APY sections list only products with at least this much TVL: small vaults swing without meaning. */
export const APY_MOVE_MIN_TVL_USD = 10_000_000;
/** Launches under this TVL (or with no TVL yet) are not listed; the page says how many are hidden. */
export const LAUNCH_MIN_TVL_USD = TVL_FLOOR_USD;
/** A change of more than this many ratio points (25 pp) is flagged for a second look, not hidden. */
export const APY_OUTLIER_RATIO = 0.25;
