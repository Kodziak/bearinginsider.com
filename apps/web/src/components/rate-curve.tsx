'use client';

import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import { fmtApy } from './markets/format';

export interface CurveSample {
  /** Utilization 0..1. */
  u: number;
  borrow: number;
  supply: number;
}

export interface CurveHistoryPoint {
  u: number;
  borrow: number;
}

interface Props {
  samples: CurveSample[];
  target: number;
  current: { u: number; borrow: number; supply: number } | null;
  history: CurveHistoryPoint[];
  /** What the observed APY averages over, shown in the legend. */
  historyNote: string | null;
  label: string;
  /** Name of the kink in labels: "Target" for Morpho, "Optimal" for Aave. */
  targetName?: string;
}

/** Below this container width the chart is drawn at its real pixel size with fewer labels. */
const COMPACT_BELOW = 860;
/** The lenders' side, what the product earns, is the subject: pine. Borrow is ink. */
const BORROW = 'var(--color-ink)';
const SUPPLY = 'var(--color-accent)';
const SURFACE = 'var(--color-surface)';

/** One decimal, except the kink itself when it is a whole percent (90%). */
const fmtU = (u: number, target: number) =>
  `${(u * 100).toFixed(u === target && Number.isInteger(Math.round(u * 1e6) / 1e4) ? 0 : 1)}%`;

function niceMax(v: number): number {
  const pow = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * pow >= v) return m * pow;
  return 10 * pow;
}

export function RateCurve({
  samples,
  target,
  current,
  history,
  label,
  targetName = 'Target',
}: Props) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const figRef = useRef<HTMLElement>(null);
  const [cw, setCw] = useState(960);
  useEffect(() => {
    const el = figRef.current;
    if (!el) return;
    setCw(Math.round(el.getBoundingClientRect().width) || 960);
    const ro = new ResizeObserver(([e]) => setCw(Math.round(e!.contentRect.width) || 960));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const W = Math.max(260, cw);
  const H = cw < 500 ? 260 : cw < COMPACT_BELOW ? 300 : 340;
  const M = { l: 52, r: 14, t: 26, b: 34 };
  const PW = W - M.l - M.r;
  const PH = H - M.t - M.b;
  const xTicks = cw < 500 ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1];

  const last = samples.at(-1)!;
  const atTarget = samples.find((s) => s.u === target)!;
  // Rates at 100% are 4x the rate at target before compounding. At the 200%/yr ceiling that is
  // thousands of percent, which flattens everything else, so switch to a log axis.
  const log = last.borrow / Math.max(atTarget.borrow, 1e-9) > 30;

  const positive = samples.flatMap((s) => [s.borrow, s.supply]).filter((v) => v > 0);
  const floor = log ? 10 ** Math.floor(Math.log10(Math.min(...positive))) : 0;
  const top = log ? 10 ** Math.ceil(Math.log10(last.borrow)) : niceMax(last.borrow);

  const x = (u: number) => M.l + u * PW;
  const y = (v: number) => {
    if (log) {
      const f =
        (Math.log10(Math.max(v, floor)) - Math.log10(floor)) /
        (Math.log10(top) - Math.log10(floor));
      return M.t + PH - f * PH;
    }
    return M.t + PH - (v / top) * PH;
  };

  const ticks: number[] = [];
  if (log) {
    for (let p = Math.log10(floor); p <= Math.log10(top) + 1e-9; p++) ticks.push(10 ** p);
  } else {
    const step = top / 4;
    for (let i = 0; i <= 4; i++) ticks.push(i * step);
  }

  const path = (pick: (s: CurveSample) => number) =>
    samples
      .filter((s) => !log || pick(s) > 0)
      .map((s, i) => `${i ? 'L' : 'M'}${x(s.u).toFixed(1)} ${y(pick(s)).toFixed(1)}`)
      .join(' ');
  const area = `${path((s) => s.supply)} L${x(last.u).toFixed(1)} ${M.t + PH} L${x(samples[0]!.u).toFixed(1)} ${M.t + PH} Z`;

  // Observed hours: where utilization sat over the last 7 days, as a rug on the x axis.
  const used = history.map((p) => p.u).filter((u) => u >= 0 && u <= 1);
  const usedLo = used.length ? Math.min(...used) : null;
  const usedHi = used.length ? Math.max(...used) : null;

  const h = hover === null ? null : samples[hover]!;
  const pick = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    if (px < M.l || px > M.l + PW) return setHover(null);
    setHover(nearest(samples, (px - M.l) / PW));
  };

  const tipW = 150;
  const tipX = x(h?.u ?? 0) + 12 + tipW > W - 4 ? x(h?.u ?? 0) - 12 - tipW : x(h?.u ?? 0) + 12;

  const flat = fmtApy(samples[0]!.borrow) === fmtApy(atTarget.borrow);
  const summary = flat
    ? `${label}. Borrow APY is flat at ${fmtApy(atTarget.borrow)} from 0% up to the ${fmtU(target, target)} ${targetName.toLowerCase()} utilization, then runs to ${fmtApy(last.borrow)} at 100%.`
    : `${label}. Borrow APY runs from ${fmtApy(samples[0]!.borrow)} at 0% utilization to ${fmtApy(atTarget.borrow)} at the ${fmtU(target, target)} ${targetName.toLowerCase()} and ${fmtApy(last.borrow)} at 100%.`;

  const readout = [
    current
      ? {
          k: `Now, ${fmtU(current.u, target)} used`,
          b: current.borrow,
          s: current.supply,
          now: true,
        }
      : null,
    { k: `${targetName}, ${fmtU(target, target)}`, b: atTarget.borrow, s: atTarget.supply },
    { k: 'Fully borrowed, 100%', b: last.borrow, s: last.supply },
  ].filter((r): r is { k: string; b: number; s: number; now?: boolean } => r !== null);

  // A point appears as the sweep reaches it.
  const reach = (px: number) => ({
    ['--at' as string]: `${150 + Math.round((900 * px) / W)}ms`,
  });
  return (
    <figure ref={figRef} className="@container m-0 min-w-0">
      <dl className="grid grid-cols-1 gap-px overflow-hidden rounded-[14px] border border-rule bg-rule min-[520px]:grid-cols-3">
        {readout.map((r) => (
          <div key={r.k} className="bg-surface px-4 py-3">
            <dt className={`text-[12px] ${r.now ? 'text-ink' : 'text-muted'}`}>{r.k}</dt>
            <dd className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-0.5 font-mono text-[14px] tabular-nums">
              <span>
                <span className="font-sans text-[12px] text-muted">Borrow </span>
                {fmtApy(r.b)}
              </span>
              <span className="text-accent">
                <span className="font-sans text-[12px] text-muted">Supply </span>
                {fmtApy(r.s)}
              </span>
            </dd>
          </div>
        ))}
      </dl>

      <div className="mt-5 mb-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] text-muted">
        <span className="inline-flex items-center gap-2">
          <span aria-hidden className="h-0.5 w-4 rounded-full bg-ink" />
          Borrow APY
        </span>
        <span className="inline-flex items-center gap-2">
          <span aria-hidden className="h-0.5 w-4 rounded-full bg-accent" />
          Supply APY
        </span>
        {usedLo !== null && usedHi !== null ? (
          <span className="inline-flex items-center gap-2">
            <span aria-hidden className="h-2.5 w-px bg-ink/50" />
            Utilization over the last 7 days, hourly: {fmtU(usedLo, -1)} to {fmtU(usedHi, -1)}
          </span>
        ) : null}
        {log ? (
          <span className="text-faint">Log scale: rates are very high near full use</span>
        ) : null}
      </div>

      {/* Fixed heights per width, so measuring the container after hydration never moves the page. */}
      <div className="h-[260px] @min-[500px]:h-[300px] @min-[860px]:h-[340px]">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          width={W}
          height={H}
          role="img"
          aria-label={summary}
          className="anim-sweep block max-w-full touch-pan-y select-none"
          onPointerDown={pick}
          onPointerMove={pick}
          onPointerLeave={(e) => {
            if (e.pointerType === 'mouse') setHover(null);
          }}
        >
          <title>{summary}</title>
          <defs>
            <clipPath id={`${id}-plot`}>
              <rect x={M.l} y={M.t - 6} width={PW} height={PH + 6} />
            </clipPath>
          </defs>

          {/* Above the target the rate climbs steeply. */}
          <rect
            x={x(target)}
            y={M.t}
            width={x(1) - x(target)}
            height={PH}
            fill="var(--color-wash)"
          />

          {ticks.map((t, i) => (
            <g key={t}>
              <line
                x1={M.l}
                x2={M.l + PW}
                y1={y(t)}
                y2={y(t)}
                stroke="var(--color-rule)"
                strokeDasharray={i === 0 ? undefined : '2 4'}
              />
              <text
                x={M.l - 8}
                y={y(t) + 4}
                textAnchor="end"
                fontSize="11"
                fill="var(--color-faint)"
              >
                {fmtApy(t)}
              </text>
            </g>
          ))}
          {xTicks.map((u) => (
            <text
              key={u}
              x={x(u)}
              y={M.t + PH + 18}
              textAnchor={u === 0 ? 'start' : u === 1 ? 'end' : 'middle'}
              fontSize="11"
              fill="var(--color-faint)"
            >
              {u * 100}%{u === 1 && cw >= 500 ? ' utilization' : ''}
            </text>
          ))}

          <g clipPath={`url(#${id}-plot)`}>
            <path d={area} fill={SUPPLY} fillOpacity="0.07" />
            <path
              d={path((s) => s.supply)}
              fill="none"
              stroke={SUPPLY}
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <path
              d={path((s) => s.borrow)}
              fill="none"
              stroke={BORROW}
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </g>

          {/* Where utilization sat, hour by hour */}
          {used.map((u, i) => (
            <line
              key={i}
              x1={x(u)}
              x2={x(u)}
              y1={M.t + PH - 7}
              y2={M.t + PH}
              stroke={BORROW}
              strokeOpacity="0.3"
            />
          ))}

          {/* Kink */}
          <line
            x1={x(target)}
            x2={x(target)}
            y1={M.t - 8}
            y2={M.t + PH}
            stroke="var(--color-faint)"
            strokeDasharray="3 3"
          />
          <text
            x={x(target) - 6}
            y={M.t - 12}
            textAnchor="end"
            fontSize="11"
            fill="var(--color-muted)"
          >
            {targetName} {fmtU(target, target)}
          </text>
          <circle
            className="anim-pop"
            style={reach(x(target))}
            cx={x(target)}
            cy={y(atTarget.borrow)}
            r="3.5"
            fill={BORROW}
            stroke={SURFACE}
            strokeWidth="2"
          />

          {/* Now */}
          {current ? (
            <g className="anim-pop" style={reach(x(current.u))}>
              <line
                x1={x(current.u)}
                x2={x(current.u)}
                y1={y(current.borrow)}
                y2={M.t + PH}
                stroke={BORROW}
                strokeOpacity="0.4"
              />
              <circle
                cx={x(current.u)}
                cy={y(current.supply)}
                r="4.5"
                fill={SUPPLY}
                stroke={SURFACE}
                strokeWidth="2"
              />
              <circle
                cx={x(current.u)}
                cy={y(current.borrow)}
                r="4.5"
                fill={BORROW}
                stroke={SURFACE}
                strokeWidth="2"
              />
            </g>
          ) : null}

          {/* Hover */}
          {h ? (
            <g pointerEvents="none">
              <line
                x1={x(h.u)}
                x2={x(h.u)}
                y1={M.t}
                y2={M.t + PH}
                stroke="var(--color-ink)"
                strokeOpacity="0.3"
              />
              <circle
                cx={x(h.u)}
                cy={y(h.supply)}
                r="3.5"
                fill={SUPPLY}
                stroke={SURFACE}
                strokeWidth="2"
              />
              <circle
                cx={x(h.u)}
                cy={y(h.borrow)}
                r="3.5"
                fill={BORROW}
                stroke={SURFACE}
                strokeWidth="2"
              />
              <g
                transform={`translate(${tipX} ${M.t + 4})`}
                className="transition-opacity duration-100 starting:opacity-0"
              >
                <rect
                  width={tipW}
                  height="62"
                  rx="10"
                  fill={SURFACE}
                  stroke="var(--color-rule)"
                  style={{ filter: 'drop-shadow(0 4px 12px rgb(20 21 23 / 0.08))' }}
                />
                <text x="10" y="19" fontSize="12" fill="var(--color-muted)">
                  Utilization {fmtU(h.u, target)}
                </text>
                <text x="10" y="37" fontSize="12" fill="var(--color-ink)">
                  Borrow {fmtApy(h.borrow)}
                </text>
                <text x="10" y="53" fontSize="12" fill="var(--color-accent)">
                  Supply {fmtApy(h.supply)}
                </text>
              </g>
            </g>
          ) : null}
        </svg>
      </div>
    </figure>
  );
}

function nearest(samples: CurveSample[], u: number): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const d = Math.abs(samples[i]!.u - u);
    if (d < bestD) {
      best = i;
      bestD = d;
    }
  }
  return best;
}
