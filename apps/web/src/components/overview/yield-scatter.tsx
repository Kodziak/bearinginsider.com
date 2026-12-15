'use client';

import { useEffect, useRef, useState } from 'react';
import { CATEGORY_LABEL, pct, usd, usdRound, YIELD_SIZE_SPLIT as SIZE_SPLIT } from '@/lib/format';

export interface ScatterDot {
  slug: string;
  name: string;
  category: string;
  tvl: number;
  apy: number;
}

const W_WIDE = 1200;
const H_WIDE = 460;
/** Below this container width the plot is drawn at real pixel size so text stays readable. */
const NARROW = 900;
/** Named on the plot: the highest yields and the largest products. */
const TOP_YIELDS = 5;
const TOP_SIZES = 3;

// Rounded so server and browser print the same attribute (Math.log10 can differ in the last digit).
const r2 = (n: number) => Math.round(n * 100) / 100;

const niceMax = (v: number) => {
  const step = v > 0.2 ? 0.05 : 0.02;
  return Math.max(step, Math.ceil(v / step) * step);
};

/** Triangle centred on (cx, cy), pointing up for a value above the scale, down for one below. */
function triangle(cx: number, cy: number, up: boolean, r: number): string {
  const d = up ? -1 : 1;
  return `M${r2(cx)},${r2(cy + d * r)} L${r2(cx - r)},${r2(cy - d * r * 0.6)} L${r2(cx + r)},${r2(cy - d * r * 0.6)} Z`;
}

interface Quadrant {
  above: boolean;
  large: boolean;
  count: number;
  tvl: number;
}

export function YieldScatter({
  dots: all,
  tbill,
}: {
  dots: ScatterDot[];
  /** 13-week T-bill as an APY (ratio); null draws no yield split. */
  tbill: number | null;
}) {
  // A product without a finite APY or TVL has no place on the plot and would break the scales.
  const valid = all.filter((d) => Number.isFinite(d.apy) && Number.isFinite(d.tvl) && d.tvl > 0);
  const cats = [...new Set(valid.map((d) => d.category))].toSorted(
    (a, b) =>
      valid.filter((d) => d.category === b).length - valid.filter((d) => d.category === a).length,
  );
  const [cat, setCat] = useState<string | null>(null);
  const dots = cat ? valid.filter((d) => d.category === cat) : valid;
  const [hover, setHover] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [cw, setCw] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setCw(Math.round(e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const narrow = cw !== null && cw < NARROW;
  const W = narrow ? Math.max(260, cw) : W_WIDE;
  const H = narrow ? 340 : H_WIDE;
  const M = narrow ? { l: 40, r: 12, t: 22, b: 32 } : { l: 52, r: 24, t: 26, b: 36 };
  const loD = 5; // $100K, the TVL floor
  const hiD = Math.max(loD + 1, Math.ceil(Math.log10(Math.max(...valid.map((d) => d.tvl), 1e6))));
  // The scale follows the bulk of all products (not the filtered few), so switching categories
  // keeps the axes still. Dots beyond the scale sit on its edge as a triangle with the real value.
  const sorted = valid.map((d) => d.apy).toSorted((a, b) => a - b);
  const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
  // Up to 30% is drawn to scale, so the highest yields are real dots, not triangles on the edge.
  const yMax = niceMax(Math.max(Math.min(sorted.at(-1) ?? 0, 0.3), q(0.97) * 1.15, 0.08));
  const yMin = Math.min(
    0,
    Math.floor(Math.max(sorted[0] ?? 0, Math.min(q(0.03) * 1.25, -0.02)) / 0.02) * 0.02,
  );
  const yc = (apy: number) => Math.min(yMax, Math.max(yMin, apy));
  const x = (tvl: number) => r2(M.l + ((Math.log10(tvl) - loD) / (hiD - loD)) * (W - M.l - M.r));
  // Empty bands above and below the data hold the quadrant captions, clear of the dots.
  const band = narrow ? 0 : 44;
  const y = (apy: number) =>
    r2(M.t + band + (1 - (apy - yMin) / (yMax - yMin)) * (H - M.t - M.b - 2 * band));
  const allXTicks = Array.from({ length: hiD - loD + 1 }, (_, i) => 10 ** (loD + i));
  const stride = narrow
    ? Math.ceil(allXTicks.length / Math.max(1, Math.floor((W - M.l - M.r) / 64)))
    : 1;
  const xTicks = allXTicks.filter((_, i) => i % stride === 0);
  const span = yMax - yMin;
  const yStep = [0.02, 0.04, 0.05, 0.1, 0.2].find((st) => span / st <= 6) ?? 0.5;
  const yTicks = Array.from(
    { length: Math.floor(yMax / yStep) - Math.ceil(yMin / yStep - 1e-9) + 1 },
    (_, i) => r2((Math.ceil(yMin / yStep - 1e-9) + i) * yStep * 100) / 100,
  );

  const split = tbill !== null && tbill > yMin && tbill < yMax ? tbill : null;
  const isAbove = (d: ScatterDot) => split === null || d.apy >= split;
  const sx = x(SIZE_SPLIT);
  const sy = split === null ? null : y(split);
  const quads: Quadrant[] = [true, false].flatMap((above) =>
    [false, true].map((large) => {
      const inQ = dots.filter(
        (d) => (split === null ? above : isAbove(d) === above) && d.tvl >= SIZE_SPLIT === large,
      );
      return { above, large, count: inQ.length, tvl: inQ.reduce((s, d) => s + d.tvl, 0) };
    }),
  );

  // Names: the top yields and the largest products, skipping a label that would overlap one placed.
  const named = new Set([
    ...dots
      .toSorted((a, b) => b.apy - a.apy)
      .slice(0, TOP_YIELDS)
      .map((d) => d.slug),
    ...dots
      .toSorted((a, b) => b.tvl - a.tvl)
      .slice(0, TOP_SIZES)
      .map((d) => d.slug),
  ]);
  // Quadrant captions are placed first, so no product name is drawn over them.
  const capW = 250;
  const placed: { x0: number; x1: number; y0: number; y1: number }[] = [
    { x0: M.l, x1: M.l + capW, y0: M.t, y1: M.t + 44 },
    { x0: W - M.r - capW, x1: W - M.r, y0: M.t, y1: M.t + 44 },
    { x0: M.l, x1: M.l + capW, y0: H - M.b - 44, y1: H - M.b },
    { x0: W - M.r - capW, x1: W - M.r, y0: H - M.b - 44, y1: H - M.b },
  ];
  for (const d of dots.filter((dd) => named.has(dd.slug))) {
    const cx = x(d.tvl);
    const cy = y(yc(d.apy));
    placed.push({ x0: cx - 9, x1: cx + 9, y0: cy - 9, y1: cy + 9 });
  }
  const labels = narrow
    ? []
    : dots
        .filter((d) => named.has(d.slug))
        .toSorted((a, b) => b.apy - a.apy)
        .flatMap((d) => {
          const cx = x(d.tvl);
          const cy = y(yc(d.apy));
          const w = d.name.length * 7.4 + 4;
          const hits = (b: { x0: number; x1: number; y0: number; y1: number }) =>
            b.x0 < M.l ||
            b.x1 > W - M.r ||
            placed.some((p) => b.x0 < p.x1 && b.x1 > p.x0 && b.y0 < p.y1 && b.y1 > p.y0);
          // Right of the dot first, then left; a name with room on neither side is left to hover.
          for (const right of [true, false]) {
            const x0 = right ? cx + 12 : cx - 12 - w;
            const b = { x0, x1: x0 + w, y0: cy - 9, y1: cy + 9 };
            if (hits(b)) continue;
            placed.push(b);
            return [
              {
                d,
                x: right ? cx + 12 : cx - 12,
                y: cy + 4.5,
                anchor: (right ? 'start' : 'end') as 'start' | 'end',
              },
            ];
          }
          return [];
        });

  const h = hover === null ? null : (dots.find((d) => d.slug === hover) ?? null);
  const fill = (d: ScatterDot) => (isAbove(d) ? 'var(--color-accent)' : 'var(--color-s3)');
  const quadText = (qd: Quadrant) =>
    `${split === null ? '' : `${qd.above ? 'Above' : 'Below'} T-bill · `}${qd.large ? `${usdRound(SIZE_SPLIT)} and over` : `under ${usdRound(SIZE_SPLIT)}`}`;

  return (
    <div>
      <label className="mb-4 block sm:hidden">
        <span className="sr-only">Category</span>
        <select
          value={cat ?? ''}
          onChange={(e) => {
            setCat(e.target.value || null);
            setHover(null);
          }}
          className="h-11 w-full rounded-full border border-rule bg-surface px-4 text-[16px] text-ink"
        >
          <option value="">All categories</option>
          {cats.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABEL[c] ?? c}
            </option>
          ))}
        </select>
      </label>
      <div className="mb-4 hidden flex-wrap gap-1.5 sm:flex">
        {[null, ...cats].map((c) => (
          <button
            key={c ?? 'all'}
            type="button"
            onClick={() => {
              setCat(c);
              setHover(null);
            }}
            aria-pressed={cat === c}
            className={`h-8 shrink-0 rounded-full border px-3 text-[13px] transition-colors ${
              cat === c
                ? 'border-ink bg-ink text-surface'
                : 'border-rule bg-surface text-muted hover:text-ink'
            }`}
          >
            {c === null ? 'All' : (CATEGORY_LABEL[c] ?? c)}
          </button>
        ))}
      </div>

      <div ref={box} className="relative" style={{ aspectRatio: `${W} / ${H}` }}>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="absolute inset-0 size-full"
          role="img"
          aria-label={`30-day APY against TVL for ${dots.length} products${split !== null ? `, split at the T-bill yield of ${pct(split)}` : ''} and at ${usdRound(SIZE_SPLIT)}`}
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) setHover(null);
          }}
        >
          {/* Quadrant fields: green above the T-bill, grey below; the large side a shade deeper. */}
          {sy !== null ? (
            <>
              <rect
                x={M.l}
                y={M.t}
                width={sx - M.l}
                height={sy - M.t}
                fill="var(--color-accent-soft)"
                opacity={0.55}
              />
              <rect
                x={sx}
                y={M.t}
                width={W - M.r - sx}
                height={sy - M.t}
                fill="var(--color-accent-soft)"
              />
              <rect
                x={M.l}
                y={sy}
                width={sx - M.l}
                height={H - M.b - sy}
                fill="var(--color-wash)"
              />
              <rect
                x={sx}
                y={sy}
                width={W - M.r - sx}
                height={H - M.b - sy}
                fill="var(--color-tile)"
              />
            </>
          ) : (
            <rect
              x={sx}
              y={M.t}
              width={W - M.r - sx}
              height={H - M.t - M.b}
              fill="var(--color-wash)"
            />
          )}
          {yTicks.map((t) => (
            <g key={t}>
              <line x1={M.l} x2={W - M.r} y1={y(t)} y2={y(t)} stroke="var(--color-rule)" />
              <text
                x={M.l - 10}
                y={y(t) + 4}
                textAnchor="end"
                className="fill-faint font-mono text-[12px]"
              >
                {pct(t, 0)}
              </text>
            </g>
          ))}
          {xTicks.map((t) => (
            <text
              key={t}
              x={x(t)}
              y={H - 12}
              textAnchor="middle"
              className="fill-faint font-mono text-[12px]"
            >
              {usdRound(t)}
            </text>
          ))}
          <line
            x1={sx}
            x2={sx}
            y1={M.t}
            y2={H - M.b}
            stroke="var(--color-ink)"
            strokeOpacity={0.55}
          />
          <text x={sx} y={M.t - 8} textAnchor="middle" className="fill-muted font-mono text-[12px]">
            {usdRound(SIZE_SPLIT)}
          </text>
          {sy !== null ? (
            <>
              <line
                x1={M.l}
                x2={W - M.r}
                y1={sy}
                y2={sy}
                stroke="var(--color-ink)"
                strokeOpacity={0.55}
              />
            </>
          ) : null}

          {!narrow
            ? quads.map((qd) => {
                if (split === null && !qd.above) return null;
                const right = qd.large;
                const top = qd.above;
                const tx = right ? W - M.r - 12 : M.l + 12;
                const ty = top ? M.t + 20 : (sy ?? M.t) + (H - M.b - (sy ?? M.t)) - 26;
                return (
                  <text
                    key={`${qd.above}${qd.large}`}
                    x={tx}
                    y={ty}
                    textAnchor={right ? 'end' : 'start'}
                    className="font-mono text-[12px]"
                  >
                    <tspan className="fill-muted">{quadText(qd)}</tspan>
                    <tspan x={tx} dy={16} className={qd.above ? 'fill-accent' : 'fill-muted'}>
                      {qd.count} {qd.count === 1 ? 'product' : 'products'} · {usd(qd.tvl)}
                    </tspan>
                  </text>
                );
              })
            : null}

          {dots.map((d) => {
            const cx = x(d.tvl);
            const cy = y(yc(d.apy));
            const out = d.apy > yMax || d.apy < yMin;
            const on = hover === d.slug;
            const dim = hover !== null && !on;
            return (
              <g
                key={d.slug}
                onPointerEnter={() => setHover(d.slug)}
                onPointerDown={() => setHover(d.slug)}
                onPointerLeave={(e) => {
                  if (e.pointerType === 'mouse') setHover(null);
                }}
              >
                <circle cx={cx} cy={cy} r={12} fill="transparent" />
                {out ? (
                  <path
                    d={triangle(cx, cy, d.apy > yMax, on ? 8 : 6.5)}
                    fill={fill(d)}
                    stroke="var(--color-surface)"
                    strokeWidth={1.5}
                    opacity={dim ? 0.45 : 1}
                  />
                ) : (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={on ? 6.5 : 5}
                    fill={fill(d)}
                    stroke="var(--color-surface)"
                    strokeWidth={1.5}
                    opacity={dim ? 0.45 : 1}
                  />
                )}
                {!narrow && named.has(d.slug) ? (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={8.5}
                    fill="none"
                    stroke="var(--color-ink)"
                    strokeWidth={1.25}
                  />
                ) : null}
              </g>
            );
          })}
          {sy !== null ? (
            <text
              x={W - M.r - 8}
              y={sy - 6}
              textAnchor="end"
              className="pointer-events-none fill-ink font-mono text-[12px]"
              style={{ paintOrder: 'stroke', stroke: 'var(--color-surface)', strokeWidth: 3 }}
            >
              T-bill {pct(split!)}
            </text>
          ) : null}
          {labels.map((l) => (
            <text
              key={l.d.slug}
              x={l.x}
              y={l.y}
              textAnchor={l.anchor}
              className="pointer-events-none fill-ink text-[13px]"
              style={{ paintOrder: 'stroke', stroke: 'var(--color-surface)', strokeWidth: 3 }}
            >
              {l.d.name}
            </text>
          ))}
        </svg>
        {h ? (
          <div
            className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded border border-rule bg-surface px-3 py-2 text-[13px] whitespace-nowrap shadow-[0_2px_8px_#15181c20]"
            style={{
              left: `${Math.min(80, Math.max(20, (x(h.tvl) / W) * 100))}%`,
              top: `calc(${(y(yc(h.apy)) / H) * 100}% - 14px)`,
            }}
          >
            <div className="font-medium text-ink">{h.name}</div>
            <div className="text-muted">{CATEGORY_LABEL[h.category] ?? h.category}</div>
            <div className="mt-1 font-mono text-ink tabular-nums">
              {pct(h.apy)} 30-day APY · {usd(h.tvl)}
            </div>
          </div>
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-[13px] text-muted">
        {split !== null ? (
          <>
            <span className="inline-flex items-center gap-2">
              <span className="size-2.5 rounded-full bg-accent" />
              At or above the T-bill
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="size-2.5 rounded-full bg-s3" />
              Below the T-bill
            </span>
          </>
        ) : null}
        {!narrow ? (
          <span className="inline-flex items-center gap-2">
            <span className="size-3 rounded-full border-[1.25px] border-ink" />
            Named: {TOP_YIELDS} highest yields and {TOP_SIZES} largest
          </span>
        ) : null}
        <span className="inline-flex items-center gap-2">
          <span className="text-[10px] text-faint">▲</span>
          Beyond the scale, at its edge
        </span>
      </div>
      {narrow ? (
        <ul className="mt-3 grid grid-cols-2 gap-2 font-mono text-[12px]">
          {quads
            .filter((qd) => split !== null || qd.above)
            .map((qd) => (
              <li key={`${qd.above}${qd.large}`} className="rounded-xl bg-tile px-3 py-2">
                <div className="text-muted">{quadText(qd)}</div>
                <div className={qd.above && split !== null ? 'text-accent' : 'text-ink'}>
                  {qd.count} · {usd(qd.tvl)}
                </div>
              </li>
            ))}
        </ul>
      ) : null}
    </div>
  );
}
