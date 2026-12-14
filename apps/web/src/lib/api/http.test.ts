import { afterEach, describe, expect, mock, test } from 'bun:test';
import type { Runtime } from './http';

// Force the public flags on so the pipeline runs (they are false in the repo until launch).
const site = await import('@/lib/site');
mock.module('@/lib/site', () => ({ ...site, API_PUBLIC: true }));
const { breaker, handle, options, setRuntimeProvider } = await import('./http');

afterEach(() => {
  setRuntimeProvider(null);
  breaker.reset();
});

test('options exposes key and rate limit headers; mcp allows POST', () => {
  const o = options();
  expect(o.headers.get('access-control-allow-headers')).toContain('x-api-key');
  expect(o.headers.get('access-control-expose-headers')).toContain('retry-after');
  expect(o.headers.get('access-control-expose-headers')).toContain('x-ratelimit-limit');
  expect(options('mcp').headers.get('access-control-allow-methods')).toContain('POST');
  expect(o.headers.get('access-control-allow-methods')).not.toContain('POST');
});

describe('handle', () => {
  const use = (rt: Runtime) => setRuntimeProvider(async () => rt);
  const get = (q = '') =>
    new Request(`https://x.test/api/v1/vaults${q}`, { headers: { 'cf-connecting-ip': '1.2.3.4' } });
  const ok = async () => Response.json({ data: [], meta: {} });

  test('refuses POST except on mcp', async () => {
    use({});
    expect(
      (await handle(new Request('https://x.test/a', { method: 'POST' }), 'standard', ok)).status,
    ).toBe(405);
    expect(
      (await handle(new Request('https://x.test/a', { method: 'POST' }), 'mcp', ok)).status,
    ).toBe(200);
  });
  test('unknown key gets 401', async () => {
    use({ env: { NEXT_INC_CACHE_KV: { get: async () => null } } });
    const r = await handle(get('?key=nope'), 'standard', ok);
    expect(r.status).toBe(401);
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe('invalid_key');
  });
  test('over the limit gets 429 with headers', async () => {
    use({ env: { RL_STANDARD: { limit: async () => ({ success: false }) } } });
    const r = await handle(get(), 'standard', ok);
    expect(r.status).toBe(429);
    expect(r.headers.get('retry-after')).toBe('60');
    expect(r.headers.get('ratelimit-policy')).toBe('20;w=60');
    expect(r.headers.get('x-ratelimit-limit')).toBe('20');
  });
  test('breaker opens after three throws and answers 503 without cache', async () => {
    use({});
    const boom = async () => {
      throw new Error('db down');
    };
    for (let i = 0; i < 3; i++) expect((await handle(get(), 'standard', boom)).status).toBe(500);
    const r = await handle(get(), 'standard', ok);
    expect(r.status).toBe(503);
    expect(r.headers.get('retry-after')).toBe('30');
  });

  test('cache: MISS then HIT, hit still counts the limit, stale served while the breaker is open', async () => {
    const store = new Map<string, Response>();
    let counted = 0;
    use({
      env: { RL_STANDARD: { limit: async () => (counted++, { success: true }) } },
      cache: {
        match: async (r) => store.get(r.url)?.clone(),
        put: async (r, res) => void store.set(r.url, res),
      },
    });
    expect((await handle(get('?b=2&a=1'), 'standard', ok)).headers.get('x-cache')).toBe('MISS');
    const hit = await handle(get('?a=1&b=2&key='), 'standard', async () => {
      throw new Error('must not run');
    });
    expect(hit.headers.get('x-cache')).toBe('HIT');
    expect(counted).toBe(2);
    breaker.failure();
    breaker.failure();
    breaker.failure();
    // Expire the entry: a fresh handle with a long-gone TTL is simulated by clearing freshness.
    for (const [k, v] of store) {
      const c = new Response(v.body, v);
      c.headers.set('x-bi-fresh-until', '0');
      store.set(k, c);
    }
    const stale = await handle(get('?a=1&b=2'), 'standard', ok);
    expect(stale.headers.get('x-stale')).toBe('1');
    expect(((await stale.json()) as { meta: { stale: boolean } }).meta.stale).toBe(true);
  });
});
