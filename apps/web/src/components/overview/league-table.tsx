'use client';

import Link from 'next/link';
import { HoverTip } from '@/components/hover-tip';
import { MetricLabel } from '@/components/metric-label';
import { SortLabel, useSort, type SortValue } from '@/components/sortable';
import { Avatar } from '@/components/ui';
import { initials, pct, usd } from '@/lib/format';
import { TVL_FLOOR_USD } from '@/lib/floor';
import { chainLogo, curatorLogo, providerLogo } from '@/lib/logos';
import type { Group } from '@/lib/overview';

const COLS =
  'grid-cols-[minmax(0,1fr)_96px_72px] sm:grid-cols-[minmax(0,1fr)_80px_120px_100px] lg:grid-cols-[48px_minmax(0,1fr)_100px_190px_220px_110px]';

type Col = 'name' | 'products' | 'tvl' | 'share' | 'apy';

/** Every product unmeasured. The Tydro lending row has no products but a measured supply. */
const noTvl = (g: Group) => !g.lending && g.unmeasured === g.products;

const ACCESSORS: Record<Col, (g: Group) => SortValue> = {
  name: (g) => g.label,
  products: (g) => g.products,
  tvl: (g) => (noTvl(g) ? null : g.tvl),
  share: (g) => (noTvl(g) ? null : g.tvl),
  apy: (g) => g.medianApy,
};

function Mark({ g }: { g: Group }) {
  if (g.logoKind === 'none')
    return <span className="size-5 shrink-0 rounded-sm" style={{ background: g.color }} />;
  const src =
    g.logoKind === 'curator'
      ? curatorLogo(g.logoKey)
      : g.logoKind === 'chain'
        ? chainLogo(g.logoKey)
        : providerLogo(g.logoKey);
  return <Avatar text={initials(g.label)} src={src} size={20} tone="soft" />;
}

/**
 * The sortable grid. The server computes the groups; sorting is client-side and instant. Groups
 * whose measured TVL is under the listing floor sit in a collapsed section below, like the small
 * markets on /markets. A group with no measured TVL at all stays in the main table.
 */
export function LeagueTable({
  groups,
  total,
  noun,
  minSample,
}: {
  groups: Group[];
  total: number;
  noun: string;
  /** Fewest products with an APY behind a median; rows below it arrive with no median. */
  minSample: number;
}) {
  const small = groups.filter((g) => !noTvl(g) && g.tvl < TVL_FLOOR_USD);
  const main = groups.filter((g) => !small.includes(g));
  return (
    <>
      <Grid groups={main} total={total} noun={noun} offset={0} />
      <p className="border-t border-rule px-4 py-3 text-[12px] text-muted sm:px-5 lg:px-7">
        Median 30-day APY needs at least {minSample} products above {usd(TVL_FLOOR_USD)} with a
        30-day APY, the same rule as the category card. Rows with fewer show a dash. Under each
        median: products with a 30-day APY, of the row’s products.
      </p>
      {small.length ? (
        <details className="border-t border-rule">
          <summary className="cursor-pointer px-4 py-3.5 text-[14px] text-muted hover:text-ink sm:px-5 lg:px-7">
            {small.length} {small.length === 1 ? noun.toLowerCase() : pluralNoun(noun)} under{' '}
            {usd(TVL_FLOOR_USD)}
          </summary>
          <Grid groups={small} total={total} noun={noun} offset={main.length} />
        </details>
      ) : null}
    </>
  );
}

/** Two decimals, so small slices read 0.42% rather than 0%; a non-zero slice under 0.01% says so. */
const shareOf = (f: number) => (f > 0 && f < 0.0001 ? '<0.01%' : pct(f, 2));

const pluralNoun = (noun: string) =>
  noun === 'Category' ? 'categories' : `${noun.toLowerCase()}s`;

function Grid({
  groups,
  total,
  noun,
  offset,
}: {
  groups: Group[];
  total: number;
  noun: string;
  offset: number;
}) {
  const sort = useSort(groups, ACCESSORS);
  return (
    <>
      <div
        className={`mt-3 grid ${COLS} items-center gap-x-3 border-y border-rule bg-wash px-4 py-2.5 text-[13px] text-muted sm:gap-x-4 sm:px-5 lg:px-7`}
      >
        <span className="hidden lg:block">#</span>
        <span>
          <SortLabel sort={sort} k="name">
            {noun}
          </SortLabel>
        </span>
        <span className="hidden text-right sm:block">
          <SortLabel sort={sort} k="products" align="end">
            Products
          </SortLabel>
        </span>
        <span className="text-right">
          <SortLabel sort={sort} k="tvl" align="end" metric>
            <MetricLabel id="tvl" align="end">
              <span className="sm:hidden">TVL</span>
              <span className="hidden sm:inline">Measured TVL</span>
            </MetricLabel>
          </SortLabel>
        </span>
        <span className="hidden lg:block">
          <SortLabel sort={sort} k="share">
            Share of TVL
          </SortLabel>
        </span>
        <span className="text-right">
          <SortLabel sort={sort} k="apy" align="end" metric>
            <HoverTip
              align="end"
              buttonClassName="underline decoration-s3 decoration-dotted underline-offset-4 transition-colors duration-150 hover:decoration-faint"
              trigger={
                <>
                  <span className="sm:hidden">APY</span>
                  <span className="hidden sm:inline">Median 30-day APY</span>
                </>
              }
              content="The middle 30-day APY of the row’s listed products that have one: the realised change of each product’s own share price or NAV over about 30 days, after fees, rewards not included. The count under it is the products behind the median."
            />
          </SortLabel>
        </span>
      </div>
      <ul>
        {sort.rows.map((g, i) => (
          <li
            key={g.key}
            className={`grid ${COLS} h-14 items-center gap-x-3 border-b border-rule px-4 text-[14px] last:border-0 sm:gap-x-4 sm:px-5 lg:px-7`}
          >
            <span className="hidden font-mono text-muted tabular-nums lg:block">
              {offset + i + 1}
            </span>
            {g.href ? (
              <Link href={g.href} className="group flex min-w-0 items-center gap-3 self-stretch">
                <Mark g={g} />
                <span className="truncate text-ink decoration-s3 underline-offset-2 group-hover:underline">
                  {g.label}
                </span>
              </Link>
            ) : (
              <span className="flex min-w-0 items-center gap-3">
                <Mark g={g} />
                <span className="truncate text-ink">{g.label}</span>
              </span>
            )}
            <span className="hidden text-right font-mono tabular-nums sm:block">
              {g.products || (g.lending ? '—' : 0)}
            </span>
            <span className="text-right">
              <span className="font-mono tabular-nums">{noTvl(g) ? '—' : usd(g.tvl)}</span>
              {g.lending ? (
                <span className="block text-[12px] text-muted">
                  {g.products ? `incl. ${usd(g.lending)} ` : ''}lending supply on Tydro
                </span>
              ) : null}
              {g.unmeasured ? (
                <span className="block text-[12px] text-stale">
                  {g.unmeasured} not yet measured
                </span>
              ) : null}
            </span>
            <span className="hidden items-center gap-3 lg:flex">
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-tile">
                <span
                  className="anim-grow-x block h-full rounded-sm"
                  style={{
                    ['--at' as string]: `${150 + Math.min(i, 10) * 40}ms`,
                    width: `${total ? (g.tvl / total) * 100 : 0}%`,
                    background: g.color === '#dde0db' ? 'var(--color-s3)' : g.color,
                  }}
                />
              </span>
              <span className="w-16 text-right font-mono text-muted tabular-nums">
                {total && g.tvl ? shareOf(g.tvl / total) : '—'}
              </span>
            </span>
            <span className="text-right">
              <span className="font-mono tabular-nums">{pct(g.medianApy)}</span>
              {g.apyCount !== undefined ? (
                <span className="block text-[12px] text-muted tabular-nums">
                  {g.apyCount} of {g.products}
                </span>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
