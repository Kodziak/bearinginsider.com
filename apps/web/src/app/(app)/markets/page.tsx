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
import { ageText, isOld, utcStamp } from '@/components/markets/format';
import { getAave } from '@/lib/aave';
import { getTbill } from '@/lib/benchmarks';
import { MarketOverview } from '@/components/markets/market-overview';
import { asOfLabel, oldest } from '@/lib/as-of';
import { getUniverse } from '@/lib/data';
import { getEulerMarkets } from '@/lib/markets';
import { chainLabel, usd } from '@/lib/format';
import { tokenLogo } from '@/lib/logos';
import { MARKET_FLOOR_USD, getMorpho } from '@/lib/morpho';
import { JsonLd, collectionPageJsonLd, pageMetadata } from '@/lib/seo';

const DESCRIPTION =
  'One list of lending markets on Morpho, Tydro (Aave v3 on Ink) and Euler v2, with the platform and chain of each, by supply APY, borrow APY, utilization and liquidity, with collateral and oracle facts.';

export const metadata: Metadata = pageMetadata({
  path: '/markets',
  title: 'Lending markets: Morpho, Tydro and Euler rates in one list',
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
      <PageHeader
        title="Lending markets"
        exports={false}
        subtitle="Tydro and Euler reserves, and Morpho markets that use a tracked product"
      />
      <Suspense fallback={<MorphoMarketsSkeleton />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Body({ searchParams }: { searchParams: PageProps<'/markets'>['searchParams'] }) {
  const query = parseMarketQuery(await searchParams);
  const [morpho, aave, euler, universe, tbill] = await Promise.all([
    getMorpho(),
    getAave(),
    getEulerMarkets(),
    getUniverse(),
    getTbill().catch(() => null),
  ]);
  const now = universe.now;
  // Tydro's figures are as of the block they were read at, which can be older than the fetch.
  const tydroAt = aave ? new Date(aave.market.blockTimestamp * 1000).toISOString() : null;
  const all: UnifiedMarket[] = [
    ...(morpho?.markets ?? []).map((m) => fromMorpho(m, morpho!.snapshotAt, morpho!.apiAt)),
    ...(aave?.reserves ?? []).map((r) => fromTydro(r, tydroAt!)),
    ...(euler?.rows ?? []).map((r) => fromEuler(r, euler!.snapshotAt)),
  ];
  // Menus count listed markets only: above the floor and with supply.
  const facets: FacetRow[] = all
    .filter((m) => !m.small && !m.empty)
    .map((m) => ({ venue: m.platform, chainId: m.chainId, symbols: m.symbols }));
  // Symbol to logo for the Asset menu: the first logo seen for that symbol.
  const assetLogos: Record<string, string | null> = {};
  for (const m of all) {
    const tokens =
      m.mark.kind === 'pair'
        ? [m.mark.collateral, m.mark.loan].map((t) => ({
            symbol: t.symbol,
            address: t.address,
            chainId: m.chainId,
          }))
        : [m.mark];
    for (const t of tokens) assetLogos[t.symbol] ??= tokenLogo(t.chainId, t.address);
  }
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
  const totals = marketTotals(live);
  // Only chains that have a row here: the sidebar's chain list is site-wide.
  const chains = totals.chainIds.map(chainLabel);
  const filtered = Boolean(query.venue || query.chain || query.asset || query.q);
  const missing = [
    !morpho && (query.venue === null || query.venue === 'morpho') ? 'Morpho' : null,
    !aave && (query.venue === null || query.venue === 'tydro') ? 'Tydro' : null,
    !euler && (query.venue === null || query.venue === 'euler') ? 'Euler' : null,
  ].filter(Boolean);
  const shown = (v: 'morpho' | 'tydro' | 'euler') => query.venue === null || query.venue === v;
  const summary = 'border-t border-rule';
  const asOf = [
    shown('morpho') && morpho
      ? {
          name: 'Morpho markets',
          at: morpho.snapshotAt,
          note: morpho.apiAt ? 'totals and rates read on-chain' : 'market totals and rates',
        }
      : null,
    // USD values of Morpho rows (supplied, liquidity) use these prices, read on their own schedule.
    shown('morpho') && morpho?.apiAt
      ? { name: 'Morpho USD prices', at: morpho.apiAt, note: 'supplied and liquidity in USD' }
      : null,
    shown('tydro') && aave && tydroAt
      ? { name: 'Tydro', at: tydroAt, note: 'read on-chain' }
      : null,
    shown('euler') && euler ? { name: 'Euler', at: euler.snapshotAt, note: 'vault data' } : null,
  ].filter((x) => x !== null);
  // The totals add rows from every platform listed, so they are as old as the oldest input behind
  // them: on Morpho rows the USD prices, which are read on their own, slower schedule.
  const has = (v: 'morpho' | 'tydro' | 'euler') => live.some((m) => m.platform === v);
  const totalsInputs = [
    has('morpho') && morpho ? { name: 'Morpho market totals', at: morpho.snapshotAt } : null,
    has('morpho') && morpho?.apiAt ? { name: 'Morpho USD prices', at: morpho.apiAt } : null,
    has('tydro') && tydroAt ? { name: 'Tydro', at: tydroAt } : null,
    has('euler') && euler ? { name: 'Euler', at: euler.snapshotAt } : null,
  ].filter((x) => x !== null);
  const totalsAt = oldest(...totalsInputs.map((x) => x.at));
  const totalsFrom =
    totalsInputs.find((x) => totalsAt && Date.parse(x.at) === Date.parse(totalsAt)) ?? null;
  const totalsOld = totalsAt !== null && isOld(totalsAt, now);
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
      <MarketOverview
        rows={live}
        suppliedAsOf={totalsAt ? { label: asOfLabel(totalsAt), stale: totalsOld } : null}
        tbill={tbill ? { apy: tbill.apy, asOf: asOfLabel(`${tbill.date}T00:00:00Z`) } : null}
      />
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
          {totalsAt ? (
            <p className={`text-[13px] ${totalsOld ? 'text-stale' : ''}`}>
              Supplied and borrowed totals as of {utcStamp(totalsAt)}
              {totalsOld && totalsFrom
                ? ` (${totalsFrom.name}, the oldest input, ${ageText(totalsAt, now)}). Not refreshed since, so these sums miss any move after it.`
                : ', the oldest input behind them.'}
            </p>
          ) : null}
        </div>
        {asOf.length ? (
          <p className="border-t border-rule px-4 py-3 text-[13px] leading-relaxed text-muted sm:px-5 lg:px-7">
            <span className="text-ink">As of</span>{' '}
            {asOf.map((a, i) => (
              <span key={a.name}>
                {i > 0 ? ' · ' : ''}
                {a.name} {utcStamp(a.at)}
                <span className={isOld(a.at, now) ? 'text-stale' : undefined}>
                  {' '}
                  ({ageText(a.at, now)}
                  {isOld(a.at, now) ? ', not refreshed since' : ''})
                </span>
              </span>
            ))}
            . Each source is read on its own schedule, so rows can be from different days.
          </p>
        ) : null}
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
      <section className="text-[13px] leading-relaxed text-muted">
        <h2 className="text-[14px] font-medium text-ink">Sources and definitions</h2>
        <p className="mt-2">
          Rates, utilization and LTV are shown the way each platform states them. The platform
          column says where a market is; &ldquo;–&rdquo; means that platform does not give the
          figure. A borrow APY marked &ldquo;open loans only&rdquo; is on a reserve closed to new
          borrows: only loans already open pay it.
        </p>
        <p className="mt-2">
          LTV limit: each platform states one figure. Morpho&rsquo;s LLTV is both the most you can
          borrow and the level where liquidation starts, and is fixed when the market is created.
          Tydro&rsquo;s max LTV is the most you can borrow against the asset; its liquidation
          threshold is higher. Euler&rsquo;s max borrow LTV is the highest the vault&rsquo;s
          governor set for any accepted collateral. The label under each figure says which it is.
        </p>
        {shown('morpho') && morpho ? (
          <div className="mt-4">
            <h3 className="text-[13px] font-medium text-ink">Morpho</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>
                {morpho.apiAt ? (
                  <>
                    Supply, borrow, fee and rate at target: read on-chain from Morpho Blue and the
                    market&rsquo;s rate model at {morpho.snapshotAt.slice(0, 16).replace('T', ' ')}{' '}
                    UTC, with interest accrued to that time. Market list, token names, USD prices
                    and reallocatable liquidity: Morpho&rsquo;s public market data as of{' '}
                    {morpho.apiAt.slice(0, 16).replace('T', ' ')} UTC, not refreshed since, so
                    markets created after it are missing.
                  </>
                ) : (
                  <>
                    Market configuration, supply, borrow, fee and rate at target: Morpho&rsquo;s
                    public market data, snapshot of{' '}
                    {morpho.snapshotAt.slice(0, 16).replace('T', ' ')} UTC.
                  </>
                )}
              </li>
              <li>
                Supply and borrow APY are computed here from rate at target and utilization with the
                AdaptiveCurveIRM formula, which we checked against the IRM contracts on Ethereum and
                Monad. Markets on any other rate model show no APY. Rewards and incentives are not
                included: Morpho&rsquo;s market data does not carry them.
              </li>
              <li>
                Net APY at max leverage uses the collateral yield from our own data (30-day NAV
                change for Midas, API net APY for Accountable) and shows a dash when the collateral
                is not ours, has no yield yet, or is quoted in a different unit than the loan.
              </li>
              <li>
                USD values use token prices that Morpho&rsquo;s data takes from DefiLlama. The bar
                marks the 90% target utilization.
              </li>
            </ul>
          </div>
        ) : null}
        {shown('tydro') && aave ? (
          <div className="mt-4">
            <h3 className="flex flex-wrap items-center gap-x-3 text-[13px] font-medium text-ink">
              Tydro (Aave v3 on Ink)
            </h3>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>
                Reserves, supply, debt, rates, caps and risk parameters are read on-chain on Ink
                from Tydro&rsquo;s pool at block {aave.market.blockNumber.toLocaleString('en-US')} (
                {utcStamp(tydroAt!)}). USD values use the pool&rsquo;s own oracle price.
              </li>
              <li>
                Supply and borrow APY are the pool’s variable rates, compounded per second to a
                yearly figure, without incentives. The Merkl figure is a live campaign APR for
                suppliers, a simple rate, shown beside the APY and not added to it.
              </li>
              <li>
                State is what the pool stores: frozen, paused, new borrows disabled (existing debt
                stays and keeps accruing), LTV 0% (the asset cannot back new borrows; its
                liquidation threshold still applies to positions already open). The bar marks the
                reserve’s optimal utilization.
              </li>
            </ul>
          </div>
        ) : null}
        {shown('euler') && euler ? (
          <div className="mt-4">
            <h3 className="flex flex-wrap items-center gap-x-3 text-[13px] font-medium text-ink">
              Euler v2
            </h3>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>
                Euler v2 vaults that accept at least one collateral with a borrow LTV above zero,
                from Euler&rsquo;s public vault data, snapshot of{' '}
                {euler.snapshotAt.slice(0, 16).replace('T', ' ')} UTC. Deprecated vaults, vaults
                Euler lists as not for lending and collateral-only vaults are left out.
              </li>
              <li>
                Supply and borrow APY are the current rates from each vault&rsquo;s interest rate
                model, without rewards. Max borrow LTV is the highest borrow LTV the vault&rsquo;s
                governor set for an accepted collateral.
              </li>
            </ul>
          </div>
        ) : null}
      </section>
    </>
  );
}

/** "Ink, Ethereum and Monad". */
const listJoin = (xs: string[]) =>
  xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;
