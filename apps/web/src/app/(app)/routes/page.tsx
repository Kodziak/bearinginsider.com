import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { PageHeader } from '@/components/page-header';
import { RoutesExplorer } from '@/components/routes/routes-explorer';
import { RoutesSkeleton } from '@/components/skeletons/routes';
import { assetOptions } from '@/lib/asset-routes';
import { usd } from '@/lib/format';
import { PAGE_HEADS } from '@/lib/page-heads';
import { familyOf, getRoutes } from '@/lib/routes';
import { pageMetadata } from '@/lib/seo';

export const metadata: Metadata = pageMetadata({
  path: '/routes',
  title: 'Routes by asset: where USDC, ETH or BTC can go',
  description:
    'Pick a token you hold and see the tracked vaults that take it, the lending markets to supply it to and the loops that borrow it, with 30-day APY or labelled rate, exit terms, size, source and as-of.',
});

export default function RoutesPage() {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <PageHeader {...PAGE_HEADS.routes} exports={false} />
      <Suspense fallback={<RoutesSkeleton />}>
        <Content />
      </Suspense>
    </div>
  );
}

async function Content() {
  const d = await getRoutes();
  const hiddenParts = [
    d.hidden.closed ? `${d.hidden.closed} closed, paused or frozen` : null,
    d.hidden.floor ? `${d.hidden.floor} vaults under ${usd(100_000)} TVL` : null,
    d.hidden.collateralOnly
      ? `${d.hidden.collateralOnly} reserves taken as collateral only, which pay nothing`
      : null,
    d.hidden.smallMarkets ? `${d.hidden.smallMarkets} small or unpriced markets` : null,
  ].filter(Boolean);

  return (
    <>
      <RoutesExplorer
        groups={assetOptions(d.routes, familyOf)}
        routes={d.routes}
        logos={d.assetLogos}
        prices={d.prices}
        now={d.now}
      />
      <p className="text-[13px] text-muted">
        Not matched: {d.noDepositAsset.count} products whose deposit asset our data does not state (
        {d.noDepositAsset.providers.join(', ')}), so they are not listed under any token; see{' '}
        <Link href="/vaults" className="text-ink underline decoration-s3 underline-offset-2">
          Vaults
        </Link>{' '}
        by unit instead. {hiddenParts.length ? `Left out: ${hiddenParts.join('; ')}.` : ''} Facts
        from each source as of the date on its row, not advice.
      </p>
    </>
  );
}
