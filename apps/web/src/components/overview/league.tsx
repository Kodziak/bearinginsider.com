import Link from 'next/link';
import { Card } from '@/components/ui';
import type { Universe } from '@/lib/data';
import {
  groupsBy,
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

const vaults = (k: string, v: string) => `/vaults?${k}=${encodeURIComponent(v)}&all=1`;

/**
 * A row's destination. Providers and issuers (products without a curator) open their provider
 * page; curators, categories and chains open the vault list filtered to that group, floor off so
 * the count matches. The Tydro lending rows open Tydro, which has no products to list.
 */
function hrefFor(dim: Dimension, g: Group): string | undefined {
  if (dim === 'providers' || (dim === 'curators' && g.logoKind === 'provider'))
    return isProvider(g.key) ? `/providers/${g.key}` : undefined;
  if (dim === 'curators') return vaults('curator', g.key);
  if (dim === 'categories') return vaults('category', g.key);
  return g.key === 'multi' ? undefined : vaults('chain', g.key);
}

export function League({ u, tab }: { u: Universe; tab: Dimension }) {
  const groups = groupsBy(u, tab, { lending: false }).map((g) => ({
    ...g,
    // Same minimum sample as the category ruler: a median of one or two products is not shown.
    medianApy: (g.apyCount ?? 0) >= MIN_CATEGORY_PRODUCTS ? g.medianApy : null,
    href: hrefFor(tab, g),
  }));
  // Vault TVL on every tab: the Tydro lending market is shown on its own, not as a row.
  const total = totals(u).tvl;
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
    </Card>
  );
}
