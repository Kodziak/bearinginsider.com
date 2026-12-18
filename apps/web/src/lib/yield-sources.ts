import { compareToBenchmark, type YieldVsBenchmark } from '@bearing/core/rates';
import type { VaultSummary } from './data';

export type SourceSection =
  | 'base-above'
  | 'incentives-carry'
  | 'unsplit'
  | 'below'
  | 'not-comparable'
  | 'waiting'
  /** No benchmark available: products are listed without a comparison. */
  | 'all';

export const SECTION_ORDER: SourceSection[] = [
  'base-above',
  'incentives-carry',
  'unsplit',
  'below',
  'not-comparable',
  'waiting',
];

export const SECTION_LABEL: Record<SourceSection, string> = {
  'base-above': 'Base yield above the 3-month T-bill',
  'incentives-carry': 'Total above the 3-month T-bill only with incentives',
  unsplit: 'Split unknown',
  below: 'Base yield at or below the 3-month T-bill',
  'not-comparable': 'Not comparable (non-USD)',
  waiting: 'Waiting for data',
  all: 'All products',
};

export const SECTION_HINT: Record<SourceSection, string> = {
  'base-above': 'The base yield alone is above the 3-month T-bill.',
  'incentives-carry': 'Base yield is below the T-bill. Counted incentives lift the total above it.',
  unsplit:
    'Only the total is known, so we cannot say how much of it is base yield. Shown above or below by the total.',
  below: 'Even with counted incentives, the yield is below the T-bill.',
  'not-comparable':
    'The yield is earned in another asset, or there is no yield to compare. A USD rate says nothing about it.',
  waiting:
    'Midas products still indexing their NAV history. No yield is shown until it is complete.',
  all: 'No T-bill benchmark has been stored yet, so products are not compared.',
};

export interface Classified {
  vault: VaultSummary;
  section: SourceSection;
  cmp: YieldVsBenchmark | null;
  /** Why the product is not comparable or not yet shown. */
  note: string | null;
}

/** Percentage points with an explicit sign: "+2.31 pp", "−0.40 pp". */
export function pp(spread: number | null): string {
  if (spread === null || !Number.isFinite(spread)) return '—';
  const v = Math.abs(spread * 100).toFixed(2);
  return `${spread < 0 && Number(v) !== 0 ? '−' : '+'}${v} pp`;
}

/** The asset a product's yield is paid in, by its own symbol where the provider gives one. */
export function earnsIn(v: VaultSummary): string {
  return (
    v.accountable?.assetSymbol ??
    v.morpho?.asset.symbol ??
    v.earn?.assetSymbol ??
    v.lagoon?.asset.symbol ??
    v.euler?.asset.symbol ??
    v.kamino?.asset.symbol ??
    v.upshift?.depositSymbol ??
    v.ember?.deposit.symbol ??
    v.pareto?.asset.symbol ??
    v.wildcat?.asset.symbol ??
    v.concrete?.asset.symbol ??
    (v.royco ? 'USDC' : undefined) ??
    v.onchain?.product.asset.symbol ??
    v.denomination
  );
}

/** Same unit: the group (USD, BTC…), or the very same asset where we have no group for it. */
export const sameUnit = (a: VaultSummary, b: VaultSummary): boolean =>
  a.denomination === b.denomination && (a.denomination !== 'OTHER' || earnsIn(a) === earnsIn(b));

/** One product against the T-bill APY (ratio). With no benchmark, only waiting is told apart. */
export function classify(v: VaultSummary, tbillApy: number | null): Classified {
  const usd = v.denomination === 'USD';
  if (!usd) {
    return {
      vault: v,
      section: 'not-comparable',
      cmp: null,
      note: `Earns in ${earnsIn(v)}, not USD`,
    };
  }
  if (v.yield === null && v.dataSource === 'on-chain' && !v.coverage.complete) {
    return { vault: v, section: 'waiting', cmp: null, note: null };
  }
  if (v.yield === null) {
    return { vault: v, section: 'not-comparable', cmp: null, note: 'No yield reported' };
  }
  if (tbillApy === null) {
    return { vault: v, section: 'all', cmp: null, note: null };
  }
  const cmp = compareToBenchmark(v.yield, tbillApy, true);
  const section: SourceSection =
    cmp.class === 'base-above'
      ? 'base-above'
      : cmp.class === 'incentives-carry'
        ? 'incentives-carry'
        : cmp.class === 'below'
          ? 'below'
          : cmp.class === 'not-comparable'
            ? 'not-comparable'
            : 'unsplit';
  return { vault: v, section, cmp, note: cmp.reason ?? null };
}
