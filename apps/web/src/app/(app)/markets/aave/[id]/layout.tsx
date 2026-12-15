import { Suspense } from 'react';
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { getReserve } from '@/lib/aave';
import { JsonLd, absolute, breadcrumbJsonLd } from '@/lib/seo';
import { getReserveSeo } from '@/lib/seo-data';
import { chainLabel } from '@/lib/format';
import { SITE_NAME, SITE_URL } from '@/lib/site';

export default async function ReserveLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  // Checked here, above loading.tsx: notFound() inside the page's streamed boundary answers 200.
  if (!(await getReserve(id))) notFound();
  return (
    <>
      <Suspense>
        <Head id={id} />
      </Suspense>
      {children}
    </>
  );
}

/** Data-dependent head content, streamed beside the page so it never holds the skeleton. A wrong
 * id renders the page's own not-found (noindex). */
async function Head({ id }: { id: string }) {
  const [s, hit] = await Promise.all([
    getReserveSeo(id).catch(() => undefined),
    getReserve(id).catch(() => null),
  ]);
  if (!s || !hit) return null;
  const tydro = hit.reserve.platform === 'tydro';
  // "Tydro (Ink)", "Aave v3 Core (Ethereum)": the pool and its chain.
  const venue = tydro ? 'Tydro' : hit.data.name;
  const chain = chainLabel(hit.reserve.chainId);
  return (
    <>
      {s ? (
        <JsonLd
          data={[
            breadcrumbJsonLd([
              { name: 'Home', path: '/' },
              { name: 'Markets', path: '/markets' },
              { name: `${s.symbol} on ${venue}`, path: `/markets/aave/${id}` },
            ]),
            {
              '@context': 'https://schema.org',
              '@type': 'Dataset',
              name: `${s.symbol} on ${venue} (${chain}): rates and risk facts`,
              description: s.description,
              url: absolute(`/markets/aave/${id}`),
              creator: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
              isBasedOn: tydro ? 'Tydro (Aave v3 on Ink)' : `${venue} on ${chain}`,
              keywords: [venue, 'Aave v3', chain, s.symbol, 'lending market'],
              isAccessibleForFree: true,
              dateModified: s.snapshotAt,
              variableMeasured: ['Supply APY', 'Borrow APY', 'Utilization', 'Supplied (USD)'],
            },
          ]}
        />
      ) : null}
    </>
  );
}
