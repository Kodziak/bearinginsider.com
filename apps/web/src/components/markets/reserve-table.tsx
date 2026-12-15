'use client';

import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { CHAIN_SHORT, pct, usd } from '@/lib/format';
import type { AaveReserveRow } from '@/lib/aave';
import { SortTh, useSort, type SortValue } from '../sortable';
import { TokenMark } from '../token-mark';
import { ChainTag, Pill } from '../ui';
import { bestEModeLtv, eModeLtvText, flagsOf, fmtApy, pointsLabel, POINTS_NOTE } from './format';

export function ReserveUtilization({ r }: { r: AaveReserveRow }) {
  const optimal = r.irm?.optimalUsageRatio ?? null;
  const over = optimal !== null && r.utilization > optimal;
  return (
    <span className="flex items-center justify-end gap-2">
      <span className="relative h-1.5 w-14 overflow-hidden rounded-full bg-rule">
        <span
          className={`absolute inset-y-0 left-0 rounded-full ${over ? 'bg-stale' : 'bg-ink'}`}
          style={{ width: `${Math.max(1, r.utilization * 100)}%` }}
        />
        {optimal !== null ? (
          <span
            className="absolute inset-y-0 w-px bg-ink/40"
            style={{ left: `${optimal * 100}%` }}
          />
        ) : null}
      </span>
      <span className="w-11 text-right font-mono text-[13px] whitespace-nowrap tabular-nums">
        {pct(r.utilization, 1)}
      </span>
    </span>
  );
}

type Col = 'asset' | 'supply' | 'borrow' | 'util' | 'supplied' | 'borrowed' | 'ltv';

const ACCESSORS: Record<Col, (r: AaveReserveRow) => SortValue> = {
  asset: (r) => r.symbol,
  supply: (r) => (r.small ? null : r.supplyApy),
  borrow: (r) => (r.small ? null : r.borrowApy),
  util: (r) => r.utilization,
  supplied: (r) => r.totalSuppliedUsd,
  borrowed: (r) => r.totalBorrowedUsd,
  ltv: (r) => r.ltv,
};

export function ReserveTable({
  reserves,
  snapshotAt,
}: {
  reserves: AaveReserveRow[];
  snapshotAt: string;
}) {
  const sort = useSort(reserves, ACCESSORS, { key: 'supplied' as Col });
  const asOf = `${snapshotAt.slice(0, 16).replace('T', ' ')} UTC`;
  const th = 'px-2 py-3 text-right font-medium whitespace-nowrap @min-[640px]:px-3';
  return (
    // No sideways scroll: columns drop by the card's width and fold into the reserve's muted line.
    // Order of going: state, total borrowed, total supplied, LTV, utilization.
    <div className="@container">
      <table className="w-full text-[14px]">
        <thead>
          <tr className="border-y border-rule bg-wash text-left align-bottom text-[13px] text-muted">
            <SortTh
              sort={sort}
              k="asset"
              className="py-3 pr-3 pl-4 font-medium whitespace-nowrap sm:pl-5 lg:pl-7"
            >
              Reserve
            </SortTh>
            <SortTh sort={sort} k="supply" align="end" className={th}>
              Supply<span className="hidden @min-[500px]:inline"> APY</span>
            </SortTh>
            <SortTh sort={sort} k="borrow" align="end" className={th}>
              Borrow<span className="hidden @min-[500px]:inline"> APY</span>
            </SortTh>
            <SortTh
              sort={sort}
              k="util"
              align="end"
              className={`hidden ${th} @min-[700px]:table-cell`}
            >
              Utilization
            </SortTh>
            <SortTh
              sort={sort}
              k="supplied"
              align="end"
              className={`hidden ${th} @min-[900px]:table-cell`}
            >
              Total supplied
            </SortTh>
            <SortTh
              sort={sort}
              k="borrowed"
              align="end"
              className={`hidden ${th} @min-[1020px]:table-cell`}
            >
              Total borrowed
            </SortTh>
            <SortTh
              sort={sort}
              k="ltv"
              align="end"
              className={`hidden ${th} @min-[800px]:table-cell`}
            >
              LTV
            </SortTh>
            <th className="hidden px-3 py-3 font-medium whitespace-nowrap @min-[1140px]:table-cell">
              State
            </th>
            <th className="hidden w-9 @min-[700px]:table-cell" />
          </tr>
        </thead>
        <tbody>
          {sort.rows.map((r) => {
            const flags = flagsOf(r).filter((f) => !f.startsWith('LTV 0% ('));
            const em = bestEModeLtv(r);
            const src = `Source: on-chain, Tydro PoolDataProvider. As of ${asOf}.`;
            return (
              <tr key={r.id} className="group border-b border-rule last:border-0 hover:bg-wash">
                <td className="py-3.5 pr-3 pl-4 sm:pl-5 lg:pl-7">
                  <Link href={`/markets/aave/${r.id}`} className="flex min-w-0 items-center gap-3">
                    <TokenMark chain={r.chainId} address={r.asset} symbol={r.symbol} />
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-medium wrap-anywhere text-ink">{r.symbol}</span>
                        <ChainTag
                          label={CHAIN_SHORT[r.chainId] ?? String(r.chainId)}
                          chainId={r.chainId}
                        />
                      </span>
                      <span className="flex flex-wrap gap-x-3 text-[13px] text-muted tabular-nums">
                        {r.id.startsWith(r.marketKey) ? <span>{r.marketName} pool</span> : null}
                        <span className="@min-[700px]:hidden">
                          Utilization {pct(r.utilization, 1)}
                        </span>
                        {/* An e-mode's label is one long word, so it may break anywhere. */}
                        <span className="wrap-anywhere @min-[800px]:hidden">
                          LTV {pct(r.ltv, 0)}
                          {em ? ` (${eModeLtvText(em)})` : ''}
                        </span>
                        <span className="@min-[900px]:hidden">
                          Supplied {usd(r.totalSuppliedUsd)}
                        </span>
                        <span className="@min-[1020px]:hidden">
                          Borrowed {usd(r.totalBorrowedUsd)}
                        </span>
                        {flags.length ? (
                          <span className="@min-[1140px]:hidden">{flags.join(', ')}</span>
                        ) : null}
                      </span>
                    </span>
                  </Link>
                </td>
                <td
                  className="px-2 text-right font-mono whitespace-nowrap tabular-nums @min-[640px]:px-3"
                  title={`Supply APY, excluding incentives. ${src}`}
                >
                  {r.small ? <span className="text-faint">—</span> : fmtApy(r.supplyApy)}
                  {r.incentivesApr ? (
                    <span
                      className="block text-[12px] text-muted"
                      title="Live Merkl campaign APR for suppliers, simple, not included in the APY"
                    >
                      +{fmtApy(r.incentivesApr)} Merkl
                    </span>
                  ) : null}
                  {r.supplyPoints.length ? (
                    <span
                      className="block text-[12px] text-muted"
                      title={`${pointsLabel(r.supplyPoints)}. ${POINTS_NOTE}`}
                    >
                      + points
                    </span>
                  ) : null}
                </td>
                <td
                  className="px-2 text-right font-mono whitespace-nowrap tabular-nums @min-[640px]:px-3"
                  title={`Variable borrow APY, excluding incentives. ${src}`}
                >
                  {r.small ? <span className="text-faint">—</span> : fmtApy(r.borrowApy)}
                  {r.borrowPoints.length ? (
                    <span
                      className="block text-[12px] text-muted"
                      title={`${pointsLabel(r.borrowPoints)}. ${POINTS_NOTE}`}
                    >
                      + points
                    </span>
                  ) : null}
                </td>
                <td
                  className="hidden px-3 @min-[700px]:table-cell"
                  title={`Total borrowed ÷ total supplied. ${src}`}
                >
                  <ReserveUtilization r={r} />
                </td>
                <td
                  className="hidden px-3 text-right font-mono whitespace-nowrap tabular-nums @min-[900px]:table-cell"
                  title={`${r.totalSupplied.toLocaleString('en-US', { maximumSignificantDigits: 6 })} ${r.symbol}. ${src}`}
                >
                  {usd(r.totalSuppliedUsd)}
                </td>
                <td
                  className="hidden px-3 text-right font-mono whitespace-nowrap tabular-nums @min-[1020px]:table-cell"
                  title={`${r.totalBorrowed.toLocaleString('en-US', { maximumSignificantDigits: 6 })} ${r.symbol}. ${src}`}
                >
                  {usd(r.totalBorrowedUsd)}
                </td>
                <td className="hidden px-3 text-right font-mono whitespace-nowrap tabular-nums @min-[800px]:table-cell">
                  {pct(r.ltv, 0)}
                  {em ? (
                    <span
                      className="block text-[12px] text-muted"
                      title={`Base LTV is 0. In e-mode category ${em.label} this reserve backs borrows up to ${pct(em.ltv, 0)}, liquidation threshold ${pct(em.liquidationThreshold, 0)}. Source: on-chain, Tydro pool.`}
                    >
                      e-mode up to {pct(em.ltv, 0)}
                    </span>
                  ) : null}
                </td>
                <td className="hidden px-3 @min-[1140px]:table-cell">
                  <span className="flex flex-wrap gap-1">
                    {flags.length ? (
                      flags.map((f) => (
                        <Pill
                          key={f}
                          tone={
                            f === 'Frozen' || f === 'Paused' || f === 'Inactive' ? 'stale' : 'muted'
                          }
                        >
                          {f}
                        </Pill>
                      ))
                    ) : (
                      <span className="text-faint">—</span>
                    )}
                  </span>
                </td>
                <td className="hidden pr-4 @min-[700px]:table-cell">
                  <Link href={`/markets/aave/${r.id}`} aria-label={`Open ${r.symbol} reserve`}>
                    <ChevronRight size={18} className="text-faint group-hover:text-ink" />
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
