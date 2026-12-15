'use client';

import Link from 'next/link';
import { useId } from 'react';
import { chainLabel, pct, usd } from '@/lib/format';
import { SortTh, useSort, type SortValue } from '../sortable';
import { TokenMark } from '../token-mark';
import { fmtApy, MARKET_FLOOR_USD } from './format';
import { ChainMark } from '../ui';
import { PLATFORM_LABEL, PlatformLabel } from './platform';
import { TokenPair } from './token-pair';
import type { UnifiedMarket } from './unified';

type Col =
  | 'market'
  | 'platform'
  | 'chain'
  | 'supplied'
  | 'supply'
  | 'borrow'
  | 'util'
  | 'liquidity'
  | 'risk';

const ACCESSORS: Record<Col, (m: UnifiedMarket) => SortValue> = {
  market: (m) => m.label,
  platform: (m) => PLATFORM_LABEL[m.platform],
  chain: (m) => chainLabel(m.chainId),
  supplied: (m) => m.suppliedUsd,
  supply: (m) => m.supplyApy,
  borrow: (m) => m.borrowApy,
  util: (m) => m.utilization,
  liquidity: (m) => m.liquidityUsd,
  risk: (m) => m.riskValue,
};

const SMALL_NOTE = `Under ${usd(MARKET_FLOOR_USD)} supplied. On a market this small one deposit moves utilization to 100% and the rate model runs to meaningless APYs, so no rate is shown. The market page has the raw figures.`;

const TH = 'px-1 py-3 text-right font-medium whitespace-nowrap @min-[640px]:px-2';
const TD = 'px-1 text-right font-mono whitespace-nowrap tabular-nums @min-[640px]:px-2';

// Container widths where a column appears. Below them the fact moves into the name cell.
// Columns drop in this order as the card narrows: borrow, liquidity, risk, utilization, then
// platform and chain fold into the name's muted line.
const SHOW = {
  util: '@min-[600px]:table-cell',
  risk: '@min-[740px]:table-cell',
  where: '@min-[860px]:table-cell',
  liquidity: '@min-[980px]:table-cell',
  borrow: '@min-[1060px]:table-cell',
} as const;

const PAGE = 20;
function UtilBar({ m }: { m: UnifiedMarket }) {
  const v = m.utilization;
  if (v === null) return <span className="block text-right text-faint">—</span>;
  const over = m.utilizationTick !== null && v > m.utilizationTick;
  return (
    <span className="flex items-center justify-end gap-2">
      <span className="relative hidden h-1.5 w-14 overflow-hidden rounded-full bg-rule @min-[1000px]:block">
        <span
          className={`absolute inset-y-0 left-0 rounded-full ${over ? 'bg-stale' : 'bg-ink'}`}
          style={{ width: `${Math.max(1, v * 100)}%` }}
        />
        {m.utilizationTick !== null ? (
          <span
            className="absolute inset-y-0 w-px bg-ink/40"
            style={{ left: `${m.utilizationTick * 100}%` }}
          />
        ) : null}
      </span>
      <span className="w-11 text-right font-mono text-[13px] whitespace-nowrap tabular-nums">
        {pct(v, 1)}
      </span>
    </span>
  );
}

const dash = <span className="text-faint">—</span>;

export function UnifiedTable({ rows }: { rows: UnifiedMarket[] }) {
  const sort = useSort(rows, ACCESSORS, { key: 'supplied' as Col });
  // Narrow cards show the first 20 rows and a "Show all" toggle; wide cards show every row. The
  // toggle is a checkbox the rows read through :has(), so it works without JS.
  const pagerId = useId();
  const total = sort.rows.length;
  const paged = total > PAGE;
  const apy = (m: UnifiedMarket, v: number | null, what: string, note: string | null) => (
    <td
      className={`${TD} pr-3! @min-[600px]:pr-2!`}
      title={m.small ? SMALL_NOTE : `${what}, excluding incentives. ${m.source}`}
    >
      {m.small || v === null ? dash : fmtApy(v)}
      {!m.small && note ? (
        <span className="hidden font-sans text-[12px] text-muted @min-[500px]:block">{note}</span>
      ) : null}
    </td>
  );
  return (
    // No sideways scroll: columns drop by the card's width and fold into the name's muted line.
    <div className="group/pager @container">
      <table className="w-full text-[14px]">
        <thead>
          <tr className="border-y border-rule bg-wash text-left align-bottom text-[13px] text-muted">
            <SortTh
              sort={sort}
              k="market"
              className="py-3 pr-2 pl-4 font-medium whitespace-nowrap sm:pl-5 lg:pl-7"
            >
              Market
            </SortTh>
            <SortTh
              sort={sort}
              k="platform"
              className={`hidden px-2 py-3 font-medium whitespace-nowrap ${SHOW.where}`}
            >
              Platform
            </SortTh>
            <SortTh
              sort={sort}
              k="chain"
              className={`hidden px-2 py-3 font-medium whitespace-nowrap ${SHOW.where}`}
            >
              Chain
            </SortTh>
            <SortTh sort={sort} k="supplied" align="end" className={TH}>
              Supplied
            </SortTh>
            <SortTh sort={sort} k="supply" align="end" className={`${TH} pr-3! @min-[600px]:pr-2!`}>
              Supply<span className="hidden @min-[500px]:inline"> APY</span>
            </SortTh>
            <SortTh sort={sort} k="borrow" align="end" className={`hidden ${TH} ${SHOW.borrow}`}>
              Borrow APY
            </SortTh>
            <SortTh
              sort={sort}
              k="util"
              align="end"
              className={`hidden ${TH} ${SHOW.util} pr-4! @min-[740px]:pr-2!`}
            >
              Utilization
            </SortTh>
            <SortTh
              sort={sort}
              k="liquidity"
              align="end"
              className={`hidden ${TH} ${SHOW.liquidity}`}
            >
              Liquidity
            </SortTh>
            <SortTh
              sort={sort}
              k="risk"
              align="end"
              title={`The loan-to-value limit each platform states: LLTV on Morpho, max LTV on Tydro${
                rows.some((m) => m.platform === 'aave' || m.platform === 'spark')
                  ? ', Aave and SparkLend'
                  : ''
              }, max borrow LTV on Euler${
                rows.some((m) => m.platform === 'compound')
                  ? ', borrow collateral factor on Compound'
                  : ''
              }. The label under each figure says which.`}
              className={`hidden ${TH} ${SHOW.risk}`}
            >
              LTV limit
            </SortTh>
          </tr>
        </thead>
        <tbody>
          {sort.rows.map((m, i) => (
            <tr
              key={m.key}
              className={`group relative border-b border-rule last:border-0 hover:bg-wash ${i >= PAGE ? 'hidden group-has-[[data-pager]:checked]/pager:table-row @min-[1060px]:table-row' : ''}`}
            >
              <td className="w-full max-w-0 py-3 pr-2 pl-4 sm:pl-5 lg:pl-7">
                <Link
                  href={m.href}
                  className="flex min-w-0 items-center gap-2.5 after:absolute after:inset-0 after:content-['']"
                >
                  {m.mark.kind === 'pair' ? (
                    <TokenPair
                      collateral={m.mark.collateral}
                      loan={m.mark.loan}
                      chainId={m.chainId}
                    />
                  ) : (
                    <TokenMark
                      chain={m.mark.chainId}
                      address={m.mark.address}
                      symbol={m.mark.symbol}
                    />
                  )}
                  <span className="flex min-h-10 min-w-0 flex-col justify-center">
                    <span className="truncate font-medium text-ink" title={m.label}>
                      {m.label}
                    </span>
                    {m.sub ? (
                      <span
                        className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted"
                        title={m.stateNote ?? m.sub}
                      >
                        {m.status ? (
                          <span
                            aria-hidden
                            className={`size-1.5 shrink-0 rounded-full ${m.status.tone === 'off' ? 'bg-stale' : 'bg-s3'}`}
                          />
                        ) : null}
                        <span className="truncate">{m.sub}</span>
                      </span>
                    ) : null}
                    <span className="flex min-w-0 items-center gap-x-1.5 overflow-hidden text-[13px] whitespace-nowrap text-muted @min-[860px]:hidden">
                      <PlatformLabel platform={m.platform} className="whitespace-nowrap" />
                      <span aria-hidden>·</span>
                      <span className="inline-flex items-center gap-1.5">
                        <ChainMark chainId={m.chainId} name={chainLabel(m.chainId)} />
                        {chainLabel(m.chainId)}
                      </span>
                    </span>
                    <span className="flex flex-wrap gap-x-2.5 text-[13px] text-muted tabular-nums">
                      <span className="hidden @min-[740px]:inline @min-[980px]:hidden">
                        Liquidity {m.liquidityText}
                      </span>
                      <span className="hidden @min-[740px]:inline @min-[1060px]:hidden">
                        Borrow APY {m.small || m.borrowApy === null ? '—' : fmtApy(m.borrowApy)}
                      </span>
                    </span>
                  </span>
                </Link>
                <details className="relative z-10 mt-0.5 @min-[740px]:hidden">
                  <summary className="-ml-2 inline-flex min-h-11 cursor-pointer items-center px-2 text-[13px] text-muted hover:text-ink">
                    Details
                  </summary>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 pb-2 text-[13px] text-muted">
                    {m.utilization !== null ? (
                      <>
                        <dt>Utilization</dt>
                        <dd className="font-mono tabular-nums">{pct(m.utilization, 0)}</dd>
                      </>
                    ) : null}
                    <dt>Borrow APY</dt>
                    <dd className="font-mono tabular-nums">
                      {m.small || m.borrowApy === null ? '—' : fmtApy(m.borrowApy)}
                      {m.borrowNote ? ` ${m.borrowNote}` : ''}
                    </dd>
                    <dt>Liquidity</dt>
                    <dd className="font-mono tabular-nums">{m.liquidityText}</dd>
                    {m.supplyNote && !m.small ? (
                      <>
                        <dt>Supply rewards</dt>
                        <dd className="font-mono tabular-nums">{m.supplyNote}</dd>
                      </>
                    ) : null}
                    <dt>{m.limit.label}</dt>
                    <dd className="font-mono tabular-nums" title={m.limitTitle}>
                      {m.limit.value}
                      {m.limit.note ? (
                        <span className="font-sans text-muted"> · {m.limit.note}</span>
                      ) : null}
                    </dd>
                  </dl>
                </details>
              </td>
              <td className={`hidden px-2 whitespace-nowrap ${SHOW.where}`}>
                <PlatformLabel platform={m.platform} />
              </td>
              <td className={`hidden px-2 whitespace-nowrap ${SHOW.where}`}>
                <span className="inline-flex items-center gap-1.5">
                  <ChainMark chainId={m.chainId} name={chainLabel(m.chainId)} />
                  {chainLabel(m.chainId)}
                </span>
              </td>
              <td className={TD} title={`${m.suppliedTitle}. ${m.source}`}>
                {m.suppliedText === '—' ? dash : m.suppliedText}
              </td>
              {apy(m, m.supplyApy, 'Supply APY', m.supplyNote)}
              <td
                className={`hidden ${TD} ${SHOW.borrow}`}
                title={m.small ? SMALL_NOTE : `Borrow APY, excluding incentives. ${m.source}`}
              >
                {m.small || m.borrowApy === null ? dash : fmtApy(m.borrowApy)}
                {!m.small && m.borrowNote ? (
                  <span className="block font-sans text-[12px] text-muted">{m.borrowNote}</span>
                ) : null}
              </td>
              <td
                className={`hidden pr-4 pl-2 ${SHOW.util} @min-[740px]:pr-2`}
                title={`Total borrowed ÷ total supplied. ${m.source}`}
              >
                <UtilBar m={m} />
              </td>
              <td
                className={`hidden ${TD} ${SHOW.liquidity}`}
                title={`Supplied minus borrowed. ${m.source}`}
              >
                {m.liquidityText === '—' ? dash : m.liquidityText}
              </td>
              <td className={`hidden pr-4 pl-2 text-right whitespace-nowrap ${SHOW.risk}`}>
                <span className="block font-mono tabular-nums" title={m.limitTitle}>
                  {m.limit.value}
                </span>
                <span className="block text-[12px] text-muted" title={m.limitTitle}>
                  {m.limit.label}
                  {m.limit.note ? ` · ${m.limit.note}` : ''}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {paged ? (
        <div className="border-t border-rule px-4 py-2 sm:px-5 @min-[1060px]:hidden">
          <input
            id={pagerId}
            type="checkbox"
            data-pager
            aria-label={`Show all ${total} markets`}
            className="peer sr-only"
          />
          {/* The words state no count shown, so the served text stays true at every width. */}
          <label
            htmlFor={pagerId}
            aria-hidden
            className="inline-flex min-h-11 cursor-pointer items-center text-[14px] text-ink underline decoration-s3 underline-offset-4 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent hover:decoration-ink"
          >
            <span className="group-has-[[data-pager]:checked]/pager:hidden">
              Show all {total} markets
            </span>
            <span className="hidden group-has-[[data-pager]:checked]/pager:inline">
              Show the first {PAGE} only
            </span>
          </label>
        </div>
      ) : null}
    </div>
  );
}
