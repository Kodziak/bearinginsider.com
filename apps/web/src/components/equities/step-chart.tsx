'use client';

import { useState, type PointerEvent } from 'react';

export interface StepPoint {
  /** ms since epoch. */
  t: number;
  v: number;
}

const W = 1000;
const H = 240;
const f = (n: number) => n.toFixed(1);

const fmtDay = (t: number, year = false) =>
  new Date(t).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(year ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  });

/**
 * One value held between samples (a step line) on a time axis. Pine, because it is this token's
 * own series. Hover or touch shows the value at that moment. `format` formats axis labels and the
 * tooltip; `min` is how many points are needed before anything is drawn.
 */
export function StepChart({
  points,
  format,
  ariaLabel,
  emptyText,
  min = 2,
  holdMs = 0,
  minRange = 0,
}: {
  points: StepPoint[];
  format: (v: number) => string;
  ariaLabel: string;
  emptyText: string;
  min?: number;
  /** How long the last sample holds, so the newest value is a segment and not a line on the edge. */
  holdMs?: number;
  /** Smallest value range on the y axis, so tiny moves do not fill the chart's height. */
  minRange?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < min) {
    return (
      <div
        className="flex items-center justify-center rounded-2xl border border-dashed border-rule px-4 text-center text-[13px] text-faint"
        style={{ height: H }}
      >
        {emptyText}
      </div>
    );
  }
  const start = points[0]!.t;
  const end = points.at(-1)!.t + holdMs;
  const span = Math.max(1, end - start);
  const lo = Math.min(...points.map((p) => p.v));
  const hi = Math.max(...points.map((p) => p.v));
  const pad = hi === lo ? Math.abs(hi) * 0.01 || 0.5 : (hi - lo) * 0.15;
  const mid = (lo + hi) / 2;
  const half = Math.max((hi - lo) / 2 + pad, minRange / 2);
  // Round the axis to a 1/2/2.5/5 step so its labels are round numbers.
  const raw = (2 * half) / 3;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
  const yMin = Math.floor((mid - half) / step) * step;
  const yMax = Math.ceil((mid + half) / step) * step;
  const x = (t: number) => ((t - start) / span) * W;
  const y = (v: number) => H - ((v - yMin) / (yMax - yMin)) * H;

  let d = `M${f(x(points[0]!.t))} ${f(y(points[0]!.v))}`;
  for (let i = 1; i < points.length; i++) {
    d += ` H${f(x(points[i]!.t))} V${f(y(points[i]!.v))}`;
  }
  if (holdMs > 0) d += ` H${f(x(end))}`;
  const ticks = Array.from(
    { length: Math.round((yMax - yMin) / step) + 1 },
    (_, i) => yMax - i * step,
  );
  // A few days: label the samples themselves, or quarter marks would repeat the same date.
  const labels =
    points.length <= 5
      ? points.map((p) => p.t)
      : [0, 0.25, 0.5, 0.75, 1].map((q) => start + q * span);
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setHover(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)));
  };
  const hoverT = hover === null ? null : start + hover * span;
  const active = hoverT === null ? null : (points.findLast((p) => p.t <= hoverT) ?? points[0]!);

  return (
    <div className="flex gap-3">
      <div className="relative min-w-0 flex-1">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={ariaLabel}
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
          <path
            d={d}
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth={2}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          {hoverT !== null ? (
            <line
              x1={x(hoverT)}
              x2={x(hoverT)}
              y1={0}
              y2={H}
              stroke="var(--color-ink)"
              strokeOpacity={0.5}
              vectorEffect="non-scaling-stroke"
            />
          ) : null}
        </svg>
        {active && hoverT !== null ? (
          <div
            className="pointer-events-none absolute top-1 rounded-xl border border-rule bg-surface px-3 py-2 font-mono text-[12px] text-ink shadow-[0_8px_24px_rgb(20_21_23/0.10)]"
            style={{
              left: `min(max(${(x(hoverT) / W) * 100}% - 70px, 0px), calc(100% - 150px))`,
            }}
          >
            <div className="text-muted">{fmtDay(Math.min(hoverT, end), true)}</div>
            <div className="whitespace-nowrap">{format(active.v)}</div>
          </div>
        ) : null}
        {points.length <= 5 ? (
          // Each day's label starts where its segment starts.
          <div className="relative mt-2 h-4 font-mono text-[11px] text-faint">
            {labels.map((t) => (
              <span
                key={t}
                className="absolute top-0 whitespace-nowrap"
                style={{ left: `min(${(x(t) / W) * 100}%, calc(100% - 3.5em))` }}
              >
                {fmtDay(t)}
              </span>
            ))}
          </div>
        ) : (
          <div className="mt-2 flex justify-between font-mono text-[11px] text-faint">
            {labels.map((t, i) => (
              <span key={i} className={i % 2 === 1 ? 'hidden sm:inline' : undefined}>
                {/* Past a year the month alone is ambiguous. */}
                {fmtDay(t, span > 300 * 86_400_000)}
              </span>
            ))}
          </div>
        )}
      </div>
      <div
        className="relative w-14 shrink-0 font-mono text-[11px] text-faint"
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
            {format(t)}
          </span>
        ))}
      </div>
    </div>
  );
}
