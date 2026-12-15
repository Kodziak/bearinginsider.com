'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';
import { FixedRateTable } from '@/components/fixed-rates/fixed-rate-table';
import { Card } from '@/components/ui';
import { asOfLabel } from '@/lib/as-of';
import {
  FIXED_RATE_CHAINS,
  assetFacets,
  filterFixedRates,
  fixedRateHref,
  parseFixedRateQuery,
  type FixedRateListRow,
  type FixedRateQuery,
  type Tbill,
} from '@/lib/fixed-rates';
import { chainLabel, num, pct } from '@/lib/format';

const CHIP =
  'inline-flex h-11 items-center rounded-full px-3.5 text-[14px] whitespace-nowrap transition-[color,background-color,scale] duration-150 active:scale-[0.96] sm:h-8 sm:px-3 sm:text-[13px]';
const chip = (on: boolean) =>
  `${CHIP} ${on ? 'border border-rule bg-surface text-ink' : 'text-muted hover:text-ink'}`;

function FilterRow({
  label,
  items,
}: {
  label: string;
  items: { text: string; href: string; on: boolean }[];
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="text-[13px] text-muted">{label}</span>
      <div className="flex flex-wrap gap-1 rounded-[22px] bg-tile p-1 sm:rounded-full">
        {items.map((i) => (
          <Link
            key={i.text}
            href={i.href}
            prefetch={false}
            onNavigate={(e) => {
              e.preventDefault();
              history.pushState(null, '', i.href);
            }}
            className={chip(i.on)}
            aria-current={i.on || undefined}
          >
            {i.text}
          </Link>
        ))}
      </div>
    </div>
  );
}

/**
 * Filters and the table. Every listed row is on the page already, so a filter answers at once; the
 * URL follows through the History API, so it stays shareable and Back works without a request.
 */
export function FixedRatesExplorer({
  rows: all,
  ratesAt,
  stale,
  tbill,
  children,
}: {
  rows: FixedRateListRow[];
  ratesAt: string | null;
  stale: boolean;
  tbill: (Tbill & { stale: boolean }) | null;
  /** The definitions and sources under the table. */
  children: ReactNode;
}) {
  const query = parseFixedRateQuery(Object.fromEntries(useSearchParams()));
  const rows = filterFixedRates(all, query);
  const chains = new Set(all.map((r) => r.chainId));
  const assets = assetFacets(filterFixedRates(all, { ...query, asset: null })).slice(0, 8);
  const at = (q: Partial<FixedRateQuery>) => fixedRateHref({ ...query, ...q });
  return (
    <>
      <Card className="flex flex-col gap-4 p-4 sm:p-5 lg:p-7">
        <FilterRow
          label="Chain"
          items={[
            { text: 'All', href: at({ chain: null }), on: query.chain === null },
            ...Object.entries(FIXED_RATE_CHAINS)
              .filter(([, id]) => chains.has(id))
              .map(([slug, id]) => ({
                text: chainLabel(id),
                href: at({ chain: slug as FixedRateQuery['chain'] }),
                on: query.chain === slug,
              })),
          ]}
        />
        <FilterRow
          label="Redeems in"
          items={[
            { text: 'Any asset', href: at({ asset: null }), on: query.asset === null },
            ...assets.map((a) => ({
              text: `${a.symbol} (${a.count})`,
              href: at({ asset: a.symbol }),
              on: query.asset?.toLowerCase() === a.symbol.toLowerCase(),
            })),
          ]}
        />
        <FilterRow
          label="Sort by"
          items={[
            { text: 'Fixed rate', href: at({ sort: 'rate' }), on: query.sort === 'rate' },
            { text: 'Expiry', href: at({ sort: 'expiry' }), on: query.sort === 'expiry' },
            { text: 'Liquidity', href: at({ sort: 'liquidity' }), on: query.sort === 'liquidity' },
          ]}
        />
      </Card>

      <Card>
        <div className="flex flex-col gap-1 p-4 sm:p-5 lg:p-7">
          <h2 className="text-[17px] font-medium tracking-[-0.01em] text-ink" role="status">
            {num(rows.length)} principal {rows.length === 1 ? 'token' : 'tokens'}
          </h2>
          <p className="text-[13px] text-muted">
            Rates as of {asOfLabel(ratesAt)}
            {stale ? <span className="text-stale"> (stale)</span> : null}, read at one block per
            chain.
            {tbill ? (
              <>
                {' '}
                Spread against the 3-month T-bill at {pct(tbill.apy)} APY, Treasury quote of{' '}
                {asOfLabel(tbill.date)}
                {tbill.stale ? <span className="text-stale"> (stale quote)</span> : null}.
              </>
            ) : (
              ' No T-bill quote is stored, so no spread is shown.'
            )}
          </p>
        </div>
        {rows.length ? (
          <FixedRateTable rows={rows} />
        ) : (
          <p className="border-t border-rule px-4 py-6 text-[14px] text-muted sm:px-5 lg:px-7">
            No listed principal token matches this filter in the reading of {asOfLabel(ratesAt)}.{' '}
            <Link href="/fixed-rates" className="text-ink underline">
              Show all
            </Link>
          </p>
        )}
        {children}
      </Card>
    </>
  );
}
