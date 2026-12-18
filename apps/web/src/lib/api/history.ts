import 'server-only';
import type { VaultDetail } from '@/lib/vault';
import { dayPoints } from './vaults';
import { allPublic, type SourceKey } from '@bearing/core/api';
import { MORPHO_READ_API_LAST_DAY } from '@bearing/core';
import { LICENCE, morphoAssetPriceKey, priceSourceKey, type LicencePolicy } from './licensing';

export type HistoryMetric = 'price' | 'tvl' | 'flows';

export interface HistoryResult {
  status: 'ready' | 'backfilling' | 'unavailable';
  unit: string;
  description: string;
  points: { date: string; value: number }[];
  /** Why there are no points, or a limit of the series. */
  note?: string;
  /** Source of the series: for `meta.attribution`. */
  source: SourceKey;
  /** True when the points were left out because the source is not public. */
  withheld: boolean;
}

/**
 * Daily series of one vault from what the vault page already computes. TVL history exists only for
 * Morpho vaults (their API gives daily total assets); other providers have no stored per-vault
 * TVL series, and a rebuild from supply and today's price would be an estimate, so it is refused.
 */
export function historyOf(
  d: VaultDetail,
  metric: HistoryMetric,
  policy: LicencePolicy = LICENCE,
): HistoryResult {
  const r = rawHistory(d, metric);
  // A Morpho series whose older days came from Read API rows stays that source until they roll off.
  const morphoApiDays =
    !!d.summary.morpho && r.points.some((p) => p.date <= MORPHO_READ_API_LAST_DAY);
  const source: SourceKey = morphoApiDays
    ? 'morpho-api'
    : metric === 'tvl'
      ? d.summary.morpho
        ? // Total assets times the asset's USD price: on-chain amounts on overlay rows, priced
          // from wherever the asset's price came from.
          d.summary.morpho.onchainAt
          ? morphoAssetPriceKey(d.summary.morpho.asset?.priceSource)
          : 'morpho-api'
        : 'on-chain'
      : priceSourceKey(d.summary);
  if (allPublic([source], policy) || r.points.length === 0) {
    return { ...r, source, withheld: false };
  }
  return {
    status: 'unavailable',
    unit: r.unit,
    description: r.description.split(' Source:')[0]!.replace(/, last observation.*$/, '.'),
    points: [],
    note: 'Withheld: this series comes from a source whose licence does not allow redistribution yet.',
    source,
    withheld: true,
  };
}

type Raw = Omit<HistoryResult, 'source' | 'withheld'>;

function rawHistory(d: VaultDetail, metric: HistoryMetric): Raw {
  const v = d.summary;
  const waiting = !v.coverage.complete;
  if (metric === 'price') {
    const points = dayPoints(d.priceSeries);
    return {
      status: points.length === 0 && waiting ? 'backfilling' : 'ready',
      unit: v.provider === 'midas' ? 'quote unit per token (NAV)' : 'asset per share',
      description: `${d.priceLabel}, last observation of each UTC day. Source: ${d.priceSource}.`,
      points,
      note:
        points.length === 0 && waiting
          ? `History is still being indexed (${Math.round(v.coverage.progress * 100)}%).`
          : undefined,
    };
  }
  if (metric === 'flows') {
    const unit =
      v.provider === 'midas' || v.provider === 'avant' || v.provider === 'atoma'
        ? 'USD'
        : (v.accountable?.assetSymbol ?? 'asset units');
    const points = dayPoints(d.flows);
    const none = v.provider === 'morpho' || v.provider === 'lagoon' || v.provider === 'euler';
    return {
      status: none ? 'unavailable' : points.length === 0 && waiting ? 'backfilling' : 'ready',
      unit,
      description:
        'Net flows per UTC day, last 30 days: mints minus burns (Midas, Avant, in USD at the latest price) or deposits minus withdrawals (Accountable, asset units).',
      points,
      note: none
        ? `Flows are not tracked for ${v.provider === 'lagoon' ? 'Lagoon' : v.provider === 'euler' ? 'Euler' : 'Morpho'} vaults.`
        : undefined,
    };
  }
  const m = v.morpho;
  if (m && m.tvlHistory.length > 0) {
    const usd = m.asset.priceUsd;
    return {
      status: usd === null ? 'unavailable' : 'ready',
      unit: 'USD',
      description:
        'Vault total assets per UTC day, last 90 days, valued at the asset price of the latest snapshot. Source: Morpho Read API until 4 Dec 2026, on-chain since.',
      points:
        usd === null
          ? []
          : dayPoints(m.tvlHistory.map(([t, assets]) => ({ day: t, v: assets * usd }))),
      note: usd === null ? 'No USD price for this asset.' : undefined,
    };
  }
  return {
    status: 'unavailable',
    unit: 'USD',
    description: 'TVL per day.',
    points: [],
    note: 'No stored TVL series for this vault. Daily TVL exists for Morpho vaults only; the overview endpoint carries per-provider TVL history.',
  };
}
