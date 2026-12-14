import { Suspense } from 'react';
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { getMarket } from '@/lib/morpho';
import { JsonLd, absolute, breadcrumbJsonLd } from '@/lib/seo';
import { getMarketSeo } from '@/lib/seo-data';
import { SITE_NAME, SITE_URL } from '@/lib/site';

export default async function MarketLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  // Checked here, above loading.tsx: notFound() inside the page's streamed boundary answers 200.
  if (!(await getMarket(id))) notFound();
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
  const s = await getMarketSeo(id).catch(() => undefined);
  if (!s) return null;
  const pair = s ? `${s.m.collateral.symbol}/${s.m.loan.symbol}` : '';
  return (
    <>
      {s ? (
        <JsonLd
          data={[
            breadcrumbJsonLd([
              { name: 'Home', path: '/' },
              { name: 'Markets', path: '/markets' },
              { name: `${pair} on ${s.chain}`, path: `/markets/${id}` },
            ]),
            {
              '@context': 'https://schema.org',
              '@type': 'Dataset',
              name: `${pair} Morpho market on ${s.chain}: rates and risk facts`,
              description: s.description,
              url: absolute(`/markets/${id}`),
              creator: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
              isBasedOn: 'Morpho',
              keywords: [
                'Morpho',
                'lending market',
                s.m.collateral.symbol,
                s.m.loan.symbol,
                s.chain,
              ],
              isAccessibleForFree: true,
              dateModified: s.snapshotAt,
              variableMeasured: [
                'Supply APY',
                'Borrow APY',
                'Utilization',
                'LLTV',
                'Supplied (USD)',
              ],
            },
          ]}
        />
      ) : null}
    </>
  );
}
