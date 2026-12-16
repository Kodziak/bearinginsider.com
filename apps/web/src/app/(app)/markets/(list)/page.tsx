import type { Metadata } from 'next';
import { Suspense } from 'react';
import {
  MarketFilters,
  type Venue,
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
import { ageText, isOld, utcStamp } from '@/components/markets/format';
import { getAave, getAaveMarkets, TYDRO_KEY, type AaveData } from '@/lib/aave';
import { getCompound } from '@/lib/compound';
import { getCurvance } from '@/lib/curvance';
import { getTbill } from '@/lib/benchmarks';
import { MarketOverview } from '@/components/markets/market-overview';
import { asOfLabel, oldest } from '@/lib/as-of';
import { getUniverse } from '@/lib/data';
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

/** A non-Tydro pool is dated by the block it was read at. */
const blockAt = (p: AaveData) => new Date(p.market.blockTimestamp * 1000).toISOString();

async function Body({ searchParams }: { searchParams: PageProps<'/markets'>['searchParams'] }) {
  const query = parseMarketQuery(await searchParams);
  const [morpho, aave, euler, universe, tbill, pools, compound, curvance] = await Promise.all([
    getMorpho(),
    getAave(),
    getEulerMarkets(),
    getUniverse(),
    getTbill().catch(() => null),
    getAaveMarkets(),
    getCompound(),
    getCurvance(),
  ]);
  const now = universe.now;
  // Tydro's figures are as of the block they were read at, which can be older than the fetch.
  const tydroAt = aave ? new Date(aave.market.blockTimestamp * 1000).toISOString() : null;
  // The other Aave v3 style pools (Aave on Ethereum, SparkLend), each as of its own block.
  const others = pools.filter((p) => p.platform !== 'tydro');
  // Tydro's other pools (Euro), each as of its own block too.
  const tydroMore = pools.filter((p) => p.platform === 'tydro' && p.key !== TYDRO_KEY);
  // Compound: one as-of per chain, the oldest block read there.
  const cometAt = new Map<number, string>();
  for (const m of compound?.markets ?? []) {
    const at = new Date(m.blockTimestamp * 1000).toISOString();
    const prev = cometAt.get(m.chainId);
    if (!prev || at < prev) cometAt.set(m.chainId, at);
  }
  // Curvance: one block for every market, read together.
  const curvanceAt = curvance ? new Date(curvance.blockTimestamp * 1000).toISOString() : null;
  const all: UnifiedMarket[] = [
    ...(morpho?.markets ?? []).map((m) => fromMorpho(m, morpho!.snapshotAt, morpho!.apiAt)),
    ...(aave?.reserves ?? [])
      .filter((r) => r.marketKey === TYDRO_KEY)
      .map((r) => fromTydro(r, tydroAt!)),
    ...tydroMore.flatMap((p) => p.reserves.map((r) => fromTydro(r, blockAt(p)))),
    ...(euler?.rows ?? []).map((r) => fromEuler(r, euler!.snapshotAt)),
    ...others.flatMap((p) => p.reserves.map((r) => fromAaveReserve(r, blockAt(p)))),
    ...(compound?.markets ?? []).map(fromComet),
    ...(curvance?.rows ?? []).map((r) => fromCurvance(r, curvanceAt!)),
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
  const shown = (v: Venue) => query.venue === null || query.venue === v;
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
    ...tydroMore
      .filter((p) => shown(p.platform))
      .map((p) => ({ name: p.name, at: blockAt(p), note: 'read on-chain' })),
    shown('euler') && euler ? { name: 'Euler', at: euler.snapshotAt, note: 'vault data' } : null,
    ...others
      .filter((p) => shown(p.platform))
      .map((p) => ({ name: p.name, at: blockAt(p), note: 'read on-chain' })),
    ...(shown('compound')
      ? [...cometAt].map(([chainId, at]) => ({
          name: `Compound v3 on ${chainLabel(chainId)}`,
          at,
          note: 'read on-chain',
        }))
      : []),
    shown('curvance') && curvance && curvanceAt
      ? { name: 'Curvance on Monad', at: curvanceAt, note: 'read on-chain' }
      : null,
  ].filter((x) => x !== null);
  // The totals add rows from every platform listed, so they are as old as the oldest input behind
  // them: on Morpho rows the USD prices, which are read on their own, slower schedule.
  const has = (v: Venue) => live.some((m) => m.platform === v);
  const totalsInputs = [
    has('morpho') && morpho ? { name: 'Morpho market totals', at: morpho.snapshotAt } : null,
    has('morpho') && morpho?.apiAt ? { name: 'Morpho USD prices', at: morpho.apiAt } : null,
    has('tydro') && tydroAt ? { name: 'Tydro', at: tydroAt } : null,
    has('euler') && euler ? { name: 'Euler', at: euler.snapshotAt } : null,
    ...[...tydroMore, ...others]
      .filter((p) => live.some((m) => m.href.startsWith(`/markets/aave/${p.key}-`)))
      .map((p) => ({ name: p.name, at: blockAt(p) })),
    ...[...cometAt]
      .filter(([chainId]) => live.some((m) => m.platform === 'compound' && m.chainId === chainId))
      .map(([chainId, at]) => ({ name: `Compound v3 on ${chainLabel(chainId)}`, at })),
    has('curvance') && curvanceAt ? { name: 'Curvance on Monad', at: curvanceAt } : null,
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
        rows={counted}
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
          governor set for any accepted collateral.
          {others.length
            ? ' The Aave v3 pools and SparkLend state max LTV the way Tydro does.'
            : ''}
          {compound
            ? ' On Compound v3 the figure is the highest borrow collateral factor of the collateral the market accepts; its liquidation factor is higher.'
            : ''}
          {curvance
            ? ' On Curvance the figure is the collateral token’s maximum LTV; liquidation starts higher.'
            : ''}{' '}
          The label under each figure says which it is.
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
                {tydroMore.map(
                  (p) =>
                    ` ${p.name} is a separate pool, read the same way at block ${p.market.blockNumber.toLocaleString('en-US')}: collateral there backs loans there only.`,
                )}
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
        {others.some((p) => shown(p.platform)) ? (
          <div className="mt-4">
            <h3 className="text-[13px] font-medium text-ink">Aave v3 on Ethereum and SparkLend</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>
                {listJoin(others.filter((p) => shown(p.platform)).map((p) => p.name))}: reserves,
                supply, debt, rates, caps, e-mode categories and risk parameters read on-chain from
                each pool, every pool at one block of its own (the as-of line above). Pool addresses
                come from Aave&rsquo;s and Spark&rsquo;s address books and were checked on-chain
                against the pool&rsquo;s addresses provider. USD values use each pool&rsquo;s own
                oracle price.
              </li>
              <li>
                Supply and borrow APY are the variable rates, compounded per second, without
                incentives. Incentive campaigns are not read for these pools, so a reward a pool
                pays is not shown anywhere here.
              </li>
              <li>
                Listing: an inactive reserve, or a frozen or paused one with under{' '}
                {usd(MARKET_FLOOR_USD)} supplied (a wind-down, such as an expired Pendle PT), is
                left out; every other reserve is listed, frozen ones with their state.
                {(() => {
                  const out = others
                    .filter((p) => shown(p.platform) && p.leftOut.count > 0)
                    .map((p) => `${p.leftOut.count} in ${p.name}`);
                  return out.length ? ` Left out now: ${listJoin(out)}.` : ' None is left out now.';
                })()}
              </li>
              {others.some((p) => p.carried && shown(p.platform)) ? (
                <li className="text-stale">
                  Not refreshed in the latest read:{' '}
                  {listJoin(others.filter((p) => p.carried).map((p) => p.name))}. Their rows are
                  from the earlier block in the as-of line.
                </li>
              ) : null}
            </ul>
          </div>
        ) : null}
        {shown('compound') && compound ? (
          <div className="mt-4">
            <h3 className="text-[13px] font-medium text-ink">Compound v3</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>
                One row per Comet market on Ethereum and Arbitrum: the base asset is what lenders
                supply and borrowers take. Collateral earns nothing and is not lent, so it is not in
                supplied. Read on-chain from each Comet contract, one block per chain; addresses
                from Compound&rsquo;s deployment files, checked on-chain.
              </li>
              <li>
                Compound&rsquo;s app shows APR. Here the same per-second rates are compounded to an
                APY so they compare with the other platforms; each market page shows both. COMP
                rewards are not read and not included.
              </li>
              <li>
                USD values use the Comet&rsquo;s own price feeds. The WETH, wstETH and WBTC markets
                price in their base asset, so their USD figures use the price the USDC Comet on the
                same chain uses for that token, at the same block. A collateral with a supply cap of
                0 takes no new supply and is not counted as open.
                {compound.leftOut
                  ? ` ${compound.leftOut} ${compound.leftOut === 1 ? 'market' : 'markets'} with supply paused and under ${usd(MARKET_FLOOR_USD)} supplied left out.`
                  : ''}
              </li>
            </ul>
          </div>
        ) : null}
        {shown('curvance') && curvance ? (
          <div className="mt-4">
            <h3 className="text-[13px] font-medium text-ink">Curvance</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>
                One row per token lenders can deposit in Curvance&rsquo;s isolated markets on Monad.
                Each market has two tokens. A token that has a debt cap or open debt is lent out and
                has a row. One with neither is collateral only: it earns nothing, so it has no row
                and is not in supplied ({usd(curvance.collateralUsd)} sits in such tokens in open
                markets). Supplied counts deposits including what is lent out. Read on-chain from
                the registry&rsquo;s market managers, at one block.
              </li>
              <li>
                Rates are what the rate model gives now, read from the contract, as an APR and the
                APY compounded every 10 minutes. The rate a token stores is only updated when
                someone uses it, so it can be old; each market page shows both. Incentive rewards
                are not read and not included.
              </li>
              {curvance.paused.markets.length ? (
                <li>
                  Paused: {curvance.paused.markets.join(', ')}. The manager has paused redemptions
                  and liquidations. Its {usd(curvance.paused.suppliedUsd)} supplied is not in the
                  totals, shown on its market page, and it has no rates here. Markets whose
                  principal-token collateral is past maturity are listed without rates and are not
                  offered as open.
                </li>
              ) : null}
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
