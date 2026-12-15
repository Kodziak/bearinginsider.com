'use client';

import { LazyMotion, domMax, m, useReducedMotion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { date, pct, usd } from '@/lib/format';

export interface CategoryRow {
  key: string;
  label: string;
  /** Ratios (0.0719). */
  median: number;
  min: number;
  max: number;
  count: number;
  /** Products above the floor in the category, with or without a 30-day APY. */
  products?: number;
  tvl: number;
  top: { slug: string; name: string };
  color: string;
}

/** A category with products but no median drawn, and why. */
export interface SkippedRow {
  key: string;
  label: string;
  /** Products with a 30-day APY. */
  count: number;
  products: number;
  tvl: number;
  reason: 'mixed' | 'few';
}

export interface CategoryLine {
  key: string;
  label: string;
  color: string;
  /** Products with a price series in the category. */
  products: number;
  /** Weekly median of trailing 30-day APY, aligned with `weeks`. */
  points: (number | null)[];
}

type View = 'today' | 'time';

const NONE: SkippedRow[] = [];

/** Tick steps in percent: 1, 2, 2.5 and 5 times a power of ten. */
const STEPS = [1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];
/** Most intervals on an axis, so the labels never crowd each other. */
const MAX_INTERVALS = 5;

/** Axis top and ticks: the smallest step that covers the values in at most MAX_INTERVALS. Ratios. */
function axis(values: number[]): { max: number; ticks: number[] } {
  const hi = Math.max(0.04, ...values) * 100;
  const step =
    STEPS.find((s) => Math.ceil(hi / s) <= MAX_INTERVALS) ?? Math.ceil(hi / MAX_INTERVALS);
  const intervals = Math.ceil(hi / step);
  return {
    max: (intervals * step) / 100,
    ticks: Array.from({ length: intervals + 1 }, (_, i) => (i * step) / 100),
  };
}

/**
 * 30-day house APY by category. Today: one row per category, highest median first, each with the range of
 * its products, the product count and TVL, against the 3M T-bill as a benchmark line. Over time:
 * the weekly median of each category's trailing 30-day APY as lines.
 */
export function CategoryYield({
  rows,
  lines,
  weeks,
  tbill,
  note,
  skipped = NONE,
  minProducts = 3,
}: {
  /** Categories with products but no median: listed under the rows with the reason. */
  skipped?: SkippedRow[];
  /** Fewest products with a 30-day APY a median needs. */
  minProducts?: number;
  rows: CategoryRow[];
  lines: CategoryLine[];
  weeks: number[];
  /** 3M T-bill APY, ratio. */
  tbill: number;
  /** Source and as-of of the Today view, under the title. */
  note: string;
}) {
  const [view, setView] = useState<View>('today');
  const uid = useId();
  const reduced = useReducedMotion();
  const canTime = lines.length > 0;
  return (
    <LazyMotion features={domMax}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[17px] font-medium tracking-[-0.01em] text-ink">
            30-day APY by category
          </h2>
          {view === 'today' || !canTime ? (
            <p className="mt-1 text-[13px] text-muted">{note}</p>
          ) : null}
        </div>
        {canTime ? (
          <div role="group" aria-label="Period" className="inline-flex rounded-full bg-tile p-1">
            {(
              [
                ['today', 'Today'],
                ['time', 'Over time'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={view === k}
                onClick={() => setView(k)}
                className={`relative h-9 rounded-full px-3 text-[13px] transition-[color,scale] duration-150 active:scale-[0.96] lg:h-8 ${
                  view === k ? 'text-ink' : 'text-muted hover:text-ink'
                }`}
              >
                {view === k ? (
                  <m.span
                    layoutId={`cy-${uid}`}
                    aria-hidden
                    className="absolute inset-0 rounded-full border border-rule bg-surface"
                    transition={
                      reduced ? { duration: 0 } : { duration: 0.2, ease: [0.65, 0, 0.35, 1] }
                    }
                  />
                ) : null}
                <span className="relative">{label}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {view === 'today' || !canTime ? (
        <>
          <Rows rows={rows} tbill={tbill} />
          <Skipped rows={skipped} min={minProducts} />
        </>
      ) : (
        <Lines lines={lines} weeks={weeks} tbill={tbill} />
      )}
    </LazyMotion>
  );
}

const TRACK = 'relative mx-1.5 h-full';

function Rows({ rows, tbill }: { rows: CategoryRow[]; tbill: number }) {
  const { max, ticks } = axis([tbill, ...rows.map((r) => r.max)]);
  const x = (v: number) => `${(Math.min(Math.max(v, 0), max) / max) * 100}%`;
  const grid =
    'grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(140px,200px)_minmax(0,1fr)_112px] sm:gap-x-5';
  return (
    <div className="mt-4">
      {/* T-bill benchmark label, above the tracks */}
      <div className={`${grid} hidden sm:grid`} aria-hidden>
        <span />
        <div className={`${TRACK} h-5`}>
          <span
            className="absolute bottom-0 -translate-x-1/2 font-mono text-[11px] whitespace-nowrap text-muted"
            style={{ left: x(tbill) }}
          >
            3M T-bill {pct(tbill)}
          </span>
        </div>
        <span />
      </div>
      <ul>
        {rows.map((r) => {
          const up = r.median > tbill;
          return (
            <li key={r.key} className="border-b border-rule last:border-0">
              <Link
                href={`/vaults?category=${encodeURIComponent(r.key)}`}
                className={`${grid} group min-h-14 items-stretch hover:bg-wash`}
                title={`${r.label}: median ${pct(r.median)} of ${r.count} products, from ${pct(r.min)} to ${pct(r.max)}. Highest: ${r.top.name}.`}
              >
                <span className="flex min-w-0 flex-col justify-center py-2.5">
                  <span className="flex items-center gap-2 text-[14px] text-ink">
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ background: r.color }}
                    />
                    <span className="truncate group-hover:underline">{r.label}</span>
                  </span>
                  <span className="mt-0.5 pl-[18px] text-[12px] text-muted tabular-nums">
                    {r.products !== undefined && r.products !== r.count
                      ? `${r.count} of ${r.products} products`
                      : `${r.count} products`}{' '}
                    · {usd(r.tvl)}
                  </span>
                </span>
                {/* Track: range of the category's products, median dot, T-bill line */}
                <span
                  aria-hidden
                  className="col-span-2 row-start-2 pb-3 sm:col-span-1 sm:row-start-auto sm:pb-0"
                >
                  <span className={`${TRACK} block min-h-4`}>
                    <span className="absolute inset-x-0 top-1/2 h-px bg-rule" />
                    <span
                      className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full"
                      style={{
                        left: x(r.min),
                        width: `max(6px, calc(${x(r.max)} - ${x(r.min)}))`,
                        background: r.color,
                        opacity: 0.28,
                      }}
                    />
                    <span
                      className="absolute inset-y-0 border-l border-dashed border-faint"
                      style={{ left: x(tbill) }}
                    />
                    <span
                      className={`absolute top-1/2 size-[11px] -translate-x-1/2 -translate-y-1/2 rounded-full ring-[3px] ring-surface ${up ? 'bg-accent' : 'bg-faint'}`}
                      style={{ left: x(r.median) }}
                    />
                  </span>
                </span>
                <span className="flex flex-col items-end justify-center py-2.5 text-right">
                  <span className="font-mono text-[15px] text-ink tabular-nums">
                    {pct(r.median)}
                  </span>
                  <span className="text-[12px] text-muted tabular-nums">up to {pct(r.max, 1)}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {/* Axis */}
      <div className={`${grid} mt-1`} aria-hidden>
        <span className="hidden sm:block" />
        <div className={`${TRACK} col-span-2 h-4 sm:col-span-1`}>
          {ticks.map((t, i) => (
            <span
              key={t}
              className="absolute font-mono text-[11px] text-faint"
              style={{
                left: x(t),
                transform:
                  i === 0
                    ? 'none'
                    : i === ticks.length - 1
                      ? 'translateX(-100%)'
                      : 'translateX(-50%)',
              }}
            >
              {Math.round(t * 1000) / 10}%
            </span>
          ))}
        </div>
        <span className="hidden sm:block" />
      </div>
      <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted sm:hidden">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-3 border-l border-dashed border-faint" />
          3M T-bill {pct(tbill)}
        </span>
      </p>
    </div>
  );
}

/** Categories the rows leave out, with their size and the reason, so none vanishes silently. */
function Skipped({ rows, min }: { rows: SkippedRow[]; min: number }) {
  if (!rows.length) return null;
  return (
    <div className="mt-4 border-t border-rule pt-3">
      <p className="text-[13px] text-muted">Not drawn</p>
      <ul>
        {rows.map((r) => (
          <li
            key={r.key}
            className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-0.5 border-b border-rule py-1.5 text-[13px] last:border-0"
          >
            <Link
              href={`/vaults?category=${encodeURIComponent(r.key)}`}
              className="inline-flex min-h-8 items-center text-ink decoration-s3 underline-offset-2 hover:underline"
            >
              {r.label}
            </Link>
            <span className="text-muted tabular-nums">
              {r.products} products · {usd(r.tvl)} ·{' '}
              {r.reason === 'mixed'
                ? 'mixes kinds of yield, so a median would describe none'
                : `${r.count} with a 30-day APY, ${min} needed for a median`}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const H = 260;
const PAD = { top: 12, right: 12, bottom: 26, left: 40 };
const LABEL_GAP = 14;

function Lines({ lines, weeks, tbill }: { lines: CategoryLine[]; weeks: number[]; tbill: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const values = lines.flatMap((l) => l.points.filter((p): p is number => p !== null));
  const { max, ticks } = axis([tbill, ...values]);
  const wide = w >= 640;
  const labelW = wide ? 185 : 0;
  const plotW = Math.max(0, w - PAD.left - PAD.right - labelW);
  const n = weeks.length;
  const xOf = (i: number) => PAD.left + (n < 2 ? 0 : (i / (n - 1)) * plotW);
  const yOf = (v: number) =>
    PAD.top + (1 - Math.min(Math.max(v, 0), max) / max) * (H - PAD.top - PAD.bottom);

  // End labels: at each line's last value, pushed apart to LABEL_GAP.
  const ends = lines
    .flatMap((l) => {
      const i = l.points.findLastIndex((p) => p !== null);
      return i < 0 ? [] : [{ l, y: yOf(l.points[i]!), v: l.points[i]! }];
    })
    .toSorted((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++)
    if (ends[i]!.y - ends[i - 1]!.y < LABEL_GAP) ends[i]!.y = ends[i - 1]!.y + LABEL_GAP;
  const overflow = (ends.at(-1)?.y ?? 0) - (H - PAD.bottom);
  if (overflow > 0) for (const e of ends) e.y -= overflow;

  const path = (pts: (number | null)[]) => {
    let d = '';
    let pen = false;
    pts.forEach((p, i) => {
      if (p === null) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${xOf(i).toFixed(1)},${yOf(p).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const xTicks = n <= 1 ? [] : [0, Math.round((n - 1) / 3), Math.round((2 * (n - 1)) / 3), n - 1];

  return (
    <div className="mt-2">
      <p className="text-[13px] text-muted">
        Weekly median of each product&rsquo;s 30-day share-price or NAV change, annualised, with the
        number of products per category. This is not the reported APY, so the latest week can differ
        from Today.
      </p>
      <div ref={ref} className="mt-4 h-[260px] w-full">
        {w > 0 ? (
          <svg
            width={w}
            height={H}
            role="img"
            aria-label={`Weekly median trailing 30-day APY by category: ${lines.map((l) => `${l.label} ${pct(l.points.findLast((p) => p !== null) ?? null)}`).join(', ')}`}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line
                  x1={PAD.left}
                  x2={PAD.left + plotW}
                  y1={yOf(t)}
                  y2={yOf(t)}
                  className="stroke-rule"
                />
                <text
                  x={PAD.left - 8}
                  y={yOf(t)}
                  dy="0.32em"
                  textAnchor="end"
                  className="fill-faint font-mono text-[11px]"
                >
                  {Math.round(t * 1000) / 10}%
                </text>
              </g>
            ))}
            {xTicks.map((i) => (
              <text
                key={i}
                x={xOf(i)}
                y={H - 8}
                textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}
                className="fill-faint font-mono text-[11px]"
              >
                {date(weeks[i]!, { year: undefined })}
              </text>
            ))}
            <line
              x1={PAD.left}
              x2={PAD.left + plotW}
              y1={yOf(tbill)}
              y2={yOf(tbill)}
              strokeDasharray="4 4"
              className="stroke-faint"
            />
            {lines.map((l) => (
              <path
                key={l.key}
                d={path(l.points)}
                fill="none"
                stroke={l.color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
            {wide
              ? ends.map((e) => (
                  <text
                    key={e.l.key}
                    x={PAD.left + plotW + 8}
                    y={e.y}
                    dy="0.32em"
                    className="fill-ink text-[12px]"
                  >
                    {e.l.label} <tspan className="fill-muted font-mono">{pct(e.v, 1)}</tspan>
                    <tspan className="fill-faint"> · {e.l.products}</tspan>
                  </text>
                ))
              : null}
          </svg>
        ) : null}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
        {wide
          ? null
          : lines.map((l) => (
              <li key={l.key} className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden
                  className="h-0.5 w-3 rounded-full"
                  style={{ background: l.color }}
                />
                {l.label} ({l.products})
              </li>
            ))}
        <li className="inline-flex items-center gap-1.5">
          <span aria-hidden className="w-3 border-t border-dashed border-faint" />
          3M T-bill today {pct(tbill)}
        </li>
      </ul>
    </div>
  );
}
