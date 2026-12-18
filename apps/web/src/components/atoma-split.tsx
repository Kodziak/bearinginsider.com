import Link from 'next/link';
import type { AtomaPerformancePoint } from '@bearing/core';
import { atomaVenueLabel } from '@bearing/core';
import type { AtomaFacts } from '@/lib/data';
import { date, num, pct, usd, signed } from '@/lib/format';
import { MetricLabel } from './metric-label';
import { Card, CardHeader } from './ui';

const pp = (v: number | null) => (v === null ? '—' : signed(v * 100, 2, ' pp'));

/** Atoma's own sum of its two APRs. Null when either is missing. */
export function atomaBasePlusPoints(i: NonNullable<AtomaFacts['issuer']>): number | null {
  return i.apr !== null && i.pointsApr !== null ? i.apr + i.pointsApr : null;
}

/** Gross leverage as plain arithmetic on Atoma's health figures. */
export function atomaLeverage(h: NonNullable<NonNullable<AtomaFacts['issuer']>['health']>) {
  return h.totalNotional !== null && h.totalEquity !== null && h.totalEquity > 0
    ? h.totalNotional / h.totalEquity
    : null;
}

function Row({
  label,
  detail,
  value,
  note,
  strong,
  muted,
}: {
  label: React.ReactNode;
  detail: React.ReactNode;
  value: string;
  note?: string;
  strong?: boolean;
  muted?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-3">
      <div className="min-w-0">
        <dt
          className={`text-left ${strong ? 'font-medium' : ''} ${muted ? 'text-muted' : 'text-ink'}`}
        >
          {label}
        </dt>
        <dd className="mt-0.5 text-[13px] text-muted">{detail}</dd>
      </div>
      <div className="shrink-0 text-right">
        <span className={`font-mono tabular-nums ${muted ? 'text-muted' : 'text-ink'}`}>
          {value}
        </span>
        {note ? <div className="text-[12px] text-faint">{note}</div> : null}
      </div>
    </div>
  );
}

/**
 * Atoma's yield split, line by line: the base we measure, the base Atoma states, the points at
 * Atoma's valuation, and Atoma's own sum. The sum is not our total.
 */
export function AtomaSplitCard({ a, netApy }: { a: AtomaFacts; netApy: number | null }) {
  const i = a.issuer;
  const sum = i ? atomaBasePlusPoints(i) : null;
  const diff = netApy !== null && i?.apr != null ? netApy - i.apr : null;
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Base and points"
        subtitle="Atoma splits its yield into net revenue and venue points"
      />
      {!i ? (
        <p className="mt-4 text-[14px] text-stale">
          Atoma’s API was unavailable at the snapshot, so its stated figures and points are not
          known. The measured base APY above is unaffected.
        </p>
      ) : null}
      <dl className="mt-5 divide-y divide-rule border-y border-rule text-[14px]">
        <Row
          strong
          label={<MetricLabel id="atoma-apy-30d">Base APY (net revenue), measured</MetricLabel>}
          detail="30-day change of the on-chain share price, compounded to a year, after the performance fee. This is our headline."
          value={pct(netApy)}
          note={a.window30dDays ? `${a.window30dDays.toFixed(1)} days` : '30 days'}
        />
        {i ? (
          <Row
            label={<MetricLabel id="atoma-net-revenue-apr">Net revenue APR by Atoma</MetricLabel>}
            detail={
              <>
                Issuer-stated (apr in Atoma’s API); its window is not documented, so it is a
                cross-check, not our figure. Measured minus stated: {pp(diff)}.
              </>
            }
            value={pct(i.apr)}
            note="issuer-stated, window unknown"
          />
        ) : null}
        {i ? (
          <Row
            muted
            label={<MetricLabel id="atoma-points-apy">Points APY</MetricLabel>}
            detail="Venue points at the USD-per-point figures Atoma assumes. Points have no market price, so this is not in our total."
            value={pct(i.pointsApr)}
            note="not in total"
          />
        ) : null}
        {i ? (
          <Row
            muted
            label={
              <MetricLabel id="atoma-base-plus-points">
                Base plus points, Atoma’s valuation
              </MetricLabel>
            }
            detail="Atoma’s net revenue APR plus its points APR, added as Atoma does. Not BearingInsider’s total."
            value={pct(sum)}
            note="not our total"
          />
        ) : null}
      </dl>

      {i && i.points.length > 0 ? (
        <div className="mt-6">
          <h3 className="text-[14px] font-medium">Points by venue, at Atoma’s valuation</h3>
          <div className="@container mt-2">
            <table className="w-full text-[13px] tabular-nums">
              <thead className="text-left text-muted">
                <tr className="border-b border-rule">
                  <th className="py-2 pr-3 font-normal whitespace-nowrap">Venue</th>
                  <th className="hidden px-3 py-2 text-right font-normal whitespace-nowrap @min-[420px]:table-cell">
                    Points
                  </th>
                  <th className="hidden px-3 py-2 text-right font-normal whitespace-nowrap @min-[520px]:table-cell">
                    USD per point
                  </th>
                  <th className="py-2 pl-3 text-right font-normal whitespace-nowrap">Value</th>
                </tr>
              </thead>
              <tbody>
                {i.points.map((p) => (
                  <tr key={p.venue} className="border-b border-rule last:border-0">
                    <td className="py-2 pr-3 wrap-anywhere">
                      {atomaVenueLabel(p.venue)}
                      <span className="block text-[12px] text-muted @min-[420px]:hidden">
                        {num(p.points, 0)} points
                      </span>
                      <span className="block text-[12px] text-muted @min-[520px]:hidden">
                        {p.usdPerPoint === null ? 'No' : `$${p.usdPerPoint}`} per point, assumed
                      </span>
                    </td>
                    <td className="hidden px-3 py-2 text-right font-mono whitespace-nowrap @min-[420px]:table-cell">
                      {num(p.points, 0)}
                    </td>
                    <td className="hidden px-3 py-2 text-right font-mono whitespace-nowrap @min-[520px]:table-cell">
                      {p.usdPerPoint === null ? '—' : `$${p.usdPerPoint}`}
                    </td>
                    <td className="py-2 pl-3 text-right align-top font-mono whitespace-nowrap">
                      {usd(p.valueUsd)}
                    </td>
                  </tr>
                ))}
                {i.totalPointsValue != null ? (
                  <tr className="border-t border-rule font-medium">
                    <td className="py-2 pr-3">Total points value</td>
                    <td className="hidden @min-[420px]:table-cell" />
                    <td className="hidden @min-[520px]:table-cell" />
                    <td className="py-2 pl-3 text-right font-mono whitespace-nowrap">
                      {usd(i.totalPointsValue)}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </div>
      ) : i ? (
        <p className="mt-5 text-[13px] text-muted">Atoma lists no venue points for this vault.</p>
      ) : null}

      <p className="mt-4 text-[12px] text-muted">
        Atoma’s docs say 20% of venue points go to Atoma as a performance fee and the rest to
        depositors. Whether the API’s points figures are before or after that is not stated.
      </p>
      <p className="mt-2 flex flex-wrap items-center gap-x-2 text-[12px] text-faint">
        {i ? (
          <a
            href={i.statsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-rule underline-offset-2 hover:text-ink"
          >
            vault/stats
          </a>
        ) : null}
      </p>
    </Card>
  );
}

const LINES = [
  { key: 'roi', label: 'Base (net revenue)', stroke: 'var(--color-accent)', dash: undefined },
  { key: 'pointsRoi', label: 'Points (Atoma valuation)', stroke: 'var(--color-gold)', dash: '5 4' },
  {
    key: 'roiWithPoints',
    label: 'Base plus points (Atoma valuation)',
    stroke: 'var(--color-ink)',
    dash: '2 3',
  },
] as const;

const W = 1000;

/**
 * Cumulative return since the first day of Atoma's daily series: base (share price), points at
 * Atoma's valuation, and Atoma's sum. Server-rendered SVG; time on the x axis.
 */
export function ReturnSplitChart({
  series,
  height = 220,
  compact = false,
}: {
  series: AtomaPerformancePoint[];
  height?: number;
  compact?: boolean;
}) {
  const pts = series.filter((p) => p.roi !== null && p.pointsRoi !== null);
  if (pts.length < 2)
    return (
      <div
        className="flex items-center justify-center rounded border border-dashed border-rule text-[13px] text-faint"
        style={{ height }}
      >
        Not enough history yet.
      </div>
    );
  const t0 = pts[0]!.t;
  const t1 = pts.at(-1)!.t;
  const val = (p: AtomaPerformancePoint, k: (typeof LINES)[number]['key']) => (p[k] ?? 0) * 100;
  const all = pts.flatMap((p) => LINES.map((l) => val(p, l.key)));
  let min = Math.min(0, ...all);
  let max = Math.max(...all);
  const raw = (max - min) / 4 || 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
  min = Math.floor(min / step) * step;
  max = Math.ceil(max / step) * step;
  const x = (t: number) => ((t - t0) / Math.max(1, t1 - t0)) * W;
  const y = (v: number) => height - ((v - min) / (max - min)) * height;
  const ticks: number[] = [];
  for (let t = max; t >= min - 1e-9; t -= step) ticks.push(t);
  const last = pts.at(-1)!;
  const labels = [0, 0.5, 1].map((f) => t0 + f * (t1 - t0));
  return (
    <div>
      <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-muted">
        {LINES.map((l) => (
          <li key={l.key} className="flex items-center gap-2">
            <svg width="22" height="6" aria-hidden>
              <line
                x1="0"
                x2="22"
                y1="3"
                y2="3"
                stroke={l.stroke}
                strokeWidth="2"
                strokeDasharray={l.dash}
              />
            </svg>
            <span>{l.label}</span>
            <span className="font-mono text-ink tabular-nums">{val(last, l.key).toFixed(1)}%</span>
          </li>
        ))}
      </ul>
      <div className="flex gap-3">
        <div className="min-w-0 flex-1">
          <svg
            viewBox={`0 0 ${W} ${height}`}
            preserveAspectRatio="none"
            className="anim-sweep block w-full"
            style={{ height }}
            role="img"
            aria-label={`Cumulative return since ${date(t0)}: base ${val(last, 'roi').toFixed(1)}%, points at Atoma’s valuation ${val(last, 'pointsRoi').toFixed(1)}%, together ${val(last, 'roiWithPoints').toFixed(1)}%`}
          >
            {ticks.map((t) => (
              <line
                key={t}
                x1={0}
                x2={W}
                y1={y(t)}
                y2={y(t)}
                stroke="var(--color-rule)"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {LINES.map((l) => (
              <path
                key={l.key}
                d={pts
                  .map(
                    (p, n) => `${n ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(val(p, l.key)).toFixed(1)}`,
                  )
                  .join(' ')}
                fill="none"
                stroke={l.stroke}
                strokeWidth={1.75}
                strokeDasharray={l.dash}
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
          <div className="mt-2 flex justify-between font-mono text-[12px] text-faint">
            {labels.map((t) => (
              <span key={t}>{date(t, { year: compact ? undefined : 'numeric' })}</span>
            ))}
          </div>
        </div>
        <div
          className="relative w-11 shrink-0 font-mono text-[12px] text-faint sm:w-12"
          style={{ height }}
        >
          {ticks.map((t) => (
            <span
              key={t}
              className="absolute left-0 -translate-y-1/2 whitespace-nowrap"
              style={{ top: y(t) }}
            >
              {t.toFixed(0)}%
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Card with the chart for a vault page. */
export function ReturnSplitCard({ a }: { a: AtomaFacts }) {
  const i = a.issuer;
  const series = a.performance ?? i?.performance ?? [];
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Base vs points return"
        subtitle={
          series.length >= 2
            ? `Cumulative since ${date(series[0]!.t)}, share price read on-chain at the last block of each UTC day`
            : 'Share price read on-chain at the last block of each UTC day'
        }
      />
      <div className="mt-5">
        {series.length >= 2 ? (
          <ReturnSplitChart series={series} />
        ) : (
          <p className="text-[14px] text-muted">
            —{' '}
            {i
              ? 'The on-chain daily series is not in this snapshot yet.'
              : 'Atoma’s API was unavailable at the snapshot.'}
          </p>
        )}
      </div>
      <p className="mt-4 text-[12px] text-muted">
        Base is the on-chain share-price return. Points are valued at the USD-per-point figures
        Atoma uses each day (Atoma’s API), and the third line is base plus those points, not our
        total.
      </p>
      <p className="mt-2 flex flex-wrap items-center gap-x-2 text-[12px] text-faint">
        {i?.performanceUrl ? (
          <>
            <a
              href={i.performanceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-rule underline-offset-2 hover:text-ink"
            >
              points series (Atoma API)
            </a>
          </>
        ) : null}
      </p>
    </Card>
  );
}

/** Venue equity, margin ratio and gross leverage, as Atoma reports them (its health endpoint). */
export function VenueExposureCard({ a }: { a: AtomaFacts }) {
  const h = a.issuer?.health ?? null;
  const lev = h ? atomaLeverage(h) : null;
  const venues = (h?.venues ?? [])
    .filter((v) => v.equity !== null)
    .toSorted((p, q) => (q.equity ?? 0) - (p.equity ?? 0));
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Venue exposure"
        subtitle="How the vault’s money is spread across the trading venues Atoma uses, as Atoma reports it"
      />
      {!h ? (
        <p className="mt-4 text-[14px] text-muted">
          Atoma did not report its venue positions in the latest update.
        </p>
      ) : (
        <>
          <div className="@container mt-4">
            <table className="w-full text-[14px] tabular-nums">
              <thead className="text-left text-[13px] text-muted">
                <tr className="border-b border-rule">
                  <th className="py-2 pr-3 font-normal whitespace-nowrap">Venue</th>
                  <th className="py-2 pl-3 text-right font-normal whitespace-nowrap">Equity</th>
                  <th className="hidden px-3 py-2 text-right font-normal whitespace-nowrap @min-[420px]:table-cell">
                    Share of equity
                  </th>
                  <th className="hidden py-2 pl-3 text-right font-normal whitespace-nowrap @min-[520px]:table-cell">
                    Margin ratio
                  </th>
                </tr>
              </thead>
              <tbody>
                {venues.map((v) => {
                  const share = h.totalEquity ? pct((v.equity ?? 0) / h.totalEquity, 1) : '—';
                  const margin = v.marginRatio === null ? '—' : `${v.marginRatio.toFixed(1)}x`;
                  return (
                    <tr key={v.venue} className="border-b border-rule last:border-0">
                      <td className="py-2.5 pr-3 wrap-anywhere">
                        {atomaVenueLabel(v.venue)}
                        <span className="block text-[12px] text-muted @min-[420px]:hidden">
                          {share} of equity
                        </span>
                        <span className="block text-[12px] text-muted @min-[520px]:hidden">
                          Margin ratio {margin}
                        </span>
                      </td>
                      <td className="py-2.5 pl-3 text-right align-top font-mono whitespace-nowrap">
                        {usd(v.equity)}
                      </td>
                      <td className="hidden px-3 py-2.5 text-right font-mono whitespace-nowrap @min-[420px]:table-cell">
                        {share}
                      </td>
                      <td className="hidden py-2.5 pl-3 text-right font-mono whitespace-nowrap @min-[520px]:table-cell">
                        {margin}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <dl className="mt-4 grid grid-cols-2 border-t border-rule text-[14px] sm:grid-cols-3">
            <div className="py-3 pr-4">
              <dt className="text-[13px] text-muted">Total equity</dt>
              <dd className="mt-1 font-mono">{usd(h.totalEquity)}</dd>
            </div>
            <div className="py-3 pr-4">
              <dt className="text-[13px] text-muted">Total notional</dt>
              <dd className="mt-1 font-mono">{usd(h.totalNotional)}</dd>
            </div>
            <div className="py-3">
              <dt className="text-[13px] text-muted">
                <MetricLabel id="atoma-gross-leverage">Gross leverage</MetricLabel>
              </dt>
              <dd className="mt-1 font-mono">{lev === null ? '—' : `${lev.toFixed(2)}x`}</dd>
            </div>
          </dl>
          <p className="mt-2 text-[12px] text-muted">
            Gross leverage is total notional ÷ total equity ({usd(h.totalNotional)} ÷{' '}
            {usd(h.totalEquity)}), arithmetic on Atoma’s figures. Positions are hedged per Atoma, so
            gross notional is not net exposure. Idle USDC outside the venues is{' '}
            {a.issuer?.idleFunds != null ? usd(a.issuer.idleFunds) : 'not reported'}.
          </p>
        </>
      )}
      <p className="mt-2 flex flex-wrap items-center gap-x-2 text-[12px] text-faint">
        {a.issuer ? (
          <>
            <a
              href={a.issuer.healthUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-rule underline-offset-2 hover:text-ink"
            >
              vault/health
            </a>
          </>
        ) : null}
      </p>
    </Card>
  );
}

const fmtEpoch = (s: number | null) =>
  s === null ? '—' : s % 86_400 === 0 ? `${s / 86_400} d` : `${(s / 3600).toFixed(0)} h`;

export interface AtomaProviderRow {
  slug: string;
  name: string;
  facts: AtomaFacts;
  netApy: number | null;
  tvlUsd: number | null;
}

export function AtomaSplitTable({ rows }: { rows: AtomaProviderRow[] }) {
  const th = 'whitespace-nowrap px-3 py-3 text-right font-normal';
  return (
    <Card>
      <div className="px-4 pt-5 pb-3 sm:px-5 lg:px-7">
        <h2 className="text-[19px] font-medium tracking-tight">Base and points by vault</h2>
        <p className="mt-0.5 text-[13px] text-muted">
          Net revenue and points as Atoma splits them. Our base APY is measured on-chain; the rest
          is Atoma’s own figures. Points are never in our total.
        </p>
      </div>
      {/* No sideways scroll: columns drop by the card's width and fold into the vault cell. */}
      <div className="@container">
        <table className="w-full text-[14px] tabular-nums">
          <thead className="text-[13px] text-muted">
            <tr className="border-y border-rule">
              <th className="py-3 pr-3 pl-4 text-left font-normal whitespace-nowrap sm:pl-5 lg:pl-7">
                Vault
              </th>
              <th className={th}>
                <MetricLabel id="atoma-apy-30d" align="end">
                  Base APY, 30d
                </MetricLabel>
              </th>
              <th className={`${th} hidden @min-[760px]:table-cell`}>
                <MetricLabel id="atoma-net-revenue-apr" align="end">
                  Net revenue APR
                </MetricLabel>
              </th>
              <th className={`${th} hidden @min-[900px]:table-cell`}>
                <MetricLabel id="atoma-points-apy" align="end">
                  Points APY
                </MetricLabel>
              </th>
              <th className={`${th} hidden @min-[1000px]:table-cell`}>
                <MetricLabel id="atoma-base-plus-points" align="end">
                  Base plus points
                </MetricLabel>
              </th>
              <th className={`${th} hidden @min-[640px]:table-cell`}>TVL</th>
              <th className={`${th} hidden @min-[1100px]:table-cell`}>Depositors</th>
              <th className={`${th} hidden @min-[1240px]:table-cell`}>Epoch</th>
              <th className="hidden px-3 py-3 text-left font-normal whitespace-nowrap lg:pr-7 @min-[1360px]:table-cell">
                Venues
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const i = r.facts.issuer;
              const venues = (i?.health?.venues ?? []).filter((v) => (v.equity ?? 0) > 0);
              const venueText = venues.length
                ? venues.map((v) => atomaVenueLabel(v.venue)).join(', ')
                : '—';
              return (
                <tr key={r.slug} className="border-b border-rule last:border-0">
                  <td className="py-3.5 pr-3 pl-4 align-top sm:pl-5 lg:pl-7">
                    <Link
                      href={`/vaults/${r.slug}`}
                      className="font-medium wrap-anywhere hover:text-accent"
                    >
                      {r.name}
                    </Link>
                    <span className="flex flex-wrap gap-x-3 text-[12px] text-muted">
                      <span className="@min-[640px]:hidden">TVL {usd(r.tvlUsd)}</span>
                      <span className="@min-[760px]:hidden">
                        Net revenue APR {i ? pct(i.apr) : '—'}
                      </span>
                      <span className="@min-[900px]:hidden">
                        Points APY {i ? pct(i.pointsApr) : '—'}
                      </span>
                      <span className="@min-[1000px]:hidden">
                        Base plus points {i ? pct(atomaBasePlusPoints(i)) : '—'}
                      </span>
                      <span className="@min-[1100px]:hidden">
                        Depositors {i?.depositors != null ? num(i.depositors) : '—'}
                      </span>
                      <span className="@min-[1240px]:hidden">
                        Epoch {fmtEpoch(r.facts.epochDurationSec)}
                      </span>
                      <span className="@min-[1360px]:hidden">Venues {venueText}</span>
                    </span>
                  </td>
                  <td className="px-3 py-3.5 text-right align-top font-mono whitespace-nowrap">
                    {pct(r.netApy)}
                  </td>
                  <td className="hidden px-3 py-3.5 text-right align-top font-mono whitespace-nowrap text-muted @min-[760px]:table-cell">
                    {i ? pct(i.apr) : '—'}
                  </td>
                  <td className="hidden px-3 py-3.5 text-right align-top font-mono whitespace-nowrap text-muted @min-[900px]:table-cell">
                    {i ? pct(i.pointsApr) : '—'}
                  </td>
                  <td className="hidden px-3 py-3.5 text-right align-top font-mono whitespace-nowrap text-muted @min-[1000px]:table-cell">
                    {i ? pct(atomaBasePlusPoints(i)) : '—'}
                  </td>
                  <td className="hidden px-3 py-3.5 text-right align-top font-mono whitespace-nowrap @min-[640px]:table-cell">
                    {usd(r.tvlUsd)}
                  </td>
                  <td className="hidden px-3 py-3.5 text-right align-top font-mono whitespace-nowrap @min-[1100px]:table-cell">
                    {i?.depositors != null ? num(i.depositors) : '—'}
                  </td>
                  <td className="hidden px-3 py-3.5 text-right align-top font-mono whitespace-nowrap @min-[1240px]:table-cell">
                    {fmtEpoch(r.facts.epochDurationSec)}
                  </td>
                  <td className="hidden px-3 py-3.5 align-top text-[13px] lg:pr-7 @min-[1360px]:table-cell">
                    {venueText}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="px-4 py-4 text-[12px] text-faint sm:px-5 lg:px-7">
        Stated APR and points APR have no documented window.
      </p>
    </Card>
  );
}
