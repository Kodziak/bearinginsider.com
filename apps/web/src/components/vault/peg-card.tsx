import type { PegSeries, PricePoint } from '@bearing/core';
import { Card, CardHeader } from '@/components/ui';
import { signed } from '@/lib/format';

const W = 600;
const H = 140;

const CURRENCY = { usd: { sign: '$', name: 'US dollar' }, eur: { sign: '€', name: 'euro' } };

const when = (t: number) =>
  new Date(t).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'UTC',
  }) + ' UTC';
const day = (t: number) =>
  new Date(t).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** Distance from the peg, in percent: "+0.01%", "−0.12%". */
function dev(p: number) {
  const d = (p - 1) * 100;
  return signed(d, 2, '%');
}

/** Keep each bucket's lowest and highest point, so a short dip survives the thinning. */
function thin(s: PricePoint[], buckets: number): PricePoint[] {
  if (s.length <= buckets * 2) return s;
  const size = Math.ceil(s.length / buckets);
  const out: PricePoint[] = [];
  for (let i = 0; i < s.length; i += size) {
    const b = s.slice(i, i + size);
    const lo = b.reduce((a, p) => (p[1] < a[1] ? p : a));
    const hi = b.reduce((a, p) => (p[1] > a[1] ? p : a));
    out.push(...(lo[0] <= hi[0] ? [lo, hi] : [hi, lo]));
  }
  return out;
}

/**
 * The vault's asset against its peg, from CoinGecko's aggregate price: about 90 days hourly, the
 * year's daily range, and the latest price. Numbers only: no depeg label, no threshold.
 */
export function PegCard({ series }: { series: PegSeries }) {
  const c = CURRENCY[series.peg];
  const s = series.stats;
  const fmt = (p: number) => `${c.sign}${p.toFixed(4)}`;

  const pts = thin(series.hourly, 300);
  const t0 = pts[0]![0];
  const t1 = pts.at(-1)![0];
  // Symmetric around the peg, never tighter than ±0.2%, so noise isn't blown up into a cliff.
  const half = Math.max(0.002, ...pts.map((p) => Math.abs(p[1] - 1) * 1.15));
  const x = (t: number) => ((t - t0) / (t1 - t0 || 1)) * W;
  const y = (p: number) => H / 2 - ((p - 1) / half) * (H / 2);
  const d = pts
    .map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`)
    .join('');

  const facts = [
    { label: 'Latest', value: fmt(s.price), note: dev(s.price) },
    { label: 'Lowest, 90 days', value: fmt(s.low.price), note: when(s.low.at) },
    { label: 'Highest, 90 days', value: fmt(s.high.price), note: when(s.high.at) },
    s.yearLow && s.yearHigh
      ? {
          label: 'Range, 1 year (daily)',
          value: `${fmt(s.yearLow.price)} – ${fmt(s.yearHigh.price)}`,
          note: `low on ${day(s.yearLow.at)}`,
        }
      : null,
  ].filter((f): f is { label: string; value: string; note: string } => f !== null);

  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title={`${series.symbol} against the ${c.name}`}
        subtitle={`The price of the vault's asset, ${series.symbol}, against ${c.sign}1. Hourly over 90 days, from CoinGecko's price across exchanges.`}
      />
      <div className="@container mt-5">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 @min-[720px]:grid-cols-4">
          {facts.map((f) => (
            <div
              key={f.label}
              className={`min-w-0 ${f.label.startsWith('Range') ? 'col-span-2 @min-[720px]:col-span-1' : ''}`}
            >
              <dt className="text-[12px] text-muted">{f.label}</dt>
              <dd className="mt-1 font-mono text-[15px] text-ink tabular-nums">{f.value}</dd>
              <dd className="mt-0.5 text-[12px] text-faint tabular-nums">{f.note}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="relative mt-6 pl-14">
        <div className="pointer-events-none absolute top-0 left-0 h-[140px] w-14 font-mono text-[11px] text-faint tabular-nums">
          <span className="absolute top-0 -translate-y-1/2">{fmt(1 + half)}</span>
          <span className="absolute top-1/2 -translate-y-1/2 text-muted">{fmt(1)}</span>
          <span className="absolute bottom-0 translate-y-1/2">{fmt(1 - half)}</span>
        </div>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="anim-sweep block h-[140px] w-full overflow-visible"
          role="img"
          aria-label={`${series.symbol} price over 90 days, between ${fmt(s.low.price)} and ${fmt(s.high.price)}`}
        >
          <line
            x1="0"
            x2={W}
            y1="0"
            y2="0"
            className="stroke-rule"
            vectorEffect="non-scaling-stroke"
          />
          <line
            x1="0"
            x2={W}
            y1={H}
            y2={H}
            className="stroke-rule"
            vectorEffect="non-scaling-stroke"
          />
          <line
            x1="0"
            x2={W}
            y1={H / 2}
            y2={H / 2}
            className="stroke-s3"
            strokeDasharray="4 4"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={d}
            fill="none"
            className="stroke-accent"
            strokeWidth={1.5}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <div className="mt-2 flex justify-between text-[11px] text-faint tabular-nums">
          <span>{day(t0)}</span>
          <span>{day(t1)}</span>
        </div>
      </div>

      <p className="mt-4 text-[12px] text-faint">
        Source:{' '}
        <a
          href={`https://www.coingecko.com/en/coins/${series.id}`}
          target="_blank"
          rel="noreferrer"
          className="text-muted hover:text-ink hover:underline"
        >
          CoinGecko
        </a>
        , volume-weighted price across exchanges. Hourly points can miss a move that lasted minutes.
        The 1-year range uses one price per day.
      </p>
    </Card>
  );
}
