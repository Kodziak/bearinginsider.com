import { MethodNote } from '@/components/method-note';
import { Card, CardHeader, Stat } from '@/components/ui';
import { date, num } from '@/lib/format';
import type { Apy, PeriodicReturns, Window } from '@bearing/core';

export const PERIODIC_BODY = 'min-h-[300px]';

const ROWS: {
  key: keyof Pick<
    PeriodicReturns,
    'oneMonth' | 'threeMonth' | 'ytd' | 'oneYear' | 'sinceInception'
  >;
  label: string;
}[] = [
  { key: 'oneMonth', label: '1 month' },
  { key: 'threeMonth', label: '3 months' },
  { key: 'ytd', label: 'Year to date' },
  { key: 'oneYear', label: '1 year' },
  { key: 'sinceInception', label: 'Since inception' },
];

const COLOR = { product: 'var(--color-accent)', bench: 'var(--color-series)' };

function signed(r: number | null | undefined, digits = 2): string {
  if (r === null || r === undefined || !Number.isFinite(r)) return '—';
  const v = (Math.abs(r) * 100).toFixed(digits);
  if (Number(v) === 0) return `${(0).toFixed(digits)}%`;
  return `${r < 0 ? '−' : '+'}${v}%`;
}

function pp(a: number | null | undefined, b: number | null | undefined): string {
  if (a == null || b == null) return '—';
  const v = ((a - b) * 100).toFixed(2);
  if (Number(v) === 0) return '0.00 pp';
  return `${Number(v) < 0 ? '−' : '+'}${Math.abs(Number(v)).toFixed(2)} pp`;
}

const span = (w: Window | null) => (w ? `${date(w.fromT)} – ${date(w.toT)}` : 'History too short');

export function PeriodicReturnsCard({
  periodic,
  benchmark,
  apy7,
  apy30,
  unchanged,
  measure = 'NAV',
  recordOnly = false,
}: {
  /** The series starts at the first reading we have, not at launch. */
  recordOnly?: boolean;
  measure?: 'NAV' | 'share price';
  periodic: PeriodicReturns;
  /** asOf: the benchmark's newest observation; its windows end there when it is behind the product. */
  benchmark: { label: string; periodic: PeriodicReturns; asOf?: number } | null;
  apy7: Apy | null;
  apy30: Apy | null;
  unchanged?: { d7: boolean; d30: boolean };
}) {
  const bars = ROWS.filter((r) => r.key !== 'sinceInception').map((r) => ({
    label: r.label,
    product: periodic[r.key]?.ret ?? null,
    bench: benchmark?.periodic[r.key]?.ret ?? null,
  }));
  // The benchmark's windows end on its own newest observation; say so where it differs.
  const lastT = periodic.sinceInception?.toT ?? periodic.asOf;
  const benchBehind =
    benchmark?.asOf !== undefined &&
    Math.floor(benchmark.asOf / 86_400_000) < Math.floor(lastT / 86_400_000);
  const values = bars.flatMap((b) => [b.product, b.bench]).filter((v): v is number => v !== null);
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values, 0.0001);
  const zero = (-lo / (hi - lo)) * 100;
  const x = (v: number) => ({
    left: `${v >= 0 ? zero : zero - (Math.abs(v) / (hi - lo)) * 100}%`,
    width: `${(Math.abs(v) / (hi - lo)) * 100}%`,
  });

  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Returns by period"
        subtitle={`Cumulative change in ${measure}${benchmark ? `, against ${benchmark.label}` : ''}. Not annualised unless stated.`}
      />
      <div className="mt-4 grid grid-cols-2 gap-x-4 sm:flex sm:flex-wrap sm:divide-x sm:divide-rule max-sm:[&>div]:px-0">
        <Stat
          label="7-day APY"
          value={apy7 ? signed(apy7.apy) : '—'}
          hint={
            apy7
              ? `${num(apy7.actualDays, 1)} days, ${date(apy7.fromT)} – ${date(apy7.toT)}, annualised`
              : unchanged?.d7
                ? 'Price unchanged for 7 days'
                : 'No observation 7 days back'
          }
        />
        <Stat
          label="30-day APY"
          value={apy30 ? signed(apy30.apy) : '—'}
          hint={
            apy30
              ? `${num(apy30.actualDays, 1)} days, ${date(apy30.fromT)} – ${date(apy30.toT)}, annualised`
              : unchanged?.d30
                ? 'Price unchanged for 30 days'
                : 'No observation 30 days back'
          }
        />
        <Stat
          label={`${recordOnly ? 'Since first reading' : 'Since inception'}, annualised`}
          value={signed(periodic.sinceInceptionAnnualised)}
          hint={
            periodic.sinceInceptionAnnualised === null ? 'Under 30 days of history' : 'Compounded'
          }
        />
      </div>

      <div
        className={`mt-5 grid gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] ${PERIODIC_BODY}`}
      >
        <div className="@container min-w-0">
          <table className="w-full text-[13px] tabular-nums">
            <thead>
              <tr className="border-b border-rule text-left text-[12px] text-muted">
                <th scope="col" className="py-2 pr-3 font-normal whitespace-nowrap">
                  Period
                </th>
                <th scope="col" className="py-2 pr-3 text-right font-normal whitespace-nowrap">
                  Product
                </th>
                {benchmark ? (
                  <>
                    <th scope="col" className="py-2 pr-3 text-right font-normal whitespace-nowrap">
                      {benchmark.label}
                      {benchBehind ? (
                        <span className="block text-[11px] text-faint">
                          to {date(benchmark.asOf!, { year: undefined })}
                        </span>
                      ) : null}
                    </th>
                    <th scope="col" className="py-2 text-right font-normal whitespace-nowrap">
                      Difference
                    </th>
                  </>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {ROWS.map(({ key, label: fixed }) => {
                const label =
                  key === 'sinceInception' && recordOnly ? 'Since first reading' : fixed;
                const p = periodic[key];
                const b = benchmark?.periodic[key] ?? null;
                return (
                  <tr key={key} className="border-b border-rule last:border-0">
                    <th scope="row" className="py-2.5 pr-3 text-left font-normal text-ink">
                      {label}
                      <span className="block text-[12px] text-faint">{span(p)}</span>
                    </th>
                    <td className="py-2.5 pr-3 text-right font-mono whitespace-nowrap text-ink">
                      {signed(p?.ret)}
                    </td>
                    {benchmark ? (
                      <>
                        <td className="py-2.5 pr-3 text-right font-mono whitespace-nowrap text-muted">
                          {signed(b?.ret)}
                        </td>
                        <td className="py-2.5 text-right font-mono whitespace-nowrap text-ink">
                          {pp(p?.ret, b?.ret)}
                        </td>
                      </>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="min-w-0">
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
            <span className="inline-flex items-center gap-1.5">
              <i className="size-2 rounded-full" style={{ background: COLOR.product }} />
              Product
            </span>
            {benchmark ? (
              <span className="inline-flex items-center gap-1.5">
                <i className="size-2 rounded-full" style={{ background: COLOR.bench }} />
                {benchmark.label}
              </span>
            ) : null}
          </div>
          <ul className="mt-3 space-y-3">
            {bars.map((b, bi) => (
              <li
                key={b.label}
                className="grid grid-cols-[72px_minmax(0,1fr)] items-center gap-3 sm:grid-cols-[84px_minmax(0,1fr)]"
              >
                <span className="text-[12px] text-muted">{b.label}</span>
                <div
                  role="img"
                  aria-label={`${b.label}: product ${signed(b.product)}${benchmark ? `, ${benchmark.label} ${signed(b.bench)}` : ''}`}
                  className="relative h-[22px]"
                >
                  <span className="absolute inset-y-0 w-px bg-rule" style={{ left: `${zero}%` }} />
                  {(
                    [
                      ['product', b.product, 0],
                      ['bench', benchmark ? b.bench : null, 12],
                    ] as const
                  ).map(([k, v, top]) =>
                    v === null ? (
                      k === 'product' || benchmark ? (
                        <span
                          key={k}
                          className="absolute h-2.5 border-b border-dashed border-rule"
                          style={{ top, left: `${zero}%`, width: '24px' }}
                          title="No data"
                        />
                      ) : null
                    ) : (
                      <span
                        key={k}
                        title={signed(v)}
                        className={`anim-grow-x absolute h-2.5 ${v >= 0 ? 'rounded-r-[3px]' : 'from-right rounded-l-[3px]'}`}
                        style={{
                          top,
                          background: COLOR[k],
                          ...x(v),
                          ['--at' as string]: `${100 + Math.min(bi, 8) * 50 + (k === 'bench' ? 60 : 0)}ms`,
                        }}
                      />
                    ),
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <MethodNote
        summary={`APY is compounded over the days actually elapsed.${benchmark ? ' Differences against SOFR are in percentage points.' : ''}`}
        title="How returns by period are measured"
        items={[
          {
            label: 'Windows',
            text: `Each APY window ends on the last ${measure} observation and starts the stated number of days earlier, then annualises. The headline Net APY uses the same 30-day window for Midas products.`,
          },
          {
            label: 'Formula',
            text: `(end ${measure} / start ${measure})^(365 / elapsed days) − 1, using the days actually elapsed between the two observations. It is not the SEC 7-day yield of US money-market funds.`,
          },
          {
            label: 'Missing data',
            text: 'Each window starts at the latest observation on or before the calendar date, within 3 days; otherwise the cell is empty.',
          },
          ...(benchmark
            ? [
                {
                  label: 'SOFR',
                  text: `Compounded daily on act/360 from the published overnight rate. SOFR is published the next business day, so its windows end on its newest rate${benchBehind ? ` (${date(benchmark.asOf!)})` : ''} and run the same calendar length; the difference compares windows that can end a few days apart.`,
                },
              ]
            : []),
        ]}
      />
    </Card>
  );
}
