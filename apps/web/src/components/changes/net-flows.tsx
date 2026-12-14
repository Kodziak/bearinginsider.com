import Link from 'next/link';
import { Avatar, Card, CardHeader } from '@/components/ui';
import type { VaultSummary } from '@/lib/data';
import { initials, PROVIDER_NAME, signedUsd } from '@/lib/format';
import { productLogo } from '@/lib/logos';

export interface FlowRow {
  v: VaultSummary;
  flows: number;
}

/** Largest inflows and outflows, `n` of each, biggest inflow first and biggest outflow last. */
export function netFlowRows(vaults: VaultSummary[], n = 5): FlowRow[] {
  const rows = vaults
    .filter((v) => v.netFlows30dUsd !== null && v.netFlows30dUsd !== 0)
    .map((v) => ({ v, flows: v.netFlows30dUsd! }));
  const ins = rows.filter((r) => r.flows > 0).toSorted((a, b) => b.flows - a.flows);
  const outs = rows.filter((r) => r.flows < 0).toSorted((a, b) => a.flows - b.flows);
  return [...ins.slice(0, n), ...outs.slice(0, n).toReversed()];
}

/** Round axis step for a span, e.g. 223M → 50M. */
function step(span: number): number {
  const raw = span / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? raw;
}

/**
 * Diverging bars: net minted minus redeemed over 30 days, per product, around a zero line. Inflows
 * in pine to the right, outflows in red to the left, each bar labelled with its amount.
 */
export function NetFlows({ rows, covered }: { rows: FlowRow[]; covered: number }) {
  if (!rows.length) return null;
  const maxIn = Math.max(0, ...rows.map((r) => r.flows));
  const maxOut = Math.max(0, ...rows.map((r) => -r.flows));
  const s = step(maxIn + maxOut);
  const hi = Math.ceil(maxIn / s) * s;
  const lo = Math.ceil(maxOut / s) * s;
  const span = hi + lo || 1;
  const zero = (lo / span) * 100;
  const ticks: number[] = [];
  for (let t = -lo; t <= hi + 1e-9; t += s) ticks.push(t);
  const at = (x: number) => ((x + lo) / span) * 100;

  return (
    <Card>
      <div className="px-4 pt-5 pb-5 sm:px-5 lg:px-7 lg:pt-6">
        <CardHeader
          title="Net flows, 30 days"
          subtitle={`Tokens minted minus tokens redeemed, at the latest price. The ${rows.filter((r) => r.flows > 0).length} largest inflows and ${rows.filter((r) => r.flows < 0).length} largest outflows of ${covered} products with flow data.`}
        />
        <div className="@container mt-5">
          <div className="grid grid-cols-[minmax(0,7.5rem)_1fr] gap-x-3 @min-[560px]:grid-cols-[minmax(0,13rem)_1fr] @min-[560px]:gap-x-5">
            {rows.map(({ v, flows }, ri) => {
              const logo = productLogo(v);
              const left = flows < 0 ? at(flows) : zero;
              const width = (Math.abs(flows) / span) * 100;
              const label = signedUsd(flows);
              // Labels sit inside long bars and beside short ones.
              const inside = width > 22;
              return (
                <div key={v.slug} className="contents">
                  <Link
                    href={`/vaults/${v.slug}`}
                    className="flex min-w-0 items-center gap-2 py-1.5 text-[13px] text-ink hover:underline hover:decoration-s3 hover:underline-offset-2"
                  >
                    <Avatar text={initials(v.name)} src={logo} tone="soft" size={20} />
                    <span className="min-w-0 truncate">
                      {v.name}
                      <span className="block font-mono text-[12px] text-muted tabular-nums @min-[560px]:hidden">
                        {label}
                      </span>
                      <span className="hidden text-faint @min-[560px]:inline">
                        {' '}
                        · {PROVIDER_NAME[v.provider] ?? v.provider}
                      </span>
                    </span>
                  </Link>
                  <div className="relative h-9">
                    {ticks.map((t) => (
                      <span
                        key={t}
                        aria-hidden
                        className={`absolute inset-y-0 w-px ${t === 0 ? 'bg-s3' : 'bg-rule'}`}
                        style={{ left: `${at(t)}%` }}
                      />
                    ))}
                    <span
                      className={`anim-grow-x absolute top-1.5 bottom-1.5 rounded-[4px] ${flows > 0 ? 'bg-accent/80' : 'from-right bg-down/70'}`}
                      style={{
                        left: `${left}%`,
                        width: `${Math.max(width, 0.4)}%`,
                        ['--at' as string]: `${100 + Math.min(ri, 10) * 40}ms`,
                      }}
                    />
                    <span
                      className={`anim-fade absolute top-1/2 hidden -translate-y-1/2 font-mono text-[12px] whitespace-nowrap tabular-nums @min-[560px]:inline ${
                        inside ? 'text-white' : 'text-ink'
                      }`}
                      style={{
                        ['--at' as string]: `${100 + Math.min(ri, 10) * 40 + 500}ms`,
                        ...(flows > 0
                          ? inside
                            ? { right: `${100 - (zero + width)}%`, paddingRight: 8 }
                            : { left: `${zero + width}%`, paddingLeft: 6 }
                          : inside
                            ? { left: `${left}%`, paddingLeft: 8 }
                            : { right: `${100 - left}%`, paddingRight: 6 }),
                      }}
                    >
                      {label}
                    </span>
                  </div>
                </div>
              );
            })}
            <span />
            <div className="relative mt-1 h-5 font-mono text-[11px] text-faint tabular-nums">
              {ticks.map((t, i) => (
                <span
                  key={t}
                  // Ends and zero always show; between them only on wide containers, and never
                  // within 12% of the width of zero or an end, so labels do not run together.
                  className={`absolute -translate-x-1/2 ${
                    t === 0 || i === 0 || i === ticks.length - 1
                      ? Math.abs(at(t) - zero) < 12 && t !== 0
                        ? 'hidden'
                        : ''
                      : Math.abs(at(t) - zero) < 12 || at(t) < 12 || at(t) > 88
                        ? 'hidden'
                        : 'hidden @min-[560px]:inline'
                  } ${i === 0 ? 'translate-x-0' : ''} ${i === ticks.length - 1 ? '-translate-x-full' : ''}`}
                  style={{ left: `${at(t)}%` }}
                >
                  {t === 0 ? '$0' : signedUsd(t).replace('+', '')}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}
