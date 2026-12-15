'use client';

import { useMemo, useState, type PointerEvent } from 'react';
import { DEFAULT_RANGE, RANGES, type Align, type Range } from './history-range';

export interface HistorySeries {
  slug: string;
  name: string;
  /** From lib/palette.ts, chosen on the server. */
  color: string;
  /** One point per day (or sparser), oldest first. `day` is epoch ms at UTC midnight. */
  points: { day: number; v: number }[];
}

const DAY = 86_400_000;

/**
 * Write one chart setting into the address bar without a navigation, so a copied link restores
 * the view. A default value is removed instead of written, which keeps links short.
 */
function writeParam(key: string, value: string | null) {
  const url = new URL(window.location.href);
  if (value === null) url.searchParams.delete(key);
  else url.searchParams.set(key, value);
  // Commas between slugs stay readable in a pasted link.
  const search = url.search.replace(/%2C/gi, ',');
  window.history.replaceState(null, '', url.pathname + search + url.hash);
}

const W = 1000;
const H = 260;

const fmtDay = (day: number) =>
  new Date(day).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });

/**
 * Several vaults on one time axis. In 'index' mode every series is rebased to 100 at the latest
 * first day among them (inside the chosen range), so they share a start; 'apy' mode draws the
 * values as they are, in percent. Each line holds its own unit: nothing is converted between
 * denominations.
 */
export function HistoryChart({
  series,
  mode,
  now,
  label,
  param,
  initialRange,
  initialAlign,
}: {
  series: HistorySeries[];
  mode: 'index' | 'apy';
  /** Server render time, so range cutoffs match between server and client. */
  now: number;
  /** Accessible name of the chart. */
  label: string;
  /** URL key that keeps this chart's range (the alignment uses "start"), so a link restores it. */
  param: string;
  /** Range from the URL, read on the server. */
  initialRange?: Range | null;
  /** Alignment from the URL ("own" or "common"), read on the server. */
  initialAlign?: Align | null;
}) {
  const [range, setRange] = useState<Range>(initialRange ?? DEFAULT_RANGE);
  // Common start rebases every line at the youngest vault's first day. When that leaves only a few
  // days of a much longer history, start on each line's own first day instead.
  const [align, setAlign] = useState<'common' | 'own'>(() => {
    if (initialAlign) return initialAlign;
    const live = series.filter((q) => q.points.length >= 2);
    if (live.length < 2) return 'common';
    const common =
      Math.min(...live.map((q) => q.points.at(-1)!.day)) -
      Math.max(...live.map((q) => q.points[0]!.day));
    const longest = Math.max(...live.map((q) => q.points.at(-1)!.day - q.points[0]!.day));
    return common < 14 * DAY && longest > common * 2 ? 'own' : 'common';
  });
  const [hover, setHover] = useState<number | null>(null);

  const view = useMemo(() => {
    const live = series.filter((s) => s.points.length >= 2);
    if (live.length === 0) return null;
    const windowStart = range === 'All' ? -Infinity : now - RANGES[range] * DAY;
    let start: number;
    let lines: { s: HistorySeries; pts: { day: number; v: number }[] }[];
    let youngest: { name: string; days: number } | null = null;
    let differs = false;
    if (mode === 'index') {
      const firsts = live.map((q) => Math.max(windowStart, q.points[0]!.day));
      const lateStart = Math.max(...firsts);
      differs = lateStart > Math.min(...firsts);
      const young = live.reduce((a, q) => (q.points[0]!.day > a.points[0]!.day ? q : a));
      const lastDay = Math.max(...live.map((q) => q.points.at(-1)!.day));
      youngest = {
        name: young.name,
        days: Math.max(
          1,
          Math.round((lastDay - Math.max(windowStart, young.points[0]!.day)) / DAY),
        ),
      };
      // Common: the latest first day, before which a vault has no price to rebase on. Own: each
      // line starts at its own first day in range and is rebased to 100 there.
      lines = live.flatMap((s) => {
        const from = align === 'own' ? Math.max(windowStart, s.points[0]!.day) : lateStart;
        const base = s.points.findLast((p) => p.day <= from) ?? s.points.find((p) => p.day >= from);
        if (!base || base.v <= 0) return [];
        const pts = [
          { day: from, v: 100 },
          ...s.points
            .filter((p) => p.day > from)
            .map((p) => ({ day: p.day, v: (p.v / base.v) * 100 })),
        ];
        return pts.length >= 2 ? [{ s, pts }] : [];
      });
      start = lines.length ? Math.min(...lines.map((l) => l.pts[0]!.day)) : lateStart;
    } else {
      lines = live.flatMap((s) => {
        const pts = s.points
          .filter((p) => p.day >= windowStart)
          .map((p) => ({ day: p.day, v: p.v * 100 }));
        return pts.length >= 2 ? [{ s, pts }] : [];
      });
      start = Math.min(...lines.map((l) => l.pts[0]!.day));
    }
    if (lines.length === 0) return null;
    const end = Math.max(...lines.map((l) => l.pts.at(-1)!.day));
    const all = lines.flatMap((l) => l.pts.map((p) => p.v));
    let min = Math.min(...all);
    let max = Math.max(...all);
    const pad = (max - min) * 0.08 || Math.abs(max) * 0.01 || 1;
    min -= pad;
    max += pad;
    return { lines, start, end: Math.max(end, start + DAY), min, max, youngest, differs };
  }, [series, mode, range, now, align]);

  const showAlign = mode === 'index' && view?.differs;
  const tabs = (
    <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
      {showAlign ? (
        <div
          role="group"
          aria-label="Chart start"
          className="inline-flex rounded-full bg-tile p-1 text-[12px]"
        >
          {(
            [
              ['common', 'Common start'],
              ['own', 'Own start'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={align === k}
              onClick={() => {
                setAlign(k);
                writeParam('start', k);
                setHover(null);
              }}
              className={`min-h-11 rounded-full px-3.5 py-1 transition-[color,background-color,border-color,translate,scale] duration-150 active:scale-[0.96] lg:min-h-0 lg:px-3 ${
                align === k ? 'border border-rule bg-surface text-ink' : 'text-muted hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}
      <div className="inline-flex rounded-full bg-tile p-1 font-mono text-[12px]">
        {(Object.keys(RANGES) as Range[]).map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={r === range}
            onClick={() => {
              setRange(r);
              setHover(null);
              writeParam(param, r === DEFAULT_RANGE ? null : r.toLowerCase());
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

  if (!view) {
    return (
      <div>
        {tabs}
        <div
          className="flex items-center justify-center rounded-2xl border border-dashed border-rule px-4 text-center text-[13px] text-faint"
          style={{ height: H }}
        >
          Not enough history yet for this range.
        </div>
      </div>
    );
  }

  const { lines, start, end, min, max, youngest } = view;
  const x = (day: number) => ((day - start) / (end - start)) * W;
  const y = (v: number) => H - ((v - min) / (max - min)) * H;
  const ticks = [0, 1, 2, 3].map((t) => max - ((max - min) * t) / 3);
  const fmt = (v: number) => (mode === 'index' ? v.toFixed(2) : `${v.toFixed(2)}%`);
  const hoverDay = hover === null ? null : start + hover * (end - start);
  const moveHover = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setHover(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)));
  };

  return (
    <div>
      {tabs}
      <div className="relative">
        <svg
          role="img"
          aria-label={label}
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="block w-full touch-pan-y"
          style={{ height: H }}
          onPointerLeave={(e) => {
            if (e.pointerType === 'mouse') setHover(null);
          }}
          onPointerDown={moveHover}
          onPointerMove={moveHover}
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
          {lines.map(({ s, pts }) => (
            <path
              key={s.slug}
              d={pts
                .map((p, i) => `${i ? 'L' : 'M'}${x(p.day).toFixed(1)} ${y(p.v).toFixed(1)}`)
                .join(' ')}
              fill="none"
              stroke={s.color}
              strokeWidth={1.75}
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {hoverDay !== null ? (
            <line
              x1={x(hoverDay)}
              x2={x(hoverDay)}
              y1={0}
              y2={H}
              stroke="var(--color-faint)"
              vectorEffect="non-scaling-stroke"
            />
          ) : null}
        </svg>
        <div className="pointer-events-none absolute inset-y-0 left-0 flex flex-col justify-between font-mono text-[11px] text-faint">
          {ticks.map((t, i) => (
            <span
              key={i}
              className="-translate-y-1/2 bg-surface/70 px-1 first:translate-y-0 last:translate-y-0"
            >
              {fmt(t)}
            </span>
          ))}
        </div>
        {hoverDay !== null ? (
          <div
            className="pointer-events-none absolute top-2 rounded-xl border border-rule bg-surface px-3 py-2 font-mono text-[12px] text-ink shadow-[0_8px_24px_rgb(20_21_23/0.10)]"
            style={{
              left: `min(max(${(x(hoverDay) / W) * 100}% - 70px, 0px), calc(100% - 200px))`,
            }}
          >
            <div className="text-muted">{fmtDay(hoverDay)}</div>
            {lines.map(({ s, pts }) => {
              const p = pts.findLast((q) => q.day <= hoverDay);
              return (
                <div key={s.slug} className="flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    aria-hidden
                    className="size-2 shrink-0 rounded-full"
                    style={{ background: s.color }}
                  />
                  <span className="max-w-[120px] truncate font-sans text-muted">{s.name}</span>
                  <span className="ml-auto pl-2">{p ? fmt(p.v) : '—'}</span>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
      <div className="mt-2 flex justify-between font-mono text-[11px] text-faint">
        <span>{fmtDay(start)}</span>
        <span>{fmtDay(end)}</span>
      </div>
      {showAlign && youngest ? (
        <p className="mt-2 text-[12px] text-muted">
          {align === 'common'
            ? `${youngest.name} has ${youngest.days} ${youngest.days === 1 ? 'day' : 'days'} of history in this range, and in this view every line begins at its first day, so the other lines are cut to match. Switch to own start to see their full history.`
            : `Each line is rebased to 100 at its own first day, so lines do not share a start. ${youngest.name} has ${youngest.days} ${youngest.days === 1 ? 'day' : 'days'} of history.`}
        </p>
      ) : null}
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-[13px] text-muted">
        {series.map((s) => {
          const shown = lines.some((l) => l.s.slug === s.slug);
          return (
            <li key={s.slug} className="flex items-center gap-1.5">
              <span
                aria-hidden
                className="size-2.5 shrink-0 rounded-full"
                style={{ background: s.color }}
              />
              <span className="text-ink">{s.name}</span>
              {shown ? null : <span className="text-faint">(too few points in this range)</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
