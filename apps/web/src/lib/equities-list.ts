import type { Equity } from './equities';

/**
 * What the list, its search and its filters read: a compact row sent once to the browser, so
 * search, filters, sort and paging run there with no server round trip.
 */
export type EquityRow = Pick<
  Equity,
  | 'slug'
  | 'issuer'
  | 'networks'
  | 'symbol'
  | 'name'
  | 'tokenIsin'
  | 'underlyingSymbol'
  | 'underlyingIsin'
  | 'exchangeName'
  | 'country'
  | 'halted'
  | 'redemptionOnly'
  | 'circulating'
  | 'tvl'
  | 'outsideTotal'
  | 'chainsDeployed'
> & {
  maxChainSupply?: number;
  /** Issuer's reference price per token (quote, bid/ask mid or NAV); null when none. */
  refPrice?: number | null;
  /** Our DEX trading price per token, deepest pool; null when no pool passes the rule. */
  dexPrice?: number | null;
  /** Quote-side balance of that pool, what "deepest" is measured by. */
  dexDepth?: number | null;
  /** Trading price ÷ reference − 1, only where the rule allows one (lib/equity-price-rule.ts). */
  premium?: number | null;
  /** Tracked markets and vaults that take the token (lib/equity-usage.ts). */
  defi?: number;
  /** Resolved logo URL, or null for initials. */
  logo?: string | null;
  /** Slug of the stock or fund the token tracks (lib/equity-groups.ts). */
  group?: string;
};

/** One stock or fund on /equities, with every issuer's token on it. */
export interface StockRow {
  slug: string;
  name: string;
  ticker: string;
  /** Trusted ISIN only (never Ondo's), see lib/equity-groups.ts. */
  isin: string | null;
  exchangeName: string | null;
  country: string | null;
  logo: string | null;
  /** In issuer order. */
  tokens: EquityRow[];
}

/**
 * Lower-cased text the search box matches: the stock's name, ticker and ISIN, and each token's
 * name, symbol and token ISIN. Ondo's underlying ISINs are left out: its list has them shifted
 * onto other companies.
 */
export const searchText = (st: StockRow) =>
  [
    st.name,
    st.ticker,
    st.isin,
    ...st.tokens.flatMap((t) => [
      t.name,
      t.symbol,
      t.underlyingSymbol,
      t.tokenIsin,
      t.issuer === 'ondo' ? null : t.underlyingIsin,
    ]),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

const hayCache = new WeakMap<StockRow, string>();
const hay = (st: StockRow) => {
  let h = hayCache.get(st);
  if (h === undefined) hayCache.set(st, (h = searchText(st)));
  return h;
};

/** URL params of /equities, and the server-side search, sort and paging they drive. */
export const EQUITY_SORTS = ['name', 'exchange', 'tvl', 'issuers', 'chains', 'defi'] as const;
export type EquitySort = (typeof EQUITY_SORTS)[number];
export const PAGE_SIZE = 50;

export interface EquityParams {
  q: string;
  sort: EquitySort;
  dir: 'asc' | 'desc';
  page: number;
  /** Lifts the zero-supply floor. */
  all: boolean;
  /** Issuer id, see EQUITY_ISSUERS. */
  issuer?: string;
  /** Network name, e.g. `Arbitrum`. */
  chain?: string;
  /** Exchange name of the underlying. */
  exchange?: string;
  status?: EquityStatus;
  /** Only stocks with a token used in a tracked market or vault. */
  defi?: boolean;
}

/** Issuer display names by id; the menu is built from the data. */
export const EQUITY_ISSUERS: Record<string, string> = {
  xstocks: 'xStocks',
  robinhood: 'Robinhood',
  coinbase: 'Coinbase',
  ondo: 'Ondo',
  backpack: 'Backpack Securities',
};

export const EQUITY_STATUSES = ['active', 'halted', 'redemption'] as const;
export type EquityStatus = (typeof EQUITY_STATUSES)[number];
export const STATUS_LABEL: Record<EquityStatus, string> = {
  active: 'Active',
  halted: 'Halted',
  redemption: 'Redemption only',
};

export const equityStatus = (e: Pick<EquityRow, 'halted' | 'redemptionOnly'>): EquityStatus =>
  e.halted ? 'halted' : e.redemptionOnly ? 'redemption' : 'active';

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export function pickEquityParams(sp: Record<string, string | string[] | undefined>): EquityParams {
  const sort = EQUITY_SORTS.find((s) => s === one(sp.sort)) ?? 'tvl';
  const textSort = sort === 'name' || sort === 'exchange';
  const dirRaw = one(sp.dir);
  const dir = dirRaw === 'asc' || dirRaw === 'desc' ? dirRaw : textSort ? 'asc' : 'desc';
  const page = Math.max(1, Math.floor(Number(one(sp.page))) || 1);
  const text = (v: string | string[] | undefined) => one(v)?.trim().slice(0, 80) || undefined;
  return {
    q: (one(sp.q) ?? '').trim().slice(0, 80),
    sort,
    dir,
    page,
    all: one(sp.all) === '1',
    issuer: text(sp.issuer),
    chain: text(sp.chain),
    exchange: text(sp.exchange),
    status: EQUITY_STATUSES.find((x) => x === one(sp.status)),
    defi: one(sp.defi) === '1' || undefined,
  };
}

/** Href for /equities with `next` merged over the current params; defaults are left out. */
export function equitiesHref(p: EquityParams, next: Partial<EquityParams> = {}): string {
  const m = { ...p, ...next };
  const q = new URLSearchParams();
  if (m.q) q.set('q', m.q);
  if (m.issuer) q.set('issuer', m.issuer);
  if (m.chain) q.set('chain', m.chain);
  if (m.exchange) q.set('exchange', m.exchange);
  if (m.status) q.set('status', m.status);
  if (m.defi) q.set('defi', '1');
  const textSort = m.sort === 'name' || m.sort === 'exchange';
  if (m.sort !== 'tvl' || m.dir !== 'desc') {
    q.set('sort', m.sort);
    if (m.dir !== (textSort ? 'asc' : 'desc')) q.set('dir', m.dir);
  }
  if (m.all) q.set('all', '1');
  if (m.page > 1) q.set('page', String(m.page));
  const s = q.toString();
  return s ? `/equities?${s}` : '/equities';
}

/**
 * A token counts as listed when it has supply above zero: issuer-reported circulating for xStocks,
 * our on-chain supply for the others (Ondo: on any one chain, never summed).
 */
export const hasSupply = (e: EquityRow) => (e.circulating ?? e.maxChainSupply ?? 0) > 0;

/**
 * Stocks the default list shows: those with at least one token with supply (queryEquities hides
 * the rest). A token missing from `rows` counts as having no supply.
 */
export function countStocksWithSupply(
  groups: readonly { tokens: readonly string[] }[],
  rows: readonly EquityRow[],
): number {
  const supplied = new Set(rows.filter(hasSupply).map((r) => r.slug));
  return groups.filter((g) => g.tokens.some((t) => supplied.has(t))).length;
}

/**
 * A stock as the list shows it. The issuer, chain and status filters pick which stocks are listed
 * (a stock is in when one of its tokens matches); the row then shows every token on it with supply,
 * so filtering on Ondo lists Ondo's stocks and still shows who else issues them.
 */
export interface StockView {
  stock: StockRow;
  tokens: EquityRow[];
  /** Sum of the shown tokens' TVL; null when none has a price. Never adds supply. */
  tvl: number | null;
  issuers: string[];
  networks: string[];
  /** Markets and vaults that take any shown token. */
  defi: number;
  /**
   * The token whose price the row shows: the one with the deepest pool that passes the liquidity
   * rule, else the one with the largest TVL that has a reference price. Null when none has a price.
   */
  lead: EquityRow | null;
}

const tokenPasses = (t: EquityRow, p: EquityParams) =>
  (!p.issuer || t.issuer === p.issuer) &&
  (!p.chain || t.networks.includes(p.chain)) &&
  (!p.status || equityStatus(t) === p.status) &&
  (!p.defi || (t.defi ?? 0) > 0);

/** See StockView.lead. */
export function leadToken(list: readonly EquityRow[]): EquityRow | null {
  const traded = list
    .filter((t) => t.dexPrice != null)
    .toSorted((a, b) => (b.dexDepth ?? 0) - (a.dexDepth ?? 0));
  if (traded[0]) return traded[0];
  const ref = list
    .filter((t) => t.refPrice != null)
    .toSorted((a, b) => (b.tvl ?? -1) - (a.tvl ?? -1));
  return ref[0] ?? null;
}

function view(stock: StockRow, tokens: EquityRow[]): StockView {
  const priced = tokens.filter((t) => t.tvl !== null);
  return {
    stock,
    tokens,
    tvl: priced.length ? priced.reduce((s, t) => s + (t.tvl ?? 0), 0) : null,
    issuers: [...new Set(tokens.map((t) => t.issuer))],
    networks: [...new Set(tokens.flatMap((t) => t.networks))],
    defi: tokens.reduce((n, t) => n + (t.defi ?? 0), 0),
    lead: leadToken(tokens),
  };
}

/** Stocks the search and filters leave. `floor` leaves out tokens with no supply. */
function matchStocks(all: readonly StockRow[], p: EquityParams, floor: boolean): StockView[] {
  const q = p.q.toLowerCase();
  const out: StockView[] = [];
  for (const st of all) {
    if (p.exchange && st.exchangeName !== p.exchange) continue;
    if (q && !hay(st).includes(q)) continue;
    const listed = floor ? st.tokens.filter(hasSupply) : st.tokens;
    if (listed.some((t) => tokenPasses(t, p))) out.push(view(st, listed));
  }
  return out;
}

/** Stocks a patched URL would list: what a filter option's count shows. */
export const countEquities = (
  all: readonly StockRow[],
  p: EquityParams,
  patch: Partial<EquityParams>,
) => matchStocks(all, { ...p, ...patch }, !p.all).length;

/** What each filter option would leave, by option value. */
export interface FacetCounts {
  issuer: [string, number][];
  chain: [string, number][];
  exchange: [string, number][];
  status: [EquityStatus, number][];
  defi: number;
}

export function countFacets(
  rows: readonly StockRow[],
  p: EquityParams,
  issuers: readonly { value: string }[],
  chains: readonly { value: string }[],
): FacetCounts {
  const n = (patch: Partial<EquityParams>) => countEquities(rows, p, patch);
  return {
    issuer: issuers.map((f) => [f.value, n({ issuer: f.value })]),
    chain: chains.map((f) => [f.value, n({ chain: f.value })]),
    exchange: [...new Set(rows.flatMap((e) => e.exchangeName || []))].map((value) => [
      value,
      n({ exchange: value }),
    ]),
    status: EQUITY_STATUSES.map((value) => [value, n({ status: value })]),
    defi: n({ defi: true }),
  };
}

/**
 * What /equities sends with the page: the rows it shows and the counts around them. The whole list
 * (/list-data/equities) follows when the reader starts to use it, see lib/use-rest.ts.
 */
export interface FirstEquities {
  /** The URL these rows answer. */
  href: string;
  params: EquityParams;
  packed: PackedEquities;
  /** Stocks in the whole list. */
  stocks: number;
  counts: FacetCounts;
  total: number;
  hidden: number;
  page: number;
  pages: number;
}

const sortValue = (v: StockView, s: EquitySort): number | string | null => {
  switch (s) {
    case 'name':
      return v.stock.name;
    case 'exchange':
      return v.stock.exchangeName;
    case 'tvl':
      return v.tvl;
    case 'issuers':
      return v.issuers.length;
    case 'chains':
      return v.networks.length;
    case 'defi':
      return v.defi || null;
  }
};

export function queryEquities(all: readonly StockRow[], p: EquityParams) {
  const shown = matchStocks(all, p, !p.all);
  const hidden = p.all ? 0 : matchStocks(all, p, false).length - shown.length;
  const sign = p.dir === 'asc' ? 1 : -1;
  const sorted = shown.toSorted((a, b) => {
    const x = sortValue(a, p.sort);
    const y = sortValue(b, p.sort);
    const byName = a.stock.name.localeCompare(b.stock.name, 'en', { sensitivity: 'base' });
    // Missing values sort last in both directions.
    if (x === null && y === null) return b.issuers.length - a.issuers.length || byName;
    if (x === null) return 1;
    if (y === null) return -1;
    const c =
      typeof x === 'number' && typeof y === 'number'
        ? x - y
        : String(x).localeCompare(String(y), 'en', { sensitivity: 'base' });
    return c * sign || b.issuers.length - a.issuers.length || byName;
  });
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const page = Math.min(p.page, pages);
  return {
    rows: sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    total: sorted.length,
    hidden,
    page,
    pages,
  };
}

/** Compact token amount: 1.2M, 340K, 12.5. */
export function tokens(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `${(v / 1e3).toFixed(1)}K`;
  return v.toLocaleString('en-US', { maximumFractionDigits: a >= 100 ? 0 : 2 });
}

// ---------------------------------------------------------------------------------------------
// Compact transport: the whole list travels to the browser once, so it is packed into tuples with
// shared dictionaries (issuers, networks, exchanges, countries) instead of 2,700 keyed objects.
// ---------------------------------------------------------------------------------------------

type Cell = string | number | null;

export interface PackedEquities {
  issuers: string[];
  networks: string[];
  exchanges: string[];
  countries: string[];
  /** Stocks: [slug, name, ticker, isin]. */
  stocks: Cell[][];
  /** Tokens, see packEquities for the column order. */
  rows: Cell[][];
}

/** What packing needs from a stock group (EquityGroup in lib/equity-groups.ts). */
interface PackGroup {
  slug: string;
  name: string;
  ticker: string;
  isin: string | null;
  tokens: string[];
}

const round = (v: number | null | undefined, dp: number) =>
  v === null || v === undefined ? null : Math.round(v * 10 ** dp) / 10 ** dp;
/** A supply: two decimals, but a tiny one keeps its first digits, or it would read as no supply. */
const roundSupply = (v: number | null | undefined) =>
  v && Math.abs(v) < 1 ? Number(v.toPrecision(3)) : round(v, 2);

/**
 * Pack rows for the browser. `logoSlug(row)` names the equity logo file to use (null for initials);
 * the browser rebuilds `/logos/equities/<slug>.webp`. Supply is rounded to 2 decimals and TVL to
 * whole dollars, which is finer than anything the table shows.
 */
export function packEquities(
  rows: readonly EquityRow[],
  logoSlug: (e: EquityRow) => string | null,
  groups: readonly PackGroup[],
): PackedEquities {
  const groupOf = new Map<string, number>();
  groups.forEach((g, i) => {
    for (const t of g.tokens) groupOf.set(t, i);
  });
  const dict = () => {
    const list: string[] = [];
    const at = new Map<string, number>();
    const id = (v: string | null) => {
      if (v === null) return -1;
      let i = at.get(v);
      if (i === undefined) at.set(v, (i = list.push(v) - 1));
      return i;
    };
    return { list, id };
  };
  const issuers = dict();
  const networks = dict();
  const exchanges = dict();
  const countries = dict();
  const out = rows.map((e): Cell[] => {
    const logo = logoSlug(e);
    return [
      e.slug,
      issuers.id(e.issuer),
      e.networks.map((n) => networks.id(n)).join('.'),
      e.symbol,
      e.name,
      e.tokenIsin,
      e.underlyingSymbol === e.symbol ? 1 : e.underlyingSymbol,
      e.underlyingIsin,
      exchanges.id(e.exchangeName),
      countries.id(e.country),
      (e.halted ? 1 : 0) | (e.redemptionOnly ? 2 : 0),
      roundSupply(e.circulating),
      round(e.tvl, 0),
      round(e.outsideTotal, 2),
      e.chainsDeployed,
      e.maxChainSupply === undefined ? null : roundSupply(e.maxChainSupply),
      logo === null ? 0 : logo === e.slug ? 1 : logo,
      groupOf.get(e.slug) ?? -1,
      round(e.refPrice, 4),
      round(e.dexPrice, 4),
      round(e.dexDepth, 0),
      round(e.premium, 6),
      e.defi ?? 0,
    ];
  });
  return {
    issuers: issuers.list,
    networks: networks.list,
    exchanges: exchanges.list,
    countries: countries.list,
    stocks: groups.map((g) => [g.slug, g.name, g.ticker, g.isin]),
    rows: out,
  };
}

/** Rebuild the stocks, each with its tokens in the order they were packed (issuer order). */
export function unpackEquities(p: PackedEquities): StockRow[] {
  const stocks: StockRow[] = p.stocks.map(([slug, name, ticker, isin]) => ({
    slug: slug as string,
    name: name as string,
    ticker: ticker as string,
    isin: (isin as string | null) ?? null,
    exchangeName: null,
    country: null,
    logo: null,
    tokens: [],
  }));
  for (const t of unpackTokens(p)) {
    const st = stocks[t.groupIndex];
    if (!st) continue;
    st.tokens.push(t.row);
  }
  for (const st of stocks) {
    const listed = st.tokens.find((t) => t.exchangeName);
    st.exchangeName = listed?.exchangeName ?? null;
    st.country = listed?.country ?? null;
    st.logo = st.tokens.find((t) => t.logo)?.logo ?? null;
  }
  return stocks.filter((st) => st.tokens.length);
}

function unpackTokens(p: PackedEquities): { row: EquityRow; groupIndex: number }[] {
  const pick = (list: string[], i: Cell | undefined) =>
    typeof i === 'number' && i >= 0 ? (list[i] ?? null) : null;
  return p.rows.map((r) => {
    const [
      slug,
      iss,
      nets,
      symbol,
      name,
      tokenIsin,
      under,
      isin,
      ex,
      co,
      flags,
      circ,
      tvl,
      out,
      chains,
      maxSup,
      logo,
      grp,
      refPrice,
      dexPrice,
      dexDepth,
      premium,
      defi,
    ] = r;
    const row: EquityRow = {
      slug: slug as string,
      issuer: pick(p.issuers, iss) ?? '',
      networks: nets
        ? String(nets)
            .split('.')
            .map((i) => p.networks[Number(i)]!)
            .filter(Boolean)
        : [],
      symbol: symbol as string,
      name: name as string,
      tokenIsin: (tokenIsin as string | null) ?? null,
      underlyingSymbol: under === 1 ? (symbol as string) : ((under as string | null) ?? null),
      underlyingIsin: (isin as string | null) ?? null,
      exchangeName: pick(p.exchanges, ex),
      country: pick(p.countries, co),
      halted: ((flags as number) & 1) === 1,
      redemptionOnly: ((flags as number) & 2) === 2,
      circulating: circ as number | null,
      tvl: tvl as number | null,
      outsideTotal: out as number | null,
      chainsDeployed: chains as number,
      logo: logo === 0 ? null : `/logos/equities/${logo === 1 ? slug : logo}.webp`,
      refPrice: (refPrice as number | null | undefined) ?? null,
      dexPrice: (dexPrice as number | null | undefined) ?? null,
      dexDepth: (dexDepth as number | null | undefined) ?? null,
      premium: (premium as number | null | undefined) ?? null,
      defi: (defi as number | undefined) ?? 0,
    };
    if (maxSup !== null && maxSup !== undefined) row.maxChainSupply = maxSup as number;
    const groupIndex = typeof grp === 'number' ? grp : -1;
    if (groupIndex >= 0) row.group = p.stocks[groupIndex]?.[0] as string;
    return { row, groupIndex };
  });
}
