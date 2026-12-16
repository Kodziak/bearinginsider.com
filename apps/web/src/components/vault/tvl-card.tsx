import { AreaChart } from '@/components/area-chart';
import { Card, CardHeader } from '@/components/ui';
import { date, num, usd } from '@/lib/format';
import type { VaultTvlResult } from '@/lib/tvl-history';

/**
 * One vault's total assets over time, in the vault's own unit. Hidden when the provider has no
 * stored history at all (Tydro); an explicit note when there is one but it is not ready.
 */
export function VaultTvlCard({
  result,
  now,
  tvlUsd = null,
}: {
  result: VaultTvlResult;
  now: number;
  /** The TVL the page header shows, so the card states the same current number. */
  tvlUsd?: number | null;
}) {
  const fmt = (x: number) =>
    result.status === 'ready' && result.kind === 'usd'
      ? usd(x)
      : `${num(x, x >= 100 ? 0 : 2)} ${result.status === 'ready' ? result.unit : ''}`;
  const last = result.status === 'ready' ? result.points.at(-1) : undefined;
  const peak =
    result.status === 'ready' && result.points.length
      ? result.points.reduce((a, b) => (b.v > a.v ? b : a))
      : undefined;
  // The header TVL for a dollar product, else the chart's own last point in the vault's unit.
  const current =
    result.status === 'ready' && result.kind === 'usd' && tvlUsd !== null
      ? tvlUsd
      : (last?.v ?? null);
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Total assets over time"
        subtitle={
          result.status === 'ready'
            ? result.kind === 'usd'
              ? (result.statedUsd ?? 'In USD, one unit of the vault’s asset counted as $1.')
              : `In ${result.unit}, the vault’s own unit. Not converted to USD, so price moves of the asset are not in the line.`
            : 'Assets the vault holds, one point a day'
        }
      />
      {result.status === 'ready' ? (
        <>
          {current !== null ? (
            <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2">
              <div>
                <dt className="text-[12px] text-muted">Now</dt>
                <dd className="mt-0.5 font-mono text-[20px] text-ink tabular-nums">
                  {fmt(current)}
                </dd>
              </div>
              {peak && last && peak.day !== last.day ? (
                <div>
                  <dt className="text-[12px] text-muted">Peak, {date(peak.day)}</dt>
                  <dd className="mt-0.5 font-mono text-[20px] text-muted tabular-nums">
                    {fmt(peak.v)}
                  </dd>
                </div>
              ) : null}
            </dl>
          ) : null}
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
            {result.kind === 'usd' && tvlUsd !== null && !result.statedUsd
              ? ' Now is the TVL in the page header, read with the latest supply and price.'
              : ''}
          </p>
        </>
      ) : (
        <p className="mt-4 text-[14px] text-muted">{result.reason}</p>
      )}
    </Card>
  );
}
