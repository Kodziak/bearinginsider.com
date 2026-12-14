import { AreaChart } from '@/components/area-chart';
import { Card, CardHeader } from '@/components/ui';
import { date } from '@/lib/format';
import type { VaultTvlResult } from '@/lib/tvl-history';

/**
 * One vault's total assets over time, in the vault's own unit. Hidden when the provider has no
 * stored history at all (Tydro); an explicit note when there is one but it is not ready.
 */
export function VaultTvlCard({ result, now }: { result: VaultTvlResult; now: number }) {
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Total assets over time"
        subtitle={
          result.status === 'ready'
            ? result.kind === 'usd'
              ? 'In USD, one unit of the vault’s asset counted as $1.'
              : `In ${result.unit}, the vault’s own unit. Not converted to USD, so price moves of the asset are not in the line.`
            : 'Assets the vault holds, one point a day'
        }
      />
      {result.status === 'ready' ? (
        <>
          <div className="mt-4">
            <AreaChart
              points={result.points}
              kind={result.kind}
              unit={result.kind === 'usd' ? '' : result.unit}
              now={now}
              defaultRange="All"
              ranges={['30D', '90D', '1Y', 'All']}
              height={220}
              seriesLabel="Total assets"
            />
          </div>
          <p className="mt-3 text-[12px] text-muted">
            Source: {result.source}. {result.method} {result.points.length} daily points, last{' '}
            {date(result.asOf)}.
          </p>
        </>
      ) : (
        <p className="mt-4 text-[14px] text-muted">{result.reason}</p>
      )}
    </Card>
  );
}
