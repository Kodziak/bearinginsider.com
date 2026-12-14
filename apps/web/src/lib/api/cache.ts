import type { LimitClass } from './limits';

/** Fresh time in seconds. The mcp class is never cached. */
export const TTL: Record<LimitClass, number> = { standard: 60, heavy: 300, mcp: 0 };

/** Entries stay in the cache this long so the circuit breaker can serve them stale. */
const KEEP_SECONDS = 86_400;
const FRESH_UNTIL = 'x-bi-fresh-until';

/** Normalised URL: params sorted, `key` removed, hash dropped. Same request, same cache entry. */
export function cacheKeyUrl(url: string): string {
  const u = new URL(url);
  const params = [...u.searchParams.entries()]
    .filter(([k]) => k !== 'key')
    .toSorted(([a, av], [b, bv]) => (a === b ? av.localeCompare(bv) : a.localeCompare(b)));
  u.search = '';
  for (const [k, v] of params) u.searchParams.append(k, v);
  u.hash = '';
  return u.toString();
}

export interface CacheLike {
  match(req: Request): Promise<Response | undefined>;
  put(req: Request, res: Response): Promise<void>;
}

/** `caches.default` where it exists (Workers), null in next dev and tests. */
export function defaultCache(): CacheLike | null {
  const c = (globalThis as { caches?: { default?: CacheLike } }).caches?.default;
  return c ?? null;
}

export function cacheable(res: Response): boolean {
  if (res.status !== 200 && res.status !== 404) return false;
  return !(res.headers.get('cache-control') ?? '').includes('no-store');
}

export interface Cached {
  response: Response;
  fresh: boolean;
}

export async function cacheGet(
  cache: CacheLike,
  url: string,
  now = Date.now(),
): Promise<Cached | null> {
  const hit = await cache.match(new Request(cacheKeyUrl(url)));
  if (!hit) return null;
  const until = Number(hit.headers.get(FRESH_UNTIL));
  return { response: hit, fresh: Number.isFinite(until) && now < until };
}

/** Stores a copy; `res` itself is left untouched. */
const ORIGINAL_CC = 'x-bi-cache-control';

export function cachePut(
  cache: CacheLike,
  url: string,
  res: Response,
  cls: LimitClass,
  now = Date.now(),
): Promise<void> {
  const copy = new Response(res.clone().body, res);
  // The edge keeps the copy for KEEP_SECONDS (stale serving); clients get the original header back.
  copy.headers.set(ORIGINAL_CC, res.headers.get('cache-control') ?? '');
  copy.headers.set('cache-control', `public, max-age=${KEEP_SECONDS}`);
  copy.headers.set(FRESH_UNTIL, String(now + TTL[cls] * 1000));
  return cache.put(new Request(cacheKeyUrl(url)), copy);
}

/** A cached response made safe to hand out: internal headers removed, mutable headers. */
export function fromCache(hit: Response): Response {
  const out = new Response(hit.body, hit);
  out.headers.delete(FRESH_UNTIL);
  const original = out.headers.get(ORIGINAL_CC);
  out.headers.delete(ORIGINAL_CC);
  if (original) out.headers.set('cache-control', original);
  else out.headers.delete('cache-control');
  return out;
}

/** Marks a JSON body `meta.stale = true`. Non-JSON bodies pass through. */
export async function markStale(res: Response): Promise<Response> {
  const out = fromCache(res);
  out.headers.set('x-stale', '1');
  out.headers.delete('content-length');
  try {
    const body = (await out.clone().json()) as { meta?: Record<string, unknown> };
    if (body && typeof body === 'object') {
      body.meta = { ...body.meta, stale: true };
      return new Response(JSON.stringify(body), { status: out.status, headers: out.headers });
    }
  } catch {
    /* not JSON */
  }
  return out;
}
