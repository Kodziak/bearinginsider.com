import { describe, expect, test } from 'bun:test';
import {
  cacheable,
  cacheGet,
  cacheKeyUrl,
  cachePut,
  fromCache,
  markStale,
  type CacheLike,
} from './cache';

const memCache = (): CacheLike => {
  const m = new Map<string, Response>();
  return {
    async match(r) {
      return m.get(r.url)?.clone();
    },
    async put(r, res) {
      m.set(r.url, res);
    },
  };
};

describe('cacheKeyUrl', () => {
  test('sorts params and drops key and hash', () => {
    expect(cacheKeyUrl('https://x.test/api/v1/vaults?b=2&key=secret&a=1#frag')).toBe(
      'https://x.test/api/v1/vaults?a=1&b=2',
    );
  });
  test('same request in any param order is one entry', () => {
    expect(cacheKeyUrl('https://x.test/a?x=1&y=2')).toBe(
      cacheKeyUrl('https://x.test/a?y=2&x=1&key=k'),
    );
  });
});

describe('cache', () => {
  test('fresh within TTL, stale after, and put does not consume the response', async () => {
    const c = memCache();
    const res = Response.json({ data: 1, meta: {} });
    await cachePut(c, 'https://x.test/a?key=k', res, 'standard', 1000);
    expect(((await res.json()) as { data: number }).data).toBe(1);
    expect((await cacheGet(c, 'https://x.test/a', 1000 + 59_000))?.fresh).toBe(true);
    expect((await cacheGet(c, 'https://x.test/a', 1000 + 61_000))?.fresh).toBe(false);
    expect(await cacheGet(c, 'https://x.test/b')).toBeNull();
  });
  test('heavy keeps 300 s', async () => {
    const c = memCache();
    await cachePut(c, 'https://x.test/h', Response.json({}), 'heavy', 0);
    expect((await cacheGet(c, 'https://x.test/h', 299_000))?.fresh).toBe(true);
    expect((await cacheGet(c, 'https://x.test/h', 301_000))?.fresh).toBe(false);
  });
  test('cacheable: 200 and 404 only, never no-store', () => {
    expect(cacheable(new Response('', { status: 200 }))).toBe(true);
    expect(cacheable(new Response('', { status: 404 }))).toBe(true);
    expect(cacheable(new Response('', { status: 500 }))).toBe(false);
    expect(cacheable(new Response('', { status: 429 }))).toBe(false);
    expect(
      cacheable(new Response('', { status: 200, headers: { 'cache-control': 'no-store' } })),
    ).toBe(false);
  });
  test('markStale sets header and meta.stale', async () => {
    const out = await markStale(Response.json({ data: [], meta: { source: 's' } }));
    expect(out.headers.get('x-stale')).toBe('1');
    expect(await out.json()).toEqual({ data: [], meta: { source: 's', stale: true } });
  });
});

test('a cached copy hands the original cache-control back to clients', async () => {
  let stored: Response | null = null;
  const fake = {
    match: async () => stored ?? undefined,
    put: async (_r: Request, res: Response) => {
      stored = res;
    },
  };
  const res = new Response('{}', { headers: { 'cache-control': 'public, max-age=60' } });
  await cachePut(fake as never, 'https://x.test/api/v1/vaults', res, 'standard');
  expect(stored!.headers.get('cache-control')).toContain('max-age=86400');
  const out = fromCache(stored!);
  expect(out.headers.get('cache-control')).toBe('public, max-age=60');
  expect(out.headers.get('x-bi-cache-control')).toBeNull();
});
