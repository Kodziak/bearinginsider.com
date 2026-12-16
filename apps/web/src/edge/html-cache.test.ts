import { describe, expect, test } from 'bun:test';
import { FRESH_MS, isPageRequest, MAX_STALE_MS, servePage } from './html-cache';

const page = (n: number) => `<html><body>render ${n}</body></html>`;

function setup(body: (n: number) => Response = (n) => html(page(n))) {
  const store = new Map<string, Response>();
  const work: Promise<unknown>[] = [];
  const s = { renders: 0, now: 1_000_000, version: 'v1' };
  const get = (path = '/vaults', init?: RequestInit) =>
    servePage(new Request(`https://x.test${path}`, init), {
      cache: {
        match: async (k) => store.get(String(k))?.clone(),
        put: async (k, r) => void store.set(String(k), r),
      },
      version: s.version,
      now: () => s.now,
      later: (p) => void work.push(p),
      render: async () => body(++s.renders),
    });
  return { s, get, store, settle: () => Promise.all(work) };
}
const html = (text: string, init: ResponseInit = {}) =>
  new Response(text, {
    ...init,
    headers: { 'content-type': 'text/html; charset=utf-8', ...init.headers },
  });

describe('page cache', () => {
  test('renders once, then serves the kept copy', async () => {
    const { s, get, settle } = setup();
    const first = await get();
    expect(first.headers.get('x-page-cache')).toBe('miss');
    expect(await first.text()).toBe(page(1));
    await settle();
    const second = await get();
    expect(second.headers.get('x-page-cache')).toBe('hit');
    expect(second.headers.get('x-rendered-at')).toBeNull();
    expect(second.headers.get('cache-control')).not.toContain('no-store');
    expect(await second.text()).toBe(page(1));
    expect(s.renders).toBe(1);
  });

  test('an older copy is served at once and refreshed for the next visitor', async () => {
    const { s, get, settle } = setup();
    await (await get()).text();
    await settle();
    s.now += FRESH_MS + 1;
    const stale = await get();
    expect(stale.headers.get('x-page-cache')).toBe('stale');
    expect(await stale.text()).toBe(page(1));
    await settle();
    expect(await (await get()).text()).toBe(page(2));
  });

  test('a copy past the limit is not served', async () => {
    const { s, get, settle } = setup();
    await (await get()).text();
    await settle();
    s.now += MAX_STALE_MS;
    expect((await get()).headers.get('x-page-cache')).toBe('miss');
  });

  test('a deploy starts empty, and each query string is its own page', async () => {
    const { s, get, settle } = setup();
    await (await get()).text();
    await settle();
    expect((await get('/vaults?chain=1')).headers.get('x-page-cache')).toBe('miss');
    s.version = 'v2';
    expect((await get()).headers.get('x-page-cache')).toBe('miss');
  });

  test('keeps no errors, redirects, cookies, half pages or failed blocks', async () => {
    const bad = [
      () => html(page(1), { status: 404 }),
      () => new Response(null, { status: 307, headers: { location: '/' } }),
      () => html(page(1), { headers: { 'set-cookie': 'a=1' } }),
      () => html('<html><body>cut'),
      () => html('<html><body><script>$RX("B:0","1")</script></body></html>'),
      () => Response.json({ a: 1 }),
    ];
    for (const b of bad) {
      const { get, store, settle } = setup(b);
      await (await get()).text();
      await settle();
      expect(store.size).toBe(0);
    }
  });

  test('only page requests go through the cache', () => {
    const is = (path: string, init?: RequestInit) =>
      isPageRequest(new Request(`https://x.test${path}`, init));
    expect(is('/')).toBe(true);
    expect(is('/vaults/midas-mtbill?x=1')).toBe(true);
    expect(is('/markets/1-0xabc')).toBe(true);
    for (const p of ['/api/v1/vaults', '/mcp', '/_next/image?url=x', '/vaults.csv', '/llms.txt'])
      expect(is(p)).toBe(false);
    expect(is('/vaults', { headers: { rsc: '1' } })).toBe(false);
    expect(is('/vaults?_rsc=abc')).toBe(false);
    expect(is('/vaults', { method: 'POST' })).toBe(false);
  });
});
