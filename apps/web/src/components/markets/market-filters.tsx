import { chainLabel } from '@/lib/format';
import { chainLogo, providerLogo } from '@/lib/logos';
import { FilterMenus, type Menu } from '../filter-menus';

export const VENUES = [
  ['morpho', 'Morpho'],
  ['tydro', 'Tydro'],
  ['euler', 'Euler'],
  ['aave', 'Aave v3'],
  ['spark', 'SparkLend'],
  ['compound', 'Compound v3'],
  ['curvance', 'Curvance'],
] as const;
/** Always in the venue menu; the others only once they have a listed market (or are selected). */
const CORE_VENUES = new Set<string>(['morpho', 'tydro', 'euler']);
export type Venue = (typeof VENUES)[number][0];

export interface MarketQuery {
  chain: number | null;
  q: string;
  venue: Venue | null;
  /** Token symbol, matched exactly (case-insensitive) against collateral, loan or deposit asset. */
  asset: string;
}

export function parseMarketQuery(sp: Record<string, string | string[] | undefined>): MarketQuery {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
  const chain = Number(one(sp.chain));
  const venue = one(sp.venue);
  return {
    chain: Number.isInteger(chain) && chain > 0 ? chain : null,
    q: one(sp.q).trim().slice(0, 40),
    venue: VENUES.some(([id]) => id === venue) ? (venue as Venue) : null,
    asset: one(sp.asset).trim().slice(0, 24),
  };
}

export const marketHref = (query: MarketQuery, patch: Partial<MarketQuery> = {}) => {
  const n = { ...query, ...patch };
  const p = new URLSearchParams();
  if (n.venue) p.set('venue', n.venue);
  if (n.chain) p.set('chain', String(n.chain));
  if (n.asset) p.set('asset', n.asset);
  if (n.q) p.set('q', n.q);
  const s = p.toString();
  return s ? `/markets?${s}` : '/markets';
};

/** Case-insensitive match over the symbols given. */
export const matchesQuery = (q: string, ...symbols: string[]) =>
  !q || symbols.some((s) => s.toLowerCase().includes(q.toLowerCase()));

export const matchesAsset = (asset: string, ...symbols: string[]) =>
  !asset || symbols.some((s) => s.toLowerCase() === asset.toLowerCase());

/** One listed market, as far as the filters need it. */
export interface FacetRow {
  venue: Venue;
  chainId: number;
  symbols: string[];
}

export const rowMatches = (r: FacetRow, query: MarketQuery) =>
  (query.venue === null || r.venue === query.venue) &&
  (query.chain === null || r.chainId === query.chain) &&
  matchesAsset(query.asset, ...r.symbols) &&
  matchesQuery(query.q, ...r.symbols);

const MAX_ASSETS = 40;
const NO_LOGOS: Record<string, string | null> = {};

/**
 * Venue, chain and asset menus (links, so the page stays a server render) and a symbol search.
 * Each option shows how many listed markets it leaves given the other active filters.
 */
export function MarketFilters({
  query,
  rows,
  assetLogos = NO_LOGOS,
}: {
  query: MarketQuery;
  rows: FacetRow[];
  /** Token symbol to its logo (first seen). A symbol without one shows initials. */
  assetLogos?: Record<string, string | null>;
}) {
  const count = (patch: Partial<MarketQuery>) =>
    rows.filter((r) => rowMatches(r, { ...query, ...patch })).length;
  const chainIds = [...new Set(rows.map((r) => r.chainId))].toSorted((a, b) => a - b);
  const symbolCounts = new Map<string, number>();
  for (const r of rows) {
    if (!rowMatches(r, { ...query, asset: '' })) continue;
    for (const s of new Set(r.symbols)) symbolCounts.set(s, (symbolCounts.get(s) ?? 0) + 1);
  }
  const assets = [...symbolCounts]
    .toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MAX_ASSETS);
  if (query.asset && !assets.some(([s]) => s.toLowerCase() === query.asset.toLowerCase())) {
    assets.push([query.asset, 0]);
  }
  const menus: Menu[] = [
    {
      key: 'venue',
      label: 'Venue',
      allLabel: 'All venues',
      clear: marketHref(query, { venue: null }),
      options: VENUES.filter(
        ([id]) => CORE_VENUES.has(id) || id === query.venue || rows.some((r) => r.venue === id),
      ).map(([id, label]) => ({
        value: id,
        label,
        logo: providerLogo(id),
        href: marketHref(query, { venue: id }),
        count: count({ venue: id }),
      })),
    },
    {
      key: 'chain',
      label: 'Chain',
      allLabel: 'All chains',
      clear: marketHref(query, { chain: null }),
      options: chainIds.map((id) => ({
        value: String(id),
        label: chainLabel(id),
        logo: chainLogo(id),
        href: marketHref(query, { chain: id }),
        count: count({ chain: id }),
      })),
    },
    {
      key: 'asset',
      label: 'Asset',
      allLabel: 'All assets',
      clear: marketHref(query, { asset: '' }),
      options: assets.map(([symbol, n]) => ({
        value: symbol,
        label: symbol,
        logo: assetLogos[symbol] ?? null,
        href: marketHref(query, { asset: symbol }),
        count: n,
      })),
    },
  ];
  const active = Boolean(query.venue || query.chain || query.asset || query.q);
  return (
    <div className="flex flex-col gap-3 px-4 py-4 sm:px-5 lg:flex-row lg:items-center lg:justify-between lg:px-7">
      <FilterMenus
        menus={menus}
        selected={{
          venue: query.venue ?? '',
          chain: query.chain ? String(query.chain) : '',
          asset: assets.find(([s]) => s.toLowerCase() === query.asset.toLowerCase())?.[0] ?? '',
        }}
        reset={active ? '/markets' : null}
      />
      <form action="/markets" method="get" role="search" className="flex items-center gap-2">
        {query.venue ? <input type="hidden" name="venue" value={query.venue} /> : null}
        {query.chain ? <input type="hidden" name="chain" value={query.chain} /> : null}
        {query.asset ? <input type="hidden" name="asset" value={query.asset} /> : null}
        <input
          type="search"
          name="q"
          defaultValue={query.q}
          placeholder="Search collateral or loan symbol"
          aria-label="Search by collateral or loan symbol"
          className="h-11 w-full min-w-0 rounded-full border border-rule bg-surface px-4 text-[16px] text-ink placeholder:text-faint sm:h-9 sm:w-[260px] md:text-[14px]"
        />
        <button
          type="submit"
          className="h-11 shrink-0 rounded-full border border-rule bg-surface px-4 text-[14px] text-ink hover:border-s3 sm:h-9"
        >
          Search
        </button>
      </form>
    </div>
  );
}
