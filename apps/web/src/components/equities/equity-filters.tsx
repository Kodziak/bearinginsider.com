import { FilterMenus, type Menu, type NavigateHandler } from '@/components/filter-menus';
import {
  EQUITY_STATUSES,
  equitiesHref,
  STATUS_LABEL,
  type EquityParams,
  type FacetCounts,
} from '@/lib/equities-list';

/** A menu option known on the server: value, display label and logo (null for initials). */
export interface Facet {
  value: string;
  label: string;
  logo: string | null;
}

/**
 * Faceted filters for /equities, same look as components/filter-bar.tsx. Each option shows how
 * many stocks it would leave given the other active filters, counted in the browser: Issuer lists
 * the stocks that issuer has a token on. Options are real links; `onNavigate` applies them in place.
 */
export function EquityFilters({
  p,
  counts,
  issuers,
  chains,
  defi = false,
  onNavigate,
}: {
  p: EquityParams;
  /** Stocks each option would leave (countFacets). */
  counts: FacetCounts;
  issuers: Facet[];
  /** Chains in display order. */
  chains: Facet[];
  /** Offer the "Used in DeFi" filter (some token is used in a tracked market or vault). */
  defi?: boolean;
  onNavigate?: NavigateHandler;
}) {
  const href = (patch: Partial<EquityParams>) => equitiesHref(p, { ...patch, page: 1 });
  const inList = (list: [string, number][]) => {
    const by = new Map(list);
    return (value: string) => by.get(value) ?? 0;
  };
  const ofIssuer = inList(counts.issuer);
  const ofChain = inList(counts.chain);
  const ofStatus = inList(counts.status);

  // Options that would leave nothing stay out, unless they are the current choice.
  const issuerOpts = issuers
    .map((f) => ({ ...f, n: ofIssuer(f.value) }))
    .filter((o) => o.n > 0 || o.value === p.issuer)
    .toSorted((a, b) => b.n - a.n || a.label.localeCompare(b.label, 'en'));
  const chainOpts = chains
    .map((f) => ({ ...f, n: ofChain(f.value) }))
    .filter((o) => o.n > 0 || o.value === p.chain);
  const exchanges = counts.exchange
    .map(([value, n]) => ({ value, n }))
    .filter((o) => o.n > 0 || o.value === p.exchange)
    .toSorted((a, b) => b.n - a.n || a.value.localeCompare(b.value, 'en'));

  const menus: Menu[] = [
    {
      key: 'issuer',
      label: 'Issuer',
      allLabel: 'All issuers',
      clear: href({ issuer: undefined }),
      options: issuerOpts.map((o) => ({
        value: o.value,
        label: o.label,
        href: href({ issuer: o.value }),
        count: o.n,
        logo: o.logo,
      })),
    },
    {
      key: 'chain',
      label: 'Chain',
      allLabel: 'All chains',
      clear: href({ chain: undefined }),
      options: chainOpts.map((o) => ({
        value: o.value,
        label: o.label,
        href: href({ chain: o.value }),
        count: o.n,
        logo: o.logo,
      })),
    },
    {
      key: 'exchange',
      label: 'Listing exchange',
      allLabel: 'All exchanges',
      clear: href({ exchange: undefined }),
      options: exchanges.map((o) => ({
        value: o.value,
        label: o.value,
        href: href({ exchange: o.value }),
        count: o.n,
      })),
    },
    {
      key: 'status',
      label: 'Status',
      allLabel: 'Any status',
      clear: href({ status: undefined }),
      options: EQUITY_STATUSES.map((value) => ({
        value,
        label: STATUS_LABEL[value],
        href: href({ status: value }),
        count: ofStatus(value),
      })),
    },
    ...(defi || p.defi
      ? [
          {
            key: 'defi',
            label: 'DeFi use',
            allLabel: 'Any',
            clear: href({ defi: undefined }),
            options: [
              {
                value: '1',
                label: 'Used in DeFi',
                href: href({ defi: true }),
                count: counts.defi,
              },
            ],
          },
        ]
      : []),
  ];

  const active = Boolean(p.issuer || p.chain || p.exchange || p.status || p.defi);
  return (
    <FilterMenus
      menus={menus}
      onNavigate={onNavigate}
      selected={{
        issuer: p.issuer ?? '',
        chain: p.chain ?? '',
        exchange: p.exchange ?? '',
        status: p.status ?? '',
        defi: p.defi ? '1' : '',
      }}
      reset={
        active
          ? equitiesHref(p, {
              issuer: undefined,
              chain: undefined,
              exchange: undefined,
              status: undefined,
              defi: undefined,
              page: 1,
            })
          : null
      }
    />
  );
}
