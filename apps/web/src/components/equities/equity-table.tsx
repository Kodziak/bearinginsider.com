import { ChevronDown, ChevronUp } from 'lucide-react';
import Link from 'next/link';
import type { MouseEvent, ReactNode } from 'react';
import { Avatar, Pill, ProviderMark } from '@/components/ui';
import {
  EQUITY_ISSUERS,
  equitiesHref,
  type EquityParams,
  type EquityRow,
  type EquitySort,
  type StockView,
} from '@/lib/equities-list';
import { stockHref } from '@/lib/equity-groups';
import { initials, usd } from '@/lib/format';

type Nav = (e: MouseEvent<HTMLAnchorElement>, href: string) => void;

export function EquityStatus({ e }: { e: Pick<EquityRow, 'halted' | 'redemptionOnly'> }) {
  if (e.halted) return <Pill tone="down">Halted</Pill>;
  if (e.redemptionOnly) return <Pill tone="stale">Redemption only</Pill>;
  return null;
}

const TEXT_SORTS = new Set<EquitySort>(['name', 'exchange']);

function SortTh({
  p,
  k,
  children,
  end = false,
  className = '',
  onNavigate,
}: {
  p: EquityParams;
  k: EquitySort;
  children: ReactNode;
  end?: boolean;
  className?: string;
  onNavigate?: Nav;
}) {
  const active = p.sort === k;
  const nextDir = active ? (p.dir === 'asc' ? 'desc' : 'asc') : TEXT_SORTS.has(k) ? 'asc' : 'desc';
  const Icon = p.dir === 'asc' ? ChevronUp : ChevronDown;
  const href = equitiesHref(p, { sort: k, dir: nextDir, page: 1 });
  return (
    <th
      scope="col"
      aria-sort={active ? (p.dir === 'asc' ? 'ascending' : 'descending') : undefined}
      className={`font-medium ${end ? 'text-right' : ''} ${className}`}
    >
      <Link
        href={href}
        scroll={false}
        onClick={onNavigate ? (e) => onNavigate(e, href) : undefined}
        className={`inline-flex items-center gap-1 whitespace-nowrap hover:text-ink ${active ? 'text-ink' : ''} ${end ? 'flex-row-reverse' : ''}`}
      >
        {children}
        {active ? <Icon size={14} aria-hidden /> : null}
      </Link>
    </th>
  );
}

/** The issuers' marks, overlapping, each named for screen readers and on hover. */
function IssuerMarks({ tokens }: { tokens: EquityRow[] }) {
  return (
    <span className="inline-flex items-center">
      {tokens.map((t, i) => {
        const name = EQUITY_ISSUERS[t.issuer] ?? t.issuer;
        return (
          <span
            key={t.slug}
            title={`${name} ${t.symbol}`}
            className={`rounded-full ring-2 ring-surface ${i ? '-ml-1.5' : ''}`}
          >
            <ProviderMark id={t.issuer} name={name} size={20} />
          </span>
        );
      })}
      <span className="sr-only">
        {tokens.map((t) => EQUITY_ISSUERS[t.issuer] ?? t.issuer).join(', ')}
      </span>
    </span>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * One row per stock or fund; its tokens from each issuer are on the stock's page. Sorting and
 * paging are links, so the URL is the state. Columns drop by the card's own width (container
 * queries) and fold into the name cell, like vault-table.tsx: exchange and chains, then issuers.
 */
export function EquityTable({
  rows,
  p,
  onNavigate,
}: {
  rows: StockView[];
  p: EquityParams;
  onNavigate?: Nav;
}) {
  return (
    <div className="@container">
      <table className="w-full text-[14px]">
        <thead>
          <tr className="border-y border-rule bg-wash text-left text-[13px] text-muted">
            <SortTh
              p={p}
              onNavigate={onNavigate}
              k="name"
              className="py-3 pr-3 pl-4 sm:pl-5 lg:pl-7"
            >
              Stock or fund
            </SortTh>
            <SortTh
              p={p}
              onNavigate={onNavigate}
              k="issuers"
              className="hidden px-3 py-3 @min-[560px]:table-cell"
            >
              Issuers
            </SortTh>
            <SortTh
              p={p}
              onNavigate={onNavigate}
              k="exchange"
              className="hidden px-3 py-3 @min-[820px]:table-cell"
            >
              Listing exchange
            </SortTh>
            <SortTh
              p={p}
              onNavigate={onNavigate}
              k="chains"
              end
              className="hidden px-3 py-3 @min-[820px]:table-cell"
            >
              Chains
            </SortTh>
            <SortTh
              p={p}
              onNavigate={onNavigate}
              k="tvl"
              end
              className="py-3 pr-4 pl-3 sm:pr-5 lg:pr-7"
            >
              TVL where priced
            </SortTh>
          </tr>
        </thead>
        <tbody>
          {rows.map((v) => {
            const st = v.stock;
            const halted = v.tokens.filter((t) => t.halted).length;
            return (
              <tr
                key={st.slug}
                className="group relative border-b border-rule last:border-0 hover:bg-wash"
              >
                <td className="py-3.5 pr-3 pl-4 sm:pl-5 lg:pl-7">
                  <Link
                    href={stockHref(st.slug)}
                    className="flex min-w-0 items-center gap-3 py-0.5 after:absolute after:inset-0 after:content-['']"
                  >
                    <Avatar text={initials(st.ticker)} src={st.logo} tone="soft" />
                    <span className="min-w-0">
                      <span className="block text-[14px] font-medium wrap-anywhere text-ink sm:text-[15px]">
                        {st.name}
                      </span>
                      <span className="block text-[13px] text-muted">
                        <span className="font-mono">{st.ticker}</span>
                        <span className="@min-[820px]:hidden">
                          {st.exchangeName ? ` · ${st.exchangeName}` : ''}
                          {` · ${plural(v.networks.length, 'chain', 'chains')}`}
                        </span>
                        {halted ? (
                          <span className="text-down">
                            {' · '}
                            {halted === v.tokens.length ? 'Halted' : `${halted} halted`}
                          </span>
                        ) : null}
                      </span>
                      <span className="mt-1.5 flex items-center gap-2 text-[13px] text-muted @min-[560px]:hidden">
                        <IssuerMarks tokens={v.tokens} />
                        {plural(v.tokens.length, 'issuer', 'issuers')}
                      </span>
                    </span>
                  </Link>
                </td>
                <td className="hidden px-3 @min-[560px]:table-cell">
                  <span className="flex items-center gap-2.5">
                    <IssuerMarks tokens={v.tokens} />
                    <span className="hidden text-[13px] text-muted @min-[680px]:inline">
                      {v.tokens.map((t) => t.symbol).join(', ')}
                    </span>
                  </span>
                </td>
                <td className="hidden px-3 text-[13px] text-muted @min-[820px]:table-cell">
                  {st.exchangeName ?? '—'}
                  {st.country ? <span className="block text-faint">{st.country}</span> : null}
                </td>
                <td className="hidden px-3 text-right font-mono tabular-nums @min-[820px]:table-cell">
                  {v.networks.length}
                </td>
                <td className="py-3 pr-4 pl-3 text-right font-mono whitespace-nowrap tabular-nums sm:pr-5 lg:pr-7">
                  {usd(v.tvl)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
