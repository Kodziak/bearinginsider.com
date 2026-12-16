import { isStale, oldest } from '@/lib/as-of';
import type { VaultSummary } from '@/lib/data';

const DAY_MS = 86_400_000;

/** Where a vault's headline figures come from and when they were read, in plain words. */
export interface FigureSource {
  label: string;
  /**
   * ISO time or epoch ms of the oldest input behind the figure (the read, or the end of the window
   * the figure is computed over, whichever is older). Null when the provider data carries none.
   */
  asOf: string | number | null;
  /** Age past which the figure is shown as stale, and that rule in words. */
  staleAfter?: { ms: number; rule: string };
}

/** Default age past which a read is called stale, where the source states no update interval. */
export const DEFAULT_STALE_MS = 2 * DAY_MS;
const DEFAULT_RULE = 'older than 2 days, our default where the source states no update interval';

/**
 * When a NAV figure counts as stale: twice the feed's observed median gap between updates (the
 * feed states no heartbeat), never under a day. Without an observed cadence, the default.
 */
export function navStaleAfter(medianGapHours: number | null): { ms: number; rule: string } {
  if (medianGapHours === null || !Number.isFinite(medianGapHours) || medianGapHours <= 0)
    return { ms: DEFAULT_STALE_MS, rule: DEFAULT_RULE };
  const ms = Math.max(DAY_MS, 2 * medianGapHours * 3_600_000);
  const days = (medianGapHours / 24).toFixed(1);
  return {
    ms,
    rule: `older than twice the feed’s median gap between updates over the last 90 days (${days} days)`,
  };
}

/** True when the figure's as-of is past its stale age at `now` (a missing date is not called stale). */
export function sourceIsStale(src: FigureSource, now: number): boolean {
  if (src.asOf === null) return false;
  return isStale(src.asOf, now, src.staleAfter?.ms ?? DEFAULT_STALE_MS);
}

/** Prefix of a headline source whose APY comes from our own share-price reads. */
const HOUSE_READS = 'own daily on-chain share-price reads (30-day change); ';

/**
 * Last observation of the window the headline APY is computed over: the house window where there
 * is one, else the 30-day span we computed.
 */
const windowEnd = (v: VaultSummary): number | null =>
  v.houseApy?.toT ?? v.apyWindows?.spans?.d30?.toT ?? null;

export function headlineSource(
  v: VaultSummary,
  ctx: {
    morphoFetchedAt: string | null;
    lastPriceDay: number | null;
    now: number;
    /** Midas: observed median gap between NAV updates, 90 days. */
    navMedianGapHours?: number | null;
  },
): FigureSource {
  const read = headlineRead(v, ctx);
  // A house APY measured from our own daily share-price reads (Euler, Accountable, Upshift, whose
  // APIs state a different kind of figure): the price reads are the source, the provider API only
  // for the vault state. Kamino and Lagoon state their share-price window themselves.
  const src =
    v.houseApy && (v.euler || v.accountable || v.upshift)
      ? { ...read, label: `${HOUSE_READS}${read.label}` }
      : read;
  // A figure is as fresh as its oldest input: the read, or the last observation of its window.
  const end = windowEnd(v);
  return {
    ...src,
    asOf: end === null ? src.asOf : oldest(src.asOf, end),
    staleAfter:
      v.provider === 'midas'
        ? navStaleAfter(ctx.navMedianGapHours ?? null)
        : { ms: DEFAULT_STALE_MS, rule: DEFAULT_RULE },
  };
}

function headlineRead(
  v: VaultSummary,
  ctx: { morphoFetchedAt: string | null; lastPriceDay: number | null; now: number },
): FigureSource {
  if (v.morpho)
    return v.morpho.onchainAt
      ? {
          label:
            'on-chain share-price reads (curator, fees and USD prices are from the last Morpho API snapshot)',
          asOf: v.morpho.onchainAt,
        }
      : { label: 'Morpho API, vault state', asOf: ctx.morphoFetchedAt };
  if (v.kamino) return { label: 'Kamino API, vault state', asOf: v.kamino.fetchedAt };
  if (v.euler) return { label: 'Euler Data API, vault rates', asOf: v.euler.fetchedAt };
  if (v.lagoon) return { label: 'Lagoon API, vault performance', asOf: v.lagoon.fetchedAt };
  if (v.upshift) return { label: 'Upshift API, vault state', asOf: v.upshift.fetchedAt };
  if (v.onchain)
    return {
      label:
        v.onchain.product.price.kind === 'oracle'
          ? 'token contract and price oracle, on-chain reads'
          : 'vault contract, on-chain reads',
      asOf: v.asOf ?? v.onchain.fetchedAt,
    };
  if (v.nest) return { label: 'Nest API, vault state', asOf: v.nest.fetchedAt };
  if (v.pareto) return { label: 'vault contract, on-chain reads', asOf: v.pareto.blockAt };
  if (v.ember) return { label: 'Ember API, vault state', asOf: v.ember.fetchedAt };
  if (v.wildcat)
    return { label: 'Wildcat market contract, on-chain reads', asOf: v.wildcat.fetchedAt };
  if (v.concrete) return { label: 'vault contract, on-chain reads', asOf: v.concrete.blockAt };
  if (v.accountable)
    return { label: 'Accountable API, vault state', asOf: v.accountable.fetchedAt };
  if (v.atoma)
    return {
      label: 'Atoma vault contract, on-chain read',
      asOf: v.atoma.blockAt ?? v.atoma.fetchedAt,
    };
  if (v.earn)
    return {
      label: 'Avant vault contract, on-chain read',
      asOf: v.earn.blockAt ?? v.earn.fetchedAt,
    };
  return {
    label: v.provider === 'midas' ? 'Midas NAV feed, on-chain' : 'On-chain data',
    // No APY window: the newest NAV observation. Never the page's render time.
    asOf: ctx.lastPriceDay ?? v.asOf ?? null,
  };
}

/** Raw feed, event and field names in a source string, turned into plain words. */
export function plain(text: string): string {
  return text
    .replace(' (AnswerUpdated, on-chain)', ', on-chain')
    .replace(/ \((?:apyFarmRewards|apyIncentives)\)/g, '')
    .replace(
      'midas-apps/contracts · addresses.ts',
      'Midas contract address list, open-source repository',
    )
    .replace('daily_supply', 'daily share-token supply');
}

/** Source line under one of the three question columns. */
export function columnSource(
  v: VaultSummary,
  column: 'exposure' | 'exit',
  src: FigureSource,
): FigureSource {
  const indexed = ['midas', 'accountable', 'avant', 'atoma'].includes(v.provider);
  // Holders and vault settings are read from events up to the indexer head, not from the NAV
  // window: their date is the oldest head among the product's chains.
  const head = v.asOf ?? src.asOf;
  const rule = { ms: DEFAULT_STALE_MS, rule: DEFAULT_RULE };
  if (column === 'exposure' && indexed && !v.earn && !v.atoma)
    return {
      label: 'own indexer (share-token transfers) and contract reads',
      asOf: head,
      staleAfter: rule,
    };
  if (column === 'exit' && v.provider === 'midas')
    return {
      label: 'Midas redemption vault configuration, on-chain',
      asOf: head,
      staleAfter: rule,
    };
  // The other columns are not computed from the share-price reads: only the provider read.
  return src.label.startsWith(HOUSE_READS)
    ? { ...src, label: src.label.slice(HOUSE_READS.length) }
    : src;
}
