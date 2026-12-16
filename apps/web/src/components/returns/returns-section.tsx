import { Card, CardHeader } from '@/components/ui';
import { date } from '@/lib/format';
import type { ReturnsResult } from '@/lib/returns';
import { HEATMAP_BODY, MonthlyHeatmap } from './monthly-heatmap';
import { PERIODIC_BODY, PeriodicReturnsCard } from './periodic-returns';

/** Same card chrome and body heights as the loaded state, so nothing moves when data arrives. */
function Placeholder() {
  return (
    <>
      <Card className="p-4 sm:p-5 lg:p-7">
        <CardHeader title="Monthly returns" subtitle="Change in price per calendar month, UTC." />
        <div className={`mt-5 flex flex-col justify-center gap-3 ${HEATMAP_BODY}`}>
          <p className="text-[14px] text-ink">
            Returns appear once the price history of this product is complete.
          </p>
          <p className="text-[12px] text-faint">
            Showing partial history would misstate returns, so nothing is computed until then.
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

/** What shapes the figures: the sampling, a re-denominated feed, and why no SOFR line is drawn. */
function Notes({ result }: { result: Extract<ReturnsResult, { status: 'ready' }> }) {
  const parts = [
    result.sampling.length
      ? `Sampling: ${result.sampling
          .map((x) => `${x.kind} points ${date(x.from)} – ${date(x.to)} (${x.points})`)
          .join(', ')}. Periods that fall in the monthly part may have no start or end point.`
      : '',
    result.rebasedAt
      ? `The feed was re-denominated on ${date(result.rebasedAt)} (NAV moved by more than 50% in one step), so earlier history is excluded.`
      : '',
    !result.benchmark && result.measure !== 'NAV' && !result.usd
      ? 'No SOFR benchmark: the product does not earn in USD.'
      : '',
  ].filter(Boolean);
  if (!parts.length) return null;
  return <p className="text-[12px] leading-5 text-faint">{parts.join(' ')}</p>;
}

export function ReturnsSection({ result }: { result: ReturnsResult }) {
  return (
    <section aria-label="Returns" className="space-y-5">
      {result.status === 'backfilling' ? (
        <Placeholder />
      ) : result.status === 'unavailable' ? (
        <Card className="p-4 sm:p-5 lg:p-7">
          <CardHeader title="Returns" />
          <p className="mt-3 text-[14px] text-muted">{result.reason}</p>
        </Card>
      ) : (
        <>
          <MonthlyHeatmap months={result.monthly} measure={result.measure} />
          <PeriodicReturnsCard
            measure={result.measure}
            recordOnly={result.recordOnly}
            periodic={result.periodic}
            benchmark={result.benchmark}
            apy7={result.apy7}
            apy30={result.apy30}
            unchanged={result.unchanged}
          />
          <Notes result={result} />
        </>
      )}
    </section>
  );
}
