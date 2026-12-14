import type { VaultSummary } from './data';

/** True when a product may appear in rankings: top lists, medians, league tables and charts. */
export const rankable = (v: Pick<VaultSummary, 'excluded'>) => v.excluded === undefined;

/**
 * True when a product may appear in rankings by net APY. A product whose NAV sits more than 1%
 * below its 90-day high (VaultSummary.belowHigh) is left out: its trailing APY annualises a move
 * from that high. It still counts in TVL rankings and medians.
 */
export const apyRankable = (v: Pick<VaultSummary, 'excluded' | 'belowHigh'>) =>
  rankable(v) && v.belowHigh === undefined;
