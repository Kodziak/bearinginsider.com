'use client';

import { useState, type PointerEvent } from 'react';

export interface StackSeries {
  id: number;
  label: string;
  color: string;
}
export interface StackPoint {
  /** UTC midnight, ms. */
  day: number;
  /** series id -> tokens */
  v: Record<number, number>;
}

const W = 1000;
const H = 260;

const f = (n: number) => n.toFixed(1);

const units = (v: number) =>
  v >= 1e9
    ? `${(v / 1e9).toFixed(2)}B`
    : v >= 1e6
      ? `${(v / 1e6).toFixed(2)}M`
      : v >= 1e3
        ? `${(v / 1e3).toFixed(1)}K`
        : v >= 100
          ? v.toFixed(0)
          : v.toFixed(2);

const fmtDay = (day: number, year = false) =>
  new Date(day).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(year ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  });

/**
 * Stacked area of tokens held outside Backed's listed system wallets, one band per tracked chain.
 * Time axis, values held between samples (step), hover shows every chain at that day.
 */
export function SupplyStack({
  points,
  series,
  symbol,
}: {
  points: StackPoint[];
  series: StackSeries[];
  symbol: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < 2) {
    return (
      <div
        className="flex items-center justify-center rounded-2xl border border-dashed border-rule px-4 text-center text-[13px] text-faint"
        style={{ height: H }}
      >
        Not enough history yet. Supply is sampled hourly; the chart appears once two days exist.
      </div>
    );
  }
  const start = points[0]!.day;
  const end = points.at(-1)!.day;
  const span = Math.max(1, end - start);
  const totals = points.map((p) => series.reduce((s, c) => s + (p.v[c.id] ?? 0), 0));
  const max = Math.max(...totals, 1) * 1.06;
  const x = (day: number) => ((day - start) / span) * W;
  const y = (v: number) => H - (v / max) * H;

  // Cumulative bottoms and tops per point, series by series in the given order.
  const bands = series.map((c, si) => {
    const lower = (p: StackPoint) => series.slice(0, si).reduce((s, d) => s + (p.v[d.id] ?? 0), 0);
    const top = points.map((p) => lower(p) + (p.v[c.id] ?? 0));
    const bottom = points.map((p) => lower(p));
    let d = `M${f(x(points[0]!.day))} ${f(y(top[0]!))}`;
    for (let i = 1; i < points.length; i++) d += ` H${f(x(points[i]!.day))} V${f(y(top[i]!))}`;
    const n = points.length - 1;
    d += ` V${f(y(bottom[n]!))}`;
    for (let i = n - 1; i >= 0; i--) d += ` V${f(y(bottom[i]!))} H${f(x(points[i]!.day))}`;
    return { c, d: `${d} Z`, has: top.some((t, i) => t > bottom[i]!) };
  });

  const ticks = [0, 1, 2, 3].map((t) => (max * (3 - t)) / 3);
  // Quarter marks repeat the same date on a span of a few days: label the days themselves then.
  const labels =
    points.length <= 5
      ? points.map((p) => p.day)
      : [0, 0.25, 0.5, 0.75, 1].map((t) => start + t * span);
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setHover(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)));
  };
  const hoverDay = hover === null ? null : start + hover * span;
  const active =
    hoverDay === null ? null : (points.findLast((p) => p.day <= hoverDay) ?? points[0]!);

  return (
    <div>
      <div className="flex gap-3">
        <div className="relative min-w-0 flex-1">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            role="img"
            aria-label={`Supply of ${symbol} outside Backed's listed system wallets, by chain, last 90 days`}
            className="block w-full touch-pan-y"
            style={{ height: H }}
            onPointerLeave={(e) => {
              if (e.pointerType === 'mouse') setHover(null);
            }}
            onPointerDown={move}
            onPointerMove={move}
          >
            {ticks.map((t, i) => (
              <line
                key={i}
                x1={0}
                x2={W}
                y1={y(t)}
                y2={y(t)}
                stroke="var(--color-rule)"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {bands.map((b) =>
              b.has ? (
                <path
                  key={b.c.id}
                  d={b.d}
                  fill={b.c.color}
                  fillOpacity={0.9}
                  stroke="var(--color-surface)"
                  strokeWidth={1}
                  vectorEffect="non-scaling-stroke"
                />
              ) : null,
            )}
            {hoverDay !== null ? (
              <line
                x1={x(hoverDay)}
                x2={x(hoverDay)}
                y1={0}
                y2={H}
                stroke="var(--color-ink)"
                strokeOpacity={0.5}
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
          </svg>
          {active && hoverDay !== null ? (
            <div
              className="pointer-events-none absolute top-1 rounded-xl border border-rule bg-surface px-3 py-2 font-mono text-[12px] text-ink shadow-[0_8px_24px_rgb(20_21_23/0.10)]"
              style={{
                left: `min(max(${(x(hoverDay) / W) * 100}% - 80px, 0px), calc(100% - 190px))`,
              }}
            >
              <div className="text-muted">{fmtDay(active.day, true)}</div>
              {series
                .filter((c) => (active.v[c.id] ?? 0) > 0)
                .map((c) => (
                  <div key={c.id} className="flex items-center gap-2 whitespace-nowrap">
                    <span
                      aria-hidden
                      className="size-2 shrink-0 rounded-full"
                      style={{ background: c.color }}
                    />
                    {c.label} {units(active.v[c.id] ?? 0)}
                  </div>
                ))}
              <div className="mt-0.5 border-t border-rule pt-0.5 text-muted">
                Total {units(series.reduce((s, c) => s + (active.v[c.id] ?? 0), 0))} {symbol}
              </div>
            </div>
          ) : null}
          <div className="mt-2 flex justify-between font-mono text-[11px] text-faint">
            {labels.map((d, i) => (
              <span key={i} className={i % 2 === 1 ? 'hidden sm:inline' : undefined}>
                {fmtDay(d)}
              </span>
            ))}
          </div>
        </div>
        <div
          className="relative w-12 shrink-0 font-mono text-[11px] text-faint"
          style={{ height: H }}
        >
          {ticks.map((t, i) => (
            <span
              key={i}
              className="absolute left-0 whitespace-nowrap"
              style={{
                top: i === 0 ? 0 : i === ticks.length - 1 ? H : y(t),
                transform:
                  i === 0
                    ? 'none'
                    : i === ticks.length - 1
                      ? 'translateY(-100%)'
                      : 'translateY(-50%)',
              }}
            >
              {units(t)}
            </span>
          ))}
        </div>
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] text-muted">
        {series.map((c) => (
          <li key={c.id} className="flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-full" style={{ background: c.color }} />
            {c.label}
          </li>
        ))}
      </ul>
    </div>
  );
}
