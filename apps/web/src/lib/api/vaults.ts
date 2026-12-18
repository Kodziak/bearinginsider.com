import type { VaultIncentive } from '@/lib/data';
import type { Universe, VaultSummary } from '@/lib/data';
import { SITE_URL } from '@/lib/site';
import type { VaultRowDto, VaultSourceDto } from '@bearing/core/api';
import { fin, isoTime, oldest, round } from './http';
import { gateSummary, LICENCE, tagsOf, type LicencePolicy } from './licensing';
import { allPublic } from '@bearing/core/api';

export const incentiveDto = (i: VaultIncentive): VaultRowDto['incentives'][number] => ({
  name: i.name,
  form: i.form,
  rate: round(i.apy, 6),
  unit: i.unit ?? 'apy',
  inTotal: i.inTotal,
  note: i.note ?? null,
  amount: i.amount ?? null,
  sourceUrl: i.url ?? null,
});

type Span = NonNullable<NonNullable<VaultSummary['apyWindows']>['spans']>['d7'];
const spanDto = (x: Span) =>
  x
    ? {
        from: isoTime(x.fromT)!,
        to: isoTime(x.toT)!,
        days: round(x.actualDays, 3) ?? 0,
        cumulative: round(x.cumulative, 8) ?? 0,
      }
    : null;

/** Trailing APY windows; null when the product has none or they are withheld. */
function windowsDto(v: VaultSummary): VaultRowDto['apyWindows'] {
  const w = v.apyWindows;
  if (!w || (w.d1 === null && w.d7 === null && w.d30 === null)) return null;
  return {
    d1: round(w.d1, 6),
    d7: round(w.d7, 6),
    d30: round(w.d30, 6),
    observed: w.spans ? { d7: spanDto(w.spans.d7), d30: spanDto(w.spans.d30) } : null,
  };
}

/** The list item: headline numbers, rates as fractions, USD as tvlUsd. See docs/API-CONTRACT.md. */
export function vaultRow(summary: VaultSummary, policy: LicencePolicy = LICENCE): VaultRowDto {
  // Figures of sources that are not public are removed first; see licensing.ts.
  const v = gateSummary(summary, policy);
  const tags = tagsOf(v);
  const y = v.yield;
  const counted = y?.incentives.filter((i) => i.inTotal) ?? [];
  return {
    slug: v.slug,
    name: v.name,
    provider: v.provider,
    curator: v.curator,
    category: v.category,
    chains: v.chains,
    denomination: v.denomination,
    url: `${SITE_URL}/vaults/${v.slug}`,
    tvlUsd: round(v.tvlUsd, 0),
    tvlGap: v.tvlGap ?? null,
    netApy: round(v.netApy, 6),
    apySource: v.apySource,
    capacityUsed: round(v.capacityUsed, 4),
    netFlows30dUsd: round(v.netFlows30dUsd, 0),
    dataSource: v.dataSource,
    backfillProgress: round(v.coverage.progress, 4) ?? 0,
    incentivesTracked: y?.incentivesTracked ?? null,
    baseApy: round(y?.base, 6),
    // Withheld when the incentive rows are (their source is gated) even if the base is public.
    incentivesRate:
      y?.incentivesTracked && !tags.withheld.includes('incentivesRate')
        ? round(
            counted.reduce((a, i) => a + (i.apy ?? 0), 0),
            6,
          )
        : null,
    totalApy: y?.incentivesTracked ? round(y.total, 6) : null,
    incentives: (y?.incentives ?? []).map(incentiveDto),
    curators: v.curators ?? (v.curator ? [v.curator] : []),
    asOf: v.asOf ?? null,
    apyWindows: windowsDto(v),
    tvlHeldInListedUsd: round(v.tvlHeldInListedUsd, 0),
    belowHigh: v.belowHigh
      ? { pct: round(v.belowHigh.pct, 6) ?? 0, highAt: v.belowHigh.highAt.slice(0, 10) }
      : null,
    apyOutlier: v.netApy === null || tags.withheld.includes('apyOutlier') ? null : !!v.apyOutlier,
    withheld: tags.withheld,
    sources: tags.sources,
  };
}

export type VaultRow = VaultRowDto;

/** Oldest on-chain head time: the as-of of on-chain figures. */
export const oldestHead = (heads: Record<number, { at: string }>): string | null =>
  oldest(Object.values(heads).map((h) => h.at));

/** The inputs behind vault figures, each with its own as-of time. Withheld inputs are not listed. */
export function universeSources(u: Universe, policy: LicencePolicy = LICENCE): VaultSourceDto[] {
  const all: {
    key: 'on-chain' | 'accountable-api' | 'morpho-api' | 'merkl';
    src: VaultSourceDto;
  }[] = [
    {
      key: 'on-chain',
      src: {
        id: 'on-chain',
        name: 'On-chain (Midas token supply and NAV)',
        asOf: oldestHead(u.heads),
        note: null,
      },
    },
    {
      key: 'accountable-api',
      src: {
        id: 'accountable-api',
        name: 'Accountable API',
        asOf: u.accountableFetchedAt,
        note: null,
      },
    },
    {
      key: 'morpho-api',
      src: { id: 'morpho-api', name: 'Morpho API', asOf: u.morphoFetchedAt, note: null },
    },
    {
      key: 'merkl',
      src: {
        id: 'merkl',
        name: 'Merkl API',
        asOf: u.rewardsFetchedAt,
        note: u.rewardsFresh
          ? 'Counted in totalApy'
          : 'Older than 3 hours or missing: Morpho rewards are not counted',
      },
    },
  ];
  return all.filter((x) => allPublic([x.key], policy)).map((x) => x.src);
}

/** The `meta.source` line of the vault endpoints, naming only inputs that are served. */
export function vaultSourceLine(policy: LicencePolicy = LICENCE): string {
  const apis: [Parameters<typeof allPublic>[0][number], string][] = [
    ['accountable-api', 'Accountable API'],
    ['morpho-api', 'Morpho API'],
    ['lagoon-api', 'Lagoon API'],
    ['euler-api', 'Euler API'],
    ['kamino-api', 'Kamino API'],
    ['upshift-api', 'Upshift API'],
    ['nest-api', 'Nest API'],
    ['ember-api', 'Ember API'],
    ['wildcat-onchain', 'Wildcat contracts'],
    ['merkl', 'Merkl API'],
  ];
  return [
    'On-chain indexer (Midas, Accountable, Avant, Atoma, Sky, Ethena, Spark, Maple, Fluid, Circle, Centrifuge, Curvance, Kamino on Solana, Upshift vaults on Ethereum, Monad and Base, and Ember vaults on Ethereum, Monad, Base and Sui)',
    ...apis.filter(([k]) => allPublic([k], policy)).map(([, n]) => n),
  ].join(', ');
}
export const VAULT_SOURCE = vaultSourceLine();

/** A series as `{ date, value }` points, UTC days. */
export const dayPoints = (pts: { day: number; v: number }[]) =>
  pts.flatMap((p) => {
    const v = fin(p.v);
    return v === null ? [] : [{ date: isoTime(p.day)!.slice(0, 10), value: v }];
  });
