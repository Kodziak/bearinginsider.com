import type { CSSProperties } from 'react';
import { Ph } from '@/components/landing/placeholder';
import { RollNumber } from '@/components/roll-number';
import { pct, signed } from '@/lib/format';

export interface ScaleCategory {
  key: string;
  label: string;
  /** Median 30-day house APY, ratio (0.0719). */
  median: number;
  count: number;
  tvl: number;
}

type Tone = 'dark' | 'light';

const MIN_MAX = 12;
const PAD = 8;
const LABEL_W = 128;
const LABEL_H = 54;
const GAP = 8;
const ROW_PITCH = LABEL_H + 10;
const STEM_GAP = 6;

const fmt = (ratio: number) => pct(ratio);
const pp = (diff: number) => signed(diff * 100, 2, ' pp');

const THEME = {
  dark: {
    name: 'text-chrome-muted',
    value: 'text-white',
    up: 'text-accent-bright',
    down: 'text-chrome-faint',
    axisLow: 'bg-white/25',
    axisHigh: 'bg-accent-bright',
    tick: 'bg-white/20',
    tickLabel: 'text-chrome-faint',
    dash: 'border-white/40',
    stem: 'bg-white/30',
    dotUp: 'bg-accent-bright',
    dotDown: 'bg-chrome-muted',
    ring: 'ring-chrome',
    track: 'bg-white/10',
  },
  light: {
    name: 'text-muted',
    value: 'text-ink',
    up: 'text-accent',
    down: 'text-muted',
    axisLow: 'bg-s3',
    axisHigh: 'bg-accent',
    tick: 'bg-s3',
    tickLabel: 'text-faint',
    dash: 'border-faint',
    stem: 'bg-s3',
    dotUp: 'bg-accent',
    dotDown: 'bg-faint',
    ring: 'ring-surface',
    track: 'bg-tile',
  },
} as const;

interface Placed {
  c: ScaleCategory;
  x: number;
  side: 'left' | 'right';
  row: number;
}

interface Slot {
  side: 'left' | 'right';
  row: number;
}

const MAX_ROWS = 6;

/**
 * Label placement by search, not by greed. Every pin and the T-bill line gets a label box on one
 * side of its stem, on some row (row 0 is nearest the axis). A layout is valid when, on every
 * row, boxes keep GAP apart and stay inside the container; no box covers a stem that reaches its
 * row (a stem reaches every row up to its own label's); and a row-0 box covers no pin at all, since
 * every stem reaches row 0. Rows are tried from the fewest up and, within a budget, each item tries
 * lower rows first and its right side before its left, so the result is the most compact layout
 * that exists and is the same on every run.
 */
export function placeLabels(
  pins: { c: ScaleCategory; x: number }[],
  tbillX: number,
  width: number,
): { placed: Placed[]; tbill: Slot; rows: number } {
  type Item = { c: ScaleCategory | null; x: number };
  type Box = [number, number];
  const items: Item[] = [{ c: null, x: tbillX }, ...pins].toSorted((a, b) => a.x - b.x);
  const boxOf = (x: number, side: Slot['side']): Box =>
    side === 'right' ? [x + 7, x + 7 + LABEL_W] : [x - 7 - LABEL_W, x - 7];
  const inside = (x: number, b: Box) => x > b[0] - 4 && x < b[1] + 4;
  const clash = (a: Box, b: Box) => a[0] < b[1] + GAP && b[0] < a[1] + GAP;
  const slots: (Slot & { box: Box })[] = [];

  const fits = (i: number, row: number, side: Slot['side']): boolean => {
    const { x } = items[i]!;
    const box = boxOf(x, side);
    if (box[0] < 0 || box[1] > width) return false;
    for (let j = 0; j < i; j++) {
      const q = slots[j]!;
      const qx = items[j]!.x;
      if (q.row === row && clash(box, q.box)) return false;
      if (q.row >= row && inside(qx, box)) return false; // its stem runs through this box
      if (q.row <= row && inside(x, q.box)) return false; // this stem runs through its box
    }
    if (row === 0)
      for (let j = i + 1; j < items.length; j++) if (inside(items[j]!.x, box)) return false;
    return true;
  };

  // Crowded inputs with no layout would make the search exponential, so it has a step budget.
  let budget = 4000;
  const search = (i: number, rows: number): boolean => {
    if (i === items.length) return true;
    if (--budget < 0) return false;
    for (let row = 0; row < rows; row++)
      for (const side of ['right', 'left'] as const) {
        if (!fits(i, row, side)) continue;
        slots[i] = { side, row, box: boxOf(items[i]!.x, side) };
        if (search(i + 1, rows)) return true;
      }
    return false;
  };

  let rows = 1;
  while (rows <= MAX_ROWS && !search(0, rows)) rows++;
  if (rows > MAX_ROWS) {
    // No valid layout (pins crowded on a very narrow box): one row per item, nothing shared.
    rows = items.length;
    items.forEach((it, i) => {
      const side = it.x > width / 2 ? 'left' : 'right';
      slots[i] = { side, row: i, box: boxOf(it.x, side) };
    });
  }

  const placed: Placed[] = [];
  let tbill: Slot = { side: 'right', row: 0 };
  items.forEach((it, i) => {
    const { side, row } = slots[i]!;
    if (it.c) placed.push({ c: it.c, x: it.x, side, row });
    else tbill = { side, row };
  });
  return { placed, tbill, rows };
}

/**
 * Ruler heights are reserved by container width, so the loading skeleton and the loaded scale take
 * the same box. Each entry is [container min-width in px, label rows reserved from there]. They
 * come from the live categories (4 rows on a narrow card, 1 on the full landing band); a layout
 * that needs more rows than the table grows past it, one that needs fewer is bottom-aligned.
 */
const RESERVED_ROWS: readonly (readonly [number, number])[] = [
  [0, 4],
  [600, 3],
  [860, 2],
  [1190, 1],
];
/** Container widths at which labels are re-placed. Between two, the lower layout is kept. */
const BUCKETS = Array.from({ length: 26 }, (_, i) => 400 + i * 40);
const AXIS_BELOW = 34;
const reservedAt = (w: number) =>
  RESERVED_ROWS.reduce((n, [from, rows]) => (w >= from ? rows : n), RESERVED_ROWS[0]![1]);
const aboveOf = (rows: number) => LABEL_H + (rows - 1) * ROW_PITCH + STEM_GAP;
/** `left` of a position on the ruler, a share of the box so server and client agree. */
const at = (frac: number) => `calc(${PAD}px + ${frac} * (100% - ${PAD * 2}px))`;

/**
 * Label placement for every container width bucket, as container-query CSS. A layout found at
 * width w holds at any wider box (pins spread out, labels keep their size), so each bucket's
 * layout is valid until the next one starts. Nothing is measured, so nothing moves on hydration.
 */
function layoutCss(id: string, categories: ScaleCategory[], tbill: number, max: number): string {
  const frac = (v: number) => (v * 100) / max;
  let prev = '';
  let css = '';
  for (const w of BUCKETS) {
    const xOf = (v: number) => PAD + frac(v) * (w - PAD * 2);
    const {
      placed,
      tbill: tb,
      rows,
    } = placeLabels(
      categories.map((c) => ({ c, x: xOf(c.median) })),
      xOf(tbill),
      w,
    );
    const r = Math.max(rows, reservedAt(w));
    const byKey = new Map(placed.map((p) => [p.c.key, p] as const));
    const tbRight = tb.side === 'right';
    const body =
      `[data-ys="${id}"]{--above:${aboveOf(r)}px}` +
      `[data-ys="${id}"] [data-t]{--stem:${LABEL_H + tb.row * ROW_PITCH + STEM_GAP}px;--off:${tbRight ? 7 : -7 - LABEL_W}px;--ta:${tbRight ? 'left' : 'right'}}` +
      categories
        .map((c, i) => {
          const p = byKey.get(c.key)!;
          const stem = LABEL_H + p.row * ROW_PITCH + STEM_GAP;
          const right = p.side === 'right';
          return `[data-ys="${id}"] [data-i="${i}"]{--stem:${stem}px;--off:${right ? 7 : -7 - LABEL_W}px;--ta:${right ? 'left' : 'right'}}`;
        })
        .join('');
    if (body === prev) continue;
    prev = body;
    css += `@container (min-width:${w === BUCKETS[0] ? 0 : w}px){${body}}`;
  }
  return css;
}

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/**
 * The yield scale: a 0 to 12% ruler (longer when a median is above 12%) with a dashed 3M T-bill
 * line and one pin per category. Wide screens draw the ruler; below 640px each category gets a
 * short bar against the same T-bill line.
 *
 * Geometry is the same on the server and in the browser: positions are shares of the box
 * (`calc(8px + f * (100% - 16px))`), label rows come from a per-width table in container-query
 * CSS, and the height is reserved by width (see RESERVED_ROWS). The scale never measures itself.
 */
/** Draw-in timing: the sweep starts at SWEEP_START and crosses the ruler in SWEEP_MS. */
const SWEEP_START = 150;
const SWEEP_MS = 900;

export function YieldScale({
  tone,
  categories,
  tbill,
  animate = false,
}: {
  tone: Tone;
  categories: ScaleCategory[];
  /** 3M T-bill as an APY ratio. */
  tbill: number;
  /** Draw in once on load: the ruler sweeps left to right and each pin appears as it is reached. */
  animate?: boolean;
}) {
  // Draw-in: the ruler sweeps left to right at a constant speed, and each pin (and the T-bill
  // line) appears as the sweep reaches it.
  const sweep = animate ? 'scale-sweep' : '';
  const pin = animate ? 'scale-draw-pin' : '';
  const reach = (f: number) => SWEEP_START + Math.round(SWEEP_MS * Math.min(1, Math.max(0, f)));
  const pinStyle = (f: number) => (animate ? { ['--at' as string]: `${reach(f)}ms` } : undefined);
  const value = (c: ScaleCategory) =>
    animate ? <RollNumber value={fmt(c.median)} delay={reach(frac(c.median))} /> : fmt(c.median);
  const t = THEME[tone];
  const max = Math.max(
    MIN_MAX,
    Math.ceil((Math.max(tbill, ...categories.map((c) => c.median)) * 100) / 2) * 2,
  );
  const frac = (v: number) => (v * 100) / max;
  const tx = at(frac(tbill));
  const id = hash(`${max}|${tbill}|${categories.map((c) => `${c.key}:${c.median}`).join(',')}`);
  const css = layoutCss(id, categories, tbill, max);
  const ticks = Array.from({ length: max * 2 + 1 }, (_, i) => i / 2);
  const above = 'var(--above)';

  return (
    <>
      {/* Wide: the ruler */}
      <div className="@container hidden sm:block">
        <style dangerouslySetInnerHTML={{ __html: css }} />
        <div
          data-ys={id}
          className="relative"
          style={{ height: `calc(${above} + ${AXIS_BELOW}px)` } as CSSProperties}
        >
          <div data-t className="pointer-events-none absolute inset-0">
            <span
              aria-hidden
              className={`absolute border-l border-dashed ${t.dash} ${pin}`}
              style={{
                left: tx,
                top: `calc(${above} - var(--stem))`,
                bottom: 18,
                ...pinStyle(frac(tbill)),
              }}
            />
            <div
              className={`pointer-events-auto absolute ${t.value} ${pin}`}
              style={{
                left: `calc(${tx} + var(--off))`,
                top: `calc(${above} - var(--stem))`,
                width: LABEL_W,
                textAlign: 'var(--ta)' as CSSProperties['textAlign'],
                ...pinStyle(frac(tbill)),
              }}
            >
              <TbillLabel t={t} tbill={tbill} />
            </div>
          </div>
          <div aria-hidden className={`pointer-events-none absolute inset-0 ${sweep}`}>
            {/* Axis: hairline below the T-bill, pine above it */}
            <div
              className={`absolute h-px ${t.axisLow}`}
              style={{
                left: PAD,
                width: `calc(${frac(tbill)} * (100% - ${PAD * 2}px))`,
                top: above,
              }}
            />
            <div
              className={`absolute h-0.5 ${t.axisHigh}`}
              style={{ left: tx, right: PAD, top: `calc(${above} - 0.5px)` }}
            />
            {ticks.map((v) => {
              const major = v % 2 === 0;
              return (
                <span key={v}>
                  <span
                    className={`absolute w-px ${t.tick}`}
                    style={{
                      left: at(frac(v / 100)),
                      top: `calc(${above} + 3px)`,
                      height: major ? 8 : 4,
                    }}
                  />
                  {major ? (
                    <span
                      className={`absolute font-mono text-[11px] ${t.tickLabel}`}
                      style={{
                        left: at(frac(v / 100)),
                        top: `calc(${above} + 15px)`,
                        transform:
                          v === 0 ? 'none' : v === max ? 'translateX(-100%)' : 'translateX(-50%)',
                      }}
                    >
                      {v}%
                    </span>
                  ) : null}
                </span>
              );
            })}
          </div>
          {categories.map((c, i) => {
            const up = c.median > tbill;
            const x = at(frac(c.median));
            const top = `calc(${above} - var(--stem))`;
            return (
              <div
                key={c.key}
                data-i={i}
                className={`pointer-events-none absolute inset-0 ${pin}`}
                style={pinStyle(frac(c.median))}
              >
                <span
                  className={`absolute w-px ${t.stem}`}
                  style={{ left: x, top, height: 'var(--stem)' }}
                />
                <span
                  className={`absolute size-[11px] rounded-full ring-[3px] ${t.ring} ${up ? t.dotUp : t.dotDown}`}
                  style={{ left: `calc(${x} - 5.5px)`, top: `calc(${above} - 5.5px)` }}
                />
                <div
                  className="pointer-events-auto absolute"
                  style={{
                    top,
                    width: LABEL_W,
                    left: `calc(${x} + var(--off))`,
                    textAlign: 'var(--ta)' as CSSProperties['textAlign'],
                  }}
                >
                  <div className={`truncate text-[12px] leading-4 ${t.name}`} title={c.label}>
                    {c.label}
                  </div>
                  <div className={`font-mono text-[15px] leading-5 tabular-nums ${t.value}`}>
                    {value(c)}
                  </div>
                  <div
                    className={`font-mono text-[12px] leading-4 tabular-nums ${up ? t.up : t.down}`}
                  >
                    {pp(c.median - tbill)}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Phone: one short bar per category against the same T-bill line */}
      <div className="sm:hidden">
        <ul className="flex flex-col gap-4">
          {categories.map((c) => {
            const up = c.median > tbill;
            const left = ((c.median * 100) / max) * 100;
            const tl = ((tbill * 100) / max) * 100;
            return (
              <li key={c.key}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className={`min-w-0 truncate text-[14px] ${t.name}`}>{c.label}</span>
                  <span className="flex shrink-0 items-baseline gap-2">
                    <span className={`font-mono text-[15px] tabular-nums ${t.value}`}>
                      {value(c)}
                    </span>
                    <span className={`font-mono text-[12px] tabular-nums ${up ? t.up : t.down}`}>
                      {pp(c.median - tbill)}
                    </span>
                  </span>
                </div>
                <div className="relative mt-2.5 h-3" aria-hidden>
                  <span className={`absolute inset-0 ${sweep}`}>
                    <span className={`absolute inset-x-0 top-1/2 h-px ${t.axisLow}`} />
                    <span
                      className={`absolute top-1/2 h-0.5 -translate-y-1/2 ${t.axisHigh}`}
                      style={{ left: `${tl}%`, right: 0 }}
                    />
                    <span
                      className={`absolute inset-y-0 border-l border-dashed ${t.dash}`}
                      style={{ left: `${tl}%` }}
                    />
                  </span>
                  <span
                    className={`absolute top-1/2 size-[11px] -translate-y-1/2 ${pin}`}
                    style={{ left: `${left}%`, ...pinStyle((c.median * 100) / max) }}
                  >
                    <span
                      className={`absolute inset-0 -translate-x-1/2 rounded-full ring-[3px] ${t.ring} ${up ? t.dotUp : t.dotDown}`}
                    />
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
        <div className={`relative mt-3 h-4 font-mono text-[11px] ${t.tickLabel}`}>
          <span className="absolute left-0">0%</span>
          <span
            className="absolute -translate-x-1/2 whitespace-nowrap"
            style={{ left: `${((tbill * 100) / max) * 100}%` }}
          >
            3M T-bill {fmt(tbill)}
          </span>
          <span className="absolute right-0">{max}%</span>
        </div>
      </div>
    </>
  );
}

/**
 * Loading stand-in with the scale's box at every width: the same reserved ruler heights on wide
 * screens, and `phoneRows` bars below 640px. Pulses dark or light by tone.
 */
export function YieldScaleSkeleton({ tone, phoneRows = 6 }: { tone: Tone; phoneRows?: number }) {
  const t = THEME[tone];
  const bone = tone === 'dark' ? 'skeleton-dark' : 'skeleton';
  return (
    <div aria-hidden>
      <div className="@container hidden sm:block">
        <div className="relative h-[286px] @min-[600px]:h-[222px] @min-[860px]:h-[158px] @min-[1190px]:h-[94px]">
          <span className={`absolute inset-x-2 bottom-[34px] h-px ${t.axisLow}`} />
          {[12, 30, 46, 62, 80].map((f) => (
            <span
              key={f}
              className={`absolute bottom-[34px] h-10 w-[128px] rounded-md ${bone}`}
              style={{ left: `${f}%`, marginLeft: 7 }}
            />
          ))}
        </div>
      </div>
      <div className="sm:hidden">
        <ul className="flex flex-col gap-4">
          {Array.from({ length: phoneRows }, (_, i) => (
            <li key={i}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[14px]">
                  <Ph tone={tone}>Lending</Ph>
                </span>
                <span className="font-mono text-[15px]">
                  <Ph tone={tone}>4.03% −0.36 pp</Ph>
                </span>
              </div>
              <div className="relative mt-2.5 h-3">
                <span className={`absolute inset-x-0 top-1/2 h-px ${t.axisLow}`} />
              </div>
            </li>
          ))}
        </ul>
        <div className="mt-3 h-4 font-mono text-[11px]" />
      </div>
    </div>
  );
}

function TbillLabel({ t, tbill }: { t: (typeof THEME)[Tone]; tbill: number }) {
  return (
    <>
      <div className={`text-[12px] leading-4 ${t.name}`}>3M T-bill</div>
      <div className={`font-mono text-[15px] leading-5 tabular-nums ${t.value}`}>{fmt(tbill)}</div>
      <div className={`font-mono text-[12px] leading-4 ${t.tickLabel}`}>risk-free</div>
    </>
  );
}
