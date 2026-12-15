import Link from 'next/link';
import { Card, CardHeader, Pill } from '@/components/ui';
import { pct, usd } from '@/lib/format';
import { fmtApy } from './format';
import { PLATFORM_LABEL } from './platform';
import type { UnifiedMarket } from './unified';

/** Loan assets grouped by what they are pegged to. Order is the display order. */
const GROUPS = [
  { key: 'usd', label: 'USD stablecoins', test: /USD|DAI|GHO|FRAX|USDT|USDC|USD₮/i },
  { key: 'eur', label: 'EUR stablecoins', test: /EUR/i },
  { key: 'eth', label: 'ETH', test: /ETH/i },
  { key: 'btc', label: 'BTC', test: /BTC/i },
] as const;

const groupOf = (m: UnifiedMarket) => GROUPS.find((g) => g.test.test(m.loanSymbol))?.key ?? 'other';

const median = (xs: number[]) => {
  const s = xs.toSorted((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};

/** Utilization from which the remaining liquidity is called out. */
const TIGHT = 0.95;

/**
 * Three facts over the listed markets: supply APY by loan asset against the T-bill, the highest
 * supply APYs with what drives them, and the markets with almost no liquidity left.
 */
export function MarketOverview({
  rows,
  suppliedAsOf,
  tbill,
}: {
  rows: UnifiedMarket[];
  /** Oldest input behind the USD sums, already formatted, and whether it is past its refresh age. */
  suppliedAsOf: { label: string; stale: boolean } | null;
  /** asOf: the quote day, already formatted. */
  tbill: { apy: number; asOf: string } | null;
}) {
  const priced = rows.filter((m) => m.supplyApy !== null && !m.small);
  if (priced.length < 3) return null;

  // A reserve nothing is borrowed from (collateral only, or borrowing off) pays 0% by design: it
  // is not a loan market, and counting it would pull the medians to zero.
  const lent = priced.filter((m) => m.borrowedUsd === null || m.borrowedUsd > 0);
  const unlent = priced.length - lent.length;
  const groups = [...GROUPS, { key: 'other', label: 'Other assets' } as const]
    .map((g) => {
      const ms = lent.filter((m) => groupOf(m) === g.key);
      const apys = ms.map((m) => m.supplyApy!);
      return ms.length
        ? {
            key: g.key,
            label: g.label,
            count: ms.length,
            median: median(apys),
            min: Math.min(...apys),
            max: Math.max(...apys),
            supplied: ms.reduce((a, m) => a + (m.suppliedUsd ?? 0), 0),
          }
        : null;
    })
    .filter((g) => g !== null);
  const scale = Math.max(0.08, ...groups.map((g) => g.max), tbill?.apy ?? 0) * 1.05;
  const at = (x: number) => `${Math.min(100, (x / scale) * 100)}%`;

  const top = priced.toSorted((a, b) => b.supplyApy! - a.supplyApy!).slice(0, 5);
  const why = (m: UnifiedMarket) =>
    [
      m.supplyNote,
      m.utilization !== null && m.utilization >= 0.9
        ? `Utilization ${pct(m.utilization, 0)}`
        : null,
      m.status?.label ?? null,
    ].filter((x): x is string => Boolean(x));

  const tight = rows
    .filter((m) => m.utilization !== null && m.utilization >= TIGHT && (m.suppliedUsd ?? 0) > 0)
    .toSorted((a, b) => (b.suppliedUsd ?? 0) - (a.suppliedUsd ?? 0))
    .slice(0, 5);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 xl:grid-cols-3">
      <Card className="p-4 sm:p-5 lg:p-7">
        <CardHeader
          title="Supply APY by loan asset"
          subtitle="Median of the markets listed below, with the range from lowest to highest"
        />
        <ul className="mt-5 flex flex-col">
          {groups.map((g) => (
            <li
              key={g.key}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 border-b border-rule py-3 last:border-b-0"
            >
              <span className="min-w-0">
                <span className="block text-[14px] text-ink">{g.label}</span>
                <span className="block text-[12px] text-muted">
                  {g.count} {g.count === 1 ? 'market' : 'markets'} · {usd(g.supplied)}
                </span>
              </span>
              <span className="relative col-span-2 row-start-2 h-4">
                <span className="absolute inset-x-0 top-1/2 h-px bg-rule" />
                <span
                  className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-s3"
                  style={{ left: at(g.min), width: `calc(${at(g.max)} - ${at(g.min)} + 2px)` }}
                />
                <span
                  className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-ink"
                  style={{ left: at(g.median) }}
                />
                {tbill && g.key === 'usd' ? (
                  <span
                    className="absolute inset-y-0 w-0 border-l border-dashed border-accent"
                    style={{ left: at(tbill.apy) }}
                    title={`3M T-bill ${pct(tbill.apy)}`}
                  />
                ) : null}
              </span>
              <span className="text-right">
                <span className="block font-mono text-[14px] text-ink tabular-nums">
                  {fmtApy(g.median)}
                </span>
                <span className="block font-mono text-[11px] text-muted tabular-nums">
                  {fmtApy(g.min)}–{fmtApy(g.max)}
                </span>
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-[12px] text-muted">
          Supply APY excludes incentives.{' '}
          {tbill
            ? `Dashed line: 3M T-bill ${pct(tbill.apy)}, U.S. Treasury, as of ${tbill.asOf}. Drawn on the USD row only.`
            : 'No T-bill rate stored yet.'}{' '}
          Markets under {usd(10_000)} supplied are left out
          {unlent
            ? `, and so are ${unlent} with nothing borrowed, which pay no supply interest`
            : ''}
          .{' '}
          {suppliedAsOf ? (
            <span className={suppliedAsOf.stale ? 'text-stale' : undefined}>
              USD supplied as of {suppliedAsOf.label}, its oldest input.
            </span>
          ) : null}
        </p>
      </Card>

      <Card className="p-4 sm:p-5 lg:p-7">
        <CardHeader
          title="Highest supply APY"
          subtitle="Of the markets listed below, with what sits behind each rate"
        />
        <ul className="mt-4">
          {top.map((m) => (
            <li key={m.key} className="border-b border-rule last:border-b-0">
              <Link
                href={m.href}
                className="flex min-h-11 items-center justify-between gap-3 py-2.5 hover:text-ink"
              >
                <span className="min-w-0">
                  <span className="block truncate text-[14px] text-ink">{m.label}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[12px] text-muted">
                    {PLATFORM_LABEL[m.platform]}
                    {why(m).map((t) => (
                      <Pill key={t} tone="muted">
                        {t}
                      </Pill>
                    ))}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-[14px] text-ink tabular-nums">
                  {fmtApy(m.supplyApy)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Card>
      <Card className="p-4 sm:p-5 lg:col-span-2 lg:p-7 xl:col-span-1">
        <CardHeader
          title="Almost no liquidity left"
          subtitle={`Utilization ${pct(TIGHT, 0)} or more: suppliers may wait to withdraw until borrowers repay`}
        />
        {tight.length === 0 ? (
          <p className="mt-4 text-[14px] text-muted">
            No listed market is at {pct(TIGHT, 0)} utilization or more.
          </p>
        ) : (
          <ul className="mt-4">
            {tight.map((m) => (
              <li key={m.key} className="border-b border-rule last:border-b-0">
                <Link
                  href={m.href}
                  className="flex min-h-11 items-center justify-between gap-3 py-2.5"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] text-ink">{m.label}</span>
                    <span className="block text-[12px] text-muted">
                      {PLATFORM_LABEL[m.platform]} · {m.liquidityText} left of {m.suppliedText}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[14px] text-stale tabular-nums">
                    {pct(m.utilization, 1)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
