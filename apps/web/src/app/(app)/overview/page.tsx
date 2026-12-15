import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { HighestApy } from '@/components/overview/highest-apy';
import { Composition } from '@/components/overview/composition';
import { KpiStrip } from '@/components/overview/kpi-strip';
import { isDimension, League } from '@/components/overview/league';
import { YieldLandscape } from '@/components/overview/yield-landscape';
import { RecentChanges } from '@/components/overview/recent-changes';
import { Bone, LoadingCard } from '@/components/skeleton';
import { assetOptions, quickAssets, routeHref } from '@/lib/asset-routes';
import { familyOf, getRoutes } from '@/lib/routes';
import { PageHeader } from '@/components/page-header';
import {
  CategorySkeleton,
  HeaderSkeleton,
  OverviewBodySkeleton,
} from '@/components/skeletons/overview';
import { Avatar, Card } from '@/components/ui';
import { CategoryYield } from '@/components/overview/category-yield';
import { getTbill, type Tbill } from '@/lib/benchmarks';
import { getChanges } from '@/lib/changes';
import { getCompound } from '@/lib/compound';
import { asOfLabel, oldest } from '@/lib/as-of';
import { CATEGORY_LABEL, initials, usd } from '@/lib/format';
import { getUniverse, type Universe } from '@/lib/data';
import { TVL_FLOOR_USD } from '@/lib/floor';
import { categoryHistory, categoryStats, listedOf, MIN_CATEGORY_PRODUCTS } from '@/lib/overview';
import { CATEGORY_COLOR, OTHER_COLOR } from '@/lib/palette';
import { PROVIDER_ORDER } from '@/lib/providers';

import { pageMetadata } from '@/lib/seo';

export const metadata: Metadata = pageMetadata({
  path: '/overview',
  title: 'Tokenized yield overview: APY, TVL and sources',
  description:
    'The highest net APYs in tokenized yield with what drives each one, APY by category against 3-month T-bills, recent APY moves and flows, and the biggest providers. Every figure has its source and as-of time.',
});

export default function OverviewPage({ searchParams }: PageProps<'/overview'>) {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <Suspense fallback={<HeaderSkeleton />}>
        <Header />
      </Suspense>
      <Suspense fallback={<OverviewBodySkeleton />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

/** The title is static; only the subtitle (live counts) is a bone. */
async function Header() {
  const u = await getUniverse();
  // One population for the header and the breakdowns: listed products. A provider is one with a
  // listed product; Tydro runs a lending market, not products, so it is not counted.
  const listed = listedOf(u);
  const providers = PROVIDER_ORDER.filter((p) => listed.some((v) => v.provider === p));
  const chains = new Set(listed.flatMap((v) => v.chains));
  const under = u.vaults.length - listed.length;
  return (
    <PageHeader
      title="Overview"
      exports={false}
      subtitle={`${listed.length} products listed from ${providers.length} providers on ${chains.size} chains, plus ${under} under ${usd(TVL_FLOOR_USD)}`}
    />
  );
}

async function Body({ searchParams }: { searchParams: PageProps<'/overview'>['searchParams'] }) {
  const [u, sp, tbill, compound] = await Promise.all([
    getUniverse(),
    searchParams,
    getTbill().catch(() => null),
    getCompound().catch(() => null),
  ]);
  const raw = Array.isArray(sp.tab) ? sp.tab[0] : sp.tab;
  const tab = isDimension(raw) ? raw : 'curators';

  return (
    <>
      <Card className="p-4 sm:p-5 lg:p-7">
        <KpiStrip
          u={u}
          tbillApy={tbill?.apy ?? null}
          tbillDate={tbill ? asOfLabel(tbill.date) : null}
          animate
          lean
        />
      </Card>
      <Suspense fallback={<StartFromAssetSkeleton />}>
        <StartFromAsset />
      </Suspense>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <HighestApy u={u} />
        <RecentChanges />
      </div>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {tbill ? (
          <Suspense fallback={<CategorySkeleton />}>
            <CategoryCard u={u} tbill={tbill} />
          </Suspense>
        ) : null}
        <Composition u={u} compound={compound} />
      </div>
      <YieldLandscape u={u} tbill={tbill} />
      <League u={u} tab={tab} />
      <nav
        aria-label="More"
        className="flex flex-wrap items-center gap-x-5 gap-y-1 px-1 text-[14px] text-muted"
      >
        <span>More</span>
        {(
          [
            ['/routes', 'Routes by asset'],
            ['/markets', 'Lending markets'],
            ['/equities', 'Tokenized equities'],
            ['/leveraged-yield', 'Leveraged yield'],
            ['/fixed-rates', 'Fixed rates'],
            ['/providers', 'Providers'],
          ] as const
        ).map(([href, label]) => (
          <Link
            key={href}
            href={href}
            className="inline-flex min-h-11 items-center text-ink decoration-s3 underline-offset-2 hover:underline"
          >
            {label}
          </Link>
        ))}
      </nav>
    </>
  );
}

/** Net APY by category: rows today, weekly medians over time. The history is optional. */
async function CategoryCard({ u, tbill }: { u: Universe; tbill: Tbill }) {
  const scale = categoryStats(u);
  if (!scale.stats.length) return null;
  const c = await getChanges(u).catch(() => null);
  const color = (k: string) => CATEGORY_COLOR[k] ?? OTHER_COLOR;
  const sorted = scale.stats.toSorted((a, b) => b.median - a.median);
  const rows = sorted.map((s) => ({ ...s, color: color(s.key) }));
  const history = c
    ? categoryHistory(
        c.apyWeekly,
        c.weeks.length,
        sorted.map((s) => s.key),
      )
    : [];
  const lines = history
    .filter((h) => h.points.filter((p) => p !== null).length >= 2)
    .map((h) => ({
      key: h.key,
      label: sorted.find((s) => s.key === h.key)!.label,
      products: h.products,
      color: color(h.key),
      points: h.points,
    }));
  // Dated by the oldest window end behind the drawn medians, not by the time of the page.
  const drawn = new Set(scale.stats.map((st) => st.key));
  const asOf = asOfLabel(
    oldest(
      ...u.vaults
        .filter(
          (v) =>
            drawn.has(v.category) && v.houseApy && v.tvlUsd !== null && v.tvlUsd >= TVL_FLOOR_USD,
        )
        .map((v) => v.houseApy!.toT),
    ),
  );
  const notDrawn = scale.skipped.reduce((a, st) => a + st.count, 0);
  return (
    <Card className="flex min-w-0 flex-col p-4 sm:p-5 lg:p-6 xl:col-span-2">
      <CategoryYield
        rows={rows}
        lines={lines}
        weeks={c?.weeks ?? []}
        tbill={tbill.apy}
        skipped={scale.skipped.map((st) => ({ ...st, label: CATEGORY_LABEL[st.key] ?? st.label }))}
        minProducts={MIN_CATEGORY_PRODUCTS}
        note={`Median 30-day APY of ${scale.products} of the ${scale.aboveFloor} products above ${usd(TVL_FLOOR_USD)}${notDrawn ? `; ${notDrawn} more with a 30-day APY are in categories not drawn` : ''}, ${scale.aboveFloor - scale.withApy} have none. As of ${asOf}, the oldest window end. 3M T-bill: US Treasury, ${asOfLabel(tbill.date)}.`}
      />
    </Card>
  );
}

/** How many tokens the strip offers; the rest are one tap away on /routes. */
const START_ASSETS = 7;

const START_ROW =
  'flex flex-col gap-3 p-4 sm:p-5 lg:px-7 xl:flex-row xl:items-center xl:justify-between xl:gap-6';

/** Entry by what the reader holds: the tokens with the most routes, each opening its own list. */
async function StartFromAsset() {
  const data = await getRoutes().catch(() => null);
  const assets = data ? quickAssets(assetOptions(data.routes, familyOf), START_ASSETS) : [];
  if (assets.length === 0) return null;
  const link =
    'inline-flex min-h-11 items-center gap-2 rounded-full border border-rule text-[14px] text-ink transition-[border-color,scale] duration-150 hover:border-s3 active:scale-[0.96]';
  return (
    <Card className={START_ROW}>
      <div className="shrink-0">
        <h2 className="text-[17px] font-medium text-ink">Start from an asset you hold</h2>
        <p className="text-[13px] text-muted">Vaults, lending markets and loops that take it</p>
      </div>
      <ul className="flex flex-wrap gap-2">
        {assets.map((a) => (
          <li key={a.symbol}>
            <Link href={routeHref({ asset: a.symbol })} className={`${link} py-1 pr-4 pl-2`}>
              <Avatar
                text={initials(a.symbol)}
                src={data?.assetLogos[a.symbol]}
                tone="soft"
                size={28}
              />
              {a.symbol}
              <span className="text-muted tabular-nums">{a.routes}</span>
            </Link>
          </li>
        ))}
        <li>
          <Link href="/routes" className={`${link} px-4`}>
            All tokens
          </Link>
        </li>
      </ul>
    </Card>
  );
}

function StartFromAssetSkeleton() {
  return (
    <LoadingCard label="Loading assets">
      <div className="flex min-h-[238px] flex-col justify-center gap-3 p-4 sm:min-h-[150px] sm:p-5 lg:px-7 xl:min-h-[84px]">
        <Bone className="h-4 w-52" />
        <Bone className="h-3 w-64 max-w-full" />
      </div>
    </LoadingCard>
  );
}
