import { MetricLabel } from '@/components/metric-label';
import { Card, CardHeader } from '@/components/ui';
import type { Tbill } from '@/lib/benchmarks';
import type { Universe } from '@/lib/data';
import { TVL_FLOOR_USD } from '@/lib/data';
import { date, usd, usdRound, YIELD_SIZE_SPLIT } from '@/lib/format';
import { asOfLabel, oldest } from '@/lib/as-of';
import { scatterDots } from '@/lib/overview';
import { YieldScatter } from './yield-scatter';

export function YieldLandscape({ u, tbill }: { u: Universe; tbill: Tbill | null }) {
  const { dots, missingApy } = scatterDots(u);
  const bySlug = new Map(u.vaults.map((v) => [v.slug, v]));
  const asOf = oldest(...dots.map((d) => bySlug.get(d.slug)?.houseApy?.toT));
  return (
    <Card className="min-w-0 p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Yield landscape"
        subtitle={
          <>
            30-day APY against <MetricLabel id="tvl">TVL</MetricLabel>, one dot per product above{' '}
            {usd(TVL_FLOOR_USD)} with a 30-day APY
            {missingApy ? ` (${missingApy} more have only a provider-reported figure or none)` : ''}
            . TVL on a log scale.{asOf ? ` As of ${asOfLabel(asOf)}, the oldest window end.` : ''}
          </>
        }
        aside={
          dots.length ? (
            <span className="hidden shrink-0 pt-1 font-mono text-[12px] text-faint sm:inline">
              {dots.length} products
            </span>
          ) : null
        }
      />
      <div className="mt-5">
        {dots.length ? (
          <YieldScatter dots={dots} tbill={tbill?.apy ?? null} />
        ) : (
          <div className="flex aspect-[1200/340] items-center justify-center rounded-2xl border border-dashed border-rule text-[14px] text-muted">
            No product has both a measured TVL and a 30-day APY yet
          </div>
        )}
      </div>
      <p className="mt-3 text-[13px] text-faint">
        {tbill
          ? `The horizontal line is the 13-week US T-bill as an APY, ${(tbill.apy * 100).toFixed(2)}%, US Treasury quote of ${date(Date.parse(`${tbill.date}T00:00:00Z`))}. `
          : ''}
        The vertical line splits products at {usdRound(YIELD_SIZE_SPLIT)} of TVL.
      </p>
    </Card>
  );
}
