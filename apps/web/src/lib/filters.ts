import type { AccessTerm, ExitTerm, StatusTerm, Terms } from '@bearing/core';
import type { VaultSummary } from './data';
import { TVL_FLOOR_USD } from './floor';
import { classify } from './yield-sources';

export interface VaultFilters {
  category?: string;
  chain?: string;
  provider?: string;
  curator?: string;
  /** Redemption terms, see ExitTerm. Only applied when the caller passes the derived terms. */
  exit?: string;
  access?: string;
  status?: string;
  q?: string;
  /** `1` lifts the TVL floor. */
  all?: string;
  /** Denomination of the asset the product earns in, see DENOM_LABEL. */
  denom?: string;
  /** Minimum net APY in percent, e.g. `5`. Products without an APY are left out. */
  minApy?: string;
  /** Minimum TVL in USD, replaces the floor. Products without a measured TVL are left out. */
  minTvl?: string;
  /** Against the 3-month T-bill: `above`, `below` or `na` (not comparable). Needs the T-bill APY. */
  tbill?: string;
  /** `yield` shows the yield breakdown columns. Not a filter: it never narrows the list. */
  view?: string;
}

/** Capacity share from which a product counts as near its cap. */
export const NEAR_CAP = 0.9;
export const NEAR_CAP_VALUE = 'near-cap';

export const TBILL_LABEL: Record<'above' | 'below' | 'na', string> = {
  above: 'Above the T-bill',
  below: 'Below the T-bill',
  na: 'Not comparable',
};
export const TBILL_ORDER = ['above', 'below', 'na'] as const;

/** Where a product's yield sits against the T-bill: above, below, or na when it cannot be compared. */
export function tbillBucket(v: VaultSummary, tbillApy: number): 'above' | 'below' | 'na' {
  const c = classify(v, tbillApy).cmp;
  if (!c) return 'na';
  if (
    c.class === 'base-above' ||
    c.class === 'incentives-carry' ||
    c.class === 'total-above-unsplit'
  )
    return 'above';
  if (c.class === 'below' || c.class === 'total-below-unsplit') return 'below';
  return 'na';
}

export const FILTER_KEYS = [
  'provider',
  'curator',
  'category',
  'chain',
  'exit',
  'access',
  'status',
  'denom',
  'minApy',
  'minTvl',
  'tbill',
  'all',
] as const;

export const DENOM_LABEL: Record<string, string> = {
  USD: 'US dollar',
  BTC: 'Bitcoin',
  ETH: 'Ether',
  XAU: 'Gold',
  EUR: 'Euro',
  OTHER: 'Other',
};
export const MIN_APY_PRESETS = [3, 5, 8, 10] as const;
export const TOP_APY_MIN_TVL = 2_000_000;
export const MIN_TVL_PRESETS = [1_000_000, TOP_APY_MIN_TVL, 10_000_000, 100_000_000] as const;

/** Derived terms by vault slug (lib/terms.ts), plain data so it can cross to client components. */
export type TermsBySlug = Record<string, Terms>;

export const EXIT_LABEL: Record<ExitTerm, string> = {
  instant: 'Instant',
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  'open-ended': 'Open-ended',
  'fixed-term': 'Fixed term',
  unknown: 'Unknown',
};
export const EXIT_ORDER: ExitTerm[] = [
  'instant',
  'daily',
  'weekly',
  'monthly',
  'open-ended',
  'fixed-term',
  'unknown',
];

export const STATUS_LABEL: Record<StatusTerm, string> = {
  open: 'Open',
  capped: 'Capped',
  paused: 'Paused',
  closed: 'Closed to deposits',
  unknown: 'Unknown',
};
export const STATUS_ORDER: StatusTerm[] = ['open', 'capped', 'paused', 'closed', 'unknown'];

export function accessLabel(a: AccessTerm | string): string {
  if (a === 'kyc') return 'KYC';
  if (a === 'permissionless') return 'Permissionless';
  if (a === 'gated') return 'Whitelist only';
  if (a.startsWith('level-')) return `Accountable level ${a.slice(6)}`;
  return 'Unknown';
}

/** TVL floor applies unless ?all=1. Products still backfilling (TVL unknown) stay visible. */
export function applyFilters(
  vaults: VaultSummary[],
  f: VaultFilters,
  terms?: TermsBySlug,
  /** Ratio. Needed for the `tbill` filter; without it that filter is ignored. */
  tbillApy: number | null = null,
): VaultSummary[] {
  const q = f.q?.trim().toLowerCase();
  const minApy = f.minApy ? Number(f.minApy) / 100 : null;
  const minTvl = f.minTvl ? Number(f.minTvl) : null;
  return vaults.filter(
    (v) =>
      (minTvl !== null && Number.isFinite(minTvl)
        ? v.tvlUsd !== null && v.tvlUsd >= minTvl
        : f.all === '1' || v.tvlUsd === null || v.tvlUsd >= TVL_FLOOR_USD) &&
      (minApy === null || !Number.isFinite(minApy) || (v.netApy !== null && v.netApy >= minApy)) &&
      (!f.denom || v.denomination === f.denom) &&
      (!f.category || v.category === f.category) &&
      (!f.chain || v.chains.includes(Number(f.chain))) &&
      (!f.provider || v.provider === f.provider) &&
      (!f.curator || v.curator === f.curator) &&
      (!terms || !f.exit || terms[v.slug]?.exit === f.exit) &&
      (!terms || !f.access || terms[v.slug]?.access === f.access) &&
      (!f.status ||
        (f.status === NEAR_CAP_VALUE
          ? (v.capacityUsed !== null && v.capacityUsed >= NEAR_CAP) ||
            terms?.[v.slug]?.status === 'capped'
          : !terms || terms[v.slug]?.status === f.status)) &&
      (!f.tbill || tbillApy === null || tbillBucket(v, tbillApy) === f.tbill) &&
      (!q || `${v.name} ${v.curator ?? ''} ${v.provider}`.toLowerCase().includes(q)),
  );
}

/** Only known keys survive, so stray query params never leak into links. */
export function pickFilters(params: Record<string, string | string[] | undefined>): VaultFilters {
  const out: VaultFilters = {};
  for (const k of [...FILTER_KEYS, 'q', 'view'] as const) {
    const v = params[k];
    if (typeof v === 'string' && v) out[k] = v;
  }
  return out;
}

/** A link to `base` carrying the active filters (and view) with `patch` applied. */
export function filtersHref(
  base: string,
  filters: VaultFilters,
  patch: Partial<VaultFilters> = {},
) {
  const next = { ...filters, ...patch };
  const params = new URLSearchParams(
    Object.entries(next).filter((e): e is [string, string] => Boolean(e[1])),
  );
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}
