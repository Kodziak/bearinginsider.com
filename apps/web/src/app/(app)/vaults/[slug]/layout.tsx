import { Suspense, type ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { getUniverse } from '@/lib/data';
import { getSnapshotTrackingStart } from '@/lib/events';
import { JsonLd, absolute, breadcrumbJsonLd } from '@/lib/seo';
import { getVaultSeo, type VaultSeo } from '@/lib/seo-data';
import { SITE_NAME, SITE_URL } from '@/lib/site';

/** Dataset JSON-LD for the vault; streams in beside the page so it never delays it. */
async function VaultDataset({ s, slug }: { s: VaultSeo; slug: string }) {
  const since = await getSnapshotTrackingStart(slug).catch(() => null);
  return (
    <JsonLd
      data={{
        '@context': 'https://schema.org',
        '@type': 'Dataset',
        name: `${s.v.name}: yield, TVL and risk facts`,
        description: s.description,
        url: absolute(`/vaults/${slug}`),
        creator: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
        isBasedOn: s.providerName,
        keywords: ['tokenized yield', s.providerName, s.v.name, 'APY', 'TVL'],
        isAccessibleForFree: true,
        dateModified: s.updatedAt,
        ...(since ? { temporalCoverage: `${new Date(since).toISOString().slice(0, 10)}/..` } : {}),
        variableMeasured: ['APY', 'TVL (USD)', 'APY minus 3-month T-bill'],
        distribution: [
          {
            '@type': 'DataDownload',
            encodingFormat: 'text/csv',
            contentUrl: `${SITE_URL}/vaults.csv`,
          },
        ],
      }}
    />
  );
}

export default async function VaultLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  // Checked here, above loading.tsx: notFound() inside the page's streamed boundary answers 200.
  if (!(await getUniverse()).vaults.some((v) => v.slug === slug)) notFound();
  return (
    <>
      <Suspense>
        <Head slug={slug} />
      </Suspense>
      {children}
    </>
  );
}

/** Data-dependent head content, streamed beside the page so it never holds the skeleton. A wrong
 * id renders the page's own not-found (noindex). */
async function Head({ slug }: { slug: string }) {
  const s = await getVaultSeo(slug).catch(() => undefined);
  if (!s) return null;
  return (
    <>
      {s ? (
        <>
          <JsonLd
            data={breadcrumbJsonLd([
              { name: 'Home', path: '/' },
              { name: 'Vaults', path: '/vaults' },
              { name: s.v.name, path: `/vaults/${slug}` },
            ])}
          />
          <link
            rel="alternate"
            type="application/rss+xml"
            title={`${s.v.name}: changes`}
            href={absolute(`/vaults/${slug}/feed.xml`)}
          />
          <Suspense>
            <VaultDataset s={s} slug={slug} />
          </Suspense>
        </>
      ) : null}
    </>
  );
}
