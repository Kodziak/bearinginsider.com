/**
 * Groups issuer tokens by the stock or fund they track, so /equities lists NVIDIA once and its page
 * compares the issuers' tokens.
 *
 * Rules (checked against all 2,677 tokens on 2026-12-08):
 * - Join on the underlying ticker. A listing outside the US (xStocks only gives the MIC) keys on
 *   ticker and MIC, so Air Liquide on Euronext Paris (AIP) stays apart from Arteris (AIP, Nasdaq).
 * - Also join on the underlying ISIN, but only the ISINs xStocks, Robinhood and Coinbase publish.
 *   That joins renames (EchoStar is ECHO at xStocks and SATS at Robinhood). Ondo's published token
 *   list has ISINs shifted onto the wrong company (CATon carries Citigroup's, BABAon Boeing's), so
 *   Ondo joins on the ticker alone and its ISIN is never used to match or shown as the stock's.
 * - A few tokens share a ticker with a different company: SPLIT keeps them apart by hand.
 * - Backpack Securities gives no ISIN (its tokens are read from the chain, which has only a
 *   ticker). A Backpack token joins a stock only when its ticker matches exactly one underlying
 *   ISIN among the trusted issuers' tokens with that ticker; with none, or more than one, it stands
 *   on its own page (`<ticker>-backpack`) and is not matched to anything.
 * Names are never compared: issuers spell the same company differently (AMD, Advanced Micro
 * Devices), and the same fund can carry two ISINs (SOXS after a reverse split).
 */

/** What grouping reads from a token. */
export interface GroupInput {
  slug: string;
  issuer: string;
  symbol: string;
  name: string;
  underlyingSymbol: string | null;
  underlyingIsin: string | null;
  exchangeMic?: string | null;
}

export interface EquityGroup {
  /** URL key of /equities/stock/[slug]: the lower-cased ticker, plus the MIC outside the US. */
  slug: string;
  ticker: string;
  name: string;
  /** From xStocks, Coinbase or Robinhood only; null when only Ondo lists it. */
  isin: string | null;
  /** The listing venue's MIC outside the US (XPAR); null for a US listing. */
  mic: string | null;
  /** Token slugs, in ISSUER_ORDER. */
  tokens: string[];
}

/** Issuers whose underlying ISIN is trusted for matching and display. */
const TRUSTED_ISIN = new Set(['xstocks', 'robinhood', 'coinbase']);
/** Order of tokens on a stock, and which issuer names the stock and its ticker. */
export const ISSUER_ORDER = ['xstocks', 'robinhood', 'coinbase', 'ondo', 'backpack'] as const;
const NAME_ORDER = ['coinbase', 'robinhood', 'xstocks', 'ondo', 'backpack'];
const TICKER_ORDER = ['coinbase', 'robinhood', 'ondo', 'xstocks', 'backpack'];

/** US venues; any other MIC keys the ticker with it. */
const US_MICS = new Set(['XNAS', 'XNYS', 'XNGS', 'XNMS', 'ARCX', 'BATS', 'XASE', 'IEXG', 'OTCM']);

/** Tokens on a ticker that is not the same company: token slug → the group key to use instead. */
const SPLIT: Record<string, string> = {
  // Ondo lists Strive's SATA preferred under SATS, which is EchoStar's ticker.
  satson: 'SATS:STRIVE',
};

const rank = (order: readonly string[], id: string) => {
  const i = order.indexOf(id);
  return i < 0 ? order.length : i;
};

const tickerOf = (t: GroupInput) => (t.underlyingSymbol ?? t.symbol).trim().toUpperCase();

function keyOf(t: GroupInput, split = SPLIT[t.slug]): string {
  if (split) return split;
  const mic = t.exchangeMic?.trim().toUpperCase();
  const ticker = tickerOf(t);
  return mic && !US_MICS.has(mic) ? `${ticker}:${mic}` : ticker;
}

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** Display name without the issuer's wrapper words. */
export const cleanName = (name: string) =>
  name
    .replace(/\s*xStock$/i, '')
    .replace(/\s+Common Stock$/i, '')
    .trim();

/**
 * Token slugs of Backpack tokens whose ticker does not match exactly one trusted ISIN: they are
 * kept apart under `<ticker>:BACKPACK`.
 */
function backpackStandalone(all: readonly GroupInput[]): Record<string, string> {
  const isins = new Map<string, Set<string>>();
  for (const t of all) {
    if (t.issuer === 'backpack' || !t.underlyingIsin || !TRUSTED_ISIN.has(t.issuer)) continue;
    const k = keyOf(t);
    const set = isins.get(k) ?? new Set<string>();
    set.add(t.underlyingIsin);
    isins.set(k, set);
  }
  const out: Record<string, string> = {};
  for (const t of all) {
    if (t.issuer !== 'backpack') continue;
    if (isins.get(keyOf(t))?.size !== 1) out[t.slug] = `${tickerOf(t)}:BACKPACK`;
  }
  return out;
}

export function groupEquities(all: readonly GroupInput[]): EquityGroup[] {
  const SPLIT_ALL: Record<string, string> = { ...SPLIT, ...backpackStandalone(all) };
  // Union-find over token indexes.
  const parent = all.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  };
  const join = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };
  const byKey = new Map<string, number>();
  const byIsin = new Map<string, number>();
  all.forEach((t, i) => {
    const k = keyOf(t, SPLIT_ALL[t.slug]);
    const at = byKey.get(k);
    if (at === undefined) byKey.set(k, i);
    else join(at, i);
    if (t.underlyingIsin && TRUSTED_ISIN.has(t.issuer) && !SPLIT_ALL[t.slug]) {
      const j = byIsin.get(t.underlyingIsin);
      if (j === undefined) byIsin.set(t.underlyingIsin, i);
      else join(j, i);
    }
  });

  const members = new Map<number, GroupInput[]>();
  all.forEach((t, i) => {
    const r = find(i);
    const list = members.get(r);
    if (list) list.push(t);
    else members.set(r, [t]);
  });

  const used = new Set<string>();
  const out: EquityGroup[] = [];
  for (const list of members.values()) {
    const by = (order: readonly string[]) =>
      list.toSorted(
        (a, b) => rank(order, a.issuer) - rank(order, b.issuer) || a.slug.localeCompare(b.slug),
      );
    const lead = by(TICKER_ORDER)[0]!;
    const ticker = tickerOf(lead);
    const key = keyOf(lead, SPLIT_ALL[lead.slug]);
    let slug =
      slugify(key.includes(':') && !SPLIT_ALL[lead.slug] ? key : ticker) || slugify(lead.slug);
    if (SPLIT_ALL[lead.slug]) slug = slugify(`${ticker}-${lead.issuer}`);
    let unique = slug;
    for (let n = 2; used.has(unique); n++) unique = `${slug}-${n}`;
    used.add(unique);
    const isin =
      by(ISSUER_ORDER).find((t) => t.underlyingIsin && TRUSTED_ISIN.has(t.issuer))
        ?.underlyingIsin ?? null;
    out.push({
      slug: unique,
      ticker,
      name: cleanName(by(NAME_ORDER)[0]!.name),
      isin,
      mic: key.includes(':') && !SPLIT_ALL[lead.slug] ? key.slice(key.indexOf(':') + 1) : null,
      tokens: by(ISSUER_ORDER).map((t) => t.slug),
    });
  }
  return out.toSorted((a, b) => a.slug.localeCompare(b.slug));
}

/** Token slug → group, for lookups both ways. */
export function indexGroups(groups: readonly EquityGroup[]) {
  const bySlug = new Map(groups.map((g) => [g.slug, g]));
  const byToken = new Map<string, EquityGroup>();
  for (const g of groups) for (const t of g.tokens) byToken.set(t, g);
  return { bySlug, byToken };
}

export const stockHref = (slug: string) => `/equities/stock/${slug}`;
