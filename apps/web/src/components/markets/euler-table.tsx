'use client';

import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { CHAIN_SHORT, pct, usd } from '@/lib/format';
import type { EulerMarketRow } from '@/lib/markets';
import { SortTh, useSort, type SortValue } from '../sortable';
import { TokenMark } from '../token-mark';
import { ChainTag } from '../ui';
import { fmtApy } from './format';

type Col = 'asset' | 'supply' | 'borrow' | 'util' | 'supplied' | 'borrowed' | 'ltv';

const ACCESSORS: Record<Col, (r: EulerMarketRow) => SortValue> = {
  asset: (r) => r.name,
  supply: (r) => (r.small ? null : r.supplyApy),
  borrow: (r) => (r.small ? null : r.borrowApy),
  util: (r) => r.utilization,
  supplied: (r) => r.suppliedUsd,
  borrowed: (r) => r.borrowedUsd,
  ltv: (r) => r.maxBorrowLtv,
};

export function EulerTable({ rows, snapshotAt }: { rows: EulerMarketRow[]; snapshotAt: string }) {
  const sort = useSort(rows, ACCESSORS, { key: 'supplied' as Col });
  const asOf = `${snapshotAt.slice(0, 16).replace('T', ' ')} UTC`;
  const src = `Source: Euler Data API, vault interest rate model. As of ${asOf}.`;
  const th = 'px-2 py-3 text-right font-medium whitespace-nowrap @min-[640px]:px-3';
  return (
    // No sideways scroll: columns fold into the vault's muted line as the card narrows.
    <div className="@container">
      <table className="w-full text-[14px]">
        <thead>
          <tr className="border-y border-rule bg-wash text-left align-bottom text-[13px] text-muted">
            <SortTh
              sort={sort}
              k="asset"
              className="py-3 pr-3 pl-4 font-medium whitespace-nowrap sm:pl-5 lg:pl-7"
            >
              Vault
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
              Max borrow LTV
            </SortTh>
            <th className="hidden w-9 @min-[700px]:table-cell" />
          </tr>
        </thead>
        <tbody>
          {sort.rows.map((r) => (
            <tr key={r.slug} className="group border-b border-rule last:border-0 hover:bg-wash">
              <td className="py-3.5 pr-3 pl-4 sm:pl-5 lg:pl-7">
                <Link href={`/vaults/${r.slug}`} className="flex min-w-0 items-center gap-3">
                  <TokenMark chain={r.chainId} address={r.assetAddress} symbol={r.assetSymbol} />
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-medium wrap-anywhere text-ink">{r.name}</span>
                      <ChainTag
                        label={CHAIN_SHORT[r.chainId] ?? String(r.chainId)}
                        chainId={r.chainId}
                      />
                    </span>
                    <span className="flex flex-wrap gap-x-3 text-[13px] text-muted tabular-nums">
                      {r.utilization !== null ? (
                        <span className="@min-[700px]:hidden">
                          Utilization {pct(r.utilization, 1)}
                        </span>
                      ) : null}
                      <span className="@min-[800px]:hidden">
                        Borrow LTV {pct(r.maxBorrowLtv, 0)}
                      </span>
                      {r.suppliedUsd !== null ? (
                        <span className="@min-[900px]:hidden">Supplied {usd(r.suppliedUsd)}</span>
                      ) : null}
                      {r.borrowedUsd !== null ? (
                        <span className="@min-[1020px]:hidden">Borrowed {usd(r.borrowedUsd)}</span>
                      ) : null}
                    </span>
                  </span>
                </Link>
              </td>
              <td
                className="px-2 text-right font-mono whitespace-nowrap tabular-nums @min-[640px]:px-3"
                title={`Supply APY from the interest rate model, excluding rewards. ${src}`}
              >
                {r.small ? <span className="text-faint">—</span> : fmtApy(r.supplyApy)}
              </td>
              <td
                className="px-2 text-right font-mono whitespace-nowrap tabular-nums @min-[640px]:px-3"
                title={`Borrow APY from the interest rate model. ${src}`}
              >
                {r.small ? <span className="text-faint">—</span> : fmtApy(r.borrowApy)}
              </td>
              <td
                className="hidden px-3 @min-[700px]:table-cell"
                title={`Borrowed ÷ supplied. ${src}`}
              >
                {r.utilization === null ? (
                  <span className="block text-right text-faint">—</span>
                ) : (
                  <span className="flex items-center justify-end gap-2">
                    <span className="relative h-1.5 w-14 overflow-hidden rounded-full bg-rule">
                      <span
                        className="absolute inset-y-0 left-0 rounded-full bg-ink"
                        style={{ width: `${Math.max(1, r.utilization * 100)}%` }}
                      />
                    </span>
                    <span className="w-11 text-right font-mono text-[13px] whitespace-nowrap tabular-nums">
                      {pct(r.utilization, 1)}
                    </span>
                  </span>
                )}
              </td>
              <td className="hidden px-3 text-right font-mono whitespace-nowrap tabular-nums @min-[900px]:table-cell">
                {r.suppliedUsd === null ? (
                  <span className="text-faint">—</span>
                ) : (
                  usd(r.suppliedUsd)
                )}
              </td>
              <td className="hidden px-3 text-right font-mono whitespace-nowrap tabular-nums @min-[1020px]:table-cell">
                {r.borrowedUsd === null ? (
                  <span className="text-faint">—</span>
                ) : (
                  usd(r.borrowedUsd)
                )}
              </td>
              <td
                className="hidden px-3 text-right font-mono whitespace-nowrap tabular-nums @min-[800px]:table-cell"
                title={`Highest borrow LTV among accepted collateral: ${r.collateralSymbols.join(', ') || 'none'}. ${src}`}
              >
                {pct(r.maxBorrowLtv, 0)}
              </td>
              <td className="hidden pr-4 @min-[700px]:table-cell">
                <Link href={`/vaults/${r.slug}`} aria-label={`Open ${r.name}`}>
                  <ChevronRight size={18} className="text-faint group-hover:text-ink" />
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
