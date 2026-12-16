/** Products one watchlist may hold: keeps the list URL and its RSS address under 3 KB. */
export const WATCH_MAX = 30;
/** Where the browser keeps the list (localStorage). */
export const WATCH_KEY = 'bearing:watchlist';
export const WATCH_DAYS = 30;

/** Slugs from a `?slugs=a,b` value or a stored list: trimmed, unique, well-formed, capped. */
export function parseWatch(raw: string | string[] | null | undefined): string[] {
  const parts = Array.isArray(raw) ? raw : (raw ?? '').split(',');
  const out = new Set<string>();
  for (const p of parts) {
    const slug = p.trim();
    if (/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/.test(slug)) out.add(slug);
    if (out.size === WATCH_MAX) break;
  }
  return [...out];
}

const query = (slugs: string[]) => `?slugs=${slugs.map(encodeURIComponent).join(',')}`;
export const watchlistPath = (slugs: string[]) =>
  slugs.length ? `/watchlist${query(slugs)}` : '/watchlist';
export const watchlistFeedPath = (slugs: string[]) => `/watchlist/feed.xml${query(slugs)}`;
