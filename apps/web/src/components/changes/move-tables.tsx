'use client';

import Link from 'next/link';
import { SortTh, useSort, type SortValue } from '@/components/sortable';
import { Avatar } from '@/components/ui';
import { date, initials, pct, PROVIDER_NAME, signed, signedUsd, usd } from '@/lib/format';

interface Who {
  slug: string;
  name: string;
  provider: string;
  logo: string | null;
}

export interface TvlRow extends Who {
  /** Epoch ms of both ends. */
  fromAt: number;
  toAt: number;
  from: number;
  to: number;
  abs: number;
  /** Null when the starting TVL is below the floor, where a percentage says nothing. */
  rel: number | null;
  basis: string;
}

export interface ApyRow extends Who {
  short: number;
  long: number;
  change: number;
  basis: string;
  asOf: number | null;
  /** The gap is wider than 25 percentage points. */
  outlier: boolean;
}

export interface NetApyRow extends Who {
  tvlUsd: number;
  /** Trailing 30-day APY at both ends, ratios. */
  from: number;
  to: number;
  fromAt: number;
  toAt: number;
  change: number;
  basis: string;
  outlier: boolean;
}

const OUTLIER_NOTE =
  'More than 25 percentage points. Shown as computed; check the product’s series before relying on it';

function OutlierFlag() {
  return (
    <span
      className="mt-0.5 block text-[12px] font-normal whitespace-normal text-stale"
      title={OUTLIER_NOTE}
    >
      Over 25 pp, check the source
    </span>
  );
}

function Product({ r, children }: { r: Who; children?: React.ReactNode }) {
  return (
    <Link href={`/vaults/${r.slug}`} className="flex min-w-0 items-center gap-3">
      <Avatar text={initials(r.name)} src={r.logo} tone="soft" size={28} />
      <span className="min-w-0">
        <span className="block font-medium wrap-anywhere text-ink">{r.name}</span>
        <span className="block text-[12px] text-muted">
          {PROVIDER_NAME[r.provider] ?? r.provider}
        </span>
        {children}
      </span>
    </Link>
  );
}

const TH = 'px-3 py-3 font-medium whitespace-nowrap';
const HEAD = 'border-y border-rule bg-wash text-left text-[13px] text-muted';

type TvlCol = 'product' | 'tvl' | 'abs' | 'rel';
const TVL_ACCESSORS: Record<TvlCol, (r: TvlRow) => SortValue> = {
  product: (r) => r.name,
  tvl: (r) => r.to,
  // Sorts by size of the move, up or down.
  abs: (r) => Math.abs(r.abs),
  rel: (r) => (r.rel === null ? null : Math.abs(r.rel)),
};

/** Signed so a drop is as visible as a rise; colour is never the only cue. */
const signedPct = (v: number | null) => (v === null ? '—' : signed(v * 100, 1, '%'));

export function TvlMoves({ rows, days }: { rows: TvlRow[]; days: 7 | 30 }) {
  const sort = useSort<TvlRow, TvlCol>(rows, TVL_ACCESSORS, { key: 'abs', dir: 'desc' });
  return (
    // No sideways scroll: the percent change folds under the dollar change, TVL under the name.
    <div className="@container">
      <table className="w-full text-[14px]">
        <caption className="sr-only">{`Largest TVL moves, ${days} days`}</caption>
        <thead>
          <tr className={HEAD}>
            <SortTh sort={sort} k="product" className={`${TH} pr-3 pl-4 sm:pl-5 lg:pl-7`}>
              Product
            </SortTh>
            <SortTh
              sort={sort}
              k="tvl"
              align="end"
              className={`${TH} hidden text-right @min-[440px]:table-cell`}
            >
              TVL
            </SortTh>
            <SortTh sort={sort} k="abs" align="end" className={`${TH} text-right`}>
              {days}d change
            </SortTh>
            <SortTh
              sort={sort}
              k="rel"
              align="end"
              className={`${TH} hidden text-right lg:pr-7 @min-[500px]:table-cell`}
            >
              %
            </SortTh>
          </tr>
        </thead>
        <tbody>
          {sort.rows.map((r) => (
            <tr key={r.slug} className="group border-b border-rule last:border-0 hover:bg-wash">
              <td className="py-3 pr-3 pl-4 sm:pl-5 lg:pl-7">
                <Product r={r}>
                  <span className="block font-mono text-[12px] text-muted tabular-nums @min-[440px]:hidden">
                    TVL {usd(r.to)}
                  </span>
                </Product>
              </td>
              <td
                className="hidden px-3 text-right font-mono whitespace-nowrap tabular-nums @min-[440px]:table-cell"
                title={`${r.basis}. As of ${date(r.toAt)}`}
              >
                {usd(r.to)}
              </td>
              <td
                className={`px-3 text-right font-mono whitespace-nowrap tabular-nums ${r.abs >= 0 ? 'text-accent' : 'text-down'}`}
                title={`${usd(r.from)} on ${date(r.fromAt)} to ${usd(r.to)} on ${date(r.toAt)}`}
              >
                {signedUsd(r.abs)}
                <span className="block text-[12px] @min-[500px]:hidden">{signedPct(r.rel)}</span>
              </td>
              <td
                className={`hidden px-3 text-right font-mono whitespace-nowrap tabular-nums lg:pr-7 @min-[500px]:table-cell ${
                  r.rel === null ? '' : r.rel >= 0 ? 'text-accent' : 'text-down'
                }`}
                title={
                  r.rel === null
                    ? 'Starting TVL was under $100K, so a percentage is not shown'
                    : undefined
                }
              >
                {signedPct(r.rel)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type ApyCol = 'product' | 'short' | 'long' | 'change';
const APY_ACCESSORS: Record<ApyCol, (r: ApyRow) => SortValue> = {
  product: (r) => r.name,
  short: (r) => r.short,
  long: (r) => r.long,
  change: (r) => Math.abs(r.change),
};

export function ApyMoves({ rows: all }: { rows: ApyRow[] }) {
  // A figure more than 2 days older than the newest one is not comparable at a glance: it goes to a
  // separate line with its own as-of instead of sitting among today's rows.
  const newest = Math.max(0, ...all.map((r) => r.asOf ?? 0));
  const isOld = (r: ApyRow) => r.asOf !== null && newest - r.asOf > 2 * 86_400_000;
  const rows = all.filter((r) => !isOld(r));
  const older = all.filter(isOld);
  const sort = useSort<ApyRow, ApyCol>(rows, APY_ACCESSORS, { key: 'change', dir: 'desc' });
  return (
    // No sideways scroll: Basis and 30d APY fold into the name cell's muted lines.
    <div className="@container">
      <table className="w-full text-[14px]">
        <caption className="sr-only">Largest gaps between 7-day and 30-day APY</caption>
        <thead>
          <tr className={HEAD}>
            <SortTh sort={sort} k="product" className={`${TH} pr-3 pl-4 sm:pl-5 lg:pl-7`}>
              Product
            </SortTh>
            <SortTh sort={sort} k="short" align="end" className={`${TH} text-right`}>
              7d APY
            </SortTh>
            <SortTh
              sort={sort}
              k="long"
              align="end"
              className={`${TH} hidden text-right @min-[560px]:table-cell`}
            >
              30d APY
            </SortTh>
            <SortTh sort={sort} k="change" align="end" className={`${TH} text-right`}>
              Change, pp
            </SortTh>
            <th className={`${TH} hidden lg:pr-7 @min-[900px]:table-cell`}>Basis</th>
          </tr>
        </thead>
        <tbody>
          {sort.rows.map((r) => (
            <tr key={r.slug} className="group border-b border-rule last:border-0 hover:bg-wash">
              <td className="py-3 pr-3 pl-4 sm:pl-5 lg:pl-7">
                <Product r={r}>
                  <span className="block font-mono text-[12px] text-muted tabular-nums @min-[560px]:hidden">
                    30d APY {pct(r.long)}
                  </span>
                  <span className="block text-[12px] text-muted @min-[900px]:hidden">
                    {r.basis}
                    {r.asOf ? `, as of ${date(r.asOf)}` : ''}
                  </span>
                </Product>
              </td>
              <td className="px-3 text-right font-mono whitespace-nowrap tabular-nums">
                {pct(r.short)}
              </td>
              <td className="hidden px-3 text-right font-mono whitespace-nowrap tabular-nums @min-[560px]:table-cell">
                {pct(r.long)}
              </td>
              <td
                className={`px-3 text-right font-mono whitespace-nowrap tabular-nums ${r.change >= 0 ? 'text-accent' : 'text-down'}`}
              >
                {signed(r.change * 100, 2)}
                {r.outlier ? <OutlierFlag /> : null}
              </td>
              <td className="hidden px-3 text-[13px] text-muted lg:pr-7 @min-[900px]:table-cell">
                {r.basis}
                {r.asOf ? `, as of ${date(r.asOf)}` : ''}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {older.length ? (
        <p className="border-t border-rule px-4 py-3 text-[13px] text-muted sm:px-5 lg:px-7">
          Older figures, not comparable with the rows above:{' '}
          {older.map((r, i) => (
            <span key={r.slug}>
              {i ? '; ' : ''}
              <Link
                href={`/vaults/${r.slug}`}
                className="text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink"
              >
                {r.name}
              </Link>{' '}
              {signed(r.change * 100, 2, ' pp')}, as of {r.asOf ? date(r.asOf) : 'unknown'} (
              {r.basis})
            </span>
          ))}
          .
        </p>
      ) : null}
    </div>
  );
}

type NetCol = 'product' | 'tvl' | 'from' | 'to' | 'change';
const NET_ACCESSORS: Record<NetCol, (r: NetApyRow) => SortValue> = {
  product: (r) => r.name,
  tvl: (r) => r.tvlUsd,
  from: (r) => r.from,
  to: (r) => r.to,
  change: (r) => Math.abs(r.change),
};

/** Net APY now against `days` earlier, same method at both ends, in percentage points. */
export function NetApyMoves({ rows, days }: { rows: NetApyRow[]; days: 7 | 30 }) {
  const sort = useSort<NetApyRow, NetCol>(rows, NET_ACCESSORS, { key: 'change', dir: 'desc' });
  return (
    // No sideways scroll: TVL and the earlier APY fold under the name below the container widths.
    <div className="@container">
      <table className="w-full text-[14px]">
        <caption className="sr-only">{`Net APY changes, ${days} days`}</caption>
        <thead>
          <tr className={HEAD}>
            <SortTh sort={sort} k="product" className={`${TH} pr-3 pl-4 sm:pl-5 lg:pl-7`}>
              Product
            </SortTh>
            <SortTh
              sort={sort}
              k="tvl"
              align="end"
              className={`${TH} hidden text-right @min-[560px]:table-cell`}
            >
              TVL
            </SortTh>
            <SortTh
              sort={sort}
              k="from"
              align="end"
              className={`${TH} hidden text-right @min-[440px]:table-cell`}
            >
              {days}d ago
            </SortTh>
            <SortTh sort={sort} k="to" align="end" className={`${TH} text-right`}>
              Now
            </SortTh>
            <SortTh sort={sort} k="change" align="end" className={`${TH} text-right lg:pr-7`}>
              Change, pp
            </SortTh>
          </tr>
        </thead>
        <tbody>
          {sort.rows.map((r) => (
            <tr key={r.slug} className="group border-b border-rule last:border-0 hover:bg-wash">
              <td className="py-3 pr-3 pl-4 sm:pl-5 lg:pl-7">
                <Product r={r}>
                  <span className="block font-mono text-[12px] text-muted tabular-nums @min-[560px]:hidden">
                    TVL {usd(r.tvlUsd)}
                  </span>
                  <span className="block font-mono text-[12px] text-muted tabular-nums @min-[440px]:hidden">
                    {days}d ago {pct(r.from)}
                  </span>
                </Product>
              </td>
              <td className="hidden px-3 text-right font-mono whitespace-nowrap tabular-nums @min-[560px]:table-cell">
                {usd(r.tvlUsd)}
              </td>
              <td
                className="hidden px-3 text-right font-mono whitespace-nowrap tabular-nums @min-[440px]:table-cell"
                title={`${r.basis}. Series point of ${date(r.fromAt)}`}
              >
                {pct(r.from)}
              </td>
              <td
                className="px-3 text-right font-mono whitespace-nowrap tabular-nums"
                title={`${r.basis}. Series point of ${date(r.toAt)}`}
              >
                {pct(r.to)}
              </td>
              <td
                className={`px-3 text-right font-mono whitespace-nowrap tabular-nums lg:pr-7 ${r.change >= 0 ? 'text-accent' : 'text-down'}`}
              >
                {signed(r.change * 100, 2)}
                {r.outlier ? <OutlierFlag /> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
