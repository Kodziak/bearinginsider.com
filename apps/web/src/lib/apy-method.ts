import type { VaultSummary } from './data';

type V = Pick<VaultSummary, 'apySource' | 'apyWindows' | 'provider'> &
  Partial<Pick<VaultSummary, 'netApyMethod'>>;

const RULE =
  'Compounded to a year: (end ÷ start) ^ (365 ÷ days) − 1, over the days actually between the two readings. The start is the latest reading on or before the window start, at most 3 days earlier; without one, no figure.';

/** What the headline is measured from, per source. */
function measuredFrom(v: V): string {
  // A product with no APY right now is described by what it would be measured from.
  const source = v.apySource ?? (v.provider === 'midas' ? 'nav-30d' : null);
  if (v.provider === 'lagoon' && source === 'share-price-30d')
    return 'Change of the vault’s share price from the valuation at or before 30 days (7 for the 7d figure) before the latest valuation to that latest valuation, read on-chain, compounded over the days between the two. After fees. The price moves only when a valuation settles, so the window is never shorter than 30 days (a younger vault starts at its first valuation) and a markdown inside it is never skipped. Under seven days between the two valuations, Lagoon’s own figure is shown.';
  if (v.provider === 'nest' && source === 'share-price-30d')
    return 'Change of the share price the vault’s accountant on Plume sets, read on chain: the rate in effect at the end of each UTC day, from its rate updates, compounded by us. After fees taken in the price. Nest’s app shows navApy over a month-end window (sec30d), so its figure can differ.';
  if (v.provider === 'pareto' && source === 'share-price-30d')
    return 'Change of the vault’s share price (tranchePrice) between two on-chain reads about 30 days apart, compounded by us. After the performance and management fees. The price steps when an epoch settles, so a window in which it did not move has no figure. The stated rate for the epoch is shown apart.';
  switch (source) {
    case 'morpho-onchain':
      return 'Realized 30-day change of the vault’s share price, read on-chain once a day plus the latest read. After the vault’s fees, rewards not included.';
    case 'morpho-api':
      return 'Realized 30-day share-price APY after fees, as Morpho’s API averages it. Rewards not included.';
    case 'nav-30d':
      return 'Realized 30-day change of the NAV that Midas posts on-chain (price feed updates). After fees, incentives not tracked.';
    case 'share-price-30d':
      return 'Change of the vault’s share price between two on-chain reads about 30 days apart (and 7 days for the 7d figure). After fees.';
    case 'share-price-7d':
      return 'Change of the share price between two on-chain reads about 7 days apart. After fees.';
    case 'lagoon-api':
      return 'Lagoon’s 30-day share-price performance, compounded by us. The 7d figure is its weekly share-price change, compounded the same way.';
    case 'kamino-share-price':
      return 'Growth of the tokens one share redeems for over about 30 days, from one point a day: our own read of the vault on Solana, and for days before the move to chain reads in December 2026 the points Kamino’s API reported. After fees; farm rewards are shown apart.';
    case 'kamino-api':
      return 'Kamino’s own 30-day APY, as its API reports it, less the farm reward APY (read on Solana; Kamino’s figure where the farm cannot be valued) and the incentive APY Kamino states, while fewer than 7 days of tokens per share are stored.';
    case 'euler-api':
      return 'The supply rate the vault paid at the snapshot, from its interest rate model, as Euler’s API stated it. A current rate, not a trailing average, so it moves with utilization.';
    case 'euler-onchain':
      return 'The supply rate the vault pays now, read from the vault contract: its borrow rate per second compounded over a year, times utilization, less the interest fee. A current rate, not a trailing average, so it moves with utilization.';
    case 'accountable-api':
      return 'Net APY as the Accountable API reports it. We do not recompute it.';
    case 'upshift-api':
      return 'Realised APY over Upshift’s default window (7 or 30 days), as its API states it.';
    case 'nest-api':
      return 'Change of the vault’s daily share price on Plume as Nest’s API reports it, compounded by us. After fees taken in the price. Nest’s app shows navApy over a month-end window (sec30d), so its figure can differ.';
    case 'ember-api':
      return 'Change of the vault’s daily share price in the deposit coin, as Ember’s API reports it, compounded by us. After fees taken in the price. No figure for a window in which the price did not change.';
    default:
      return 'Net APY as its source defines it.';
  }
}

/** Lines for the "how we compute it" popover next to an APY. */
export function apyMethod(v: V): string[] {
  const lines = [measuredFrom(v)];
  const own = v.apyWindows?.spans !== undefined;
  if (own) lines.push(RULE);
  if (v.apyWindows && (v.apyWindows.d7 !== null || v.apyWindows.d1 !== null))
    lines.push(
      'The 7d and 1d figures use the same readings over shorter windows. They show in amber when 30d and 7d differ by 3 pp or more: the 30 days then include days the last week did not, such as a short period of very high or low rates.',
    );
  if (v.netApyMethod && v.netApyMethod !== 'house')
    lines.push(
      'This is the figure the provider reports, not our 30-day APY. Rankings, medians and the tables’ APY column use the 30-day APY from the product’s own share price or NAV, where we hold one.',
    );
  if (v.apySource !== 'euler-api' && v.apySource !== 'euler-onchain')
    lines.push(
      'Protocol apps usually show the rate paid right now. This is what holders earned over the window, so the two can differ.',
    );
  return lines;
}
