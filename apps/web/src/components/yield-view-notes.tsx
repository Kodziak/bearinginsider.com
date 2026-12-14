import { TBILL_PAGE_URL } from '@bearing/core';
import { ArrowUpRight } from 'lucide-react';
import { MetricLabel } from '@/components/metric-label';
import { Card } from '@/components/ui';
import type { Tbill } from '@/lib/benchmarks';
import { pct } from '@/lib/format';

const utcDay = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** The benchmark the "vs T-bill" column is measured against, with its source and date. */
export function BenchmarkCard({ tbill }: { tbill: Tbill | null }) {
  if (!tbill) {
    return (
      <div className="border-t border-rule px-4 py-4 sm:px-5 lg:px-7">
        <p className="text-[14px] text-ink">
          <MetricLabel id="tbill-3m">3-month T-bill</MetricLabel> not available yet
        </p>
        <p className="mt-1 text-[13px] text-muted">
          We have not stored a Treasury rate yet, so products are listed without a comparison. Base
          yield, incentives and totals are unaffected.
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-t border-rule px-4 py-4 sm:px-5 lg:px-7">
      <p className="text-[14px] text-ink">
        <MetricLabel id="tbill-3m">3M T-bill</MetricLabel>{' '}
        <span className="font-mono tabular-nums">{tbill.w13Percent.toFixed(2)}%</span>{' '}
        <span className="text-muted">(coupon equivalent, {utcDay(tbill.date)})</span>
        <span className="text-muted"> · </span>
        <span className="font-mono tabular-nums">{pct(tbill.apy)}</span>{' '}
        <span className="text-muted">as APY</span>
      </p>
      <p className="flex items-baseline gap-3">
        <a
          href={TBILL_PAGE_URL}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-[13px] text-accent hover:underline"
        >
          U.S. Treasury rates <ArrowUpRight size={13} />
        </a>
      </p>
    </div>
  );
}

export function HowToRead({ rewardsAsOf, fresh }: { rewardsAsOf: string | null; fresh: boolean }) {
  return (
    <Card className="px-4 py-5 sm:px-5 lg:px-7">
      <h2 className="text-[17px] font-medium tracking-[-0.01em] text-ink">
        How to read the yield breakdown
      </h2>
      <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-[14px] text-muted">
        <li>
          The benchmark is the 13-week Treasury bill, coupon-equivalent yield, converted to an APY
          by assuming the bill is rolled at the same rate. Vault yields are as reported: Accountable
          net APY, for Morpho the realized 30-day APY after fees, and for Midas the 30-day NAV
          change annualised.
        </li>
        <li>
          Base yield is what the product earns without incentives. Incentives are listed beside it.
          Hatched bars are incentives that count in the total. Points are an Accountable estimate in
          dollar terms, not cash, so a product whose total is above the T-bill only because of
          points is marked.
        </li>
        <li>
          Morpho rewards come from Merkl, where vault campaigns are distributed. The total is the
          realized base APY plus the live Merkl reward APR, a simple sum of an APY and an APR; a
          vault with no live campaign counts 0. If the Merkl snapshot is older than 3 hours, Morpho
          totals are not measured and those vaults are classed on base yield alone.
        </li>
        <li>
          Midas products show an incentive only where Merkl has a campaign on the token; other Midas
          programmes are not tracked, so the rest are classed on base yield alone. Accountable
          already reports its Merkl rewards and says whether net APY counts them, so Merkl is not
          added to Accountable a second time.
        </li>
        <li>
          Products that earn in BTC, ETH, gold, EUR or another asset are not compared: a USD rate
          says nothing about them. All bars share one scale, and the vertical line is the T-bill
          APY. A › marks a yield beyond the scale; the exact figure is in the Total column.
        </li>
        <li>
          A product deployed on several chains is one row. Its base, total and APY are weighted by
          TVL across the chains; open the row for each deployment.
        </li>
      </ul>
      {!rewardsAsOf ? (
        <p className="mt-3 text-[12px] text-faint">No Merkl snapshot yet</p>
      ) : !fresh ? (
        <p className="mt-3 text-[12px] text-stale">Rewards not counted until it refreshes</p>
      ) : null}
    </Card>
  );
}
