import { RollNumber } from '@/components/roll-number';
import { ArrowUpRight, ChevronRight } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { AtomaSplitTable, ReturnSplitChart } from '@/components/atoma-split';
import { MetricLabel } from '@/components/metric-label';
import { BUTTON_SECONDARY } from '@/components/page-header';
import { ProviderSkeleton } from '@/components/skeletons/provider-detail';
import { TokenMark } from '@/components/token-mark';
import { Avatar, Card, CardHeader } from '@/components/ui';
import type { EulerSnapshot, MetricId, UpshiftSnapshot } from '@bearing/core';
import type { ReactNode } from 'react';
import { curatorLogo, providerLogo } from '@/lib/logos';
import { tableRow } from '@/lib/table-rows';
import { VaultTable } from '@/components/vault-table';
import { getUniverse, TVL_FLOOR_USD, type VaultSummary } from '@/lib/data';
import { chainLabel, date, pct, usd } from '@/lib/format';
import { getAave, tydroStats } from '@/lib/aave';
import { getCurvance } from '@/lib/curvance';
import { ReserveTable } from '@/components/markets/reserve-table';
import { clip } from '@/lib/seo';
import { isProvider, PROVIDERS, providerStats, SNAPSHOT_PROVIDERS } from '@/lib/providers';
import { pageMetadata } from '@/lib/seo';
import { CONCRETE_NOT_READ, CURATED_INCIDENTS, PARETO_NOT_READ } from '@bearing/core';
import { providerCoverage } from '@/lib/events';

export async function generateMetadata({
  params,
}: PageProps<'/providers/[slug]'>): Promise<Metadata> {
  const { slug } = await params;
  if (!isProvider(slug)) return { title: 'Provider', robots: { index: false } };
  const p = PROVIDERS[slug];
  return pageMetadata({
    path: `/providers/${slug}`,
    title: `${p.name}: products, APY and TVL`,
    description: clip(`${p.about} Products, APY, TVL and data sources.`, 155),
  });
}

const METRIC_OF: Record<string, MetricId | undefined> = {
  'Tracked TVL': 'tracked-tvl',
  Products: 'listed-products',
  'Median 30-day APY': 'median-net-apy',
};

export default function ProviderPage({ params }: PageProps<'/providers/[slug]'>) {
  return (
    <div className="mx-auto max-w-[1600px]">
      <Suspense fallback={<ProviderSkeleton />}>
        <Provider params={params} />
      </Suspense>
    </div>
  );
}

async function Provider({ params }: { params: PageProps<'/providers/[slug]'>['params'] }) {
  const { slug } = await params;
  if (!isProvider(slug)) notFound();
  const p = PROVIDERS[slug];
  const [u, aave, cv] = await Promise.all([
    getUniverse(),
    slug === 'tydro' ? getAave() : null,
    slug === 'curvance' ? getCurvance().catch(() => null) : null,
  ]);
  if (slug === 'tydro' && !aave) notFound();
  const s = providerStats(u, slug);
  const ts = aave ? tydroStats(aave) : null;
  if (ts) s.chains = ts.chains;
  if (cv && !s.chains.includes(cv.chainId)) s.chains = [...s.chains, cv.chainId];
  const vaults = u.vaults.filter((v) => v.provider === slug);
  // Snapshot-sourced providers have no page until their first snapshot exists.
  if (SNAPSHOT_PROVIDERS.includes(slug) && vaults.length === 0) notFound();
  if (slug === 'curvance' && !cv && vaults.length === 0) notFound();
  const listed = vaults.filter((v) => v.tvlUsd === null || v.tvlUsd >= TVL_FLOOR_USD);
  // Same rule as the Incidents provider filter, so the count matches the list it links to.
  const incidents = CURATED_INCIDENTS.filter((i) =>
    (i.providers as readonly string[]).includes(slug),
  ).length;
  const coverage = providerCoverage(slug);

  return (
    <div className="flex flex-col gap-6">
      <nav className="flex items-center gap-2 text-[14px] text-muted">
        <Link href="/providers" className="hover:text-ink">
          Providers
        </Link>
        <ChevronRight size={14} />
        <span className="text-ink">{p.name}</span>
      </nav>
      <header className="flex flex-col items-start gap-4 sm:flex-row sm:justify-between sm:gap-6">
        <div className="flex items-center gap-4 sm:gap-5">
          <Avatar
            text={p.name.slice(0, 2)}
            src={providerLogo(slug)}
            size={64}
            tone={slug === 'midas' ? 'accent' : 'soft'}
          />
          <div>
            <h1 className="text-[28px] font-medium tracking-[-0.03em] sm:text-[36px]">{p.name}</h1>
            <p className="text-[15px] text-muted sm:text-[16px]">
              {p.role} · {s.chains.map(chainLabel).join(' · ')}
            </p>
          </div>
        </div>
        <a href={p.url} target="_blank" rel="noreferrer" className={BUTTON_SECONDARY}>
          Open {p.name} <ArrowUpRight size={16} />
        </a>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
        {(
          (cv
            ? [
                ['Supplied', usd(cv.suppliedUsd), 'Lend tokens, markets not paused'],
                ['Borrowed', usd(cv.borrowedUsd), 'Markets not paused'],
                [
                  'Markets',
                  String(cv.markets.length),
                  cv.paused.markets.length
                    ? `${cv.paused.markets.length} paused, not in supplied`
                    : 'Isolated, two tokens each',
                ],
                ['Chains', chainLabel(cv.chainId), null],
              ]
            : ts && aave
              ? [
                  ['Supplied', usd(ts.suppliedUsd), 'All reserves, at oracle prices'],
                  ['Borrowed', usd(ts.borrowedUsd), 'Variable-rate debt'],
                  ['Reserves', `${ts.listed} of ${ts.reserves}`, 'With $10K or more supplied'],
                  ['Chains', chainLabel(aave.market.chainId), null],
                ]
              : [
                  s.backfill < 1
                    ? ['Tracked TVL', '—', 'TVL counts once contract history is complete']
                    : ['Tracked TVL', usd(s.tvl), 'Products with known TVL'],
                  [
                    'Products',
                    `${listed.length} of ${s.products}`,
                    listed.length > s.listed
                      ? `Above the $100K TVL floor, plus ${listed.length - s.listed} not yet measured`
                      : 'Above the $100K TVL floor',
                  ],
                  [
                    'Median 30-day APY',
                    pct(s.houseMedianApy),
                    s.houseApyCount > 0
                      ? `Realised, after fees, ${slug === 'fluid' ? 'any Fluid rewards included' : 'no rewards'}. ${s.houseApyCount} of ${s.listed} products have one`
                      : 'No product has a comparable 30-day figure; each row shows what its source reports',
                  ],
                  slug === 'midas' ||
                  slug === 'avant' ||
                  slug === 'atoma' ||
                  slug === 'kamino' ||
                  slug === 'upshift' ||
                  slug === 'nest' ||
                  slug === 'ember' ||
                  slug === 'pareto' ||
                  slug === 'wildcat' ||
                  slug === 'concrete' ||
                  slug === 'blockhouse' ||
                  vaults.some((v) => v.onchain)
                    ? ['Chains', String(s.chains.length), s.chains.map(chainLabel).join(' · ')]
                    : [
                        'Curators',
                        String(s.curators.length),
                        <Link
                          key="curators"
                          href={`/vaults?provider=${slug}&all=1`}
                          className="underline-offset-2 hover:text-ink hover:underline"
                        >
                          List the products by curator
                        </Link>,
                      ],
                ]) satisfies [string, string, ReactNode][]
        ).map(([label, value, hint], i) => (
          <Card key={label} className="min-w-0 p-4 sm:p-5 lg:p-6">
            <div className="text-[14px] text-muted">
              {METRIC_OF[label] ? <MetricLabel id={METRIC_OF[label]}>{label}</MetricLabel> : label}
            </div>
            <div className="mt-3 text-[26px] leading-none font-medium tracking-[-0.02em] tabular-nums sm:text-[30px] lg:text-[34px]">
              {typeof value === 'string' && /\d/.test(value) ? (
                <RollNumber value={value} delay={i * 80} />
              ) : (
                value
              )}
            </div>
            {hint ? <div className="mt-3 text-[13px] text-muted">{hint}</div> : null}
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_440px]">
        <Card className="min-w-0 p-4 sm:p-5 lg:p-7">
          <CardHeader title={`About ${p.name}`} />
          <p className="mt-3 text-[15px] leading-relaxed text-muted">{p.about}</p>
          <h3 className="mt-6 text-[15px] font-medium">How we source this provider</h3>
          <ul className="mt-2 flex flex-col gap-1.5 text-[14px] text-muted">
            {p.dataSources.map((d) => (
              <li key={d}>· {d}</li>
            ))}
          </ul>
          <h3 className="mt-6 text-[15px] font-medium">Changes and incidents</h3>
          <p className="mt-2 text-[14px] text-muted">
            {coverage ? (
              <>
                Detected automatically: {coverage.tracks.join(', ')}. Listed under{' '}
                <Link
                  href="/changes"
                  className="text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink"
                >
                  Changes
                </Link>
                .
              </>
            ) : (
              <>
                No changes are detected automatically for {p.name}; see{' '}
                <Link
                  href="/incidents"
                  className="text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink"
                >
                  Incidents
                </Link>{' '}
                for what each provider is watched for.
              </>
            )}
            {incidents > 0 ? (
              <>
                {' '}
                <Link
                  href={`/incidents?provider=${slug}`}
                  className="text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink"
                >
                  {incidents} documented {incidents === 1 ? 'incident names' : 'incidents name'}{' '}
                  {p.name}
                </Link>
                .
              </>
            ) : null}
          </p>
          {slug === 'lagoon' && u.lagoon && u.lagoon.snapshot.otherChains.length > 0 ? (
            <p className="mt-4 text-[14px] text-muted">
              Not listed, chain not indexed:{' '}
              {u.lagoon.snapshot.otherChains
                .map((c) => `${c.name} ${c.vaults} vaults, ${usd(c.tvlUsd)}`)
                .join(' · ')}
              . Lagoon lists {u.lagoon.snapshot.listed} vaults in all.
            </p>
          ) : null}
          {slug === 'upshift' && u.upshift ? <UpshiftCoverage snap={u.upshift.snapshot} /> : null}
          {u.onchain && vaults.some((v) => v.onchain) ? <OnchainCoverage vaults={vaults} /> : null}
          {slug === 'nest' && u.nest ? (
            <p className="mt-4 text-[14px] text-muted">
              Nest lists {u.nest.snapshot.listed} vaults; {u.nest.snapshot.belowFloor.vaults} are
              under $100K ({usd(u.nest.snapshot.belowFloor.tvlUsd)} together) and not listed here.
              {(() => {
                const held = u.vaults.reduce(
                  (a, v) => a + (v.provider === 'nest' ? (v.tvlHeldInListedUsd ?? 0) : 0),
                  0,
                );
                return held > 0
                  ? ` ${usd(held)} of the vaults’ TVL is shares of other listed Nest vaults and is counted once in the totals.`
                  : '';
              })()}
            </p>
          ) : null}
          {slug === 'wildcat' && u.wildcat
            ? (() => {
                const cs = u.wildcat.snapshot.chains;
                const sum = (f: (c: (typeof cs)[number]) => number) =>
                  cs.reduce((a, c) => a + f(c), 0);
                const registered = sum((c) => c.registered);
                const v1 = sum((c) => c.v1.markets);
                const small = sum((c) => c.belowFloor.markets);
                const closed = sum((c) => c.closedBelowFloor);
                const unpriced = sum((c) => c.unpriced);
                const unreadable = sum((c) => c.unreadable);
                return (
                  <p className="mt-4 text-[14px] text-muted">
                    Wildcat’s ArchController lists {registered} markets on Ethereum and Plasma;{' '}
                    {sum((c) => c.listed)} are listed here. Left out: {small} open V2 markets under{' '}
                    {usd(u.wildcat.snapshot.floorUsd)} of lender supply (
                    {usd(sum((c) => c.belowFloor.supplyUsd))} together), {closed} closed ones under
                    it, {unpriced} whose asset has no price here and {v1} V1 markets (a different
                    contract, {usd(sum((c) => c.v1.supplyUsd))} of supply in total)
                    {unreadable > 0 ? `, and ${unreadable} that could not be read` : ''}. Sizes are
                    lender supply, the debt owed to lenders. The reserves the markets hold are far
                    smaller and are shown apart on each market, never added.
                  </p>
                );
              })()
            : null}
          {slug === 'concrete' && u.concrete ? (
            <div className="mt-4 flex flex-col gap-2 text-[14px] text-muted">
              <p>
                This list is fixed: {u.concrete.snapshot.listed} Earn V2 vaults on Ethereum,
                Arbitrum and Stable, chosen on {CONCRETE_NOT_READ.checkedAt} from the factory
                contracts as those above $
                {(u.concrete.snapshot.floorUsd / 1000).toLocaleString('en-US')}K. A vault Concrete
                adds is not seen until it is added here.
              </p>
              <p>
                Not listed: {CONCRETE_NOT_READ.v2Note} {CONCRETE_NOT_READ.v1Note}
              </p>
            </div>
          ) : null}
          {slug === 'ember' && u.ember ? (
            <p className="mt-4 text-[14px] text-muted">
              Ember lists {u.ember.snapshot.listed} live vaults;{' '}
              {u.ember.snapshot.belowFloor.vaults} are under $100K (
              {usd(u.ember.snapshot.belowFloor.tvlUsd)} together) and not listed here.
              {(() => {
                const held = vaults.reduce((a, v) => a + (v.tvlHeldInListedUsd ?? 0), 0);
                return held > 0
                  ? ` ${usd(held)} of the vaults’ TVL sits in other Ember vaults and is counted once in the totals.`
                  : '';
              })()}
            </p>
          ) : null}
          {slug === 'blockhouse' && u.blockhouse ? (
            <div className="mt-4 flex flex-col gap-2 text-[14px] text-muted">
              <p>
                The list is the contracts on Blockhouse’s vault page: the Bedrock vault and the
                Senior and Junior tranches of the Royco market that holds its shares.
                {(() => {
                  const held = vaults.reduce((a, v) => a + (v.tvlHeldInListedUsd ?? 0), 0);
                  return held > 0
                    ? ` ${usd(held)} of the tranches’ TVL is Bedrock shares, already in the Bedrock vault’s TVL, and is counted once in the totals.`
                    : '';
                })()}
              </p>
              <p>
                Not listed: the HFT Market Making vault (VIP only) and the closed Funding Rate
                Arbitrage vault, which publish no contract, and Blockhouse’s exchange-connected
                strategy accounts, which are off-chain. The Bedrock vault is not on Pareto’s address
                list, so it is not on the{' '}
                <Link href="/providers/pareto" className="text-ink hover:underline">
                  Pareto
                </Link>{' '}
                page.
              </p>
            </div>
          ) : null}
          {slug === 'pareto' && u.pareto ? (
            <div className="mt-4 flex flex-col gap-2 text-[14px] text-muted">
              <p>
                This list follows the vault addresses Pareto publishes (no contract lists them), so
                a vault Pareto adds is not seen until it is added here. {u.pareto.snapshot.listed}{' '}
                vaults on Ethereum are on that list; {u.pareto.snapshot.belowFloor.vaults} are under
                $100K ({usd(u.pareto.snapshot.belowFloor.tvlUsd)} together) and not listed here. The
                Bedrock vault, a Pareto vault that is not on that list, is listed under{' '}
                <Link href="/providers/blockhouse" className="text-ink hover:underline">
                  Blockhouse
                </Link>
                , which offers it.
              </p>
              <p>
                Not read:{' '}
                {PARETO_NOT_READ.vaults
                  .map(
                    (x) =>
                      `${x.name} on ${x.chain} (${x.size}${x.deprecated ? ', marked deprecated' : ''}${'note' in x ? `; ${x.note}` : ''})`,
                  )
                  .join('; ')}
                . Pareto’s deprecated FalconX vault on Optimism holds the most of these; we do not
                read Optimism, so it is left out. The sUSP vault is left out too: there is no USD
                price source for USP here, so its size cannot be tested against the $100K floor.
              </p>
            </div>
          ) : null}
        </Card>
        {slug === 'accountable' ||
        slug === 'morpho' ||
        slug === 'lagoon' ||
        slug === 'euler' ||
        slug === 'upshift' ||
        slug === 'ember' ||
        slug === 'pareto' ? (
          <Card className="min-w-0 p-4 sm:p-5 lg:p-7">
            <CardHeader
              title="Curators"
              subtitle={
                slug === 'morpho'
                  ? 'By TVL, verified curators only'
                  : slug === 'lagoon'
                    ? 'By TVL, vaults of $100K or more on chains we index'
                    : slug === 'euler'
                      ? 'By TVL, entity named in Euler’s labels'
                      : slug === 'upshift'
                        ? 'By TVL, strategist named by Upshift’s API'
                        : slug === 'ember'
                          ? 'By TVL, the first manager Ember’s API names for each vault'
                          : slug === 'pareto'
                            ? 'By TVL, the curator Pareto’s live-vaults page names'
                            : 'By TVL on Ethereum and Monad'
              }
            />
            <ul className="mt-4">
              {s.curators.slice(0, 8).map((c) => (
                <li key={c.name} className="border-b border-rule last:border-0">
                  <Link
                    href={`/vaults?curator=${encodeURIComponent(c.name)}`}
                    className="flex items-center justify-between gap-3 py-2.5 text-[14px] hover:underline"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      {/* Square marks only: a wordmark beside the name repeats it at an unreadable
                          size. Curators with only a wordmark get their initials. */}
                      <Avatar
                        text={c.name.slice(0, 2)}
                        src={curatorLogo(c.name)}
                        size={20}
                        tone="soft"
                      />
                      <span className="truncate">{c.name}</span>
                    </span>
                    <span className="shrink-0 font-mono text-muted">
                      {usd(c.tvl)} · {c.products}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        ) : ts && aave ? (
          <Card className="min-w-0 p-4 sm:p-5 lg:p-7">
            <CardHeader title="Largest reserves" subtitle="By supplied USD" />
            <ul className="mt-4">
              {aave.reserves.slice(0, 6).map((r) => (
                <li key={r.id} className="border-b border-rule last:border-0">
                  <Link
                    href={`/markets/aave/${r.id}`}
                    className="flex items-center justify-between py-2.5 text-[14px] hover:underline"
                  >
                    <span className="flex items-center gap-2.5">
                      <TokenMark chain={r.chainId} address={r.asset} symbol={r.symbol} size={20} />
                      {r.symbol}
                    </span>
                    <span className="font-mono text-muted">{usd(r.totalSuppliedUsd)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        ) : (
          <Card className="min-w-0 p-4 sm:p-5 lg:p-7">
            <CardHeader title="Deployments" subtitle="Products per chain" />
            {vaults.some((v) => v.chains.length > 1) ? (
              <p className="mt-2 text-[13px] text-muted">
                A product can be on several chains, so these counts add up to more than the{' '}
                {vaults.length} products.
              </p>
            ) : null}
            <ul className="mt-4">
              {s.chains.map((c) => (
                <li
                  key={c}
                  className="flex justify-between border-b border-rule py-2.5 text-[14px] last:border-0"
                >
                  <span>{chainLabel(c)}</span>
                  <span className="font-mono text-muted">
                    {vaults.filter((v) => v.chains.includes(c)).length}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      {slug === 'atoma' ? <AtomaSection vaults={vaults} /> : null}

      {cv ? <CurvanceSection cv={cv} /> : null}

      {ts && aave ? (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-5 sm:px-5 lg:px-7">
            <h2 className="text-[17px] font-medium tracking-[-0.01em]">Reserves</h2>
            <Link href="/markets" className="text-[14px] text-accent hover:underline">
              {ts.listed} listed · all in Lending markets
            </Link>
          </div>
          <ReserveTable reserves={aave.reserves.filter((r) => !r.small)} />
        </Card>
      ) : cv && listed.length === 0 ? null : (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-5 sm:px-5 lg:px-7">
            <h2 className="text-[17px] font-medium tracking-[-0.01em]">Products</h2>
            <Link
              href={`/vaults?provider=${slug}`}
              className="text-[14px] text-accent hover:underline"
            >
              {listed.length} listed · filter in Vaults
            </Link>
          </div>
          <VaultTable vaults={listed.map(tableRow)} />
        </Card>
      )}
      {slug === 'euler' && u.euler ? (
        <details className="group rounded-[20px] border border-rule bg-surface">
          <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-4 py-3 text-[15px] font-medium text-ink sm:px-5 lg:px-7">
            <ChevronRight
              size={14}
              aria-hidden
              className="text-faint transition-transform duration-150 group-open:rotate-90"
            />
            How we source Euler
          </summary>
          <div className="px-4 pb-5 sm:px-5 lg:px-7">
            <EulerCoverage snap={u.euler.snapshot} />
          </div>
        </details>
      ) : null}
    </div>
  );
}

/** Curvance: what its lending markets hold, which count in the headline and which do not. */
function CurvanceSection({ cv }: { cv: NonNullable<Awaited<ReturnType<typeof getCurvance>>> }) {
  const top = cv.rows.filter((r) => !r.inPausedMarket && !r.small).slice(0, 8);
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Lending markets"
        subtitle={`Isolated markets on ${chainLabel(cv.chainId)}`}
      />
      <ul className="mt-4">
        {top.map((r) => (
          <li key={r.id} className="border-b border-rule last:border-0">
            <Link
              href={`/markets/curvance/${r.id}`}
              className="flex flex-col gap-0.5 py-2.5 text-[14px] hover:underline sm:flex-row sm:items-center sm:justify-between"
            >
              <span className="flex items-center gap-2.5">
                <TokenMark
                  chain={r.chainId}
                  address={r.token.asset.address}
                  symbol={r.token.asset.symbol}
                  size={20}
                />
                {r.label}
              </span>
              <span className="font-mono text-muted">
                {r.suppliedUsd === null ? '—' : usd(r.suppliedUsd)} supplied
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <ul className="mt-4 list-disc space-y-1 pl-5 text-[13px] text-muted">
        <li>
          Supplied, {usd(cv.suppliedUsd)}, counts deposits in tokens that are lent out, including
          what is lent out, in markets that are not paused. {usd(cv.collateralUsd)} sits in
          collateral-only tokens: it backs borrows, earns nothing and is not counted as supplied.
        </li>
        {cv.paused.markets.length ? (
          <li>
            Paused by the market manager, so left out of supplied: {cv.paused.markets.join(', ')} (
            {usd(cv.paused.suppliedUsd)} lend-token deposits and {usd(cv.paused.collateralUsd)}{' '}
            collateral-only). The incident is linked under Changes and incidents.
          </li>
        ) : null}
        <li>
          Rates are the rate model&rsquo;s rate now, read from the contracts; incentives are not
          read.{' '}
          <Link href="/markets?venue=curvance" className="text-accent hover:underline">
            All Curvance markets
          </Link>
        </li>
      </ul>
    </Card>
  );
}

/** Atoma: base vs points table and one cumulative chart per vault. */
function AtomaSection({ vaults }: { vaults: VaultSummary[] }) {
  const rows = vaults.flatMap((v) =>
    v.atoma
      ? [{ slug: v.slug, name: v.name, facts: v.atoma, netApy: v.netApy, tvlUsd: v.tvlUsd }]
      : [],
  );
  if (rows.length === 0) return null;
  return (
    <>
      <AtomaSplitTable rows={rows} />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {rows.map((r) => {
          const series = r.facts.performance ?? r.facts.issuer?.performance ?? [];
          return (
            <Card key={r.slug} className="min-w-0 p-4 sm:p-5 lg:p-7">
              <CardHeader
                title={`${r.name}: base vs points return`}
                subtitle={
                  series.length >= 2
                    ? `Cumulative since ${date(series[0]!.t)}, share price read on-chain daily`
                    : 'Share price read on-chain at the last block of each UTC day'
                }
              />
              <div className="mt-5">
                {series.length >= 2 ? (
                  <ReturnSplitChart series={series} height={180} compact />
                ) : (
                  <p className="text-[14px] text-muted">— No daily series yet.</p>
                )}
              </div>
              <p className="mt-3 text-[12px] text-faint">
                Base on-chain; points at Atoma’s valuation (its API); the third line is their sum,
                not our total
              </p>
            </Card>
          );
        })}
      </div>
    </>
  );
}

const tally = (x: { vaults: number; tvlUsd: number }) =>
  `${x.vaults} ${x.vaults === 1 ? 'vault' : 'vaults'}, ${usd(x.tvlUsd)}`;

/** What Upshift lists, and what we leave out and why, as the API states each vault. */
function UpshiftCoverage({ snap }: { snap: UpshiftSnapshot }) {
  const o = snap.leftOut;
  const out = [
    o.hidden.vaults ? `hidden by Upshift (is_visible false) ${tally(o.hidden)}` : null,
    o['not-active'].vaults ? `closed or migrated ${tally(o['not-active'])}` : null,
    o['withdrawal-only'].vaults ? `withdrawal-only ${tally(o['withdrawal-only'])}` : null,
    o.wrapper.vaults ? `wrappers over another vault ${tally(o.wrapper)}` : null,
    o.testnet.vaults ? `testnets ${tally(o.testnet)}` : null,
  ].filter(Boolean);
  return (
    <div className="mt-4 flex flex-col gap-2 text-[14px] text-muted">
      <p>
        Upshift’s API lists {snap.listed} vaults in all. Listed here{' '}
        {tally(
          snap.vaults.reduce(
            (a, v) => ({ vaults: a.vaults + 1, tvlUsd: a.tvlUsd + (v.tvlUsd ?? 0) }),
            { vaults: 0, tvlUsd: 0 },
          ),
        )}
        . Left out: {out.join(', ')}.
      </p>
      {snap.otherChains.length > 0 ? (
        <p>
          Active vaults on chains with no name in our table:{' '}
          {snap.otherChains.map((c) => `chain ${c.chainId} ${tally(c)}`).join(' · ')}.
        </p>
      ) : null}
    </div>
  );
}

/** What Euler lists on the chains we index, and what we leave out and why. */
function EulerCoverage({ snap }: { snap: EulerSnapshot }) {
  return (
    <div className="mt-4 flex flex-col gap-2 text-[14px] text-muted">
      {snap.chains.map((c) => {
        const out = [
          c.collateralOnly.vaults ? `collateral-only ${tally(c.collateralOnly)}` : null,
          c.deprecated.vaults ? `deprecated ${tally(c.deprecated)}` : null,
          c.notLendable.vaults ? `not listed by Euler for lending ${tally(c.notLendable)}` : null,
          c.belowFloor.vaults ? `under the $100K floor ${tally(c.belowFloor)}` : null,
          c.unpriced ? `without a USD value ${c.unpriced}` : null,
        ].filter(Boolean);
        return (
          <p key={c.chainId}>
            <span className="text-ink">{chainLabel(c.chainId)}</span>: Euler lists {c.listed}{' '}
            vaults. Listed here {tally(c.included)}.
            {out.length ? ` Left out: ${out.join(', ')}.` : ''}
          </p>
        );
      })}
      {snap.chains.some((c) => c.collateralOnly.vaults) ? (
        <p>
          Collateral-only vaults accept no collateral, so nothing is borrowed from them and they pay
          no interest; many hold a product we already track as collateral for a loan elsewhere.
        </p>
      ) : null}
      {snap.hidden.length > 0 ? (
        <p>
          Hidden by Euler after failed checks, $100K or more:{' '}
          {snap.hidden.map((h) => `${chainLabel(h.chainId)} ${tally(h)}`).join(' · ')}.
        </p>
      ) : null}
      {snap.otherChains.length > 0 ? (
        <p>
          Not listed, chain not indexed ($100K or more):{' '}
          {snap.otherChains.map((c) => `${c.name} ${tally(c)}`).join(' · ')}. Euler has no Ink
          deployment.
        </p>
      ) : null}
      {snap.failedChains.length > 0 ? (
        <p>
          Not listed at this snapshot: {snap.failedChains.map(chainLabel).join(', ')} (no vault list
          from Euler’s API and none stored, or the chain could not be read).
        </p>
      ) : null}
      {snap.catalogCarried?.length ? (
        <p>
          Euler’s API did not answer for {snap.catalogCarried.map(chainLabel).join(', ')}: the vault
          list and labels are the previous snapshot’s, the figures are read on-chain afresh.
        </p>
      ) : null}
      {snap.onchainFailed?.length ? (
        <p>
          The vault contracts on {snap.onchainFailed.map(chainLabel).join(', ')} could not be read
          at this snapshot: figures there are Euler’s API values.
        </p>
      ) : null}
    </div>
  );
}

/** What of an on-chain savings provider is counted, and what is not. */
function OnchainCoverage({ vaults }: { vaults: VaultSummary[] }) {
  const unpriced = vaults.filter((v) => v.tvlUsd === null);
  const holders = vaults.filter((v) => (v.tvlHeldInListedUsd ?? 0) > 0);
  return (
    <p className="mt-4 text-[14px] text-muted">
      {holders.map((v) => (
        <span key={v.slug}>
          {usd(v.tvlHeldInListedUsd!)} of {v.name} is shares of{' '}
          {v.onchain!.holdsListed.map((h, i) => (
            <span key={h.slug}>
              {i > 0 ? ', ' : ''}
              <Link
                href={`/vaults/${h.slug}`}
                className="text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink"
              >
                {h.name}
              </Link>
            </span>
          ))}{' '}
          and is counted once in the totals.{' '}
        </span>
      ))}
      {unpriced.length > 0
        ? `No USD price is read for the deposit asset of ${unpriced.map((v) => v.name).join(', ')}, so it has no TVL in USD here. `
        : ''}
    </p>
  );
}
