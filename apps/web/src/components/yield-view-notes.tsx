import { TBILL_PAGE_URL } from '@bearing/core';
import { ArrowUpRight } from 'lucide-react';
import { MetricLabel } from '@/components/metric-label';
import type { Tbill } from '@/lib/benchmarks';
import { pct } from '@/lib/format';

/** The benchmark the "vs T-bill" column is measured against. */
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
        <span className="text-muted">(coupon equivalent)</span>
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
