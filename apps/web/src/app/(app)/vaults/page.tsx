import Link from 'next/link';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AsOf } from '@/components/as-of';
import { FilterBar } from '@/components/filter-bar';
import { PageHeader } from '@/components/page-header';
import { VaultsSkeleton } from '@/components/skeletons/vaults';
import { Card } from '@/components/ui';
import { ChevronDown, Search, X } from 'lucide-react';
import { BenchmarkCard, HowToRead } from '@/components/yield-view-notes';
import { VaultTable, type RowNotes } from '@/components/vault-table';
import { QuickSortChip } from '@/components/quick-sort-chip';
import { moveNote } from '@/components/overview/recent-changes';
import { getChanges } from '@/lib/changes';
import { categoryStats, DRIVER_LABEL, yieldDrivers } from '@/lib/overview';
import { CATEGORY_COLOR, OTHER_COLOR } from '@/lib/palette';
import { getUniverse } from '@/lib/data';
import { getTbill } from '@/lib/benchmarks';
import { applyFilters, filtersHref, pickFilters, type VaultFilters } from '@/lib/filters';
import { JsonLd, collectionPageJsonLd, pageMetadata } from '@/lib/seo';
import { getTerms } from '@/lib/terms';
import { pct, signed, usd } from '@/lib/format';
import { TVL_FLOOR_USD } from '@/lib/floor';
import { tableRow } from '@/lib/table-rows';

const DESCRIPTION =
  'Every tracked tokenized yield product with APY, base yield and incentives against the 3-month T-bill, TVL, chain and curator. Multi-chain products share a row. Filter, sort and export as CSV.';

export const metadata: Metadata = pageMetadata({
  path: '/vaults',
  title: 'Tokenized yield vaults: APY, TVL and curators',
  description: DESCRIPTION,
});

export default function VaultsPage({ searchParams }: PageProps<'/vaults'>) {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <JsonLd
        data={collectionPageJsonLd({
          name: 'Tokenized yield vaults',
          description: DESCRIPTION,
          path: '/vaults',
          about: 'Tokenized yield vaults',
        })}
      />
      <PageHeader
        title="Vaults"
        subtitle="Tracked tokenized yield products, sorted by TVL. Products under $100K are hidden unless you lift the floor."
      />
      <Suspense fallback={<VaultsSkeleton />}>
        <Table searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const VIEWS = [
  ['overview', 'Overview'],
  ['yield', 'Yield breakdown'],
] as const;

/** Two links, so the view is in the URL and the server renders it. Filters carry over. */
function ViewToggle({ filters, view }: { filters: VaultFilters; view: 'overview' | 'yield' }) {
  return (
    <nav
      aria-label="View"
      className="inline-flex shrink-0 self-start rounded-full bg-tile p-0.5 text-[13px]"
    >
      {VIEWS.map(([id, label]) => (
        <Link
          key={id}
          href={filtersHref('/vaults', filters, { view: id === 'yield' ? 'yield' : undefined })}
          aria-current={view === id ? 'page' : undefined}
          scroll={false}
          className={`inline-flex h-10 items-center rounded-full px-3.5 whitespace-nowrap transition-[color,background-color] duration-150 lg:h-8 ${
            view === id ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'
          }`}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

async function Table({ searchParams }: { searchParams: PageProps<'/vaults'>['searchParams'] }) {
  const params = pickFilters(await searchParams);
  const [u, tbill] = await Promise.all([getUniverse(), getTbill().catch(() => null)]);
  const [terms, changes] = await Promise.all([getTerms(u), getChanges(u).catch(() => null)]);
  const tbillApy = tbill?.apy ?? null;
  // Why-tags and notable APY moves per product. The category word is left out: the row shows it.
  const moves = new Map((changes?.apy ?? []).map((m) => [m.slug, m]));
  const view = params.view === 'yield' ? 'yield' : 'overview';
  const vaults = applyFilters(u.vaults, params, terms, tbillApy);
  // Only what the client table reads, for the rows it gets: see tableRow.
  const rows = vaults.map(tableRow);
  const rowTerms = terms
    ? Object.fromEntries(vaults.flatMap((v) => (terms[v.slug] ? [[v.slug, terms[v.slug]!]] : [])))
    : terms;
  const notes: RowNotes = Object.fromEntries(
    vaults.map((v) => {
      const mv = moves.get(v.slug);
      const big = mv && Math.abs(mv.change) >= ROW_MOVE_MIN && !mv.outlier ? mv : null;
      return [
        v.slug,
        {
          tags: yieldDrivers(v).filter((t) => t !== DRIVER_LABEL[v.category]),
          move: big
            ? {
                text: `APY ${signed(big.change * 100, 1, ' pp')} in 7d`,
                note: moveNote(big),
              }
            : null,
        },
      ];
    }),
  );
  const cats = categoryStats(u).stats.toSorted((a, b) => b.tvl - a.tvl);
  const floorOn = !params.all && !params.minTvl;
  // Products the floor hides, given the other active filters.
  const hiddenByFloor = floorOn
    ? applyFilters(u.vaults, { ...params, all: '1' }, terms, tbillApy).length - vaults.length
    : 0;
  const listedAll = applyFilters(u.vaults, {}, terms, tbillApy).length;
  const csvListed = listedAll;
  const otherFilters = Object.keys(params).some((k) => k !== 'view' && k !== 'q');
  const activeFilters = Object.keys(params).filter((k) => k !== 'view' && k !== 'q').length;
  const clearAll = filtersHref('/vaults', { view: params.view });
  return (
    <>
      <Card>
        <div className="flex flex-col gap-3 px-4 pt-4 sm:px-5 lg:flex-row lg:items-center lg:justify-between lg:px-7">
          <ViewToggle filters={params} view={view} />
          <form action="/vaults" method="get" role="search" className="relative lg:w-80">
            {Object.entries(params)
              .filter(([k, v]) => k !== 'q' && v)
              .map(([k, v]) => (
                <input key={k} type="hidden" name={k} value={v} />
              ))}
            <Search
              size={16}
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-faint"
            />
            <input
              type="search"
              name="q"
              defaultValue={params.q ?? ''}
              placeholder="Search name, curator or provider"
              aria-label="Search products"
              className="h-11 w-full rounded-full border border-rule bg-surface pr-4 pl-10 text-[16px] text-ink outline-none placeholder:text-faint focus-visible:border-s3 md:text-[14px] lg:h-10"
            />
          </form>
        </div>
        <QuickViews params={params} cats={cats} tbillApy={tbillApy} />
        <details
          open={activeFilters > 0}
          className="group/filters border-b border-rule [&:not([open])]:border-b-0"
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2 text-[14px] text-ink sm:px-5 lg:px-7 [&::-webkit-details-marker]:hidden">
            <span className="inline-flex items-center gap-2">
              More filters
              {activeFilters > 0 ? (
                <span className="rounded-full bg-ink px-1.5 font-mono text-[11px] text-white">
                  {activeFilters}
                </span>
              ) : null}
              <ChevronDown
                size={15}
                aria-hidden
                className="text-muted transition-transform duration-200 group-open/filters:rotate-180"
              />
            </span>
            <span className="text-[13px] text-muted tabular-nums">
              {vaults.length} of {u.vaults.length} tracked products
              {params.q ? ` match “${params.q}”` : ' shown'}
            </span>
          </summary>
          <div className="flex flex-col gap-3 px-4 pb-4 sm:px-5 lg:flex-row lg:items-center lg:justify-between lg:gap-4 lg:px-7">
            <FilterBar
              base="/vaults"
              filters={params}
              vaults={u.vaults}
              terms={terms}
              tbillApy={tbillApy}
            />
          </div>
        </details>
        {floorOn || params.minTvl || params.q ? (
          <div className="flex flex-wrap items-center gap-2 px-4 pb-4 sm:px-5 lg:px-7">
            {floorOn ? (
              <Chip
                href={filtersHref('/vaults', params, { all: '1' })}
                label={`TVL ≥ ${usd(TVL_FLOOR_USD)} · ${hiddenByFloor} hidden`}
                remove="Show products under $100K TVL"
              />
            ) : null}
            {params.minTvl ? (
              <Chip
                href={filtersHref('/vaults', params, { minTvl: undefined })}
                label={`TVL ≥ ${usd(Number(params.minTvl))}`}
                remove="Remove the TVL minimum"
              />
            ) : null}
            {params.q ? (
              <Chip
                href={filtersHref('/vaults', params, { q: undefined })}
                label={`Search: ${params.q}`}
                remove="Clear search"
              />
            ) : null}
          </div>
        ) : null}
        {view === 'yield' ? <BenchmarkCard tbill={tbill} /> : null}
        {vaults.length ? (
          <VaultTable
            key={`${view}|${JSON.stringify(params)}`}
            vaults={rows}
            terms={rowTerms}
            urlSync
            group
            view={view}
            tbillApy={tbillApy}
            pageSize={50}
            notes={notes}
          />
        ) : (
          <div className="border-t border-rule px-4 py-12 text-center sm:px-7 sm:py-16">
            <p className="text-[15px] text-ink">
              {params.q ? `No product matches “${params.q}”` : 'No products match these filters'}
            </p>
            <p className="mt-1 text-[14px] text-muted">
              {params.q
                ? otherFilters
                  ? 'Other filters are applied too; they may be hiding it.'
                  : 'Check the spelling, or search by curator or provider.'
                : floorOn
                  ? 'Try fewer filters, or include products under $100K.'
                  : 'Try fewer filters.'}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-[14px]">
              {params.q ? (
                <Link
                  href={filtersHref('/vaults', params, { q: undefined })}
                  className="inline-flex min-h-11 items-center text-accent hover:underline"
                >
                  Clear search
                </Link>
              ) : null}
              {otherFilters ? (
                <Link
                  href={clearAll}
                  className="inline-flex min-h-11 items-center text-accent hover:underline"
                >
                  Clear all filters
                </Link>
              ) : null}
            </div>
          </div>
        )}
      </Card>
      <AsOf
        source="provider APIs and on-chain reads (see each product for its own)"
        at={u.updatedAt}
        className="px-1"
      >
        {vaults.length} of {u.vaults.length} tracked products are shown
        {floorOn ? `; ${hiddenByFloor} under ${usd(TVL_FLOOR_USD)} TVL are hidden` : ''}. Products
        on several chains share one row, so the table counts fewer rows than products. The CSV
        export has all {u.vaults.length} products, {csvListed} of them with listed=true (the default
        list here), so the CSV has {u.vaults.length - csvListed} more rows than the default list.
      </AsOf>
      {view === 'yield' ? (
        <HowToRead rewardsAsOf={u.rewardsFetchedAt} fresh={u.rewardsFresh} />
      ) : null}
    </>
  );
}

/** A removable filter: the whole chip is one link that drops it. */
function Chip({ href, label, remove }: { href: string; label: string; remove: string }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-label={`${label}. ${remove}`}
      className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-rule bg-tile py-1 pr-2.5 pl-3.5 text-[13px] text-ink transition-[background-color,scale] duration-150 hover:bg-wash active:scale-[0.96] lg:min-h-8"
    >
      <span className="tabular-nums">{label}</span>
      <X size={14} aria-hidden className="text-muted" />
    </Link>
  );
}

/** An APY move this large over 7 days gets a pill in the row (ratio points). */
const ROW_MOVE_MIN = 0.02;

const QUICK: {
  label: string;
  href: string;
  match: (p: VaultFilters) => boolean;
  /** A quick view that only sorts: its on state is read on the client (QuickSortChip). */
  sort?: { key: string; dir: 'asc' | 'desc' };
}[] = [
  {
    label: 'Highest net APY',
    href: '/vaults?sort=apy&dir=desc',
    match: () => false,
    sort: { key: 'apy', dir: 'desc' },
  },
  { label: 'Above the T-bill', href: '/vaults?tbill=above', match: (p) => p.tbill === 'above' },
  { label: 'Instant exit', href: '/vaults?exit=instant', match: (p) => p.exit === 'instant' },
  { label: 'USD products', href: '/vaults?denom=USD', match: (p) => p.denom === 'USD' },
];

/**
 * One-click views, and the categories with their median net APY. Each is a plain link to a
 * filtered list, so it is shareable and works without JavaScript.
 */
function QuickViews({
  params,
  cats,
  tbillApy,
}: {
  params: VaultFilters;
  cats: ReturnType<typeof categoryStats>['stats'];
  tbillApy: number | null;
}) {
  const chip =
    'inline-flex h-11 items-center gap-1.5 rounded-full border px-3.5 text-[13px] whitespace-nowrap transition-colors duration-150 lg:h-8';
  return (
    <div className="flex flex-col gap-3 border-b border-rule px-4 py-4 sm:px-5 lg:px-7">
      <nav aria-label="Quick views" className="flex flex-wrap gap-1.5">
        {QUICK.filter((q) => q.label !== 'Above the T-bill' || tbillApy !== null).map((q) => {
          if (q.sort)
            return (
              <QuickSortChip
                key={q.label}
                label={q.label}
                sortKey={q.sort.key}
                dir={q.sort.dir}
                href={q.href}
                offHref={filtersHref('/vaults', params)}
                className={chip}
                onClass="border-ink bg-ink text-white"
                offClass="border-rule text-ink hover:border-s3"
              />
            );
          const on = q.match(params);
          return (
            <Link
              key={q.label}
              href={q.href}
              aria-current={on ? 'true' : undefined}
              className={`${chip} ${on ? 'border-ink bg-ink text-white' : 'border-rule text-ink hover:border-s3'}`}
            >
              {q.label}
            </Link>
          );
        })}
      </nav>
      {cats.length ? (
        <nav aria-label="Categories" className="flex flex-wrap gap-1.5">
          {cats.map((c) => {
            const on = params.category === c.key;
            return (
              <Link
                key={c.key}
                href={
                  on
                    ? filtersHref('/vaults', params, { category: undefined })
                    : filtersHref('/vaults', params, { category: c.key })
                }
                aria-current={on ? 'true' : undefined}
                title={`Median net APY of ${c.count} products above $100K TVL, range ${pct(c.min)} to ${pct(c.max)}`}
                className={`${chip} ${on ? 'border-ink bg-tile text-ink' : 'border-transparent bg-tile text-muted hover:text-ink'}`}
              >
                <span
                  aria-hidden
                  className="size-2 rounded-full"
                  style={{ background: CATEGORY_COLOR[c.key] ?? OTHER_COLOR }}
                />
                {c.label}
                <span className="font-mono text-ink tabular-nums">{pct(c.median)}</span>
                {on ? <X size={13} aria-hidden /> : null}
              </Link>
            );
          })}
        </nav>
      ) : null}
    </div>
  );
}
