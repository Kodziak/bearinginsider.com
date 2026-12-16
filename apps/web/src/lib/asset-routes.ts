/**
 * Routes by asset: for one token a holder starts with (USDC, WETH, WBTC…), the tracked places that
 * take it as stated in our data. Pure: the page loads the rows (routes.ts) and this module groups,
 * filters, orders and sets them against an amount. Facts only, no verdicts: the order is by the
 * stated figure or by size, and every row names the method behind its figure.
 */

export type RouteKind = 'vault' | 'supply' | 'loop';

export const ROUTE_KIND_ORDER: RouteKind[] = ['vault', 'supply', 'loop'];

export const isRouteKind = (v: string | undefined): v is RouteKind =>
  v !== undefined && (ROUTE_KIND_ORDER as string[]).includes(v);

/** Leverage a loop's net APY is stated at: the default of the leveraged-yield page. */
export const LOOP_LEVERAGE = 2;

export interface Route {
  kind: RouteKind;
  id: string;
  /** Exact token symbol the route takes, as the source states it. */
  asset: string;
  name: string;
  /** Second line: protocol, curator, market. */
  detail: string;
  href: string;
  logo: string | null;
  chainId: number;
  /** The route's own APY or rate, ratio; for loops the net APY at `leverage`. Null when none is shown. */
  apy: number | null;
  /** Method badge text: "30d", "Spot", "As reported"…; null with no APY. */
  apyLabel: string | null;
  apyNote: string | null;
  /** Loops only: the two rates behind the net APY. */
  collateralApy?: number | null;
  borrowApy?: number | null;
  /** Why the row is listed after the ranked ones when the order is by APY; null when it is ranked. */
  unranked: string | null;
  /** Lending only: the reserve takes the token as collateral and pays no supply rate; what it allows. */
  collateralOnly?: string | null;
  /** Loops only: highest LTV the market allows. */
  maxLtv?: number | null;
  exit: { label: string; basis: string | null } | null;
  /** Size, USD: vault TVL, market supply, or for loops the collateral product's TVL. */
  tvlUsd: number | null;
  /**
   * Room for the amount, USD: deposit room under a cap, or for loops what can be borrowed now.
   * Null when the source states no cap or no figure.
   */
  roomUsd: number | null;
  roomLabel: string | null;
  source: string;
  /** Oldest input behind the row's figures, ISO. */
  asOf: string | null;
}

/** How an amount sits against one route. */
export interface AmountFit {
  /** Amount as a share of the route's size, 0..∞; null without a size or a price. */
  shareOfTvl: number | null;
  /** False when the amount is larger than the stated room; null when no room is stated. */
  fits: boolean | null;
}

export function fitOf(
  route: Pick<Route, 'tvlUsd' | 'roomUsd'>,
  amountUsd: number | null,
): AmountFit {
  if (amountUsd === null || !(amountUsd > 0)) return { shareOfTvl: null, fits: null };
  return {
    shareOfTvl: route.tvlUsd && route.tvlUsd > 0 ? amountUsd / route.tvlUsd : null,
    fits: route.roomUsd === null ? null : amountUsd <= route.roomUsd,
  };
}

/** Family a symbol is grouped under in the picker. Grouping only: no two tokens are treated as one. */
export type Family = 'USD' | 'ETH' | 'BTC' | 'HYPE' | 'EUR' | 'XAU' | 'OTHER';

export const FAMILY_ORDER: Family[] = ['USD', 'ETH', 'BTC', 'HYPE', 'EUR', 'XAU', 'OTHER'];
export const FAMILY_LABEL: Record<Family, string> = {
  USD: 'Dollar stablecoins',
  ETH: 'ETH and ETH tokens',
  BTC: 'BTC tokens',
  HYPE: 'HYPE and HYPE tokens',
  EUR: 'Euro stablecoins',
  XAU: 'Gold tokens',
  OTHER: 'Other tokens',
};

export interface AssetOption {
  symbol: string;
  family: Family;
  routes: number;
  /** Sum of the routes' sizes, for the order inside a family. */
  tvlUsd: number;
}

/** Every asset with at least one route, grouped by family, biggest first inside each. */
export function assetOptions(
  routes: Pick<Route, 'asset' | 'tvlUsd'>[],
  familyOf: (symbol: string) => Family,
): { family: Family; assets: AssetOption[] }[] {
  const map = new Map<string, AssetOption>();
  for (const r of routes) {
    const o = map.get(r.asset) ?? {
      symbol: r.asset,
      family: familyOf(r.asset),
      routes: 0,
      tvlUsd: 0,
    };
    o.routes += 1;
    o.tvlUsd += r.tvlUsd ?? 0;
    map.set(r.asset, o);
  }
  return FAMILY_ORDER.map((family) => ({
    family,
    assets: [...map.values()]
      .filter((a) => a.family === family)
      .toSorted((a, b) => b.tvlUsd - a.tvlUsd || a.symbol.localeCompare(b.symbol)),
  })).filter((g) => g.assets.length > 0);
}

/**
 * What a collateral-only reserve allows, as a sentence: the LTV outside e-mode, the best e-mode LTV
 * with what it lends, and the incentives read for the supply side.
 */
export function collateralOnlyNote(o: {
  ltv: number;
  eMode: { ltv: number; debts: string[] } | null;
  incentivesApr: number | null;
}): string {
  const p = (v: number) => `${Number((v * 100).toFixed(1))}%`;
  // A dust LTV (0.05%) only switches the collateral on for e-mode: it lends nothing outside it.
  const base = o.ltv >= 0.01;
  const borrow = o.eMode
    ? `${base ? `max LTV ${p(o.ltv)}, ` : ''}up to ${p(o.eMode.ltv)} in e-mode (borrows ${o.eMode.debts.join(', ')})`
    : base
      ? `max LTV ${p(o.ltv)}`
      : 'nothing can be borrowed against it now';
  return [
    `Collateral only: no supply rate; ${borrow}`,
    o.incentivesApr !== null && o.incentivesApr > 0
      ? `Merkl incentives ${(o.incentivesApr * 100).toFixed(2)}% APR, with the campaign’s own conditions`
      : null,
  ]
    .filter(Boolean)
    .join('. ');
}

/** Order inside a group: size (TVL or market supply), largest first; no size goes last; then name. */
export function byTvl(a: Pick<Route, 'tvlUsd' | 'name'>, b: Pick<Route, 'tvlUsd' | 'name'>) {
  return (b.tvlUsd ?? -1) - (a.tvlUsd ?? -1) || a.name.localeCompare(b.name);
}

/**
 * Order by the stated APY or rate, highest first. Rows with no figure, or with one that does not
 * describe what a deposit can get now (`unranked`), go after the rest. Ties by size, then name.
 */
export function byApy(
  a: Pick<Route, 'apy' | 'unranked' | 'tvlUsd' | 'name'>,
  b: Pick<Route, 'apy' | 'unranked' | 'tvlUsd' | 'name'>,
) {
  const tier = (r: typeof a) => (r.apy === null ? 2 : r.unranked ? 1 : 0);
  return tier(a) - tier(b) || (b.apy ?? 0) - (a.apy ?? 0) || byTvl(a, b);
}

export type RouteSort = 'apy' | 'size';

export interface RouteQuery {
  asset: string | null;
  /** One kind of route; null for all of them in one list. */
  kind: RouteKind | null;
  sort: RouteSort;
  chain: number | null;
  /** In units of the asset. */
  amount: number | null;
}

/** Reads the query string; anything malformed is dropped rather than guessed. */
export function parseRouteQuery(
  sp: Record<string, string | string[] | undefined>,
  known: Set<string>,
): RouteQuery {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const raw = one(sp.asset)?.trim() ?? '';
  const asset = [...known].find((s) => s.toLowerCase() === raw.toLowerCase()) ?? null;
  const chainRaw = one(sp.chain);
  const chain = chainRaw && /^\d{1,7}$/.test(chainRaw) ? Number(chainRaw) : null;
  const amountRaw = one(sp.amount)?.replace(/[,_\s]/g, '');
  const amount = amountRaw && /^\d+(\.\d+)?$/.test(amountRaw) ? Number(amountRaw) : null;
  const kind = one(sp.kind);
  return {
    asset,
    kind: isRouteKind(kind) ? kind : null,
    sort: one(sp.sort) === 'size' ? 'size' : 'apy',
    chain,
    amount: amount !== null && amount > 0 && amount < 1e15 ? amount : null,
  };
}

/** The routes for a query in one ordered list, with the count of each kind for the switch. */
export function routesFor(
  routes: Route[],
  q: Pick<RouteQuery, 'asset' | 'chain' | 'kind' | 'sort'>,
): { counts: Record<RouteKind, number>; routes: Route[] } {
  const mine = q.asset
    ? routes.filter((r) => r.asset === q.asset && (q.chain === null || r.chainId === q.chain))
    : [];
  const counts = { vault: 0, supply: 0, loop: 0 };
  for (const r of mine) counts[r.kind] += 1;
  return {
    counts,
    routes: mine
      .filter((r) => q.kind === null || r.kind === q.kind)
      .toSorted(q.sort === 'size' ? byTvl : byApy),
  };
}

/** The assets a compact picker offers: most routes first, then size. `selected` is always among them. */
export function quickAssets(
  groups: { assets: AssetOption[] }[],
  count: number,
  selected?: string | null,
): AssetOption[] {
  const all = groups
    .flatMap((g) => g.assets)
    .toSorted((a, b) => b.routes - a.routes || b.tvlUsd - a.tvlUsd);
  const top = all.slice(0, count);
  const picked = selected ? all.find((a) => a.symbol === selected) : undefined;
  // It takes the last place, so the number of chips (and the height of the picker) stays the same.
  return picked && !top.includes(picked) ? [...top.slice(0, -1), picked] : top;
}

/** Link to the page with the query, empty values left out. */
export function routeHref(q: Partial<RouteQuery>): string {
  const p = new URLSearchParams();
  if (q.asset) p.set('asset', q.asset);
  if (q.amount) p.set('amount', String(q.amount));
  if (q.chain) p.set('chain', String(q.chain));
  if (q.kind) p.set('kind', q.kind);
  if (q.sort === 'size') p.set('sort', 'size');
  const s = p.toString();
  return `/routes${s ? `?${s}` : ''}`;
}
