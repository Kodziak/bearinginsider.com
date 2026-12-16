import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { FixedRatesExplorer } from '@/components/fixed-rates/fixed-rates-explorer';
import { PageHeader } from '@/components/page-header';
import { FixedRatesSkeleton } from '@/components/skeletons/fixed-rates';
import { Card } from '@/components/ui';
import { asOfLabel, oldest } from '@/lib/as-of';
import { getTbill, tbillIsStale } from '@/lib/benchmarks';
import { getUniverse } from '@/lib/data';
import {
  PENDLE_DEPLOYMENTS_SOURCE,
  PENDLE_MATH_SOURCE,
  PENDLE_REDEEM_SOURCE,
  fixedRateRows,
  listingCounts,
  markFallback,
  ratesAreStale,
  type FixedRateListRow,
} from '@/lib/fixed-rates';
import { getPendleSnapshot, trackedByAddress } from '@/lib/fixed-rates.server';
import { TVL_FLOOR_USD } from '@/lib/floor';
import { chainLabel, num, usd } from '@/lib/format';
import { productLogo } from '@/lib/logos';
import { tokenLogo } from '@/lib/token-logo';
import { PAGE_HEADS } from '@/lib/page-heads';
import { pageMetadata } from '@/lib/seo';

const DESCRIPTION =
  'Pendle principal tokens on Ethereum, Arbitrum and Monad: the fixed rate to expiry implied by each market’s last trade, its spread over the 3-month T-bill, expiry and pool liquidity, read from the chain.';

export const metadata: Metadata = pageMetadata({
  path: '/fixed-rates',
  title: 'Fixed rates: Pendle principal tokens to expiry',
  description: DESCRIPTION,
});

export default function FixedRatesPage() {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <PageHeader {...PAGE_HEADS.fixedRates} exports={false} />
      <Suspense fallback={<FixedRatesSkeleton />}>
        <Body />
      </Suspense>
    </div>
  );
}

async function Body() {
  await connection();
  const [found, universe, tbillRaw] = await Promise.all([
    getPendleSnapshot(),
    getUniverse(),
    getTbill().catch(() => null),
  ]);
  if (!found)
    return (
      <Card className="p-4 text-[14px] text-muted sm:p-5 lg:p-7">
        No reading of Pendle’s markets is stored.{' '}
        <Link href="/markets" className="text-ink underline decoration-s3 underline-offset-2">
          Lending markets
        </Link>
      </Card>
    );
  const { snapshot } = found;
  const tbill = tbillRaw ? { apy: tbillRaw.apy, date: tbillRaw.date } : null;
  const tbillStale = tbillRaw ? tbillIsStale(tbillRaw.date, universe.now) : false;
  const vaults = new Map(universe.vaults.map((v) => [v.slug, v]));
  const rows: FixedRateListRow[] = fixedRateRows(
    snapshot,
    tbill,
    trackedByAddress(universe.vaults),
  ).map((row) => {
    const { market, ...r } = row;
    const v = r.tracked ? vaults.get(r.tracked.slug) : undefined;
    return {
      ...r,
      market: { ptSymbol: market.ptSymbol, expiry: market.expiry },
      logo:
        tokenLogo(r.chainId, market.yieldToken) ??
        (v ? productLogo(v) : null) ??
        tokenLogo(r.chainId, markFallback(row)),
    };
  });
  const counts = listingCounts(snapshot);
  const chainsWithRows = new Set(rows.map((r) => r.chainId));
  // Every rate on the page is as of its chain's block; the oldest one dates the page.
  const blocks = snapshot.chains.filter((c) => chainsWithRows.has(c.chainId));
  const ratesAt = oldest(...blocks.map((c) => c.blockTime));

  return (
    <>
      <FixedRatesExplorer
        rows={rows}
        ratesAt={ratesAt}
        stale={ratesAreStale(ratesAt, universe.now)}
        tbill={tbill ? { ...tbill, stale: tbillStale } : null}
      >
        <div className="flex flex-col gap-2 border-t border-rule p-4 text-[13px] text-muted sm:p-5 lg:p-7">
          <p>
            <span className="text-ink">Fixed rate to expiry</span> is implied by the market’s last
            trade (its stored ln implied rate, r = e<sup>ln</sup> − 1): a PT bought at that price
            and held to expiry earns it, compounded over a 365-day year. A larger buy moves the
            price, so the rate you get depends on size. It is a quote, not a realised return, so it
            is not in Bearing’s rankings or medians, and it is not the underlying token’s own yield,
            the YT yield or the LP yield.{' '}
            <a
              href={PENDLE_MATH_SOURCE}
              className="underline-offset-2 hover:underline"
              rel="noreferrer"
              target="_blank"
            >
              Market maths source
            </a>
            .
          </p>
          <p>
            <span className="text-ink">Exit:</span> at expiry one PT redeems for one unit of the
            accounting asset, paid in the market’s SY token, with no YT needed (
            <a
              href={PENDLE_REDEEM_SOURCE}
              className="underline-offset-2 hover:underline"
              rel="noreferrer"
              target="_blank"
            >
              redeemPY in PendleYieldToken
            </a>
            ). Before expiry a PT can only be sold in its market’s pool, at the pool price.
          </p>
          <p>
            <span className="text-ink">Listed:</span> active markets with pool liquidity of{' '}
            {usd(TVL_FLOOR_USD)} or more, valued at the accounting asset’s dated USD price from
            CoinGecko or Chainlink. Not listed: {num(counts.belowFloor)} below {usd(TVL_FLOOR_USD)},{' '}
            {num(counts.unpriced)} whose accounting asset has no USD price there, and{' '}
            {num(counts.matured)} that matured in the last 30 days.
          </p>
          <p>
            Source: Pendle V2 market and SY contracts, read on-chain at{' '}
            {snapshot.chains
              .map(
                (c) =>
                  `${chainLabel(c.chainId)} block ${num(c.blockNumber)} (${asOfLabel(c.blockTime)})`,
              )
              .join(', ')}
            . Markets found from the factories in{' '}
            <a
              href={PENDLE_DEPLOYMENTS_SOURCE}
              className="underline-offset-2 hover:underline"
              rel="noreferrer"
              target="_blank"
            >
              Pendle’s deployment files
            </a>
            .
            {snapshot.failed?.length
              ? ` Not refreshed in the last run: ${snapshot.failed
                  .map((f) =>
                    chainsWithRows.has(f.chainId)
                      ? `${chainLabel(f.chainId)} (shown at its earlier block)`
                      : `${chainLabel(f.chainId)} (its markets are missing, not zero)`,
                  )
                  .join(', ')}.`
              : ''}
          </p>
        </div>
      </FixedRatesExplorer>
    </>
  );
}
