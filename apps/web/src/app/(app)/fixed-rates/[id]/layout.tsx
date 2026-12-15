import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { getPendleSnapshot } from '@/lib/fixed-rates.server';
import { parseFixedRateId } from '@/lib/fixed-rates';
import { TVL_FLOOR_USD } from '@/lib/floor';

/** Only listed markets have a page: active, with priced pool liquidity at or above the floor. */
export default async function FixedRateLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string }>;
}) {
  const key = parseFixedRateId((await params).id);
  const found = await getPendleSnapshot();
  const m = key
    ? found?.snapshot.markets.find(
        (x) => x.chainId === key.chainId && x.market.toLowerCase() === key.market,
      )
    : null;
  if (!m || m.expired || m.liquidityUsd === null || m.liquidityUsd < TVL_FLOOR_USD) notFound();
  return children;
}
