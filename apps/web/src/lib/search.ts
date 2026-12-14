export type SearchKind = 'page' | 'provider' | 'vault' | 'curator' | 'market' | 'stock';

/** One entry of /search-index. Short keys keep the file small. */
export interface SearchItem {
  k: SearchKind;
  /** Label. */
  l: string;
  /** Secondary line. */
  s: string;
  /** Link. */
  h: string;
  /** Extra lowercase text that matches but is not shown (slugs, addresses). */
  x?: string;
  /** Logo path, when we have one. */
  i?: string | null;
  /** Initials for the avatar when there is no logo. */
  a?: string;
}

export const KIND_LABEL: Record<SearchKind, string> = {
  page: 'Pages',
  provider: 'Providers',
  vault: 'Vaults',
  curator: 'Curators',
  market: 'Markets',
  stock: 'Stocks and funds',
};

export const KIND_ORDER: SearchKind[] = ['page', 'vault', 'provider', 'curator', 'market', 'stock'];

export const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

const norm = (s: string) => s.toLowerCase().normalize('NFKD');

/**
 * Every query word must appear in the label, the secondary line or the hidden text. Label matches
 * score above the rest: whole label, then label prefix, then a word start, then anywhere.
 */
export function score(item: SearchItem, words: string[]): number {
  const label = norm(item.l);
  const rest = `${norm(item.s)} ${item.x ?? ''}`;
  let total = 0;
  for (const w of words) {
    const i = label.indexOf(w);
    if (i === 0) total += label === w ? 100 : 40;
    else if (i > 0) total += /[\s/\-_(.]/.test(label[i - 1] ?? '') ? 25 : 12;
    else if (item.k === 'stock' && item.s.toLowerCase().startsWith(`${w} `))
      total += 60; // the ticker
    else if (rest.includes(w)) total += 4;
    else return 0;
  }
  return total;
}

export function search(items: SearchItem[], query: string, perKind = 6): SearchItem[] {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hits = items
    .map((item, i) => ({ item, i, s: score(item, words) }))
    .filter((h) => h.s > 0)
    // Stable on index, which the index route orders by TVL inside each kind.
    .toSorted((a, b) => b.s - a.s || a.i - b.i);
  // Groups follow their best hit, so "usdc" leads with markets and "midas" with the provider.
  const groups = KIND_ORDER.map((kind) => hits.filter((h) => h.item.k === kind).slice(0, perKind))
    .filter((g) => g.length)
    .toSorted((a, b) => b[0]!.s - a[0]!.s);
  return groups.flat().map((h) => h.item);
}
