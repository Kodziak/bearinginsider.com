import { Card, CardHeader, Progress } from '@/components/ui';
import { plain } from '@/components/vault/figure-source';
import { date } from '@/lib/format';
import type { ReturnsResult } from '@/lib/returns';
import { HEATMAP_BODY, MonthlyHeatmap } from './monthly-heatmap';
import { PERIODIC_BODY, PeriodicReturnsCard } from './periodic-returns';

/** Same card chrome and body heights as the loaded state, so nothing moves when data arrives. */
function Placeholder({ progress }: { progress: number }) {
  return (
    <>
      <Card className="p-4 sm:p-5 lg:p-7">
        <CardHeader title="Monthly returns" subtitle="Change in price per calendar month, UTC." />
        <div className={`mt-5 flex flex-col justify-center gap-3 ${HEATMAP_BODY}`}>
          <p className="text-[14px] text-ink">
            Returns appear once the price history is fully indexed.
          </p>
          <p className="flex items-center gap-3 text-[13px] text-muted">
            <Progress value={progress} />
            <span className="font-mono tabular-nums">{(progress * 100).toFixed(1)}% indexed</span>
          </p>
          <p className="text-[12px] text-faint">
            Showing partial history would misstate returns, so nothing is computed until the
            backfill reaches the chain head.
          </p>
        </div>
        <p className="mt-4 h-10" />
      </Card>
      <Card className="p-4 sm:p-5 lg:p-7">
        <CardHeader title="Returns by period" subtitle="Cumulative change in price." />
        <div className={`mt-5 ${PERIODIC_BODY}`} />
        <p className="mt-4 h-10" />
      </Card>
    </>
  );
}

export function ReturnsSection({ result }: { result: ReturnsResult }) {
  return (
    <section aria-label="Returns" className="space-y-5">
      {result.status === 'backfilling' ? (
        <Placeholder progress={result.progress} />
      ) : result.status === 'unavailable' ? (
        <Card className="p-4 sm:p-5 lg:p-7">
          <CardHeader title="Returns" />
          <p className="mt-3 text-[14px] text-muted">{result.reason}</p>
        </Card>
      ) : (
        <>
          <MonthlyHeatmap months={result.monthly} asOf={result.asOf} measure={result.measure} />
          <PeriodicReturnsCard
            measure={result.measure}
            recordOnly={result.recordOnly}
            periodic={result.periodic}
            benchmark={result.benchmark}
            apy7={result.apy7}
            apy30={result.apy30}
            unchanged={result.unchanged}
          />
          <p className="text-[12px] leading-5 text-faint">
            Source: {plain(result.source)}, {result.observations}{' '}
            {result.sampling.length ? 'observations' : 'daily observations'} since{' '}
            {date(result.firstT)}
            {result.gapDays > 0 ? `, ${result.gapDays} days without an observation` : ''}. As of{' '}
            {date(result.asOf)}.
            {result.sampling.length
              ? ` Sampling: ${result.sampling
                  .map((x) => `${x.kind} points ${date(x.from)} – ${date(x.to)} (${x.points})`)
                  .join(
                    ', ',
                  )}. Periods that fall in the monthly part may have no start or end point.`
              : ''}
            {result.rebasedAt
              ? ` The feed was re-denominated on ${date(result.rebasedAt)} (NAV moved by more than 50% in one step), so earlier history is excluded.`
              : ''}
            {result.benchmark
              ? ` Benchmark: SOFR, NY Fed Markets API, latest rate ${date(result.benchmark.asOf)}.`
              : result.measure === 'NAV' || result.usd
                ? ' No SOFR benchmark stored yet.'
                : ' No SOFR benchmark: the product does not earn in USD.'}
          </p>
        </>
      )}
    </section>
  );
}
