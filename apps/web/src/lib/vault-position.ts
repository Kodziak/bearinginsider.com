import { pct } from './format';
import { TVL_FLOOR_USD } from './floor';
import type { VaultSummary, VaultYield } from './data';
import { houseApyOf, statedApy } from './house-apy';
import { earnsIn, sameUnit } from './yield-sources';

export interface PeerDot {
  slug: string;
  name: string;
  /** Ratio (0.0642). */
  value: number;
}

export interface Position {
  usd: boolean;
  unit: string;
  /** 3M T-bill as APY (ratio). Null for non-USD products or when none is stored. */
  tbill: number | null;
  peers: PeerDot[];
  median: number | null;
  /** Right end of the ruler, percent. */
  maxPct: number;
  /** Peers above maxPct, drawn on the right edge. */
  beyond: number;
  /** Ruler is drawn when there is a T-bill to compare or at least three peers. */
  showRuler: boolean;
  /**
   * The one APY this page shows: the big number, the pp gap to the T-bill, the sentence, the ruler
   * dot and the Net APY row. The house 30-day APY where we hold one, else the provider's net APY
   * (base, without incentives); incentives are stated apart on the page.
   */
  headline: number | null;
  /** headline minus the T-bill (ratio). Null without a headline or a USD T-bill. */
  tbillGap: number | null;
  /** Which window the headline covers, in words. */
  window: string;
  /** One sentence after the big number. */
  sentence: string;
  /** Why there is no T-bill comparison, when there is none. */
  reason: string | null;
}

/**
 * The one APY a vault page, its OG card and its meta description state: the house 30-day APY,
 * else what the provider reports, else the base.
 */
export const headlineApy = (v: VaultSummary): number | null =>
  statedApy(v) ?? v.yield?.base ?? null;

/**
 * The provider's own net APY when the page headline is the house figure and the two differ, so the
 * page can state it once, labelled as the provider's. Null when they agree or there is no house
 * figure.
 */
export function reportedApy(v: VaultSummary): number | null {
  const house = houseApyOf(v);
  if (house === null || v.netApy === null) return null;
  return Math.abs(house - v.netApy) >= 0.00005 ? v.netApy : null;
}

/**
 * A product's yield restated on its house APY, so the column, the bar, the T-bill spreads and the
 * incentives line use the headline: the base is the house figure, and counted incentives sit on
 * top of it (the provider's total less its base, or, where the provider gives no split, the
 * counted incentives; the house figure is a share-price change, so rewards are not in it). Without
 * a house figure the provider's yield is the headline already and is returned as it is.
 */
export function onHeadline(v: VaultSummary): VaultYield | null {
  const y = v.yield;
  const house = houseApyOf(v);
  if (!y || house === null || house === y.base) return y;
  const counted = y.incentives.filter((i) => i.inTotal && (i.apy ?? 0) > 0);
  const add =
    y.base !== null && y.total !== null
      ? y.total - y.base
      : y.incentivesTracked
        ? counted.reduce((a, i) => a + (i.apy ?? 0), 0)
        : null;
  return { ...y, base: house, total: add === null ? null : house + add };
}

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = xs.toSorted((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** "2.66 pp above T-bills", "level with T-bills". */
function gap(diff: number, than: string): string {
  const v = Math.abs(diff * 100);
  if (v < 0.005) return `level with ${than}`;
  return `${v.toFixed(2)} pp ${diff > 0 ? 'above' : 'below'} ${than}`;
}

/** Why a product with a price series has no APY, in a few words; null when that does not apply. */
export function whyNoApy(v: VaultSummary): string | null {
  if (v.wildcat?.isClosed) return 'The borrower has closed the market';
  if (v.wildcat?.isDelinquent) return 'The market is delinquent';
  if (v.apyMissing === 'stale-nav') return 'Newest NAV update is over 30 days old';
  if (v.apyMissing === 'no-30d-observation') return 'No NAV update near 30 days back';
  if (v.apyMissing === 'price-unchanged') return 'Share price unchanged for 30 days';
  return null;
}

/** The window the headline APY covers, in plain words. */
export function windowOf(v: VaultSummary): string {
  if (houseApyOf(v) !== null)
    return v.provider === 'midas'
      ? 'realised 30d NAV APY, after fees'
      : 'realised 30d share-price APY, after fees';
  switch (v.apySource) {
    case 'nav-30d':
      return '30d NAV change, annualised';
    case 'morpho-api':
    case 'morpho-onchain':
      return v.apyWindows && v.apyWindows.d30 === null
        ? 'realized 7d APY, after fees'
        : 'realized 30d APY, after fees';
    case 'kamino-api':
      return v.kamino?.apyBasis === 'api-30d'
        ? 'Kamino’s own 30d APY less the rewards it states'
        : 'realized 30d APY, after fees';
    case 'euler-api':
    case 'euler-onchain':
      return 'supply rate now';
    case 'wildcat-onchain':
      return v.wildcat
        ? `rate the borrower set, ${pct(v.wildcat.apr)} a year, compounded`
        : 'rate the borrower set, compounded';
    case 'upshift-api':
      return v.upshift?.netApyWindowDays
        ? `realised APY over ${v.upshift.netApyWindowDays}d`
        : 'realised APY over the default window';
    case 'share-price-7d':
      return `realized ${v.earn?.apyWindowDays ?? 7}d share-price APY`;
    case 'share-price-30d':
    case 'lagoon-api':
    case 'nest-api':
    case 'ember-api':
      return 'realized 30d share-price APY';
    case 'accountable-api':
      return 'net APY as Accountable reports it';
    default:
      return 'net APY';
  }
}

export function positionOf(
  v: VaultSummary,
  all: VaultSummary[],
  tbillApy: number | null,
): Position {
  const usd = v.denomination === 'USD';
  const unit = v.denomination === 'OTHER' ? earnsIn(v) : v.denomination;
  // Peers are products with a house APY only, the one figure measured the same way for all; a
  // provider-reported rate (a spot rate, a 7-day window) would not compare.
  const peers: PeerDot[] = all
    .filter(
      (p) =>
        p.slug !== v.slug &&
        sameUnit(p, v) &&
        (p.tvlUsd === null || p.tvlUsd >= TVL_FLOOR_USD) &&
        Number.isFinite(houseApyOf(p) ?? NaN),
    )
    .map((p) => ({ slug: p.slug, name: p.name, value: houseApyOf(p)! }));
  // A median of one or two products says little, so it is shown from three peers up.
  const med = peers.length >= 3 ? median(peers.map((p) => p.value)) : null;
  const tbill = usd ? tbillApy : null;

  // The scale follows the bulk of the peers, so one 33% outlier does not squeeze the rest into the
  // first fifth. Peers beyond it sit on the right edge (the ruler says how many). This product
  // and the T-bill always fit.
  const values = peers.map((p) => p.value).toSorted((a, b) => a - b);
  const p90 = values.length
    ? values[Math.min(values.length - 1, Math.floor(values.length * 0.9))]!
    : 0;
  const top = Math.max(Math.min(values.at(-1) ?? 0, p90 * 1.25), headlineApy(v) ?? 0, tbill ?? 0);
  const even = Math.ceil((top * 100) / 2) * 2;
  const maxPct = Math.max(usd ? 12 : 4, even);
  const beyond = peers.filter((p) => p.value * 100 > maxPct).length;

  // This product's dot, the gaps and the sentence use the headline.
  const self = headlineApy(v);
  const parts: string[] = [];
  if (self !== null) {
    if (tbill !== null) parts.push(gap(self - tbill, 'T-bills'));
    if (med !== null) parts.push(gap(self - med, 'the median peer'));
  }
  // The headline is the base, so the sentence names only its window; incentives are stated apart.
  const window = windowOf(v);
  const lead = window;
  let sentence = lead;
  if (self === null)
    sentence = whyNoApy(v)
      ? `${whyNoApy(v)}, so there is no 30-day APY to place on the scale.`
      : 'No APY yet, so there is nothing to place on the scale.';
  else if (parts.length) sentence = `${lead}, ${parts.join(', ')}`;

  const reason = usd
    ? tbillApy === null
      ? 'No T-bill rate is stored yet, so there is no benchmark line.'
      : null
    : `Earns in ${earnsIn(v)}, so a USD rate says nothing about it.`;

  return {
    usd,
    unit,
    tbill,
    peers,
    median: med,
    maxPct,
    beyond,
    showRuler: tbill !== null || peers.length >= 3,
    headline: self,
    tbillGap: self !== null && tbill !== null ? self - tbill : null,
    window,
    sentence,
    reason,
  };
}
