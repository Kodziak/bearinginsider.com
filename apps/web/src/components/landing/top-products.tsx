'use client';

import { Avatar } from '@/components/ui';
import { initials, signed } from '@/lib/format';
import Link from 'next/link';
import { LazyMotion, domMax, m, useReducedMotion } from 'motion/react';
import { useId, useState } from 'react';
import { Sparkline } from '@/components/charts';
import { Ph } from '@/components/landing/placeholder';

export interface TopRow {
  slug: string;
  name: string;
  sub: string;
  logo: string | null;
  category: string;
  tvl: string;
  /** The 30-day APY, else the provider-reported figure. */
  apy: string;
  /** Method label of a provider-reported apy ("Spot", "7d"); null for a 30-day APY. */
  method: string | null;
  /** Spread of the 30-day APY over the T-bill in pp, null without one. */
  spread: number | null;
  flows: string | null;
  spark: number[];
}

export interface TopTab {
  key: string;
  label: string;
  rows: TopRow[];
  empty: string;
}

const pp = (v: number) => signed(v, 2, ' pp');

/** Top products with tabs (Largest, Highest APY, Inflows). Every row links to its product. */
export function TopProducts({ tabs, total }: { tabs: TopTab[]; total: number }) {
  const [active, setActive] = useState(tabs[0]!.key);
  const uid = useId();
  const reduced = useReducedMotion();
  const tab = tabs.find((t) => t.key === active) ?? tabs[0]!;
  return (
    <LazyMotion features={domMax}>
      <div>
        <div
          role="tablist"
          aria-label="Top products"
          className="flex gap-6 overflow-x-auto border-b border-rule"
        >
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={t.key === active}
              onClick={() => setActive(t.key)}
              className={`relative -mb-px h-12 shrink-0 border-b-2 border-transparent text-[17px] font-medium tracking-[-0.01em] transition-colors duration-150 ${
                t.key === active ? 'text-ink' : 'text-faint hover:text-muted'
              }`}
            >
              {t.label}
              {t.key === active ? (
                <m.span
                  layoutId={`tab-${uid}`}
                  aria-hidden
                  className="absolute inset-x-0 -bottom-0.5 h-0.5 bg-accent"
                  transition={
                    reduced ? { duration: 0 } : { duration: 0.2, ease: [0.65, 0, 0.35, 1] }
                  }
                />
              ) : null}
            </button>
          ))}
        </div>
        {/* No sideways scroll: 30 days goes first, then over T-bill (under the APY), then category (under the name). */}
        <div className="@container">
          <table className="w-full text-[14px]">
            <thead>
              <tr className="bg-wash text-left text-[13px] text-muted">
                <th className="hidden w-12 px-4 py-3 font-normal whitespace-nowrap @min-[480px]:table-cell">
                  #
                </th>
                <th className="py-3 pr-2 pl-4 font-normal whitespace-nowrap @min-[480px]:pl-2">
                  Product
                </th>
                <th className="hidden px-3 py-3 font-normal whitespace-nowrap @min-[560px]:table-cell">
                  Category
                </th>
                <th className="px-3 py-3 text-right font-normal whitespace-nowrap">TVL</th>
                <th className="px-3 py-3 text-right font-normal whitespace-nowrap">APY</th>
                <th className="hidden px-3 py-3 text-right font-normal whitespace-nowrap @min-[680px]:table-cell">
                  Over T-bill
                </th>
                <th className="hidden px-3 py-3 font-normal whitespace-nowrap @min-[840px]:table-cell">
                  30 days
                </th>
              </tr>
            </thead>
            <tbody>
              {tab.rows.map((r, i) => (
                <tr key={r.slug} className="group border-t border-rule hover:bg-wash">
                  <td className="hidden px-4 font-mono text-[12px] text-faint @min-[480px]:table-cell">
                    {i + 1}
                  </td>
                  <td className="py-1 pr-2 pl-4 @min-[480px]:pl-2">
                    <Link
                      href={`/vaults/${r.slug}`}
                      className="flex min-h-[60px] items-center gap-3"
                    >
                      <Avatar text={initials(r.name)} src={r.logo} tone="soft" size={36} />
                      <span className="min-w-0">
                        <span className="block text-[15px] wrap-anywhere text-ink">{r.name}</span>
                        <span className="block text-[12px] wrap-anywhere text-muted">{r.sub}</span>
                        <span className="block text-[12px] text-muted @min-[560px]:hidden">
                          {r.category}
                        </span>
                      </span>
                    </Link>
                  </td>
                  <td className="hidden px-3 text-muted @min-[560px]:table-cell">{r.category}</td>
                  <td className="px-3 text-right font-mono whitespace-nowrap text-ink tabular-nums">
                    {tab.key === 'inflows' && r.flows ? r.flows : r.tvl}
                  </td>
                  <td className="px-3 text-right font-mono whitespace-nowrap text-ink tabular-nums">
                    {r.apy}
                    {r.method ? (
                      <span className="block font-sans text-[12px] text-muted">{r.method}</span>
                    ) : null}
                    {r.spread === null ? null : (
                      <span
                        className={`block text-[12px] @min-[680px]:hidden ${
                          r.spread > 0 ? 'text-up' : 'text-muted'
                        }`}
                      >
                        {pp(r.spread)}
                      </span>
                    )}
                  </td>
                  <td
                    className={`hidden px-3 text-right font-mono whitespace-nowrap tabular-nums @min-[680px]:table-cell ${
                      r.spread === null ? 'text-faint' : r.spread > 0 ? 'text-up' : 'text-muted'
                    }`}
                  >
                    {r.spread === null ? '—' : pp(r.spread)}
                  </td>
                  <td className="hidden px-3 @min-[840px]:table-cell">
                    <Sparkline values={r.spark} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {tab.rows.length === 0 ? (
            <p className="px-4 py-6 text-[14px] text-muted">{tab.empty}</p>
          ) : null}
        </div>
        <div className="border-t border-rule py-4 text-center">
          <Link href="/vaults" className="text-[14px] font-medium text-ink hover:underline">
            Show all {total} products
          </Link>
        </div>
      </div>
    </LazyMotion>
  );
}

/** Loading stand-in: real tab labels and column heads, `rows` placeholder rows of the same height. */
export function TopProductsSkeleton({ labels, rows = 6 }: { labels: string[]; rows?: number }) {
  return (
    <div role="status" aria-busy="true" aria-label="Loading top products">
      <div className="flex gap-6 overflow-x-auto border-b border-rule">
        {labels.map((l, i) => (
          <span
            key={l}
            className={`relative -mb-px flex h-12 shrink-0 items-center border-b-2 border-transparent text-[17px] font-medium tracking-[-0.01em] ${
              i === 0 ? 'text-ink' : 'text-faint'
            }`}
          >
            {l}
            {i === 0 ? <span className="absolute inset-x-0 -bottom-0.5 h-0.5 bg-accent" /> : null}
          </span>
        ))}
      </div>
      <div className="@container">
        <table className="w-full text-[14px]">
          <thead>
            <tr className="bg-wash text-left text-[13px] text-muted">
              <th className="hidden w-12 px-4 py-3 font-normal whitespace-nowrap @min-[480px]:table-cell">
                #
              </th>
              <th className="py-3 pr-2 pl-4 font-normal whitespace-nowrap @min-[480px]:pl-2">
                Product
              </th>
              <th className="hidden px-3 py-3 font-normal whitespace-nowrap @min-[560px]:table-cell">
                Category
              </th>
              <th className="px-3 py-3 text-right font-normal whitespace-nowrap">TVL</th>
              <th className="px-3 py-3 text-right font-normal whitespace-nowrap">APY</th>
              <th className="hidden px-3 py-3 text-right font-normal whitespace-nowrap @min-[680px]:table-cell">
                Over T-bill
              </th>
              <th className="hidden px-3 py-3 font-normal whitespace-nowrap @min-[840px]:table-cell">
                30 days
              </th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: rows }, (_, i) => (
              <tr key={i} className="border-t border-rule">
                <td className="hidden px-4 font-mono text-[12px] @min-[480px]:table-cell">
                  <Ph>{String(i + 1)}</Ph>
                </td>
                <td className="py-1 pr-2 pl-4 @min-[480px]:pl-2">
                  <div className="flex min-h-[60px] items-center gap-3">
                    <span aria-hidden className="skeleton size-9 shrink-0 rounded-full" />
                    <span className="min-w-0">
                      <span className="block text-[15px] wrap-anywhere">
                        <Ph>Product name here</Ph>
                      </span>
                      <span className="block text-[12px] wrap-anywhere">
                        <Ph>Provider · Curator</Ph>
                      </span>
                      <span className="block text-[12px] @min-[560px]:hidden">
                        <Ph>Category</Ph>
                      </span>
                    </span>
                  </div>
                </td>
                <td className="hidden px-3 @min-[560px]:table-cell">
                  <Ph>Category</Ph>
                </td>
                <td className="px-3 text-right font-mono whitespace-nowrap tabular-nums">
                  <Ph>$000.0M</Ph>
                </td>
                <td className="px-3 text-right font-mono whitespace-nowrap tabular-nums">
                  <Ph>0.00%</Ph>
                  <span className="block text-[12px] @min-[680px]:hidden">
                    <Ph>+0.00 pp</Ph>
                  </span>
                </td>
                <td className="hidden px-3 text-right font-mono whitespace-nowrap tabular-nums @min-[680px]:table-cell">
                  <Ph>+0.00 pp</Ph>
                </td>
                <td className="hidden px-3 @min-[840px]:table-cell">
                  <span aria-hidden className="skeleton block h-7 w-[88px] rounded-md" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="border-t border-rule py-4 text-center">
        <span className="text-[14px] font-medium text-ink">Show all products</span>
      </div>
    </div>
  );
}
