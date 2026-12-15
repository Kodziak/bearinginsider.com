'use client';

import { useMemo, useState, type PointerEvent } from 'react';
import { signed } from '@/lib/format';

type Point = { day: number; v: number };
const RANGES = { '7D': 7, '30D': 30, '90D': 90, '1Y': 365, All: Infinity } as const;
type Range = keyof typeof RANGES;
const DEFAULT_RANGES: Range[] = ['7D', '30D', '90D', '1Y', 'All'];

const W = 1000;
const H = 280;

type Kind = 'usd' | 'price' | 'return' | 'units';

/** Compact amount of asset units: 1.2M, 340K, 12.5. Fewer digits for large numbers. */
function formatUnits(v: number, unit: string) {
  const a = Math.abs(v);
  const n =
    a >= 1e9
      ? `${(v / 1e9).toFixed(2)}B`
      : a >= 1e6
        ? `${(v / 1e6).toFixed(2)}M`
        : a >= 1e3
          ? `${(v / 1e3).toFixed(1)}K`
          : a >= 100
            ? v.toFixed(0)
            : v.toFixed(2);
  return unit ? `${n} ${unit}` : n;
}

function formatValue(v: number, kind: Kind, digits = 1, unit = '') {
  if (kind === 'units') return formatUnits(v, unit);
  if (kind === 'return') return signed(v, digits, '%');
  if (kind === 'price') return v.toFixed(4);
  if (Math.abs(v) >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (Math.abs(v) >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  return `$${Math.round(v).toLocaleString('en-US')}`;
}

const fmtDay = (day: number, withYear = false) =>
  new Date(day).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(withYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  });

type Plotted = Point & {
  /** Not an observation: the last known value carried to the window start or to now. */
  carried?: boolean;
  /** For a carried value: the day it was actually observed. */
  from?: number;
};

const DAY = 86_400_000;

/**
 * The points to draw for a range, on a time axis from `start` to `end`.
 * Values are observations (a NAV update, a day with deposits). Between two observations the last
 * value holds, so the line is drawn as steps, never interpolated. A value carried in from before the
 * window, or forward to now, is marked `carried` and drawn dashed.
 */
export function windowOf(points: Point[], range: Range, now: number) {
  if (points.length === 0) return null;
  const sorted = points.toSorted((a, b) => a.day - b.day);
  const first = sorted[0]!;
  const last = sorted.at(-1)!;
  const start = range === 'All' ? first.day : now - RANGES[range] * DAY;
  const end = Math.max(now, last.day);
  const inside: Plotted[] = sorted.filter((p) => p.day >= start);
  const before = sorted.findLast((p) => p.day < start);
  const out: Plotted[] = before
    ? [{ day: start, v: before.v, carried: true, from: before.day }, ...inside]
    : inside;
  if (out.length === 0) return null;
  if (end - last.day > DAY) out.push({ day: end, v: last.v, carried: true, from: last.day });
  if (out.length < 2) return null;
  return { start: out[0]!.day, end, data: out, lastObserved: last.day };
}

/**
 * Area chart with range tabs and a hover crosshair. The header (big number + change)
 * is rendered by the parent so it can stay a server component; this owns only the plot.
 * The x axis is time, so uneven gaps between observations stay visible.
 */
export function AreaChart({
  points,
  kind,
  unit,
  now,
  defaultRange = '90D',
  ranges = DEFAULT_RANGES,
  height = H,
  benchmark,
  seriesLabel = 'Vault',
  markers = [],
}: {
  /** Events drawn as numbered pins on the time axis, with a legend under the chart. */
  markers?: { day: number; label: string }[];
  points: Point[];
  kind: Kind;
  /** Symbol shown after the amount when kind is 'units'. */
  unit?: string;
  /**
   * A level series (index, 1 at its start) drawn dashed in ink. With it, both lines are shown as
   * cumulative return in percent since the start of the selected range.
   */
  benchmark?: { label: string; points: Point[] };
  seriesLabel?: string;
  /** Server render time, so the range cutoff is stable across server and client. */
  now: number;
  defaultRange?: Range;
  ranges?: Range[];
  height?: number;
}) {
  const [range, setRange] = useState<Range>(defaultRange);
  const [hover, setHover] = useState<number | null>(null);

  const moveHover = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setHover(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)));
  };

  const win = useMemo(() => windowOf(points, range, now), [points, range, now]);

  const tabs = (
    <div className="mb-3 flex justify-end">
      <div className="inline-flex rounded-full bg-tile p-1 font-mono text-[12px]">
        {ranges.map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => {
              setRange(r);
              setHover(null);
            }}
            className={`min-h-11 rounded-full px-3.5 py-1 transition-[color,background-color,border-color,translate,scale] duration-150 active:scale-[0.96] lg:min-h-0 lg:px-3 ${
              r === range ? 'border border-rule bg-surface text-ink' : 'text-muted hover:text-ink'
            }`}
          >
            {r}
          </button>
        ))}
      </div>
    </div>
  );

  if (!win) {
    return (
      <div>
        {tabs}
        <div
          className="flex items-center justify-center rounded-2xl border border-dashed border-rule text-[13px] text-faint"
          style={{ height }}
        >
          Not enough history yet for this range.
        </div>
      </div>
    );
  }

  const { start, end, lastObserved } = win;
  const compare = Boolean(benchmark) && kind === 'return';
  const base0 = win.data[0]!.v;
  const data: Plotted[] = compare
    ? win.data.map((d) => ({ ...d, v: (d.v / base0 - 1) * 100 }))
    : win.data;
  let bench: Point[] = [];
  if (compare && benchmark) {
    // The benchmark must reach back to the window start, or the two lines would not span the same time.
    const b0 = benchmark.points.findLast((p) => p.day <= start);
    if (b0) {
      bench = benchmark.points
        .filter((p) => p.day >= start && p.day <= end)
        .map((p) => ({ day: p.day, v: (p.v / b0.v - 1) * 100 }));
    }
  }
  const values = [...data.map((d) => d.v), ...bench.map((d) => d.v)];
  let min = Math.min(...values);
  let max = Math.max(...values);
  const pad = (max - min) * 0.08 || Math.abs(max) * 0.01 || 1;
  // A total that is never negative is not drawn below zero by the padding.
  const nonNegative = (kind === 'usd' || kind === 'units') && min >= 0;
  min = nonNegative ? Math.max(0, min - pad) : min - pad;
  max += pad;
  const x = (day: number) => ((day - start) / Math.max(1, end - start)) * W;
  const y = (v: number) => height - ((v - min) / (max - min)) * height;

  // Step path: hold each value until the next point. Observed and carried parts are separate paths.
  const seg = (from: number, to: number) => {
    let d = `M${x(data[from]!.day).toFixed(1)} ${y(data[from]!.v).toFixed(1)}`;
    for (let i = from + 1; i <= to; i++) {
      d += ` H${x(data[i]!.day).toFixed(1)} V${y(data[i]!.v).toFixed(1)}`;
    }
    return d;
  };
  const firstObs = data.findIndex((d) => !d.carried);
  const lastObs = data.findLastIndex((d) => !d.carried);
  const solid = firstObs >= 0 && lastObs > firstObs ? seg(firstObs, lastObs) : '';
  const headDash = firstObs > 0 ? seg(0, firstObs) : '';
  const tailDash = lastObs >= 0 && lastObs < data.length - 1 ? seg(lastObs, data.length - 1) : '';
  const full = seg(0, data.length - 1);
  const area = `${full} L${W} ${height} L0 ${height} Z`;
  const benchPath = bench.length
    ? bench.map((p, i) => `${i ? 'L' : 'M'}${x(p.day).toFixed(1)} ${y(p.v).toFixed(1)}`).join(' ')
    : '';
  const benchLast = bench.at(-1);
  const vaultLast = data.at(-1)!;
  let ticks = [0, 1, 2, 3].map((t) => max - ((max - min) * t) / 3);
  if (compare) {
    const raw = (max - min) / 3;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = ([1, 2, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
    ticks = [];
    for (let t = Math.floor(max / step) * step; t >= min; t -= step) ticks.push(t);
  }
  // A short series moves by tenths of a percent: whole-percent ticks would all read 0%.
  const axisDigits = !compare ? 1 : max - min < 1 ? 2 : max - min < 5 ? 1 : 0;
  const benchMissing = compare && benchmark !== undefined && bench.length === 0;
  const labels = [0, 0.25, 0.5, 0.75, 1].map((t) => start + t * (end - start));
  // Hover shows the value in force at that moment: the last point at or before it.
  const hoverDay = hover === null ? null : start + hover * (end - start);
  const active = hoverDay === null ? null : (data.findLast((d) => d.day <= hoverDay) ?? data[0]!);
  const benchActive =
    hoverDay === null ? null : (bench.findLast((d) => d.day <= hoverDay) ?? bench[0] ?? null);
  const staleDays = Math.floor((now - lastObserved) / DAY);
  const pins = markers
    .filter((mk) => mk.day >= start && mk.day <= end)
    .toSorted((a, b) => a.day - b.day)
    .map((mk, i) => ({ ...mk, n: i + 1 }));

  return (
    <div>
      {tabs}
      <div className="flex gap-3">
        <div className="relative min-w-0 flex-1">
          <svg
            viewBox={`0 0 ${W} ${height}`}
            preserveAspectRatio="none"
            className="anim-sweep block w-full touch-pan-y"
            style={{ height }}
            onPointerLeave={(e) => {
              if (e.pointerType === 'mouse') setHover(null);
            }}
            onPointerDown={moveHover}
            onPointerMove={moveHover}
          >
            <defs>
              <linearGradient id="area-fill" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="var(--color-accent)" stopOpacity={0.16} />
                <stop offset="100%" stopColor="var(--color-accent)" stopOpacity={0} />
              </linearGradient>
            </defs>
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
            {compare ? null : <path d={area} fill="url(#area-fill)" />}
            {[headDash, tailDash].map((d, i) =>
              d ? (
                <path
                  key={i}
                  d={d}
                  fill="none"
                  stroke="var(--color-accent)"
                  strokeOpacity={0.55}
                  strokeWidth={1.5}
                  strokeDasharray="5 4"
                  vectorEffect="non-scaling-stroke"
                />
              ) : null,
            )}
            {solid ? (
              <path
                d={solid}
                fill="none"
                stroke="var(--color-accent)"
                strokeWidth={1.75}
                vectorEffect="non-scaling-stroke"
                strokeLinejoin="round"
              />
            ) : null}
            {benchPath ? (
              <path
                d={benchPath}
                fill="none"
                stroke="var(--color-muted)"
                strokeWidth={1.25}
                strokeDasharray="4 3"
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
            {pins.map((pn) => (
              <line
                key={pn.n}
                x1={x(pn.day)}
                x2={x(pn.day)}
                y1={0}
                y2={height}
                stroke="var(--color-stale)"
                strokeOpacity={0.6}
                strokeDasharray="3 3"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {hoverDay !== null ? (
              <line
                x1={x(hoverDay)}
                x2={x(hoverDay)}
                y1={0}
                y2={height}
                stroke="var(--color-faint)"
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
          </svg>
          {pins.map((pn) => (
            <span
              key={pn.n}
              aria-hidden
              title={pn.label}
              className="pointer-events-none absolute top-0 inline-flex size-4 -translate-x-1/2 items-center justify-center rounded-full bg-stale font-mono text-[10px] text-white"
              style={{ left: `${(x(pn.day) / W) * 100}%` }}
            >
              {pn.n}
            </span>
          ))}
          {active && hoverDay !== null ? (
            <div
              className="pointer-events-none absolute rounded-xl border border-rule bg-surface px-3 py-2 font-mono text-[12px] text-ink shadow-[0_8px_24px_rgb(20_21_23/0.10)] transition-opacity duration-100 starting:opacity-0"
              style={{
                left: `min(max(${(x(hoverDay) / W) * 100}% - 70px, 0px), calc(100% - 180px))`,
                top: Math.max(0, y(active.v) - 64),
              }}
            >
              <div className="text-muted">{fmtDay(hoverDay, true)}</div>
              <div>
                {compare ? `${seriesLabel} ` : ''}
                {formatValue(active.v, kind, 2, unit)}
              </div>
              {compare && benchActive && benchmark ? (
                <div className="text-muted">
                  {benchmark.label} {formatValue(benchActive.v, kind, 2, unit)}
                </div>
              ) : null}
              {active.carried ? (
                <div className="text-faint">
                  last update {fmtDay(active.from ?? active.day, true)}
                </div>
              ) : null}
            </div>
          ) : null}
          {compare && benchLast && benchmark ? (
            <>
              <EndLabel
                top={y(vaultLast.v)}
                other={y(benchLast.v)}
                className="text-accent"
                text={`${seriesLabel} ${formatValue(vaultLast.v, kind, 2, unit)}`}
              />
              <EndLabel
                top={y(benchLast.v)}
                other={y(vaultLast.v)}
                className="text-muted"
                text={`${benchmark.label} ${formatValue(benchLast.v, kind, 2, unit)}`}
              />
            </>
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
          className="relative w-11 shrink-0 font-mono text-[11px] text-faint sm:w-12"
          style={{ height }}
        >
          {ticks.map((t, i) => (
            <span
              key={i}
              className="absolute left-0 whitespace-nowrap"
              style={{
                top: compare ? y(t) : i === 0 ? 0 : i === ticks.length - 1 ? height : y(t),
                transform: compare
                  ? 'translateY(-50%)'
                  : i === 0
                    ? 'none'
                    : i === ticks.length - 1
                      ? 'translateY(-100%)'
                      : 'translateY(-50%)',
              }}
            >
              {formatValue(t, kind, axisDigits)}
            </span>
          ))}
        </div>
      </div>
      {pins.length ? (
        <ol className="mt-3 flex flex-col gap-1 text-[12px] text-muted">
          {pins.map((pn) => (
            <li key={pn.n} className="flex items-start gap-2">
              <span className="mt-px inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-stale font-mono text-[10px] text-white">
                {pn.n}
              </span>
              <span>
                {fmtDay(pn.day, true)}: {pn.label}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
      {benchMissing && benchmark ? (
        <p className="mt-3 text-[13px] text-muted">
          {benchmark.label} history is stored from {fmtDay(benchmark.points[0]?.day ?? start, true)}
          , which is after this range starts, so no comparison line is drawn.
        </p>
      ) : null}
      {staleDays > 7 ? (
        <p className="mt-3 text-[13px] text-muted">
          Last update {fmtDay(lastObserved, true)}, {staleDays} days ago. The dashed line carries
          that value forward; nothing has been reported since.
        </p>
      ) : null}
    </div>
  );
}

/** Line-end label: above its line, or below when the other line is just above it. */
function EndLabel({
  top,
  other,
  text,
  className,
}: {
  top: number;
  other: number;
  text: string;
  className: string;
}) {
  const below = Math.abs(top - other) < 20 && top >= other;
  return (
    <span
      className={`anim-pop pointer-events-none absolute right-1 rounded-full bg-surface/85 px-1.5 font-mono text-[12px] font-medium ${className}`}
      style={{ top: below ? top + 4 : top - 22, ['--at' as string]: '1050ms' }}
    >
      {text}
    </span>
  );
}
