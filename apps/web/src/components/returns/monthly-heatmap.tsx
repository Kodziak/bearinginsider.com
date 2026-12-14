import { MethodNote } from '@/components/method-note';
import { Card, CardHeader } from '@/components/ui';
import { date } from '@/lib/format';
import type { MonthReturn } from '@bearing/core';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const HEATMAP_BODY = 'min-h-[196px]';

function signed(r: number): string {
  const v = (Math.abs(r) * 100).toFixed(2);
  if (Number(v) === 0) return '0.00%';
  return `${r < 0 ? '−' : '+'}${v}%`;
}

/** The same figure for narrow cards: one decimal (none from 10%), no percent sign. */
function compact(r: number): string {
  const p = Math.abs(r) * 100;
  const v = p.toFixed(p < 10 ? 1 : 0);
  if (Number(v) === 0) return '0';
  return `${r < 0 ? '−' : '+'}${v}`;
}

/** Two decimals, no percent sign, for mid-width cards. */
function plain(r: number): string {
  return signed(r).replace('%', '');
}

/** Diverging around zero: blue for gains, amber for losses, neutral at zero. Text carries the sign too. */
function fill(r: number, scale: number): string {
  if (r === 0) return 'var(--color-canvas)';
  const mix = 10 + Math.min(1, Math.abs(r) / scale) * 50;
  const hue = r > 0 ? 'var(--color-series)' : 'var(--color-stale)';
  return `color-mix(in oklab, ${hue} ${mix.toFixed(0)}%, var(--color-surface))`;
}

export function MonthlyHeatmap({
  months,
  asOf,
  measure = 'NAV',
}: {
  months: MonthReturn[];
  asOf: number;
  measure?: 'NAV' | 'share price';
}) {
  const byKey = new Map(months.map((m) => [`${m.year}-${m.month}`, m]));
  const first = months[0];
  const last = months.at(-1);
  const years =
    first && last
      ? Array.from({ length: last.year - first.year + 1 }, (_, i) => last.year - i)
      : [];
  const scale = Math.max(0.005, ...months.map((m) => Math.abs(m.ret ?? 0)));
  const hasPartial = months.some((m) => m.partial);

  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Monthly returns"
        subtitle={`Change in ${measure} per calendar month, UTC. Empty cells have no data.`}
      />
      {/* No sideways scroll: month headers shrink to one letter and figures to fewer decimals (and no % sign) as the card narrows. */}
      <div className={`@container mt-5 ${HEATMAP_BODY}`}>
        <table className="w-full table-fixed border-separate border-spacing-px text-[9px] tabular-nums @min-[480px]:border-spacing-[2px] @min-[480px]:text-[10px] @min-[760px]:text-[12px]">
          <caption className="sr-only">Monthly returns by year</caption>
          <thead>
            <tr>
              <th scope="col" className="w-8 @min-[480px]:w-10 @min-[760px]:w-12" />
              {MONTHS.map((m) => (
                <th
                  key={m}
                  scope="col"
                  className="h-6 text-center text-[10px] font-normal text-muted @min-[480px]:text-left @min-[760px]:text-[12px]"
                >
                  <span className="@min-[480px]:hidden">{m[0]}</span>
                  <span className="hidden @min-[480px]:inline">{m}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {years.map((y) => (
              <tr key={y}>
                <th
                  scope="row"
                  className="pr-1 text-left font-mono text-[10px] font-normal text-muted @min-[760px]:pr-2 @min-[760px]:text-[12px]"
                >
                  {y}
                </th>
                {MONTHS.map((name, i) => {
                  const m = byKey.get(`${y}-${i + 1}`);
                  if (!m) return <td key={name} className="h-9" />;
                  if (m.ret === null) {
                    return (
                      <td
                        key={name}
                        title={`${name} ${y}: no observation to measure from`}
                        className="h-9 rounded-sm border border-dashed border-rule text-center text-faint @min-[480px]:rounded-lg"
                      >
                        —{m.partial ? '*' : ''}
                      </td>
                    );
                  }
                  const title = `${name} ${y}: ${signed(m.ret)}, ${date(m.fromT!)} to ${date(m.toT!)}${m.partial ? ' (partial month)' : ''}`;
                  return (
                    <td
                      key={name}
                      title={title}
                      className="anim-fade h-9 rounded-sm px-0 text-center text-ink @min-[480px]:rounded-lg @min-[480px]:px-0.5 @min-[760px]:px-1.5 @min-[760px]:text-left"
                      style={{
                        background: fill(m.ret, scale),
                        ['--at' as string]: `${100 + i * 35}ms`,
                      }}
                    >
                      <span className="@min-[480px]:hidden">{compact(m.ret)}</span>
                      <span className="hidden @min-[480px]:inline @min-[760px]:hidden">
                        {plain(m.ret)}
                      </span>
                      <span className="hidden @min-[760px]:inline">{signed(m.ret)}</span>
                      {m.partial ? <span aria-label="partial month">*</span> : null}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <MethodNote
        summary={`${hasPartial ? '* Partial month. ' : ''}Change per calendar month, not annualised.`}
        title="How monthly returns are measured"
        items={[
          {
            label: 'Month',
            text: 'Each month runs from the last observation of the previous month to the last observation of the month.',
          },
          ...(hasPartial
            ? [
                {
                  label: 'Partial month',
                  text: `The first month runs from the first ${measure} observation${first?.fromT ? ` (${date(first.fromT)})` : ''}, the current month to the latest one (${date(asOf)}).`,
                },
              ]
            : []),
          {
            label: 'Gaps',
            text: 'A month whose previous month has no observation is left blank rather than measured from further back. Nothing is interpolated.',
          },
        ]}
      />
    </Card>
  );
}
