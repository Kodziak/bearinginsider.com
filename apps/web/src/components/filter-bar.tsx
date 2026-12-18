import type { VaultSummary } from '@/lib/data';
import {
  accessLabel,
  APY_METHOD_LABEL,
  APY_METHOD_ORDER,
  apyMethodOf,
  applyFilters,
  DENOM_LABEL,
  EXIT_LABEL,
  EXIT_ORDER,
  filtersHref,
  NEAR_CAP_VALUE,
  TBILL_LABEL,
  TBILL_ORDER,
  MIN_APY_PRESETS,
  MIN_TVL_PRESETS,
  STATUS_LABEL,
  STATUS_ORDER,
  type TermsBySlug,
  type VaultFilters,
} from '@/lib/filters';
import { CATEGORY_LABEL, chainLabel } from '@/lib/format';
import {
  AUDITS_LABEL,
  AUDITS_ORDER,
  CONTROL_LABEL,
  CONTROL_ORDER,
  INCIDENTS_LABEL,
  INCIDENTS_ORDER,
  PRICE_LABEL,
  PRICE_ORDER,
  TOP10_LABEL,
  TOP10_ORDER,
  type RiskBySlug,
} from '@/lib/risk-facts';
import { chainLogo, curatorLogo, providerLogo } from '@/lib/logos';
import { FilterMenus, type Menu } from './filter-menus';

const CHAINS = [
  ['1', 'Ethereum'],
  ['42161', 'Arbitrum'],
  ['143', 'Monad'],
  ['57073', 'Ink'],
] as const;

/**
 * Faceted filters. Each option shows how many products it would leave, given the
 * other active filters. Options are links (searchParams), so the table stays a server render.
 */
export function FilterBar({
  base,
  filters,
  vaults,
  terms,
  tbillApy = null,
  risk,
  holders = true,
}: {
  base: string;
  filters: VaultFilters;
  vaults: VaultSummary[];
  /** Derived exit, access and status. Without it the three term menus are not shown. */
  terms?: TermsBySlug;
  /** Ratio. Adds the T-bill filter; without it the menu is left out. */
  tbillApy?: number | null;
  /** Risk facts by slug. Adds the risk fact menus; without them they are left out. */
  risk?: RiskBySlug;
  /** Holders were loaded with the risk facts. Without them the top 10 holders menu is left out. */
  holders?: boolean;
}) {
  const href = (patch: Partial<VaultFilters>) => filtersHref(base, filters, patch);
  const count = (patch: Partial<VaultFilters>) =>
    applyFilters(vaults, { ...filters, ...patch }, terms, tbillApy, risk).length;

  const curators = [...new Set(vaults.map((v) => v.curator).filter((c): c is string => !!c))]
    .map((name) => ({ name, n: count({ curator: name }) }))
    .filter((c) => c.n > 0 || c.name === filters.curator)
    .toSorted((a, b) => b.n - a.n || a.name.localeCompare(b.name));

  const accessValues = terms
    ? [...new Set(Object.values(terms).map((t) => t.access))].toSorted((a, b) =>
        a === 'unknown' ? 1 : b === 'unknown' ? -1 : a.localeCompare(b),
      )
    : [];
  const termMenus: Menu[] = terms
    ? [
        {
          key: 'exit',
          label: 'Exit',
          allLabel: 'Any exit',
          clear: href({ exit: undefined }),
          options: EXIT_ORDER.map((value) => ({
            value,
            label: EXIT_LABEL[value],
            href: href({ exit: value }),
            count: count({ exit: value }),
          })),
        },
        {
          key: 'access',
          label: 'Access',
          allLabel: 'Any access',
          clear: href({ access: undefined }),
          options: accessValues.map((value) => ({
            value,
            label: accessLabel(value),
            href: href({ access: value }),
            count: count({ access: value }),
          })),
        },
        {
          key: 'status',
          label: 'Status',
          allLabel: 'Any status',
          clear: href({ status: undefined }),
          options: [
            ...STATUS_ORDER.map((value) => ({
              value,
              label: STATUS_LABEL[value],
              href: href({ status: value }),
              count: count({ status: value }),
            })),
            {
              value: NEAR_CAP_VALUE,
              label: 'Near cap (90% or more used)',
              href: href({ status: NEAR_CAP_VALUE }),
              count: count({ status: NEAR_CAP_VALUE }),
            },
          ],
        },
      ]
    : [];

  type RiskKey = 'audits' | 'admin' | 'price' | 'top10' | 'incidents';
  const riskMenu = (
    key: RiskKey,
    label: string,
    allLabel: string,
    values: readonly string[],
    labels: Record<string, string>,
  ): Menu => ({
    key,
    label,
    allLabel,
    clear: href({ [key]: undefined }),
    options: values
      .map((value) => ({
        value,
        label: labels[value]!,
        href: href({ [key]: value }),
        count: count({ [key]: value }),
      }))
      .filter((o) => o.count > 0 || filters[key] === o.value),
  });
  const riskMenus: Menu[] = risk
    ? [
        riskMenu('audits', 'Audits', 'Any audits', AUDITS_ORDER, AUDITS_LABEL),
        riskMenu('admin', 'Admin', 'Any admin', CONTROL_ORDER, CONTROL_LABEL),
        riskMenu('price', 'Price source', 'Any price source', PRICE_ORDER, PRICE_LABEL),
        ...(holders
          ? [riskMenu('top10', 'Top 10 holders', 'Any holder share', TOP10_ORDER, TOP10_LABEL)]
          : []),
        riskMenu('incidents', 'Incidents', 'Any incidents', INCIDENTS_ORDER, INCIDENTS_LABEL),
      ]
    : [];

  const menus: Menu[] = [
    {
      key: 'provider',
      label: 'Provider',
      allLabel: 'All providers',
      clear: href({ provider: undefined, curator: undefined }),
      options: (
        [
          ['midas', 'Midas'],
          ['accountable', 'Accountable'],
          ['morpho', 'Morpho'],
          ['avant', 'Avant'],
          ['atoma', 'Atoma'],
          ['lagoon', 'Lagoon'],
          ['euler', 'Euler'],
          ['upshift', 'Upshift'],
          ['nest', 'Nest (Plume)'],
          ['ember', 'Ember'],
          ['pareto', 'Pareto'],
          ['wildcat', 'Wildcat'],
          ['concrete', 'Concrete'],
          ['blockhouse', 'Blockhouse'],
          ['kamino', 'Kamino'],
          ['sky', 'Sky'],
          ['ethena', 'Ethena'],
          ['spark', 'Spark'],
          ['maple', 'Maple'],
          ['fluid', 'Fluid'],
          ['circle', 'Circle'],
          ['centrifuge', 'Centrifuge'],
          ['curvance', 'Curvance'],
          ['tydro', 'Tydro'],
        ] as const
      )
        .filter(
          ([id]) =>
            id === 'midas' ||
            id === 'accountable' ||
            id === 'morpho' ||
            id === 'avant' ||
            vaults.some((v) => v.provider === id),
        )
        .map(([id, name]) => ({
          value: id,
          label: name,
          logo: providerLogo(id),
          href: href({ provider: id, curator: undefined }),
          count: count({ provider: id, curator: undefined }),
        })),
    },
    {
      key: 'curator',
      label: 'Curator',
      allLabel: 'All curators',
      clear: href({ curator: undefined }),
      options: curators.map((c) => ({
        value: c.name,
        label: c.name,
        logo: curatorLogo(c.name),
        href: href({ curator: c.name }),
        count: c.n,
      })),
    },
    {
      key: 'category',
      label: 'Category',
      allLabel: 'All categories',
      clear: href({ category: undefined }),
      options: Object.entries(CATEGORY_LABEL).map(([k, label]) => ({
        value: k,
        label,
        href: href({ category: k }),
        count: count({ category: k }),
      })),
    },
    {
      key: 'chain',
      label: 'Chain',
      allLabel: 'All chains',
      clear: href({ chain: undefined }),
      // The four chains we index always show; any other chain a listed product sits on
      // (Solana, Stellar, Flare…) shows once a product is there.
      options: [
        ...CHAINS.map(([id, label]) => [id, label] as const),
        ...[...new Set(vaults.flatMap((v) => v.chains))]
          .filter((c) => !CHAINS.some(([id]) => Number(id) === c))
          .toSorted((a, b) => chainLabel(a).localeCompare(chainLabel(b)))
          .map((c) => [String(c), chainLabel(c)] as const),
      ].map(([id, label]) => ({
        value: id,
        label,
        logo: chainLogo(id),
        href: href({ chain: id }),
        count: count({ chain: id }),
      })),
    },
    {
      key: 'denom',
      label: 'Earns in',
      allLabel: 'Any asset',
      clear: href({ denom: undefined }),
      options: Object.entries(DENOM_LABEL)
        .filter(([k]) => vaults.some((v) => v.denomination === k))
        .map(([value, label]) => ({
          value,
          label,
          href: href({ denom: value }),
          count: count({ denom: value }),
        })),
    },
    {
      key: 'method',
      label: 'APY method',
      allLabel: 'Any method',
      clear: href({ method: undefined }),
      options: APY_METHOD_ORDER.filter(
        (m) => m === filters.method || vaults.some((v) => apyMethodOf(v) === m),
      ).map((value) => ({
        value,
        label: APY_METHOD_LABEL[value],
        href: href({ method: value }),
        count: count({ method: value }),
      })),
    },
    {
      key: 'minApy',
      label: '30-day APY',
      allLabel: 'Any APY',
      clear: href({ minApy: undefined }),
      options: MIN_APY_PRESETS.map((n) => ({
        value: String(n),
        label: `${n}% or more`,
        href: href({ minApy: String(n) }),
        count: count({ minApy: String(n) }),
      })),
    },
    ...termMenus,
    ...riskMenus,
    ...(tbillApy === null
      ? []
      : [
          {
            key: 'tbill',
            label: 'vs T-bill',
            allLabel: 'Any yield',
            clear: href({ tbill: undefined }),
            options: TBILL_ORDER.map((value) => ({
              value,
              label: TBILL_LABEL[value],
              href: href({ tbill: value }),
              count: count({ tbill: value }),
            })),
          } satisfies Menu,
        ]),
    {
      key: 'all',
      label: 'TVL',
      allLabel: null,
      clear: null,
      defaultValue: '',
      options: [
        {
          value: '',
          label: '$100K and above',
          href: href({ all: undefined, minTvl: undefined }),
          count: count({ all: undefined, minTvl: undefined }),
        },
        ...MIN_TVL_PRESETS.map((n) => ({
          value: `min${n}`,
          label: `$${n / 1_000_000}M or more`,
          href: href({ all: undefined, minTvl: String(n) }),
          count: count({ all: undefined, minTvl: String(n) }),
        })),
        {
          value: '1',
          label: 'Any size',
          href: href({ all: '1', minTvl: undefined }),
          count: count({ all: '1', minTvl: undefined }),
        },
      ],
    },
  ];

  const active = Boolean(
    filters.provider ||
    filters.curator ||
    filters.category ||
    filters.chain ||
    filters.exit ||
    filters.access ||
    filters.status ||
    filters.denom ||
    filters.minApy ||
    filters.method ||
    filters.minTvl ||
    filters.tbill ||
    filters.audits ||
    filters.admin ||
    filters.price ||
    filters.top10 ||
    filters.incidents ||
    filters.all,
  );
  return (
    <FilterMenus
      menus={menus}
      selected={{
        provider: filters.provider ?? '',
        curator: filters.curator ?? '',
        category: filters.category ?? '',
        chain: filters.chain ?? '',
        exit: filters.exit ?? '',
        access: filters.access ?? '',
        status: filters.status ?? '',
        denom: filters.denom ?? '',
        minApy: filters.minApy ?? '',
        method: filters.method ?? '',
        tbill: filters.tbill ?? '',
        audits: filters.audits ?? '',
        admin: filters.admin ?? '',
        price: filters.price ?? '',
        top10: filters.top10 ?? '',
        incidents: filters.incidents ?? '',
        all: filters.minTvl ? `min${filters.minTvl}` : (filters.all ?? ''),
      }}
      reset={active ? filtersHref(base, { q: filters.q, view: filters.view }) : null}
    />
  );
}
