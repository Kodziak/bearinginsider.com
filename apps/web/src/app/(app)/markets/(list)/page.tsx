import { MethodLink } from '@/components/method-link';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import {
  MarketFilters,
  matchesAsset,
  matchesQuery,
  parseMarketQuery,
  rowMatches,
  type FacetRow,
} from '@/components/markets/market-filters';
import {
  fromAaveReserve,
  fromComet,
  fromCurvance,
  fromEuler,
  fromMorpho,
  fromTydro,
  marketTotals,
  type UnifiedMarket,
} from '@/components/markets/unified';
import { UnifiedTable } from '@/components/markets/unified-table';
import { RememberListQuery } from '@/components/list-return';
import { PageHeader } from '@/components/page-header';
import { MorphoMarketsSkeleton } from '@/components/skeletons/markets';
import { Card } from '@/components/ui';
import { getAave, getAaveMarkets, TYDRO_KEY } from '@/lib/aave';
import { getCompound } from '@/lib/compound';
import { getCurvance } from '@/lib/curvance';
import { getTbill } from '@/lib/benchmarks';
import { MarketOverview } from '@/components/markets/market-overview';
import { getEulerMarkets } from '@/lib/markets';
import { chainLabel, usd } from '@/lib/format';
import { MARKET_FLOOR_USD, getMorpho } from '@/lib/morpho';
import { PAGE_HEADS } from '@/lib/page-heads';
import { JsonLd, collectionPageJsonLd, pageMetadata } from '@/lib/seo';

const DESCRIPTION =
  'Lending markets on Morpho, Euler v2, Aave v3, Tydro, SparkLend, Compound v3 and Curvance: supply and borrow APY, utilization, liquidity, collateral and oracles.';

export const metadata: Metadata = pageMetadata({
  path: '/markets',
  title: 'Lending rates: Morpho, Euler, Aave, Compound, Curvance',
  description: DESCRIPTION,
});

export default function MarketsPage({ searchParams }: PageProps<'/markets'>) {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <JsonLd
        data={collectionPageJsonLd({
          name: 'Lending markets',
          description: DESCRIPTION,
          path: '/markets',
          about: 'Lending markets that take tokenized yield products as collateral',
        })}
      />
      <PageHeader {...PAGE_HEADS.markets} exports={false} />
      <Suspense fallback={<MorphoMarketsSkeleton />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Body({ searchParams }: { searchParams: PageProps<'/markets'>['searchParams'] }) {
  const query = parseMarketQuery(await searchParams);
  const [morpho, aave, euler, tbill, pools, compound, curvance] = await Promise.all([
    getMorpho(),
    getAave(),
    getEulerMarkets(),
    getTbill().catch(() => null),
    getAaveMarkets(),
    getCompound(),
    getCurvance(),
  ]);
  // The other Aave v3 style pools (Aave on Ethereum, SparkLend).
  const others = pools.filter((p) => p.platform !== 'tydro');
  // Tydro's other pools (Euro).
  const tydroMore = pools.filter((p) => p.platform === 'tydro' && p.key !== TYDRO_KEY);
  const all: UnifiedMarket[] = [
    ...(morpho?.markets ?? []).map((m) => fromMorpho(m)),
    ...(aave?.reserves ?? []).filter((r) => r.marketKey === TYDRO_KEY).map((r) => fromTydro(r)),
    ...tydroMore.flatMap((p) => p.reserves.map((r) => fromTydro(r))),
    ...(euler?.rows ?? []).map((r) => fromEuler(r)),
    ...others.flatMap((p) => p.reserves.map((r) => fromAaveReserve(r))),
    ...(compound?.markets ?? []).map(fromComet),
    ...(curvance?.rows ?? []).map((r) => fromCurvance(r)),
  ];
  // Menus count listed markets only: above the floor and with supply.
  const facets: FacetRow[] = all
    .filter((m) => !m.small && !m.empty)
    .map((m) => ({ venue: m.platform, chainId: m.chainId, symbols: m.symbols }));
  // Symbol to logo for the Asset menu: the first logo seen for that symbol.
  const assetLogos: Record<string, string | null> = {};
  for (const m of all)
    for (const t of m.mark.kind === 'pair' ? [m.mark.main, m.mark.second] : [m.mark])
      assetLogos[t.symbol] ??= t.logo;
  const total = facets.filter((r) => rowMatches(r, query)).length;
  const scoped = all.filter(
    (m) =>
      (query.venue === null || m.platform === query.venue) &&
      (query.chain === null || m.chainId === query.chain) &&
      matchesAsset(query.asset, ...m.symbols) &&
      matchesQuery(query.q, ...m.symbols, m.label),
  );
  const live = scoped.filter((m) => !m.small && !m.empty);
  const small = scoped.filter((m) => m.small && !m.empty);
  const empty = scoped.filter((m) => m.empty);
  // A paused Curvance market holds deposits nobody can withdraw: listed, but not in the totals.
  const counted = live.filter((m) => !(m.platform === 'curvance' && m.status?.label === 'Paused'));
  const totals = marketTotals(counted);
  // Only chains that have a row here: the sidebar's chain list is site-wide.
  const chains = totals.chainIds.map(chainLabel);
  const filtered = Boolean(query.venue || query.chain || query.asset || query.q);
  const missing = [
    !morpho && (query.venue === null || query.venue === 'morpho') ? 'Morpho' : null,
    !aave && (query.venue === null || query.venue === 'tydro') ? 'Tydro' : null,
    !euler && (query.venue === null || query.venue === 'euler') ? 'Euler' : null,
  ].filter(Boolean);
  const summary = 'border-t border-rule';
  return (
    <>
      <RememberListQuery base="/markets" />
      <Card>
        <MarketFilters query={query} rows={facets} assetLogos={assetLogos} />
        <p className="border-t border-rule px-4 py-3 text-[13px] text-muted sm:px-5 lg:px-7">
          <span className="font-mono text-ink tabular-nums">{total}</span> markets with{' '}
          {usd(MARKET_FLOOR_USD)} or more supplied{filtered ? ' in this filter' : ''}. Click a
          column heading to sort.
        </p>
      </Card>
      <MarketOverview rows={counted} tbill={tbill ? { apy: tbill.apy } : null} />
      <Card>
        <div className="flex flex-col gap-1 px-4 py-4 text-[14px] text-muted sm:px-5 lg:px-7">
          <p className="flex flex-wrap items-baseline gap-x-8 gap-y-1">
            <span>
              <span className="font-mono text-ink tabular-nums">{live.length}</span> markets
              {filtered ? ' in this filter' : ''}
              {chains.length ? ` on ${listJoin(chains)}` : ''}
            </span>
            <span>
              <span className="font-mono text-ink tabular-nums">{usd(totals.supplied)}</span>{' '}
              supplied in them
              {totals.unpricedSupply
                ? ` (${totals.unpricedSupply} without a USD price not counted)`
                : ''}
            </span>
            <span>
              <span className="font-mono text-ink tabular-nums">{usd(totals.borrowed)}</span>{' '}
              borrowed from them
              {totals.unpricedBorrow
                ? ` (${totals.unpricedBorrow} without a USD price not counted)`
                : ''}
            </span>
            {missing.length ? <span>No {missing.join(' or ')} snapshot yet</span> : null}
          </p>
        </div>
        {scoped.length === 0 ? (
          <p className="border-t border-rule px-4 py-8 text-[14px] text-muted sm:px-5 lg:px-7">
            No market matches this filter.
            {query.venue === 'tydro' ? ' Tydro is on Ink only.' : ''}
          </p>
        ) : live.length ? (
          <UnifiedTable rows={live} />
        ) : null}
        {small.length ? (
          <details className={summary}>
            <summary className="cursor-pointer px-4 py-3.5 text-[14px] text-muted hover:text-ink sm:px-5 lg:px-7">
              Smaller markets: {small.length} {small.length === 1 ? 'market' : 'markets'} under{' '}
              {usd(MARKET_FLOOR_USD)} supplied, rates not shown
            </summary>
            <UnifiedTable rows={small} />
          </details>
        ) : null}
        {empty.length ? (
          <details className={summary}>
            <summary className="cursor-pointer px-4 py-3.5 text-[14px] text-muted hover:text-ink sm:px-5 lg:px-7">
              {empty.length} {empty.length === 1 ? 'market' : 'markets'} with no supply
            </summary>
            <UnifiedTable rows={empty} />
          </details>
        ) : null}
      </Card>
      <MethodLink anchor="markets" />
    </>
  );
}

/** "Ink, Ethereum and Monad". */
const listJoin = (xs: string[]) =>
  xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;
