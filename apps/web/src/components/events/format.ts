import type { ProductEvent } from '@/lib/events';
import { date } from '@/lib/format';

export const SOURCE_NAME: Record<string, string> = {
  'on-chain': 'On-chain event',
  'accountable-api': 'Accountable API',
  'morpho-api': 'Morpho API',
  'lagoon-api': 'Lagoon API',
  'euler-api': 'Euler API',
  'kamino-api': 'Kamino API',
  'upshift-api': 'Upshift API',
  'nest-api': 'Nest API',
  'ember-api': 'Ember API',
  'wildcat-onchain': 'Wildcat contracts',
  'onchain-snapshot': 'On-chain reads',
  'contract-facts': 'Contract checks',
  curated: 'Curated note',
};

/** Plain-language coverage of one event: how far back we can see, so absence is not misread. */
export function coverageLabel(e: ProductEvent, trackedSince: string | null): string {
  if (typeof e.details.coverageFromBlock === 'number') return 'Tracked since deployment';
  const since = e.trackedSince ?? trackedSince;
  if (Array.isArray(e.details.observedBetween))
    return since ? `Tracked since ${date(since)}` : 'Tracked from hourly snapshots';
  if (e.kind === 'share-price-drop') return 'From 90 days of daily share price';
  return SOURCE_NAME[e.source] ?? e.source;
}

/** Tooltip for snapshot-based events: the two snapshots the change falls between. */
const stamp = (v: unknown) => String(v).slice(0, 16).replace('T', ' ');

export function observedTitle(e: ProductEvent): string | undefined {
  const o = e.details.observedBetween;
  if (!Array.isArray(o) || o.length !== 2) return undefined;
  return `Seen between snapshots of ${stamp(o[0])} and ${stamp(o[1])} UTC`;
}

export const KIND_LABEL: Record<string, string> = {
  'nav-drop': 'NAV drop',
  'share-price-drop': 'Share price drop',
  'apy-drop': 'APY drop',
  paused: 'Paused',
  unpaused: 'Unpaused',
  'config-change': 'Config change',
  'state-change': 'State change',
  'capacity-change': 'Capacity change',
  'fee-change': 'Fee change',
  'timelock-change': 'Timelock change',
  'curator-change': 'Curator change',
  'market-added': 'Market added',
  'market-removed': 'Market removed',
  'cap-change': 'Cap change',
  'limit-change': 'Limit change',
  'risk-param-change': 'Risk parameter change',
  'setting-change': 'Setting change',
  'control-change': 'Control change',
  'implementation-change': 'Implementation change',
  'safe-change': 'Safe change',
  frozen: 'Frozen',
  unfrozen: 'Unfrozen',
};

export const utcStamp = (iso: string) => `${iso.slice(0, 16).replace('T', ' ')} UTC`;
