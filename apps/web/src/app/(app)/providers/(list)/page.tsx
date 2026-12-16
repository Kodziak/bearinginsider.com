import { RollNumber } from '@/components/roll-number';
import { ArrowUpRight, ChevronRight } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { AsOf } from '@/components/as-of';
import { MetricLabel } from '@/components/metric-label';
import { PageHeader } from '@/components/page-header';
import { PAGE_HEADS } from '@/lib/page-heads';
import { ProvidersSkeleton } from '@/components/skeletons/providers';
import { Avatar, Card, ChainTag } from '@/components/ui';
import type { MetricId } from '@bearing/core';
import { providerLogo } from '@/lib/logos';
import { getUniverse, TVL_FLOOR_USD } from '@/lib/data';
import { CHAIN_SHORT, initials, pct, usd } from '@/lib/format';
import { getAave, tydroStats } from '@/lib/aave';
import { getCurvance } from '@/lib/curvance';
import { PROVIDER_ORDER, PROVIDERS, providerStats, SNAPSHOT_PROVIDERS } from '@/lib/providers';
import { JsonLd, collectionPageJsonLd, pageMetadata } from '@/lib/seo';

const DESCRIPTION =
  'The issuers and platforms behind tokenized yield, from Morpho, Ethena, Sky and Maple to Midas, Pareto and Concrete: TVL, median APY and data sources for each.';

export const metadata: Metadata = pageMetadata({
  path: '/providers',
  title: 'Tokenized yield providers and platforms',
  description: DESCRIPTION,
});

export default function ProvidersPage() {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <JsonLd
        data={collectionPageJsonLd({
          name: 'Tokenized yield providers',
          description: DESCRIPTION,
          path: '/providers',
          about: 'Issuers, vault platforms and lending markets for tokenized yield',
        })}
      />
      <PageHeader {...PAGE_HEADS.providers} exports={false} />
      <Suspense fallback={<ProvidersSkeleton />}>
        <List />
      </Suspense>
    </div>
  );
}

async function List() {
  const [u, aave, curvance] = await Promise.all([
    getUniverse(),
    getAave(),
    getCurvance().catch(() => null),
  ]);
  const shown = PROVIDER_ORDER.filter(
    (id) =>
      (id !== 'tydro' || aave) &&
      (id !== 'curvance' || curvance || u.vaults.some((v) => v.provider === id)) &&
      (!SNAPSHOT_PROVIDERS.includes(id) || u.vaults.some((v) => v.provider === id)),
  );
  // Same rule as the Vaults list: TVL at or above the floor, or not yet measured.
  const listedCount = (id: string) =>
    u.vaults.filter((v) => v.provider === id && (v.tvlUsd === null || v.tvlUsd >= TVL_FLOOR_USD))
      .length;
  return (
    // Outer grid owns the four shared rows; each card spans them all and
    // subgrids the rows so description, stats and footer line up across cards.
    <>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2 xl:grid-rows-[auto_auto_auto_auto] xl:gap-x-6 xl:gap-y-6">
        {shown.map((id) => {
          const p = PROVIDERS[id];
          const s = providerStats(u, id);
          const ts = id === 'tydro' && aave ? tydroStats(aave) : null;
          if (ts) s.chains = ts.chains;
          const backfilling = s.backfill < 1;
          // Every slot holds a value plus a hint line, so all slots share one height.
          const stats: {
            label: string;
            metric?: MetricId;
            value: string;
            hint: string;
            stale?: boolean;
            hintHref?: string;
          }[] = [
            {
              label: 'Tracked TVL',
              metric: 'tracked-tvl',
              value: backfilling ? '—' : usd(s.tvl),
              hint: backfilling ? `Backfill ${pct(s.backfill, 0)}` : 'measured products',
              stale: backfilling,
            },
            {
              label: 'Products',
              metric: 'listed-products',
              value: `${listedCount(id)} of ${s.products}`,
              hint:
                listedCount(id) > s.listed
                  ? `listed of tracked, ${listedCount(id) - s.listed} not yet measured`
                  : 'listed of tracked',
            },
            {
              label: 'Median 30-day APY',
              metric: 'median-net-apy',
              value: pct(s.houseMedianApy),
              hint: `${s.houseApyCount} of ${s.listed} listed products`,
            },
            {
              label: 'Curators',
              value: id === 'midas' ? '—' : String(s.curators.length),
              hint: id === 'midas' ? 'Midas issues its own' : 'across products',
              hintHref:
                id === 'midas' || s.curators.length === 0
                  ? undefined
                  : `/vaults?provider=${id}&all=1`,
            },
          ];
          if (ts)
            stats.splice(
              0,
              4,
              {
                label: 'Supplied',
                value: usd(ts.suppliedUsd),
                hint: 'all reserves, at oracle prices',
              },
              { label: 'Borrowed', value: usd(ts.borrowedUsd), hint: 'variable-rate debt' },
              {
                label: 'Reserves',
                value: `${ts.listed} of ${ts.reserves}`,
                hint: 'with $10K or more supplied',
              },
              { label: 'Curators', value: '—', hint: 'one governed Aave v3 market' },
            );
          if (id === 'curvance' && curvance)
            stats.splice(
              0,
              4,
              {
                label: 'Supplied',
                value: usd(curvance.suppliedUsd),
                hint: 'lend tokens, markets not paused',
              },
              { label: 'Borrowed', value: usd(curvance.borrowedUsd), hint: 'markets not paused' },
              {
                label: 'Markets',
                value: String(curvance.markets.length),
                hint: curvance.paused.markets.length
                  ? `${curvance.paused.markets.length} paused, not in supplied`
                  : 'isolated, two tokens each',
              },
              { label: 'Curators', value: '—', hint: 'Curvance runs its own markets' },
            );
          if (id === 'avant' || id === 'atoma')
            stats[3] = { label: 'Curators', value: '—', hint: `${p.name} is its own issuer` };
          return (
            <Card
              key={id}
              className="p-4 sm:p-5 lg:p-7 xl:row-span-4 xl:grid xl:grid-rows-subgrid xl:gap-y-0"
            >
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div className="flex items-center gap-4">
                  <Avatar
                    text={initials(p.name)}
                    src={providerLogo(id)}
                    tone={id === 'midas' ? 'accent' : 'soft'}
                  />
                  <div>
                    <h2 className="text-[20px] font-medium tracking-[-0.01em]">{p.name}</h2>
                    <div className="text-[14px] text-muted">{p.role}</div>
                  </div>
                </div>
                <a
                  href={p.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[14px] text-muted transition-colors duration-150 hover:text-ink"
                >
                  {p.url.replace('https://', '')} <ArrowUpRight size={14} />
                </a>
              </div>
              <p className="mt-4 text-[15px] leading-relaxed text-muted">{p.about}</p>
              {/* Four tiles in a row only when the card is wide enough for every label, value and
                note on one line; otherwise 2 × 2. */}
              <div className="@container mt-6">
                <dl className="grid grid-cols-2 gap-2.5 @min-[720px]:grid-cols-4">
                  {stats.map((stat, i) => (
                    <div key={stat.label} className="min-w-0 rounded-2xl bg-tile px-4 py-3.5">
                      <dt className="truncate text-[13px] whitespace-nowrap text-muted">
                        {stat.metric ? (
                          <MetricLabel id={stat.metric}>{stat.label}</MetricLabel>
                        ) : (
                          stat.label
                        )}
                      </dt>
                      <dd className="mt-1 text-[24px] leading-tight font-medium tracking-[-0.02em] whitespace-nowrap tabular-nums">
                        {/\d/.test(stat.value) ? (
                          <RollNumber value={stat.value} delay={i * 80} />
                        ) : (
                          stat.value
                        )}
                      </dd>
                      <dd
                        className={`mt-1 truncate text-[13px] whitespace-nowrap ${stat.stale ? 'text-stale' : 'text-faint'}`}
                      >
                        {stat.hintHref ? (
                          <Link href={stat.hintHref} className="underline-offset-2 hover:underline">
                            {stat.hint} · list them
                          </Link>
                        ) : (
                          stat.hint
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="flex flex-wrap gap-1">
                    {s.chains.map((c) => (
                      <ChainTag key={c} label={CHAIN_SHORT[c] ?? String(c)} chainId={c} />
                    ))}
                  </span>
                </span>
                <Link
                  href={`/providers/${id}`}
                  className="group inline-flex items-center gap-1 text-[14px] font-medium text-accent transition-colors duration-150 hover:text-accent-deep"
                >
                  {id === 'tydro' || id === 'curvance' ? 'View markets' : 'View products'}{' '}
                  <ChevronRight
                    size={14}
                    className="transition-transform duration-150 group-hover:translate-x-0.5"
                  />
                </Link>
              </div>
            </Card>
          );
        })}
      </div>
      <AsOf source="provider APIs and on-chain reads" at={u.updatedAt} className="px-1">
        {' '}
        Listed means a TVL of $100K or more, or a TVL still being measured.
      </AsOf>
    </>
  );
}
