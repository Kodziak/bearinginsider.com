import { signed } from '@/lib/format';
/** Server-rendered SVG charts. No client JS. */

/**
 * Small line of the last days, in one neutral ink: it shows shape, the number beside it carries
 * the change. A dashed line marks where the window started, so a flat or falling stretch reads at
 * a glance, and a dot marks today. Colour only where it says something: a fall is red.
 */
export function Sparkline({
  values,
  width = 88,
  height = 28,
  change = false,
  animate = false,
}: {
  values: number[];
  width?: number;
  height?: number;
  /** Print the change from the first to the last value beside the line. */
  change?: boolean;
  /**
   * Draw in once on mount: the line draws itself, the area fades in and the end dot pops. Off by
   * default: tables hold hundreds of these, and each would run its own animation.
   */
  animate?: boolean;
}) {
  if (values.length < 2) return <span className="text-[12px] text-faint">—</span>;
  const pad = 3;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const x = (i: number) => (i / (values.length - 1)) * (width - pad * 2) + pad;
  const y = (v: number) => height - pad - ((v - min) / span) * (height - pad * 2);
  const pts = values.map((v, i) => [x(i), y(v)] as const);
  const line = pts
    .map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`)
    .join(' ');
  const area = `${line} L${pts.at(-1)![0].toFixed(1)} ${height} L${pts[0]![0].toFixed(1)} ${height} Z`;
  const first = values[0]!;
  const last = values.at(-1)!;
  const delta = first === 0 ? null : last / first - 1;
  const falling = delta !== null && delta < -0.00005;
  // The line stays grey: share prices mostly rise, so a column of pine lines would say nothing.
  // A falling price is a red flag and turns the line red. With `change`, the figure carries the pine.
  const rising = change && delta !== null && delta > 0.00005;
  const ink = falling ? 'var(--color-down)' : 'var(--color-muted)';
  const [lx, ly] = pts.at(-1)!;
  const id = `spark-${Math.round(first * 1e6) % 1e6}-${values.length}-${Math.round(last * 1e6) % 1e6}`;
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        aria-hidden
        className="overflow-visible"
      >
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={ink} stopOpacity={0.14} />
            <stop offset="1" stopColor={ink} stopOpacity={0} />
          </linearGradient>
        </defs>
        <path
          d={area}
          fill={`url(#${id})`}
          className={animate ? 'anim-fade' : undefined}
          style={animate ? { ['--at' as string]: '600ms' } : undefined}
        />
        <line
          x1={pad}
          x2={width - pad}
          y1={y(first)}
          y2={y(first)}
          stroke="var(--color-s3)"
          strokeWidth={1}
          strokeDasharray="2 3"
        />
        <path
          d={line}
          fill="none"
          stroke={ink}
          strokeWidth={1.5}
          strokeLinejoin="round"
          strokeLinecap="round"
          pathLength={animate ? 1 : undefined}
          className={animate ? 'spark-draw' : undefined}
        />
        <circle
          cx={lx}
          cy={ly}
          r={2.5}
          fill={ink}
          className={animate ? 'anim-pop' : undefined}
          style={animate ? { ['--at' as string]: '1100ms' } : undefined}
        />
      </svg>
      {change && delta !== null ? (
        <span
          className={`w-[52px] text-right font-mono text-[12px] tabular-nums ${falling ? 'text-down' : rising ? 'text-accent' : 'text-muted'}`}
        >
          {signed(delta * 100, 2, '%')}
        </span>
      ) : null}
    </span>
  );
}

export function DivergingBars({
  values,
  now,
  height = 96,
}: {
  values: { day: number; v: number }[];
  now: number;
  height?: number;
}) {
  if (values.length === 0)
    return <p className="text-[13px] text-faint">No flows in the last 30 days.</p>;
  const max = Math.max(...values.map((v) => Math.abs(v.v))) || 1;
  const width = 360;
  const bar = width / 30;
  const mid = height / 2;
  const start = now - 30 * 86_400_000;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full" aria-label="Daily net flows">
      <line x1={0} x2={width} y1={mid} y2={mid} stroke="var(--color-rule)" />
      {values.map((v) => {
        const i = Math.floor((v.day - start) / 86_400_000);
        const h = (Math.abs(v.v) / max) * (mid - 2);
        const up = v.v >= 0;
        return (
          <rect
            key={v.day}
            x={i * bar + 1.5}
            width={bar - 3}
            y={v.v >= 0 ? mid - h : mid}
            height={Math.max(1, h)}
            fill={v.v >= 0 ? 'var(--color-up)' : 'var(--color-down)'}
            opacity={0.85}
            className="anim-grow-y"
            style={{
              // Inflows grow up from the zero line, outflows down from it. Staggered left to right.
              transformBox: 'fill-box',
              transformOrigin: up ? 'center bottom' : 'center top',
              ['--at' as string]: `${100 + Math.round((i * 400) / 30)}ms`,
              ['--dur' as string]: '500ms',
            }}
          />
        );
      })}
    </svg>
  );
}

export function StackedShare({ parts }: { parts: number[] }) {
  const colors = [
    'var(--color-accent)',
    'var(--color-series)',
    'var(--color-s3)',
    'var(--color-rule)',
  ];
  return (
    <div
      className="anim-sweep flex h-2 w-full gap-0.5 overflow-hidden rounded-full"
      style={{ ['--dur' as string]: '700ms' }}
    >
      {parts.map((p, i) => (
        <span key={i} style={{ width: `${p * 100}%`, background: colors[Math.min(i, 3)] }} />
      ))}
    </div>
  );
}
