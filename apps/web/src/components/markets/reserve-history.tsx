'use client';

import { useMemo, useState } from 'react';
import { fmtApy } from './format';

export interface HistoryPoint {
  /** ms since epoch. */
  t: number;
  supplyApy: number;
  borrowApy: number;
  utilization: number;
  suppliedUsd: number | null;
  borrowedUsd: number | null;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const RANGES = { '1W': 7 * DAY, '1M': 30 * DAY, '1Y': 365 * DAY, All: Infinity } as const;
type Range = keyof typeof RANGES;

const W = 1000;
const H = 220;
const MAX_POINTS = 320;
const INK = 'var(--color-ink)';
const PINE = 'var(--color-accent)';

type Kind = 'pct' | 'usd';
interface Series {
  label: string;
  color: string;
  pick: (p: HistoryPoint) => number | null;
}

const fmtUsd = (v: number) =>
  Math.abs(v) >= 1e9
    ? `$${(v / 1e9).toFixed(2)}B`
    : Math.abs(v) >= 1e6
      ? `$${(v / 1e6).toFixed(1)}M`
      : Math.abs(v) >= 1e3
        ? `$${(v / 1e3).toFixed(1)}K`
        : `$${Math.round(v).toLocaleString('en-US')}`;
const fmtPct = (v: number) => `${(v * 100).toFixed(v >= 0.995 || v === 0 ? 0 : 1)}%`;
const fmtVal = (v: number, kind: Kind, apy: boolean) =>
  kind === 'usd' ? fmtUsd(v) : apy ? fmtApy(v) : fmtPct(v);

const fmtDay = (t: number, withTime = false) =>
  new Date(t).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit', hour12: false } : { year: 'numeric' }),
    timeZone: 'UTC',
  }) + (withTime ? ' UTC' : '');

/** At most MAX_POINTS points: the last sample of each equal time bucket, plus the final point. */
function thin(points: HistoryPoint[]): HistoryPoint[] {
  if (points.length <= MAX_POINTS) return points;
  const step = points.length / MAX_POINTS;
  const out: HistoryPoint[] = [];
  for (let i = 0; i < MAX_POINTS; i++)
    out.push(points[Math.min(points.length - 1, Math.floor(i * step))]!);
  const last = points.at(-1)!;
  if (out.at(-1) !== last) out.push(last);
  return out;
}

/**
 * Three time-series charts of one reserve behind a shared range switcher: supply and borrow APY,
 * utilization against the optimal utilization, and supplied and borrowed in USD.
 * Lines are drawn through the stored samples (daily early on, hourly now); nothing is interpolated
 * between a gap, the time axis simply spans it.
 */
export function ReserveHistory({
  points,
  optimal,
  hideApy,
  now,
  tbill = null,
}: {
  /** 3M T-bill APY, drawn as a reference on the APY chart (USD reserves only). */
  tbill?: number | null;
  points: HistoryPoint[];
  /** Optimal utilization 0..1, drawn as a reference line; null when the rate model is unknown. */
  optimal: number | null;
  /** Reserves under the size floor: APY lines are not shown. */
  hideApy: boolean;
  now: number;
}) {
  const [range, setRange] = useState<Range>('1M');
  const [chart, setChart] = useState<'apy' | 'util' | 'size'>(hideApy ? 'util' : 'apy');
  const windowed = useMemo(() => {
    const start = now - RANGES[range];
    return thin(points.filter((p) => p.t >= start));
  }, [points, range, now]);

  const sized =
    'flex items-center justify-center rounded-2xl border border-dashed border-rule text-[13px] text-faint';

  if (points.length < 2) {
    return (
      <div className={sized} style={{ height: H }}>
        History starts when the first samples are stored.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Chart"
          className="inline-flex rounded-full bg-tile p-1 text-[13px]"
        >
          {(
            [
              ['apy', 'APY'],
              ['util', 'Utilization'],
              ['size', 'Supplied and borrowed'],
            ] as const
          )
            .filter(([k]) => !(hideApy && k === 'apy'))
            .map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={chart === k}
                onClick={() => setChart(k)}
                className={`min-h-11 rounded-full px-3.5 py-1 transition-[color,background-color,border-color,scale] duration-150 active:scale-[0.96] lg:min-h-0 lg:px-3 ${
                  chart === k
                    ? 'border border-rule bg-surface text-ink'
                    : 'border border-transparent text-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
        </div>
        <div className="inline-flex rounded-full bg-tile p-1 font-mono text-[12px]">
          {(Object.keys(RANGES) as Range[]).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              className={`min-h-11 rounded-full px-4 py-1 transition-[color,background-color,border-color,translate,scale] duration-150 active:scale-[0.96] lg:min-h-0 lg:px-3 ${
                r === range ? 'border border-rule bg-surface text-ink' : 'text-muted hover:text-ink'
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>
      {chart === 'apy' && !hideApy ? (
        <LineChart
          title="Supply and borrow APY"
          points={windowed}
          kind="pct"
          apy
          reference={tbill === null ? undefined : { label: '3M T-bill', value: tbill }}
          series={[
            { label: 'Borrow APY', color: INK, pick: (p) => p.borrowApy },
            { label: 'Supply APY', color: PINE, pick: (p) => p.supplyApy },
          ]}
        />
      ) : chart === 'util' ? (
        <LineChart
          title="Utilization"
          points={windowed}
          kind="pct"
          fixedMax={1}
          reference={optimal === null ? undefined : { label: 'Optimal', value: optimal }}
          series={[{ label: 'Utilization', color: INK, pick: (p) => p.utilization }]}
        />
      ) : (
        <LineChart
          title="Supplied and borrowed, USD"
          points={windowed}
          kind="usd"
          series={[
            { label: 'Supplied', color: PINE, pick: (p) => p.suppliedUsd },
            { label: 'Borrowed', color: INK, pick: (p) => p.borrowedUsd },
          ]}
        />
      )}
    </div>
  );
}

function LineChart({
  title,
  points,
  kind,
  series,
  apy = false,
  fixedMax,
  reference,
}: {
  title: string;
  points: HistoryPoint[];
  kind: Kind;
  series: Series[];
  /** Format percent values as APY (can exceed 10 = 1000%). */
  apy?: boolean;
  fixedMax?: number;
  reference?: { label: string; value: number };
}) {
  const [hover, setHover] = useState<number | null>(null);

  const lines = series.map((s) => ({
    ...s,
    pts: points.flatMap((p) => {
      const v = s.pick(p);
      return v === null || !Number.isFinite(v) ? [] : [{ t: p.t, v }];
    }),
  }));
  const all = lines.flatMap((l) => l.pts);
  const box =
    'flex items-center justify-center rounded-2xl border border-dashed border-rule text-[13px] text-faint';

  const heading = (
    <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-muted">
      <span className="text-[14px] font-medium text-ink">{title}</span>
      {lines.map((l) => (
        <span key={l.label} className="inline-flex items-center gap-2">
          <svg width="22" height="8" aria-hidden>
            <line x1="0" x2="22" y1="4" y2="4" stroke={l.color} strokeWidth="2" />
          </svg>
          {l.label}
        </span>
      ))}
      {reference ? (
        <span className="inline-flex items-center gap-2">
          <svg width="22" height="8" aria-hidden>
            <line
              x1="0"
              x2="22"
              y1="4"
              y2="4"
              stroke="var(--color-muted)"
              strokeWidth="1.5"
              strokeDasharray="4 3"
            />
          </svg>
          {reference.label} {fmtPct(reference.value)}
        </span>
      ) : null}
    </div>
  );

  if (all.length < 2) {
    return (
      <div>
        {heading}
        <div className={box} style={{ height: H }}>
          Not enough history in this range.
        </div>
      </div>
    );
  }

  const start = Math.min(...all.map((p) => p.t));
  const end = Math.max(...all.map((p) => p.t));
  const vals = all.map((p) => p.v);
  let min = fixedMax !== undefined || kind === 'usd' ? 0 : Math.min(...vals);
  let max = fixedMax ?? Math.max(...vals, reference?.value ?? 0);
  if (fixedMax === undefined) {
    const pad = (max - min) * 0.08 || Math.abs(max) * 0.05 || 1;
    max += pad;
    if (kind === 'pct') min = Math.max(0, min - pad);
  }
  const x = (t: number) => ((t - start) / Math.max(1, end - start)) * W;
  const y = (v: number) => H - ((v - min) / (max - min)) * H;
  const n = fixedMax === undefined ? 3 : 4;
  const ticks = Array.from({ length: n + 1 }, (_, i) => max - ((max - min) * i) / n);

  const hoverT = hover === null ? null : start + hover * (end - start);
  const at = (pts: { t: number; v: number }[]) => {
    if (hoverT === null) return null;
    let best = pts[0]!;
    for (const p of pts) if (Math.abs(p.t - hoverT) < Math.abs(best.t - hoverT)) best = p;
    return best;
  };
  const active = lines.map((l) => ({ l, p: at(l.pts) }));
  const anchor = active.find((a) => a.p)?.p ?? null;
  const spanDays = (end - start) / DAY;

  const summary = `${title}: ${lines
    .map((l) => {
      const f = l.pts[0];
      const e = l.pts.at(-1);
      return f && e ? `${l.label} from ${fmtVal(f.v, kind, apy)} to ${fmtVal(e.v, kind, apy)}` : '';
    })
    .filter(Boolean)
    .join(', ')}, ${fmtDay(start)} to ${fmtDay(end)}.`;

  return (
    <div>
      {heading}
      <div className="flex gap-2 sm:gap-3">
        <div className="relative min-w-0 flex-1">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            role="img"
            aria-label={summary}
            style={{ height: H }}
            className="anim-sweep block w-full touch-pan-y"
            onPointerLeave={(e) => {
              if (e.pointerType === 'mouse') setHover(null);
            }}
            onPointerDown={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setHover(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)));
            }}
            onPointerMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setHover(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)));
            }}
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
            {reference ? (
              <line
                x1={0}
                x2={W}
                y1={y(reference.value)}
                y2={y(reference.value)}
                stroke="var(--color-muted)"
                strokeDasharray="4 3"
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
            {lines.map((l) => (
              <path
                key={l.label}
                d={l.pts
                  .map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`)
                  .join(' ')}
                fill="none"
                stroke={l.color}
                strokeWidth={1.75}
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {hoverT !== null ? (
              <line
                x1={x(hoverT)}
                x2={x(hoverT)}
                y1={0}
                y2={H}
                stroke="var(--color-faint)"
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
          </svg>
          {anchor && hoverT !== null ? (
            <div
              className="pointer-events-none absolute top-0 rounded-xl border border-rule bg-surface px-3 py-2 font-mono text-[12px] text-ink shadow-[0_8px_24px_rgb(20_21_23/0.10)]"
              style={{
                left: `min(max(${(x(hoverT) / W) * 100}% - 70px, 0px), calc(100% - 170px))`,
              }}
            >
              <div className="text-muted">{fmtDay(anchor.t, spanDays <= 31)}</div>
              {active.map(({ l, p }) =>
                p ? (
                  <div key={l.label} className="tabular-nums">
                    {l.label} {fmtVal(p.v, kind, apy)}
                  </div>
                ) : null,
              )}
            </div>
          ) : null}
          <div className="mt-2 flex justify-between font-mono text-[11px] text-faint">
            {[0, 0.25, 0.5, 0.75, 1].map((f) => (
              <span key={f} className={f === 0.25 || f === 0.75 ? 'hidden sm:inline' : undefined}>
                {new Date(start + f * (end - start)).toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  timeZone: 'UTC',
                })}
              </span>
            ))}
          </div>
        </div>
        <div className="relative w-14 font-mono text-[11px] text-faint" style={{ height: H }}>
          {ticks.map((t, i) => (
            <span
              key={i}
              className="absolute left-0 whitespace-nowrap tabular-nums"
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
              {fmtVal(t, kind, apy)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
