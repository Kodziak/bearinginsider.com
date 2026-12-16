import type { Metadata } from 'next';
import Link from 'next/link';
import { MethodLink } from '@/components/method-link';
import { Suspense } from 'react';
import { CURATED_INCIDENTS } from '@bearing/core';
import { CuratedIncidentItem } from '@/components/events/curated';
import { OpenOnHash } from '@/components/events/open-on-hash';
import { IncidentsHeader, IncidentsSkeleton } from '@/components/skeletons/incidents';
import { FilterMenus, type Menu } from '@/components/filter-menus';
import { Card } from '@/components/ui';
import { getUniverse } from '@/lib/data';
import { PROVIDER_NAME } from '@/lib/format';
import { productLogo, providerLogo } from '@/lib/logos';
import { PROVIDER_ORDER } from '@/lib/providers';
import { pageMetadata } from '@/lib/seo';

const baseMetadata = pageMetadata({
  title: 'Documented tokenized yield incidents',
  description:
    'Depegs, exploits, pauses and wind-downs in tokenized yield products, each dated and checked against public sources. Automatic detections are under Changes.',
  path: '/incidents',
});

export const metadata: Metadata = {
  ...baseMetadata,
  alternates: {
    ...baseMetadata.alternates,
    types: { 'application/rss+xml': '/incidents/feed.xml' },
  },
};

/** The filter only offers providers an incident names. */
const PROVIDERS = PROVIDER_ORDER.filter((p) =>
  CURATED_INCIDENTS.some((i) => (i.providers as readonly string[]).includes(p)),
);

const SINCE = [
  { id: '7d', label: 'Last 7 days', days: 7 },
  { id: '30d', label: 'Last 30 days', days: 30 },
  { id: '90d', label: 'Last 90 days', days: 90 },
  { id: 'all', label: 'All time', days: null },
] as const;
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

      <MethodLink anchor="events">How incidents and events are recorded</MethodLink>
    </>
  );
}
