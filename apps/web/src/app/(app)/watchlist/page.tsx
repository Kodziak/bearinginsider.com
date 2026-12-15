import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { EventFeed } from '@/components/changes/event-feed';
import { BUTTON_PRIMARY, PageHeader } from '@/components/page-header';
import { LoadingCard, TableBone } from '@/components/skeleton';
import { Avatar, Card, CardHeader } from '@/components/ui';
import { WatchToggle } from '@/components/watch-toggle';
import { FeedLink, SaveShared, WatchSync } from '@/components/watchlist/client';
import { asOfLabel, oldest } from '@/lib/as-of';
import { getAddressLabels } from '@/lib/changes';
import { getUniverse, type VaultSummary } from '@/lib/data';
import { getEvents, getSnapshotTrackingStart } from '@/lib/events';
import { date, initials, pct, PROVIDER_NAME, usd } from '@/lib/format';
import { houseApyOf, NET_APY_METHOD_LABEL } from '@/lib/house-apy';
import { productLogo } from '@/lib/logos';
import { pageMetadata } from '@/lib/seo';
import { SITE_URL } from '@/lib/site';
import { parseWatch, WATCH_DAYS, watchlistFeedPath } from '@/lib/watchlist';

export const metadata: Metadata = {
  ...pageMetadata({
    path: '/watchlist',
    title: 'Watchlist',
    description:
      'Save tokenized yield products in this browser and follow their incidents and changes on one page or by RSS. No account.',
  }),
  robots: { index: false, follow: true },
};

export default function WatchlistPage({ searchParams }: PageProps<'/watchlist'>) {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <PageHeader
        title="Watchlist"
        exports={false}
        subtitle="Products you saved and what changed on them. Kept in this browser, no account"
      />
      <Suspense
        fallback={
          <LoadingCard label="Loading your watchlist">
            <TableBone rows={5} />
          </LoadingCard>
        }
      >
        <Body searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Body({ searchParams }: Pick<PageProps<'/watchlist'>, 'searchParams'>) {
  const asked = parseWatch((await searchParams).slugs);
  if (!asked.length)
    return (
      <>
        <WatchSync shown={[]} />
        <Card className="p-4 sm:p-5 lg:p-7">
          <CardHeader title="Nothing saved yet" />
          <p className="mt-2 text-[14px] text-muted">
            Press Watch on a product page or the star in the vaults table. Your list appears here
            with the incidents and changes recorded for it, and as an RSS feed you can follow in any
            reader.
          </p>
          <Link href="/vaults" className={`${BUTTON_PRIMARY} mt-5`}>
            Browse vaults
          </Link>
        </Card>
      </>
    );
  const u = await getUniverse();
  const bySlug = new Map(u.vaults.map((v) => [v.slug, v]));
  const rows = asked.flatMap((s) => bySlug.get(s) ?? []);
  const gone = asked.filter((s) => !bySlug.has(s));
  const [events, tracking] = await Promise.all([
    getEvents({
      slugs: rows.map((v) => v.slug),
      sinceMs: u.now - WATCH_DAYS * 86_400_000,
      limit: 60,
    }),
    getSnapshotTrackingStart(),
  ]);
  const labels = await getAddressLabels(events, u.vaults);
  const asOf = oldest(...rows.map((v) => v.asOf));
  return (
    <>
      <WatchSync shown={asked} />
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-4 px-4 pt-5 pb-4 sm:flex-row sm:items-start sm:justify-between sm:px-5 lg:px-7 lg:pt-6">
          <CardHeader
            title={`${rows.length} product${rows.length === 1 ? '' : 's'}`}
            subtitle={`30-day APY after fees, rewards not included${asOf ? `. As of ${asOfLabel(asOf)}, the oldest read behind the rows` : ''}`}
          />
          <SaveShared shown={asked} />
        </div>
        <Rows rows={rows} />
        {gone.length ? (
          <p className="border-t border-rule px-4 py-4 text-[13px] text-muted sm:px-5 lg:px-7">
            No longer tracked: {gone.join(', ')}.
          </p>
        ) : null}
      </Card>
      {rows.length ? (
        <>
          <Card className="p-4 sm:p-5 lg:p-7">
            <CardHeader
              title="Follow by RSS"
              subtitle="New items when an incident, a configuration change, a pause or a drop in APY, NAV or share price is recorded"
            />
            <div className="mt-4">
              <FeedLink url={`${SITE_URL}${watchlistFeedPath(rows.map((v) => v.slug))}`} />
            </div>
            <p className="mt-4 text-[13px] text-muted">
              The address contains the products on this list. When you change the list, copy the new
              address. Anyone with the address can read the feed.
            </p>
          </Card>
          <Card className="p-4 sm:p-5 lg:p-7">
            <CardHeader
              title="What changed"
              subtitle={`Incidents, changes and detected events of the last ${WATCH_DAYS} days, newest first`}
            />
            <div className="mt-4">
              {events.length ? (
                <EventFeed
                  events={events}
                  trackedSince={tracking}
                  nameOf={(s) => bySlug.get(s)?.name ?? s}
                  logoOf={(s) => (bySlug.get(s) ? productLogo(bySlug.get(s)!) : null)}
                  labels={labels}
                />
              ) : (
                <p className="text-[14px] text-muted">
                  Nothing was recorded for these products in the last {WATCH_DAYS} days
                  {tracking
                    ? `. Changes seen in snapshots are recorded since ${date(tracking)}`
                    : ''}
                  .
                </p>
              )}
            </div>
          </Card>
        </>
      ) : null}
    </>
  );
}

const TH = 'px-3 py-3 font-medium whitespace-nowrap';

function Rows({ rows }: { rows: VaultSummary[] }) {
  return (
    // No sideways scroll: provider and TVL fold into the name cell on narrow cards.
    <div className="@container">
      <table className="w-full text-[14px]">
        <thead>
          <tr className="border-y border-rule bg-wash text-left text-[13px] text-muted">
            <th scope="col" className={`${TH} pl-4 sm:pl-5 lg:pl-7`}>
              Product
            </th>
            <th scope="col" className={`${TH} hidden @min-[640px]:table-cell`}>
              Provider
            </th>
            <th scope="col" className={`${TH} hidden text-right @min-[480px]:table-cell`}>
              TVL
            </th>
            <th scope="col" className={`${TH} text-right`}>
              30-day APY
            </th>
            <th scope="col" className={`${TH} pr-4 sm:pr-5 lg:pr-7`}>
              <span className="sr-only">Watch</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((v) => {
            const house = houseApyOf(v);
            return (
              <tr key={v.slug} className="border-b border-rule last:border-0 hover:bg-wash">
                <td className="py-3 pr-3 pl-4 sm:pl-5 lg:pl-7">
                  <Link href={`/vaults/${v.slug}`} className="flex min-w-0 items-center gap-3">
                    <Avatar text={initials(v.name)} src={productLogo(v)} tone="soft" size={28} />
                    <span className="min-w-0">
                      <span className="block font-medium wrap-anywhere text-ink">{v.name}</span>
                      <span className="block text-[12px] text-muted @min-[640px]:hidden">
                        {PROVIDER_NAME[v.provider] ?? v.provider}
                        <span className="@min-[480px]:hidden"> · {usd(v.tvlUsd)}</span>
                      </span>
                    </span>
                  </Link>
                </td>
                <td className="hidden px-3 text-muted @min-[640px]:table-cell">
                  {PROVIDER_NAME[v.provider] ?? v.provider}
                </td>
                <td className="hidden px-3 text-right font-mono whitespace-nowrap tabular-nums @min-[480px]:table-cell">
                  {usd(v.tvlUsd)}
                </td>
                <td className="px-3 text-right font-mono whitespace-nowrap tabular-nums">
                  {pct(house ?? v.netApy)}
                  {house === null && v.netApy !== null && v.netApyMethod ? (
                    <span className="block font-sans text-[12px] text-muted">
                      {NET_APY_METHOD_LABEL[v.netApyMethod]}
                    </span>
                  ) : null}
                </td>
                <td className="py-3 pr-4 pl-1 text-right sm:pr-5 lg:pr-7">
                  <WatchToggle slug={v.slug} name={v.name} compact />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
