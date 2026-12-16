'use client';

import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { TARGET_UTILIZATION } from '@bearing/core/rates';
import { CHAIN_SHORT, pct, usd } from '@/lib/format';
import type { MorphoMarket } from '@/lib/morpho';
import { SortTh, useSort, type SortValue } from '../sortable';
import { ChainTag } from '../ui';
import { amountTitle, fmtApy, fmtMoney, MARKET_FLOOR_USD } from './format';
import { TokenPair } from './token-pair';

export function sourceTitle(m: MorphoMarket, what: string, snapshotAt: string): string {
  return `${what}. Source: Morpho Read API, /blue/markets/${m.chainId}:${m.marketId.slice(0, 10)}…/state. As of ${snapshotAt.slice(0, 16).replace('T', ' ')} UTC.`;
}

export function UtilizationBar({ value }: { value: number | null }) {
  if (value === null) return <span className="text-faint">—</span>;
  const over = value > TARGET_UTILIZATION;
  return (
    <span className="flex items-center justify-end gap-2">
      <span className="relative h-1.5 w-14 overflow-hidden rounded-full bg-rule">
        <span
          className={`absolute inset-y-0 left-0 rounded-full ${over ? 'bg-stale' : 'bg-ink'}`}
          style={{ width: `${Math.max(1, value * 100)}%` }}
        />
        <span
          className="absolute inset-y-0 w-px bg-ink/40"
          style={{ left: `${TARGET_UTILIZATION * 100}%` }}
        />
      </span>
      <span className="w-11 text-right font-mono text-[13px] whitespace-nowrap tabular-nums">
        {pct(value, 1)}
      </span>
    </span>
  );
}

type Col = 'pair' | 'supply' | 'borrow' | 'util' | 'lltv' | 'available' | 'supplied' | 'leverage';

const rate = (m: MorphoMarket, v: number | null) => (m.small ? null : v);

const ACCESSORS: Record<Col, (m: MorphoMarket) => SortValue> = {
  pair: (m) => `${m.collateral.symbol} / ${m.loan.symbol}`,
  supply: (m) => rate(m, m.supplyApy),
  borrow: (m) => rate(m, m.borrowApy),
  util: (m) => m.utilization,
  lltv: (m) => m.lltv,
  available: (m) => m.liquidityUsd,
  supplied: (m) => m.supplyUsd,
  leverage: (m) => rate(m, m.leverage.netApyAtMax),
};

export function MarketTable({
  markets,
  snapshotAt,
}: {
  markets: MorphoMarket[];
  snapshotAt: string;
}) {
  const sort = useSort(markets, ACCESSORS, { key: 'supplied' as Col });
  return (
    // No sideways scroll: columns drop by the card's width and fold into the pair's muted line.
    // Order of going: max leverage, total supplied, available, utilization, LLTV.
    <div className="@container">
      <table className="w-full text-[14px]">
        <thead>
          <tr className="border-y border-rule bg-wash text-left align-bottom text-[13px] text-muted">
            <SortTh
              sort={sort}
              k="pair"
              className="py-3 pr-3 pl-4 font-medium whitespace-nowrap sm:pl-5 lg:pl-7"
            >
              Collateral / loan
            </SortTh>
            <SortTh
              sort={sort}
              k="supply"
              align="end"
              className="px-2 py-3 text-right font-medium whitespace-nowrap @min-[640px]:px-3"
            >
              Supply<span className="hidden @min-[500px]:inline"> APY</span>
            </SortTh>
            <SortTh
              sort={sort}
              k="borrow"
              align="end"
              className="px-2 py-3 text-right font-medium whitespace-nowrap @min-[640px]:px-3"
            >
              Borrow<span className="hidden @min-[500px]:inline"> APY</span>
            </SortTh>
            <SortTh
              sort={sort}
              k="util"
              align="end"
              className="hidden px-2 py-3 text-right font-medium whitespace-nowrap @min-[640px]:px-3 @min-[800px]:table-cell"
            >
              Utilization
            </SortTh>
            <SortTh
              sort={sort}
              k="lltv"
              align="end"
              className="hidden px-2 py-3 text-right font-medium whitespace-nowrap @min-[640px]:px-3 @min-[680px]:table-cell"
            >
              LLTV
            </SortTh>
            <SortTh
              sort={sort}
              k="available"
              align="end"
              className="hidden px-2 py-3 text-right font-medium whitespace-nowrap @min-[640px]:px-3 @min-[960px]:table-cell"
            >
              Available to borrow
            </SortTh>
            <SortTh
              sort={sort}
              k="supplied"
              align="end"
              className="hidden px-2 py-3 text-right font-medium whitespace-nowrap @min-[640px]:px-3 @min-[1080px]:table-cell"
            >
              Total supplied
            </SortTh>
            <SortTh
              sort={sort}
              k="leverage"
              align="end"
              className="hidden px-2 py-3 text-right font-medium whitespace-nowrap @min-[640px]:px-3 @min-[1200px]:table-cell"
              title="Net APY if the position is levered up to its LLTV: L × collateral yield − (L − 1) × borrow APY, L = 1 ÷ (1 − LLTV). Only when the collateral is one of our products and both legs are in the same unit."
            >
              Net APY at max leverage
            </SortTh>
            <th className="hidden w-9 @min-[680px]:table-cell" />
          </tr>
        </thead>
        <tbody>
          {sort.rows.map((m) => (
            <tr key={m.id} className="group border-b border-rule last:border-0 hover:bg-wash">
              <td className="py-3.5 pr-3 pl-4 sm:pl-5 lg:pl-7">
                <Link href={`/markets/${m.id}`} className="flex min-w-0 items-center gap-3">
                  <TokenPair collateral={m.collateral} loan={m.loan} chainId={m.chainId} />
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-medium wrap-anywhere text-ink">
                        {m.collateral.symbol} / {m.loan.symbol}
                      </span>
                      <ChainTag
                        label={CHAIN_SHORT[m.chainId] ?? String(m.chainId)}
                        chainId={m.chainId}
                      />
                    </span>
                    <span className="block text-[13px] wrap-anywhere text-muted">
                      {m.collateral.product ? m.collateral.product.name : 'Collateral not tracked'}
                      {m.loan.product ? ` · loan: ${m.loan.product.name}` : ''}
                    </span>
                    <span className="flex flex-wrap gap-x-3 text-[13px] text-muted tabular-nums">
                      <span className="@min-[800px]:hidden">
                        Utilization {m.utilization === null ? '—' : pct(m.utilization, 1)}
                      </span>
                      <span className="@min-[680px]:hidden">LLTV {pct(m.lltv, 1)}</span>
                      <span className="@min-[960px]:hidden">
                        Available{' '}
                        {fmtMoney(
                          m.liquidityUsd,
                          Math.max(0, m.supplyAssets - m.borrowAssets),
                          m.loan.symbol,
                        )}
                      </span>
                      <span className="@min-[1080px]:hidden">
                        Supplied {fmtMoney(m.supplyUsd, m.supplyAssets, m.loan.symbol)}
                      </span>
                      <span className="@min-[1200px]:hidden">
                        Max leverage{' '}
                        {m.small || m.leverage.netApyAtMax === null
                          ? '—'
                          : fmtApy(m.leverage.netApyAtMax)}
                      </span>
                    </span>
                  </span>
                </Link>
              </td>
              <Num
                m={m}
                snapshotAt={snapshotAt}
                what="Supply APY, excluding incentives"
                v={m.supplyApy}
              />
              <Num
                m={m}
                snapshotAt={snapshotAt}
                what="Borrow APY, excluding incentives"
                v={m.borrowApy}
              />
              <td
                className="hidden px-3 @min-[800px]:table-cell"
                title={sourceTitle(m, 'Total borrowed ÷ total supplied', snapshotAt)}
              >
                <UtilizationBar value={m.utilization} />
              </td>
              <td className="hidden px-3 text-right font-mono whitespace-nowrap tabular-nums @min-[680px]:table-cell">
                {pct(m.lltv, 1)}
              </td>
              <td
                className="hidden px-3 text-right font-mono whitespace-nowrap tabular-nums @min-[960px]:table-cell"
                title={`${amountTitle(m.liquidityUsd, Math.max(0, m.supplyAssets - m.borrowAssets), m.loan.symbol)}. ${sourceTitle(m, 'Supplied minus borrowed, at the loan token price', snapshotAt)}`}
              >
                {fmtMoney(
                  m.liquidityUsd,
                  Math.max(0, m.supplyAssets - m.borrowAssets),
                  m.loan.symbol,
                )}
              </td>
              <td
                className="hidden px-3 text-right font-mono whitespace-nowrap tabular-nums @min-[1080px]:table-cell"
                title={`${amountTitle(m.supplyUsd, m.supplyAssets, m.loan.symbol)}. ${sourceTitle(m, 'Total supplied, at the loan token price', snapshotAt)}`}
              >
                {fmtMoney(m.supplyUsd, m.supplyAssets, m.loan.symbol)}
              </td>
              <td
                className="hidden px-3 text-right font-mono whitespace-nowrap tabular-nums @min-[1200px]:table-cell"
                title={
                  m.leverage.reason ??
                  `${m.leverage.maxLeverage.toFixed(1)}× leverage at the LLTV. Collateral yield ${pct(m.leverage.collateralYield)} (30-day NAV change or API net APY), borrow APY ${pct(m.borrowApy)}.`
                }
              >
                {m.small ? (
                  <span className="text-faint">—</span>
                ) : m.leverage.netApyAtMax === null ? (
                  <span className="text-faint">—</span>
                ) : (
                  fmtApy(m.leverage.netApyAtMax)
                )}
              </td>
              <td className="hidden pr-4 @min-[680px]:table-cell">
                <Link
                  href={`/markets/${m.id}`}
                  aria-label={`Open ${m.collateral.symbol} / ${m.loan.symbol}`}
                >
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

function Num({
  m,
  snapshotAt,
  what,
  v,
}: {
  m: MorphoMarket;
  snapshotAt: string;
  what: string;
  v: number | null;
}) {
  if (m.small) return <SmallCell />;
  return (
    <td
      className="px-2 text-right font-mono whitespace-nowrap tabular-nums @min-[640px]:px-3"
      title={
        v === null
          ? m.irmKind === 'adaptive-curve'
            ? 'No supply in this market.'
            : 'Rate model not verified, so we do not compute a rate.'
          : `${what}. Derived from rate at target and utilization with the AdaptiveCurveIRM formula. ${sourceTitle(m, '', snapshotAt).trim()}`
      }
    >
      {v === null ? <span className="text-faint">—</span> : pct(v)}
    </td>
  );
}

const SMALL_NOTE = `Under ${usd(MARKET_FLOOR_USD)} supplied. On a market this small one deposit moves utilization to 100% and the rate model runs to meaningless APYs, so no rate is shown. The market page has the raw figures.`;

function SmallCell() {
  return (
    <td
      className="px-2 text-right font-mono whitespace-nowrap text-faint tabular-nums @min-[640px]:px-3"
      title={SMALL_NOTE}
    >
      —
    </td>
  );
}
