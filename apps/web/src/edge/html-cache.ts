/**
 * Finished pages, kept for a short while in the Cloudflare location that rendered them.
 *
 * Every page reads its data per request and streams it, so without this each visitor waits for
 * the same queries. The HTML is the same for everyone (no accounts, no cookies read on the server),
 * so one copy can serve all:
 *
 * - younger than FRESH_MS: served as it is;
 * - up to MAX_STALE_MS: served at once, and rendered again after the response for the next visitor;
 * - older, or not there: rendered and streamed as before, with a copy kept.
 *
 * Only whole, successful HTML documents are kept. Keys carry the deployed version: a page of an
 * earlier deploy points at scripts that no longer exist. The app's own data cache
 * (src/lib/request-memo.ts) works underneath and has the same limits.
 */
import { settleHtml } from './settle-html';

export const FRESH_MS = 60_000;
export const MAX_STALE_MS = 15 * 60_000;
/** One refresh per page and isolate at a time; a stuck one is given up after this. */
const REFRESH_MS = 30_000;
const MAX_QUERY = 300;

export interface PageCacheDeps {
  cache: Pick<Cache, 'match' | 'put'>;
  version: string;
  render: (request: Request) => Promise<Response>;
  /** Keeps work alive after the response (ctx.waitUntil). */
  later: (work: Promise<unknown>) => void;
  now?: () => number;
}

const refreshing = new Map<string, number>();

/** A browser or crawler asking for a page: not data, not a file, not a router (RSC) request. */
export function isPageRequest(request: Request): boolean {
  if (request.method !== 'GET') return false;
  const h = request.headers;
  if (h.has('rsc') || h.has('next-router-prefetch') || h.has('next-router-state-tree'))
    return false;
  if (h.has('next-action') || h.has('range') || h.has('authorization')) return false;
  const { pathname, search } = new URL(request.url);
  if (search.length > MAX_QUERY || search.includes('_rsc')) return false;
  if (/^\/(api|mcp|_next|cdn-cgi|__shared)(\/|$)/.test(pathname)) return false;
  return !/\.[a-z0-9]{2,12}$/i.test(pathname);
}

/** React marks a block that failed while streaming with a `$RX(` call; such a page is not kept. */
export const isWhole = (html: string) => html.includes('</html>') && !html.includes('$RX("');

const keyOf = (url: string, version: string) => {
  const u = new URL(url);
  return `${u.origin}/__page/${version}${u.pathname}${u.search}`;
};

/** What the visitor gets: revalidated every time, but allowed into the back/forward cache. */
function answer(body: BodyInit | null, from: Headers, state: string): Response {
  const headers = new Headers(from);
  headers.delete('x-rendered-at');
  headers.set('cache-control', 'private, max-age=0, must-revalidate');
  headers.set('x-page-cache', state);
  return new Response(body, { status: 200, headers });
}

async function keep(d: PageCacheDeps, key: string, body: BodyInit | null, from: Headers) {
  try {
    const html = await new Response(body).text();
    if (!isWhole(html)) return;
    const headers = new Headers(from);
    headers.set('cache-control', `public, max-age=${MAX_STALE_MS / 1000}`);
    headers.set('x-rendered-at', String((d.now ?? Date.now)()));
    // The Cache API refuses a response that varies on everything; the key already tells pages apart.
    headers.delete('vary');
    await d.cache.put(key, new Response(settleHtml(html) ?? html, { headers }));
  } catch {
    // Not kept: the next visitor renders it.
  }
}

const keepable = (r: Response) =>
  r.status === 200 &&
  !!r.body &&
  !r.headers.has('set-cookie') &&
  (r.headers.get('content-type') ?? '').startsWith('text/html');

export async function servePage(request: Request, d: PageCacheDeps): Promise<Response> {
  if (!isPageRequest(request)) return d.render(request);
  const now = (d.now ?? Date.now)();
  const key = keyOf(request.url, d.version);
  const hit = await d.cache.match(key).catch(() => undefined);
  const age = hit ? now - Number(hit.headers.get('x-rendered-at')) : Number.NaN;
  if (hit && age < MAX_STALE_MS) {
    const stale = age >= FRESH_MS;
    if (stale && now - (refreshing.get(key) ?? 0) > REFRESH_MS) {
      refreshing.set(key, now);
      d.later(
        d
          .render(request)
          .then((r) => (keepable(r) ? keep(d, key, r.body, r.headers) : undefined))
          .catch(() => undefined)
          .finally(() => refreshing.delete(key)),
      );
    }
    return answer(hit.body, hit.headers, stale ? 'stale' : 'hit');
  }
  const res = await d.render(request);
  if (!keepable(res)) return res;
  const [toVisitor, toKeep] = res.body!.tee();
  d.later(keep(d, key, toKeep, res.headers));
  return answer(toVisitor, res.headers, 'miss');
}
