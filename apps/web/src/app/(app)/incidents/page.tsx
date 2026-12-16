import type { Metadata } from 'next';
import Link from 'next/link';
import { METHODOLOGY_PUBLIC } from '@/lib/site';
import { Suspense } from 'react';
import { CURATED_INCIDENTS, INCIDENT_REVIEWS } from '@bearing/core';
import { CuratedIncidentItem } from '@/components/events/curated';
import { OpenOnHash } from '@/components/events/open-on-hash';
import { IncidentsHeader, IncidentsSkeleton } from '@/components/skeletons/incidents';
import { FilterMenus, type Menu } from '@/components/filter-menus';
import { Card } from '@/components/ui';
import { getUniverse } from '@/lib/data';
import { getSnapshotTrackingStart, providerCoverage } from '@/lib/events';
import { date, PROVIDER_NAME } from '@/lib/format';
import { productLogo, providerLogo } from '@/lib/logos';
import { PROVIDER_ORDER } from '@/lib/providers';
import { pageMetadata } from '@/lib/seo';

const baseMetadata = pageMetadata({
  title: 'Documented tokenized yield incidents',
  description:
    'Documented incidents for tokenized yield products, such as depegs, exploits and wind-downs, each checked against public sources and dated. Automatic detections are listed under Changes.',
  path: '/incidents',
});

export const metadata: Metadata = {
  ...baseMetadata,
  alternates: {
    ...baseMetadata.alternates,
    types: { 'application/rss+xml': '/incidents/feed.xml' },
  },
};

/** Coverage lists every provider we show; the filter only offers providers an incident names. */
const COVERED = PROVIDER_ORDER;
const PROVIDERS = PROVIDER_ORDER.filter((p) =>
  CURATED_INCIDENTS.some((i) => (i.providers as readonly string[]).includes(p)),
);

const SINCE = [
  { id: '7d', label: 'Last 7 days', days: 7 },
  { id: '30d', label: 'Last 30 days', days: 30 },
  { id: '90d', label: 'Last 90 days', days: 90 },
  { id: 'all', label: 'All time', days: null },
] as const;
/** How many incidents name the provider and when it was last searched for them. */
function documented(p: (typeof PROVIDER_ORDER)[number]): string {
  const n = CURATED_INCIDENTS.filter((i) => (i.providers as readonly string[]).includes(p)).length;
  const found = n === 0 ? 'none found' : `${n} listed`;
  return `Documented incidents: ${found}, last searched ${date(`${INCIDENT_REVIEWS[p]}T00:00:00Z`)}.`;
}

const DISPUTE_MAIL = 'mailto:contact@syncra.xyz?subject=BearingInsider%20incident%20entry';

export default function IncidentsPage({ searchParams }: PageProps<'/incidents'>) {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <IncidentsHeader />
      <Suspense fallback={<IncidentsSkeleton />}>
        <Incidents searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function Incidents({
  searchParams,
}: {
  searchParams: PageProps<'/incidents'>['searchParams'];
}) {
  const sp = await searchParams;
  const provider = PROVIDERS.find((p) => p === one(sp.provider)) ?? null;
  const since = SINCE.find((x) => x.id === one(sp.since)) ?? SINCE[3];
  const productParam = one(sp.product) ?? null;
  const curatorParam = one(sp.curator) ?? null;

  const universe = await getUniverse();
  const names = new Map(universe.vaults.map((v) => [v.slug, v.name]));
  const nameOf = (slug: string) => names.get(slug) ?? slug;
  const bySlug = new Map(universe.vaults.map((v) => [v.slug, v]));
  const logoOf = (slug: string) => {
    const v = bySlug.get(slug);
    return v ? productLogo(v) : null;
  };
  const product = productParam && names.has(productParam) ? productParam : null;
  const curator =
    curatorParam && universe.vaults.some((v) => v.curator === curatorParam) ? curatorParam : null;
  const trackedSince = await getSnapshotTrackingStart();
  const matches = (f: { provider: string | null; sinceDays: number | null }) =>
    CURATED_INCIDENTS.filter(
      (i) =>
        (f.provider === null || (i.providers as readonly string[]).includes(f.provider)) &&
        (!product ||
          i.productSlugs.includes(product) ||
          i.morphoVaults.some((v) => v.slug === product)) &&
        (!curator ||
          i.curators.some(
            (c) =>
              c.name === curator || c.match.some((m) => m.toLowerCase() === curator.toLowerCase()),
          )) &&
        (!f.sinceDays ||
          Date.parse(`${i.date}T00:00:00Z`) >= universe.now - f.sinceDays * 86_400_000),
    );
  const curated = matches({ provider, sinceDays: since.days }).toSorted((a, b) =>
    b.date.localeCompare(a.date),
  );
  const filtered = Boolean(provider || product || curator || since.days);
  const href = (patch: {
    provider?: string | null;
    since?: string;
    product?: null;
    curator?: null;
  }) => {
    const p = new URLSearchParams();
    const prov = patch.provider === undefined ? provider : patch.provider;
    const sinceId = patch.since ?? since.id;
    if (prov) p.set('provider', prov);
    if (sinceId !== 'all') p.set('since', sinceId);
    if (product && patch.product !== null) p.set('product', product);
    if (curator && patch.curator !== null) p.set('curator', curator);
    const q = p.toString();
    return q ? `/incidents?${q}` : '/incidents';
  };
  const menus: Menu[] = [
    {
      key: 'provider',
      label: 'Provider',
      allLabel: 'All providers',
      clear: href({ provider: null }),
      options: PROVIDERS.map((p) => ({
        value: p,
        label: PROVIDER_NAME[p] ?? p,
        logo: providerLogo(p),
        href: href({ provider: p }),
        count: matches({ provider: p, sinceDays: since.days }).length,
      })),
    },
    {
      key: 'since',
      label: 'Period',
      allLabel: null,
      clear: null,
      defaultValue: 'all',
      options: SINCE.map((x) => ({
        value: x.id,
        label: x.label,
        href: href({ since: x.id }),
        count: undefined as unknown as number,
      })),
    },
  ];

  return (
    <>
      <Card className="p-4 sm:p-5 lg:p-7">
        <h2 className="text-[17px] font-medium tracking-[-0.01em] text-ink">
          Documented incidents
        </h2>
        <p className="mt-1 text-[14px] text-muted">
          Only curated incidents appear here. Each was checked against a primary source or a
          reputable outlet, and only confirmed events are listed. Events found by automatic rules,
          such as an APY or NAV drop, are not incidents: they are listed as detected, unverified
          under{' '}
          <Link
            href="/changes"
            className="text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink"
          >
            Changes
          </Link>
          .
        </p>
        <p className="mt-2 text-[14px] text-muted">
          Named in an entry and think it is wrong or incomplete? Write to{' '}
          <a
            href={DISPUTE_MAIL}
            className="text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink"
          >
            contact@syncra.xyz
          </a>{' '}
          with a source and we will review it.
        </p>
        <div className="mt-4">
          <FilterMenus
            menus={menus}
            selected={{ provider: provider ?? '', since: since.id }}
            reset={filtered ? '/incidents' : null}
          />
        </div>
        {product || curator ? (
          <p className="mt-3 text-[13px] text-muted">
            {product ? (
              <>
                Product:{' '}
                <Link
                  href={`/vaults/${product}`}
                  className="text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink"
                >
                  {nameOf(product)}
                </Link>
                .{' '}
              </>
            ) : null}
            {curator ? (
              <>
                Curator:{' '}
                <Link
                  href={`/vaults?curator=${encodeURIComponent(curator)}`}
                  className="text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink"
                >
                  {curator}
                </Link>
                .{' '}
              </>
            ) : null}
            <Link
              href={href({ product: null, curator: null })}
              className="text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink"
            >
              {product ? 'Show all products' : 'Show all curators'}
            </Link>
          </p>
        ) : null}
        {curated.length === 0 ? (
          <p className="mt-5 text-[14px] text-muted">
            No documented incidents match these filters. The provider filter offers only providers
            an incident names, and an empty list does not mean nothing happened.
          </p>
        ) : (
          <ul className="mt-3">
            {curated.map((i) => (
              <CuratedIncidentItem key={i.id} i={i} nameOf={nameOf} logoOf={logoOf} />
            ))}
            <OpenOnHash />
          </ul>
        )}
      </Card>

      <Card className="p-4 sm:p-5 lg:p-7">
        <h2 className="text-[17px] font-medium tracking-[-0.01em] text-ink">
          Sources and coverage
        </h2>
        <dl className="mt-4 grid gap-4 text-[14px] leading-relaxed">
          <div>
            <dt className="font-medium text-ink">Midas, on-chain</dt>
            <dd className="mt-0.5 text-muted">
              NAV feed updates, pauses and unpauses, and fee, limit and minimum-amount changes, read
              from contract events. Complete from each contract&apos;s deployment block.
              Rule-detected NAV falls are listed under Changes as detected, unverified, and runs of
              near-identical updates of one feed are shown as one entry. Midas pauses single
              functions as routine operations, so an on-chain pause is a change.
            </dd>
          </div>
          <div>
            <dt className="font-medium text-ink">Every other provider, from snapshots</dt>
            <dd className="mt-0.5 text-muted">
              Changes are seen by comparing stored snapshots of the provider API or of on-chain
              reads, so we only see what changed after we started storing them
              {trackedSince
                ? ` (${date(trackedSince)} for the first providers, later for those added since)`
                : ''}
              , and only to the precision of the snapshot interval. The first 7 days of each source
              are held back as a baseline, and an Accountable APY drop is only recorded after it has
              held for 3 snapshots in a row. Share price drops of Morpho, Nest and Ember vaults and
              the savings tokens read on-chain come from 90 days of daily history, so they reach
              back before that date.
            </dd>
          </div>
          <div>
            <dt className="font-medium text-ink">Providers and what we detect</dt>
            <dd className="mt-0.5">
              <ul className="grid gap-1 text-muted">
                {COVERED.map((p) => (
                  <li key={p}>
                    <span className="text-ink">{PROVIDER_NAME[p] ?? p}:</span>{' '}
                    {providerCoverage(p) ? (
                      <>
                        {providerCoverage(p)!.how} Watches: {providerCoverage(p)!.tracks.join(', ')}
                        .
                      </>
                    ) : (
                      'not covered, no events are detected for this provider.'
                    )}{' '}
                    {documented(p)}
                  </li>
                ))}
              </ul>
            </dd>
          </div>
          <div>
            <dt className="font-medium text-ink">What an empty list means</dt>
            <dd className="mt-0.5 text-muted">
              No entry means nothing matching these rules was observed in the covered period. It
              does not mean nothing happened outside it.
            </dd>
          </div>
        </dl>
        {METHODOLOGY_PUBLIC ? (
          <p className="mt-4 text-[13px] text-muted">
            Definitions:{' '}
            <Link
              href="/methodology#events"
              className="text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink"
            >
              Methodology, events and facts
            </Link>
          </p>
        ) : null}
      </Card>
    </>
  );
}
