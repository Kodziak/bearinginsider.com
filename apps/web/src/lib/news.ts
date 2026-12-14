import 'server-only';
import { z } from 'zod';
import { memoized } from './request-memo';

/**
 * Headlines from Nuanze's public news API (api.nuanze.co/v1/news, keyless, proprietary licence:
 * Nuanze is ours). Title, link, publisher and tags only; no article text is stored or shown.
 *
 * The API's `ticker` filter only matches tickers Nuanze trades (about 15 on 2026-12-08), while its
 * stories tag many more (`entities[].key`). So we read the whole feed (a few hundred stories) every
 * 5 minutes and match tags to our tickers ourselves. Nuanze's `sentiment` is a judgement and is
 * never shown (facts only).
 */
export const NEWS_API = 'https://api.nuanze.co/v1/news';
const PAGE = 100;
const MAX_PAGES = 10;

const storySchema = z.object({
  id: z.string(),
  title: z.string(),
  headline: z.string().nullable(),
  url: z.string(),
  publisher: z.string().nullable(),
  publishedAt: z.string().nullable(),
  eventType: z.string().nullable(),
  sourceCount: z.number(),
  entities: z.array(
    z.object({ key: z.string(), name: z.string().nullable().optional(), role: z.string() }),
  ),
});
const pageSchema = z.object({
  stories: z.array(storySchema.passthrough()),
  nextCursor: z.string().nullable().optional(),
  asOf: z.string().nullable().optional(),
});

export interface NewsItem {
  id: string;
  title: string;
  url: string;
  publisher: string | null;
  publishedAt: string | null;
  eventType: string | null;
  sourceCount: number;
  /** 'subject' (the story is about it) or 'read_across' (mentioned for its read-across). */
  role: string;
}

export interface NewsIndex {
  asOf: string | null;
  /** The oldest story read: how far back the feed reaches. */
  since: string | null;
  byTicker: Map<string, NewsItem[]>;
}

async function loadNews(): Promise<NewsIndex> {
  const byTicker = new Map<string, NewsItem[]>();
  let cursor: string | null | undefined = null;
  let asOf: string | null = null;
  let since: string | null = null;
  for (let i = 0; i < MAX_PAGES; i++) {
    const url = `${NEWS_API}?limit=${PAGE}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const res = await fetch(url, {
      headers: { accept: 'application/json', 'user-agent': 'BearingInsider/1.0' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`news: ${res.status}`);
    const page = pageSchema.parse(await res.json());
    asOf ??= page.asOf ?? null;
    for (const s of page.stories) {
      if (s.publishedAt) since = s.publishedAt;
      // A story can tag the same ticker twice (spot and perp products): keep one, subject first.
      const roles = new Map<string, string>();
      for (const e of s.entities) {
        const k = e.key.toUpperCase();
        if (roles.get(k) !== 'subject') roles.set(k, e.role);
      }
      for (const [k, role] of roles) {
        const list = byTicker.get(k) ?? [];
        list.push({
          id: s.id,
          title: s.headline || s.title,
          url: s.url,
          publisher: s.publisher,
          publishedAt: s.publishedAt,
          eventType: s.eventType,
          sourceCount: s.sourceCount,
          role,
        });
        byTicker.set(k, list);
      }
    }
    cursor = page.nextCursor;
    if (!cursor) break;
  }
  return { asOf, since, byTicker };
}

/** The whole feed indexed by ticker, read at most every 5 minutes per isolate. Null when down. */
export async function getNews(): Promise<NewsIndex | null> {
  return memoized('nuanze-news', loadNews, 5 * 60_000).catch(() => null);
}

/** Stories tagged with a US ticker, newest first. */
export async function getTickerNews(
  ticker: string,
  limit = 8,
): Promise<{ items: NewsItem[]; total: number; asOf: string | null; since: string | null } | null> {
  const idx = await getNews();
  if (!idx) return null;
  // The feed pages by story cluster, not publication time: sort so "newest first" holds.
  const all = (idx.byTicker.get(ticker.toUpperCase()) ?? []).toSorted((a, b) =>
    (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''),
  );
  return { items: all.slice(0, limit), total: all.length, asOf: idx.asOf, since: idx.since };
}
