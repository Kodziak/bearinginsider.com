import { Rss } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import {
  ApyMoves,
  NetApyMoves,
  TvlMoves,
  type ApyRow,
  type NetApyRow,
  type TvlRow,
} from '@/components/changes/move-tables';
import { DetectedEvents } from '@/components/changes/detected-events';
import { NewProducts } from '@/components/changes/new-products';
import { NetFlows } from '@/components/changes/net-flows';
import { netFlowRows, netFlowsSubtitle } from '@/lib/changes-flows';
import { LargeTransfers, LargeTransfersSkeleton } from '@/components/changes/large-transfers';
import { BUTTON_SECONDARY, PageHeader } from '@/components/page-header';
import { ChangesSkeleton } from '@/components/skeletons/changes';
import { Card, CardHeader } from '@/components/ui';
import {
  APY_MOVE_MIN_TVL_USD,
  apyMoves,
  getAddressLabels,
  getChanges,
  LAUNCH_MIN_TVL_USD,
  topTvlMoves,
  type Changes,
} from '@/lib/changes';
import { getUniverse, TVL_FLOOR_USD, type Universe } from '@/lib/data';
import { date, PROVIDER_NAME, usd } from '@/lib/format';
import { productLogo } from '@/lib/logos';
import { pageMetadata } from '@/lib/seo';
import { EventFeed } from '@/components/changes/event-feed';
import { getChangeEvents, getDetectedEvents, getSnapshotTrackingStart } from '@/lib/events';

const baseMetadata = pageMetadata({
  path: '/changes',
  title: 'Changes: new products, TVL and APY moves',
  description:
    'Tokenized yield products that went live in the last 30 days, the largest TVL moves and net APY changes over 7 and 30 days, configuration changes, and drops found by automatic rules.',
});

export const metadata: Metadata = {
  ...baseMetadata,
  alternates: {
    ...baseMetadata.alternates,
    types: { 'application/rss+xml': '/changes/feed.xml' },
  },
};

export default function ChangesPage() {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <PageHeader
        exports={false}
        title="Changes"
        subtitle="New products and the largest TVL and APY moves"
        actions={
          <Link
            href="/changes/feed.xml"
            className={BUTTON_SECONDARY}
            title="Launches, configuration changes and drops found by automatic rules"
          >
            <Rss size={15} aria-hidden />
            RSS feed
          </Link>
        }
      />
      <Suspense fallback={<ChangesSkeleton />}>
        <Body />
      </Suspense>
    </div>
  );
}

function tvlRows(c: Changes, u: Universe, days: 7 | 30): TvlRow[] {
  const by = new Map(u.vaults.map((v) => [v.slug, v]));
  return topTvlMoves(c, days).flatMap((m): TvlRow[] => {
    const mv = days === 7 ? m.d7 : m.d30;
    const v = by.get(m.slug);
    if (!mv || !v) return [];
    return [
      {
        slug: m.slug,
        name: m.name,
        provider: m.provider,
        logo: productLogo(v),
        from: mv.from,
        to: mv.to,
        fromAt: mv.fromAt,
        toAt: mv.toAt,
        abs: mv.abs,
        rel: mv.rel !== null && mv.from >= TVL_FLOOR_USD ? mv.rel : null,
        basis: m.basis,
      },
    ];
  });
}

async function Body() {
  const u = await getUniverse();
  const [c, tracking, configChanges, detected, apy7, apy30] = await Promise.all([
    getChanges(u),
    getSnapshotTrackingStart(),
    getChangeEvents({ sinceMs: u.now - 30 * 86_400_000, limit: 8 }),
    getDetectedEvents({ sinceMs: u.now - 30 * 86_400_000, limit: 8 }),
    apyMoves(u, { days: 7 }),
    apyMoves(u, { days: 30 }),
  ]);
  const labels = await getAddressLabels(configChanges, u.vaults);
  const netRows = (list: typeof apy7, days: 7 | 30): NetApyRow[] =>
    list.flatMap((m): NetApyRow[] => {
      const x = days === 7 ? m.d7 : m.d30;
      const v = by.get(m.slug);
      return x && v
        ? [{ ...m, ...x, logo: productLogo(v), basis: m.basis, outlier: Math.abs(x.change) > 0.25 }]
        : [];
    });
  const nameOf = new Map(u.vaults.map((v) => [v.slug, v.name]));
  const bySlug = new Map(u.vaults.map((v) => [v.slug, v]));
  const logoOf = (slug: string) => {
    const v = bySlug.get(slug);
    return v ? productLogo(v) : null;
  };
  const by = new Map(u.vaults.map((v) => [v.slug, v]));
  const providers = [...new Set(u.vaults.map((v) => v.provider))];
  const missing = (have: Set<string>) =>
    providers
      .filter((p) => !have.has(p))
      .map((p) => PROVIDER_NAME[p] ?? p)
      .join(', ');
  const noTvl = missing(new Set(c.tvl.map((r) => r.provider)));
  const noApy = missing(new Set(c.apy.map((r) => r.provider)));
  const curators = Object.fromEntries(u.vaults.map((v) => [v.slug, v.curator]));
  const apyRows: ApyRow[] = c.apy.slice(0, 15).map((r) => {
    const v = by.get(r.slug)!;
    return { ...r, logo: productLogo(v) };
  });
  // History of detected changes only reaches back to when snapshots started; say so instead of "30 days".
  const recorded =
    tracking && Date.parse(tracking) > u.now - 30 * 86_400_000
      ? `since we started recording on ${date(tracking)}`
      : 'in the last 30 days';
  const flowRows = netFlowRows(u.vaults);
  const launches = c.newProducts.length ? c.newProducts : c.latestLaunches;
  const unknownLaunch = c.launchCoverage
    .filter((r) => r.known < r.total)
    .toSorted((a, b) => b.total - b.known - (a.total - a.known))
    .map((r) => `${PROVIDER_NAME[r.provider] ?? r.provider} ${r.total - r.known}`)
    .join(', ');

  return (
    <>
      <Card>
        <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
          <CardHeader
            title="Recently launched products"
            subtitle={
              c.newProducts.length
                ? `${c.newProducts.length} went live in the last ${c.newWindowDays} days, newest first`
                : `Nothing went live in the last ${c.newWindowDays} days. The most recent launches are below.`
            }
          />
        </div>
        {launches.length ? (
          <NewProducts rows={launches} curators={curators} />
        ) : (
          <p className="px-4 pb-6 text-[14px] text-muted sm:px-5 lg:px-7">
            No launch dates are known yet.
          </p>
        )}
        <p className="border-t border-rule px-4 py-4 text-[13px] text-muted sm:px-5 lg:px-7">
          Dates are launch dates as their source states them, named in each row: vault creation per
          the Morpho, Euler or Kamino API, the start date per the Upshift API, the inception date
          per the Lagoon API, or the first token mint seen on-chain (Midas, Accountable, Avant and
          Atoma). They are not the date BearingInsider added the product
          {tracking ? `, because API snapshots only began on ${date(tracking)}` : ''}.
          {c.launchesHidden > 0
            ? ` Launches with TVL under ${usd(LAUNCH_MIN_TVL_USD)}, or no TVL yet, are not listed: ${c.launchesHidden} hidden.`
            : ''}
          {unknownLaunch
            ? ` ${c.launchUnknown} ${c.launchUnknown === 1 ? 'product has' : 'products have'} no launch date (${unknownLaunch}): the source states none, or the on-chain history is still backfilling.`
            : ''}
        </p>
      </Card>

      <NetFlows rows={flowRows} subtitle={netFlowsSubtitle(flowRows, u.vaults)} />

      <Suspense fallback={<LargeTransfersSkeleton />}>
        <LargeTransfers />
      </Suspense>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {([7, 30] as const).map((days) => (
          <Card key={days} className="min-w-0">
            <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
              <CardHeader
                title={`Largest TVL moves, ${days} days`}
                subtitle={`Products with TVL of ${usd(TVL_FLOOR_USD)} or more, by size of the change in dollars`}
              />
            </div>
            <TvlMoves rows={tvlRows(c, u, days)} days={days} />
          </Card>
        ))}
      </div>
      <p className="-mt-2 px-1 text-[13px] text-muted">
        Each move compares the newest point of a product’s own daily series with the point{' '}
        {'7 or 30'} days before it, so both ends use the same method. Midas and Avant series are
        token supply valued at the NAV or share price; Accountable is share supply times share
        price; Morpho is the API’s daily total assets, valued at today’s asset price; Lagoon and
        Euler are the vault’s on-chain totalAssets() read at 00:00 UTC each day, valued at today’s
        asset price. {noTvl ? `Not covered for TVL moves: ${noTvl}. ` : ''}A TVL move therefore
        includes price changes of the underlying asset only where the series says so (hover a value
        for its method and date). Products with no series old enough are left out
        {c.withoutSeries ? `: ${c.withoutSeries} listed products` : ''}.
      </p>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {(
          [
            [7, apy7],
            [30, apy30],
          ] as const
        ).map(([days, list]) => (
          <Card key={days} className="min-w-0">
            <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
              <CardHeader
                title={`Net APY changes, ${days} days`}
                subtitle={`Products with TVL of ${usd(APY_MOVE_MIN_TVL_USD)} or more, by size of the change in percentage points`}
              />
            </div>
            {list.length ? (
              <NetApyMoves rows={netRows(list, days)} days={days} />
            ) : (
              <p className="px-4 pb-6 text-[14px] text-muted sm:px-5 lg:px-7">
                No product has enough price history for a {days}-day comparison yet.
              </p>
            )}
          </Card>
        ))}
      </div>
      <p className="-mt-2 px-1 text-[13px] text-muted">
        Net APY here is the annualised change of the product’s own share price or NAV over the 30
        days up to a date, computed the same way at both ends, so it is not the provider’s quoted
        APY. Each change compares the newest price point with the one 7 or 30 days earlier (hover a
        value for the method and date). Of {c.apyCoverage.eligible} products at or above{' '}
        {usd(APY_MOVE_MIN_TVL_USD)}, {c.apyCoverage.d7} have a 7-day comparison and{' '}
        {c.apyCoverage.d30} a 30-day one; the rest have no price series long enough (Avant, Atoma,
        Kamino and Tydro are not covered). A change of more than 25 percentage points is flagged,
        not hidden.
        {c.apyBelowHigh
          ? ` ${c.apyBelowHigh} ${c.apyBelowHigh === 1 ? 'product is' : 'products are'} left out because the NAV is more than 1% below its 90-day high, so the move is a recovery or a fall rather than a yield.`
          : ''}
      </p>

      <Card>
        <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
          <CardHeader
            title="Recent configuration changes"
            subtitle={`Fee, limit, cap, curator and state changes detected ${recorded}`}
          />
        </div>
        {configChanges.length ? (
          <div className="px-4 pb-5 sm:px-5 lg:px-7">
            <EventFeed
              events={configChanges}
              trackedSince={tracking}
              nameOf={(slug) => nameOf.get(slug) ?? slug}
              logoOf={logoOf}
              labels={labels}
            />
          </div>
        ) : (
          <p className="px-4 pb-6 text-[14px] text-muted sm:px-5 lg:px-7">
            No configuration change was detected {recorded}. Our history is short: detection only
            sees what changed after we started storing snapshots, and it does not cover every
            provider.{' '}
            <Link
              href="/incidents"
              className="text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink"
            >
              Incidents
            </Link>{' '}
            lists what is and is not watched for each.
          </p>
        )}
      </Card>

      <DetectedEvents
        events={detected}
        trackedSince={tracking}
        nameOf={(slug) => nameOf.get(slug) ?? slug}
        logoOf={logoOf}
        days={30}
        recorded={recorded}
      />

      <Card>
        <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
          <CardHeader
            title="Largest gaps between 7-day and 30-day APY"
            subtitle={`Products with TVL of ${usd(APY_MOVE_MIN_TVL_USD)} or more. A change, not a ranking: percentage points between the two windows, either direction`}
          />
        </div>
        {apyRows.length ? (
          <ApyMoves rows={apyRows} />
        ) : (
          <p className="px-4 pb-6 text-[14px] text-muted sm:px-5 lg:px-7">
            No product has both a 7d and a 30d APY yet.
          </p>
        )}
        <p className="border-t border-rule px-4 py-4 text-[13px] text-muted sm:px-5 lg:px-7">
          Morpho: realized share-price APY after fees, without rewards. Accountable: the API’s own
          7d and 30d APY. Midas: change of the NAV feed over each window, annualised. Avant is left
          out because its contracts give a 7-day share-price change only. A gap of more than 25
          percentage points is flagged, not hidden.
          {noApy ? ` No 7d-versus-30d comparison for: ${noApy}.` : ''}
        </p>
      </Card>
    </>
  );
}
