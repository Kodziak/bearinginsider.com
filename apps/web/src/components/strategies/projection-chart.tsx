'use client';

import { useState, type PointerEvent } from 'react';

const W = 1000;
const H = 220;
const DAYS = 365;
const STEP = 5;
const MARKS = [0, 30, 90, 180, 365];

/** Net value over the year ahead at constant rates: one line, with the day under the pointer read out. */
export function ProjectionChart({
  valueAt,
  format,
  label,
}: {
  valueAt: (day: number) => number;
  format: (v: number) => string;
  label: string;
}) {
  const [day, setDay] = useState<number | null>(null);
  const points = Array.from({ length: DAYS / STEP + 1 }, (_, i) => ({
    d: i * STEP,
    v: valueAt(i * STEP),
  }));
  const values = points.map((p) => p.v);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  // A flat plan draws a line through the middle rather than noise blown up to full height.
  const span = Math.max(hi - lo, Math.abs(hi) * 0.002, 1e-9);
  const base = (hi + lo) / 2 - span / 2;
  const x = (d: number) => (d / DAYS) * W;
  const y = (v: number) => H - 16 - ((v - base) / span) * (H - 40);
  const path = points
    .map((p, i) => `${i ? 'L' : 'M'}${x(p.d).toFixed(1)} ${y(p.v).toFixed(1)}`)
    .join('');
  const at = day ?? DAYS;
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setDay(Math.round(Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * DAYS));
  };
  return (
    <figure
      aria-label={`${label}: ${format(values[0]!)} at the start, ${format(values.at(-1)!)} after a year`}
    >
      <figcaption className="flex items-baseline justify-between gap-3 text-[13px] text-muted">
        <span>{label}</span>
        <span className="text-right tabular-nums">
          {at === 0 ? 'At the start' : `After ${at} days`}{' '}
          <span className="font-mono text-[14px] text-ink">{format(valueAt(at))}</span>
        </span>
      </figcaption>
      <div
        className="relative mt-3 h-[180px] touch-pan-y sm:h-[220px]"
        onPointerMove={move}
        onPointerDown={move}
        onPointerLeave={() => setDay(null)}
      >
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="absolute inset-0 size-full"
          aria-hidden
        >
          {MARKS.map((d) => (
            <line
              key={d}
              x1={x(d)}
              x2={x(d)}
              y1={0}
              y2={H}
              stroke="var(--color-rule)"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <line
            x1={0}
            x2={W}
            y1={y(values[0]!)}
            y2={y(values[0]!)}
            stroke="var(--color-s3)"
            strokeDasharray="4 4"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={path}
            fill="none"
            stroke="var(--color-ink)"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {day === null ? null : (
          <>
            <span
              aria-hidden
              className="absolute inset-y-0 w-px bg-s3"
              style={{ left: `${(day / DAYS) * 100}%` }}
            />
            <span
              aria-hidden
              className="absolute size-2.5 -translate-1/2 rounded-full border-2 border-surface bg-ink"
              style={{ left: `${(day / DAYS) * 100}%`, top: `${(y(valueAt(day)) / H) * 100}%` }}
            />
          </>
        )}
      </div>
      <div aria-hidden className="relative mt-2 h-4 text-[12px] text-muted tabular-nums">
        {MARKS.map((d) => (
          <span
            key={d}
            className={`absolute whitespace-nowrap ${d === 30 ? 'max-sm:hidden' : ''} ${d === 0 ? '' : d === DAYS ? '-translate-x-full' : '-translate-x-1/2'}`}
            style={{ left: `${(d / DAYS) * 100}%` }}
          >
            {d === 0 ? 'Start' : `${d}d`}
          </span>
        ))}
      </div>
    </figure>
  );
}
