import type { Metadata } from 'next';
import { Suspense } from 'react';
import { MethodLink } from '@/components/method-link';
import { LeverageTable } from '@/components/leverage/leverage-table';
import { PageHeader } from '@/components/page-header';
import { LeveragedSkeleton, LeverageTableSkeleton } from '@/components/skeletons/leveraged';
import { Card } from '@/components/ui';
import { usd } from '@/lib/format';
import { getLeverageData, MARKET_FLOOR_USD, type LeverageProtocol } from '@/lib/leverage';
import { PAGE_HEADS } from '@/lib/page-heads';
import { pageMetadata } from '@/lib/seo';

export const metadata: Metadata = pageMetadata({
  path: '/leveraged-yield',
  title: 'Leveraged yield loops: net APY by market and leverage',
  description:
    'Net APY of looping a yield token on Morpho, Euler, Aave, Spark, Compound and Curvance at the leverage you pick, with break-even rate and liquidation buffer.',
});

export default function LeveragedYieldPage() {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <PageHeader {...PAGE_HEADS.leveragedYield} exports={false} />
      <Suspense fallback={<LeveragedSkeleton />}>
        <Content />
      </Suspense>
    </div>
  );
}

async function Content() {
  const d = await getLeverageData();
  const h = d.hidden;
  const hiddenParts = [
    h.floor ? `${h.floor} under ${usd(MARKET_FLOOR_USD)} supplied or empty` : null,
    h.borrowUnknown
      ? `${h.borrowUnknown} with no USD price or borrow APY for the borrowed asset`
      : null,
    h.unit
      ? `${h.unit} pairing different units (for example BTC collateral against dollars)`
      : null,
    h.loanTracked ? `${h.loanTracked} borrowing another product we track` : null,
    h.disabled
      ? d.onchainSources.length
        ? `${h.disabled} pairs with a frozen, paused or inactive reserve or isolated collateral on the Aave style pools, Euler collaterals that cannot be borrowed against or whose LTV is ramping down, Compound collateral closed to new supply, or Curvance markets that are paused or past maturity and collateral closed to new posts or borrows`
        : `${h.disabled} Tydro pairs with a frozen, paused or inactive reserve, or Euler collaterals that cannot be borrowed against or whose LTV is ramping down`
      : null,
  ].filter(Boolean);
  const count = (p: LeverageProtocol) => d.rows.filter((r) => r.protocol === p).length;
  // A venue with no listed market is not offered as a count or a filter; the note below says why.
  const venues = (
    [
      ['Morpho', 'morpho'],
      ['Tydro', 'tydro'],
      ['Euler', 'euler'],
      ['Aave', 'aave'],
      ['SparkLend', 'spark'],
      ['Compound', 'compound'],
      ['Curvance', 'curvance'],
    ] as const
  )
    .map(([label, id]) => ({ label, id, count: count(id) }))
    .filter((v) => v.count > 0);
  const hiddenTotal = h.floor + h.borrowUnknown + h.unit + h.loanTracked + h.disabled;

  return (
    <>
      <Card>
        <Suspense fallback={<LeverageTableSkeleton />}>
          <LeverageTable
            rows={d.rows}
            venues={venues.map((v) => `${v.label} ${v.count}`).join(', ')}
          />
        </Suspense>
        {d.tydroAsOf && !d.rows.some((r) => r.protocol === 'tydro') ? (
          <p className="border-t border-rule px-4 py-3.5 text-[13px] text-muted sm:px-5 lg:px-7">
            No Tydro market is listed: none of its reserves that can be borrowed against has a
            collateral we track in the same unit. Avant&apos;s savkBTC and avkBTCx are Tydro earn
            products, not collateral reserves.
          </p>
        ) : null}
        {hiddenTotal > 0 ? (
          <p className="border-t border-rule px-4 py-3.5 text-[13px] text-muted sm:px-5 lg:px-7">
            <span className="font-mono text-ink tabular-nums">{hiddenTotal}</span> pairings not
            listed: {hiddenParts.join('; ')}.
            {h.untracked
              ? ` A further ${h.untracked} have collateral that is not one of our products, so we hold no collateral APY for them.`
              : ''}
          </p>
        ) : null}
      </Card>

      <MethodLink anchor="leveraged" />
    </>
  );
}
