import Link from 'next/link';
import { Card } from '@/components/ui';
import type { Universe } from '@/lib/data';
import { TVL_FLOOR_USD } from '@/lib/floor';
import { usd } from '@/lib/format';
import {
  listedGroupsBy,
  listedOf,
  MIN_CATEGORY_PRODUCTS,
  totals,
  type Dimension,
  type Group,
} from '@/lib/overview';
import { isProvider } from '@/lib/providers';
import { LeagueTable } from './league-table';

export const LEAGUE_TABS: { dim: Dimension; label: string; noun: string }[] = [
  { dim: 'curators', label: 'Curators', noun: 'Curator' },
  { dim: 'categories', label: 'Categories', noun: 'Category' },
  { dim: 'chains', label: 'Chains', noun: 'Chain' },
  { dim: 'providers', label: 'Providers', noun: 'Provider' },
];

export const isDimension = (s: string | undefined): s is Dimension =>
  LEAGUE_TABS.some((t) => t.dim === s);

const vaults = (k: string, v: string) => `/vaults?${k}=${encodeURIComponent(v)}`;

/**
 * A row's destination. Providers and issuers (products without a curator) open their provider
 * page; curators, categories and chains open the vault list filtered to that group, with the
 * floor on like the rows, so the count matches. The Tydro lending rows open Tydro, which has no products to list.
 */
function hrefFor(dim: Dimension, g: Group): string | undefined {
  if (dim === 'providers' || (dim === 'curators' && g.logoKind === 'provider'))
    return isProvider(g.key) ? `/providers/${g.key}` : undefined;
  if (dim === 'curators') return vaults('curator', g.key);
  if (dim === 'categories') return vaults('category', g.key);
  return g.key === 'multi' ? undefined : vaults('chain', g.key);
}

export function League({ u, tab }: { u: Universe; tab: Dimension }) {
  // Listed products, like the header; the products under the floor are one line below the rows.
  const groups = listedGroupsBy(u, tab).map((g) => ({
    ...g,
    // The 30-day house APY, with the same minimum sample as the category card: a median of one
    // or two products is not shown.
    medianApy: (g.houseApyCount ?? 0) >= MIN_CATEGORY_PRODUCTS ? (g.houseMedianApy ?? null) : null,
    apyCount: g.houseApyCount ?? 0,
    href: hrefFor(tab, g),
  }));
  // Vault TVL on every tab: the Tydro lending market is shown on its own, not as a row.
  const t = totals(u);
  const total = t.tvl;
  const listed = listedOf(u);
  const under = {
    products: t.products - listed.length,
    tvl: total - groups.reduce((a, g) => a + g.tvl, 0),
  };
  const noun = LEAGUE_TABS.find((t) => t.dim === tab)!.noun;
  return (
    <Card>
      <div className="flex flex-col gap-3 px-4 pt-4 pb-1 sm:px-5 sm:pt-5 lg:flex-row lg:items-center lg:justify-between lg:px-7">
        <h2 className="text-[17px] font-medium tracking-[-0.01em]">League table</h2>
        <nav
          aria-label="League table grouping"
          className="flex gap-1 overflow-x-auto rounded-full bg-tile p-1"
        >
          {LEAGUE_TABS.map((t) => (
            <Link
              key={t.dim}
              href={t.dim === 'curators' ? '/overview' : `/overview?tab=${t.dim}`}
              scroll={false}
              aria-current={t.dim === tab ? 'page' : undefined}
              className={`inline-flex h-11 flex-1 items-center justify-center rounded-full border px-2 text-[14px] transition-[color,background-color,border-color,translate,scale] duration-150 active:scale-[0.96] sm:px-3.5 lg:h-8 lg:flex-none ${
                t.dim === tab
                  ? 'border-rule bg-surface text-ink'
                  : 'border-transparent text-muted hover:text-ink'
              }`}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      </div>
      <LeagueTable
        key={tab}
        groups={groups}
        total={total}
        noun={noun}
        minSample={MIN_CATEGORY_PRODUCTS}
      />
      <p className="border-t border-rule px-4 py-3 text-[12px] text-muted sm:px-5 lg:px-7">
        Rows hold the {listed.length} listed products. {under.products} more products have a
        measured TVL under {usd(TVL_FLOOR_USD)}, {usd(under.tvl)} together, so shares are of the{' '}
        {usd(total)} vault TVL and the rows add up to {usd(total - under.tvl)}.
      </p>
    </Card>
  );
}
