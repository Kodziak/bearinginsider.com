import { describe, expect, test } from 'bun:test';
import { BearingInsider, BearingInsiderError, type Vault, VERSION } from '../../src';
import { errorBody, fakeFetch, json, meta } from './helpers';

const listMeta = (total: number, offset = 0, limit = 2) => ({ ...meta, total, limit, offset });
const make = (responder: Parameters<typeof fakeFetch>[0], opts = {}) => {
  const f = fakeFetch(responder);
  return { ...f, bi: new BearingInsider({ fetch: f.fetch, retryDelayMs: 1, ...opts }) };
};

describe('urls and query', () => {
  test('default base url and path', async () => {
    const { bi, calls } = make(() => json({ data: [], meta: listMeta(0) }));
    await bi.vaults.list();
    expect(calls[0]?.url).toBe('https://bearinginsider.com/api/v1/vaults');
  });

  test('trims trailing slashes from baseUrl', async () => {
    const { bi, calls } = make(() => json({ data: [], meta: listMeta(0) }), {
      baseUrl: 'http://localhost:3000//',
    });
    await bi.providers.list();
    expect(calls[0]?.url).toBe('http://localhost:3000/api/v1/providers');
  });

  test('skips undefined params and keeps the rest', async () => {
    const { bi, calls } = make(() => json({ data: [], meta: listMeta(0) }));
    await bi.vaults.list({
      provider: 'midas',
      minTvl: 1e6,
      sort: 'apy',
      chain: undefined,
      limit: 10,
    });
    expect(calls[0]?.url).toBe(
      'https://bearinginsider.com/api/v1/vaults?provider=midas&minTvl=1000000&sort=apy&limit=10',
    );
  });

  test('does not leak signal into the query', async () => {
    const { bi, calls } = make(() => json({ data: [], meta: listMeta(0) }));
    await bi.events.list({ since: '2026-11-01', signal: new AbortController().signal });
    expect(calls[0]?.url).toBe('https://bearinginsider.com/api/v1/events?since=2026-11-01');
  });

  test('encodes path params, colons included', async () => {
    const { bi, calls } = make(() => json({ data: {}, meta }));
    await bi.markets.get('57073:0xabc');
    await bi.markets.history('1:0xabc/../x', { from: '2026-11-01' });
    await bi.vaults.get('weird slug?#');
    await bi.vaults.history('midas-mfone', { metric: 'tvl' });
    await bi.vaults.returns('midas-mfone');
    expect(calls.map((c) => c.url)).toEqual([
      'https://bearinginsider.com/api/v1/markets/57073%3A0xabc',
      'https://bearinginsider.com/api/v1/markets/aave/1%3A0xabc%2F..%2Fx/history?from=2026-11-01',
      'https://bearinginsider.com/api/v1/vaults/weird%20slug%3F%23',
      'https://bearinginsider.com/api/v1/vaults/midas-mfone/history?metric=tvl',
      'https://bearinginsider.com/api/v1/vaults/midas-mfone/returns',
    ]);
  });

  test('other endpoints', async () => {
    const { bi, calls } = make(() => json({ data: {}, meta }));
    await bi.overview({ history: '90d' });
    await bi.benchmarks({ series: false, from: '2026-01-01' });
    await bi.incidents.curated({ provider: 'morpho' });
    await bi.openapi();
    expect(calls.map((c) => c.url)).toEqual([
      'https://bearinginsider.com/api/v1/overview?history=90d',
      'https://bearinginsider.com/api/v1/benchmarks?series=false&from=2026-01-01',
      'https://bearinginsider.com/api/v1/incidents/curated?provider=morpho',
      'https://bearinginsider.com/api/v1/openapi.json',
    ]);
  });
});

describe('envelope and headers', () => {
  test('returns the full { data, meta } envelope', async () => {
    const body = { data: { slug: 'midas-mfone' }, meta: { ...meta, onChainAsOf: null } };
    const { bi } = make(() => json(body));
    const res = await bi.vaults.get('midas-mfone');
    expect(res).toEqual(body as never);
    // type-level: both keys exist and meta carries source and as-of
    const source: string = res.meta.source;
    const asOf: string | null = res.meta.asOf;
    expect([source, asOf]).toEqual(['test', meta.asOf]);
  });

  test('sends x-api-key and user-agent', async () => {
    const { bi, calls } = make(() => json({ data: [], meta: listMeta(0) }), { apiKey: 'k_123' });
    await bi.vaults.list();
    const h = calls[0]?.init.headers as Record<string, string>;
    expect(h['x-api-key']).toBe('k_123');
    expect(h['user-agent']).toBe(`bearinginsider-sdk/${VERSION}`);
    expect(h.accept).toBe('application/json');
  });

  test('omits x-api-key without a key and honours a custom user agent', async () => {
    const { bi, calls } = make(() => json({ data: [], meta: listMeta(0) }), {
      userAgent: 'my-app/1',
    });
    await bi.vaults.list();
    const h = calls[0]?.init.headers as Record<string, string>;
    expect('x-api-key' in h).toBe(false);
    expect(h['user-agent']).toBe('my-app/1');
  });

  test('skips user-agent where a document exists (browsers)', async () => {
    const g = globalThis as Record<string, unknown>;
    g.document = {};
    try {
      const { bi, calls } = make(() => json({ data: [], meta: listMeta(0) }));
      await bi.vaults.list();
      expect(Object.keys(calls[0]?.init.headers ?? {})).not.toContain('user-agent');
    } finally {
      delete g.document;
    }
  });
});

describe('errors', () => {
  test('maps an API error body', async () => {
    const issues = [{ param: 'limit', message: 'too big' }];
    const { bi } = make(() =>
      json(errorBody('invalid_request', 'Bad limit', issues), { status: 400 }),
    );
    const err = await bi.vaults.list({ limit: 9999 }).catch((e) => e);
    expect(err).toBeInstanceOf(BearingInsiderError);
    expect(err.status).toBe(400);
    expect(err.code).toBe('invalid_request');
    expect(err.message).toBe('Bad limit');
    expect(err.issues).toEqual(issues);
    expect(err.requestUrl).toBe('https://bearinginsider.com/api/v1/vaults?limit=9999');
  });

  test('404 is not retried', async () => {
    const { bi, calls } = make(() => json(errorBody('not_found'), { status: 404 }));
    const err = await bi.vaults.get('nope').catch((e) => e);
    expect(err.code).toBe('not_found');
    expect(calls).toHaveLength(1);
  });

  test('non-JSON error bodies still throw a typed error', async () => {
    const { bi } = make(() => new Response('<html>bad gateway</html>', { status: 418 }));
    const err = await bi.vaults.get('x').catch((e) => e);
    expect(err).toBeInstanceOf(BearingInsiderError);
    expect(err.status).toBe(418);
    expect(err.code).toBe('http_418');
  });

  test('invalid JSON on 200 is invalid_response', async () => {
    const { bi } = make(() => new Response('nope', { status: 200 }));
    const err = await bi.overview().catch((e) => e);
    expect(err.code).toBe('invalid_response');
  });

  test('network failure becomes network_error after retries', async () => {
    const { bi, calls } = make(() => {
      throw new TypeError('fetch failed');
    });
    const err = await bi.vaults.list().catch((e) => e);
    expect(err).toBeInstanceOf(BearingInsiderError);
    expect(err.code).toBe('network_error');
    expect(err.status).toBe(0);
    expect(calls).toHaveLength(3);
  });
});

describe('retries', () => {
  test('retries 503 then succeeds', async () => {
    const { bi, calls } = make((_c, n) =>
      n < 2
        ? json(errorBody('unavailable'), { status: 503 })
        : json({ data: [], meta: listMeta(0) }),
    );
    await bi.vaults.list();
    expect(calls).toHaveLength(3);
  });

  test.each([500, 502, 504, 429])('retries %d', async (status) => {
    const { bi, calls } = make((_c, n) =>
      n === 0
        ? json(errorBody('x'), { status, headers: { 'retry-after': '0' } })
        : json({ data: [], meta: listMeta(0) }),
    );
    await bi.vaults.list();
    expect(calls).toHaveLength(2);
  });

  test('gives up after maxRetries and throws the last error', async () => {
    const { bi, calls } = make(() => json(errorBody('internal_error'), { status: 500 }), {
      maxRetries: 1,
    });
    const err = await bi.vaults.list().catch((e) => e);
    expect(err.status).toBe(500);
    expect(calls).toHaveLength(2);
  });

  test('maxRetries 0 means one attempt', async () => {
    const { bi, calls } = make(() => json(errorBody('internal_error'), { status: 500 }), {
      maxRetries: 0,
    });
    await bi.vaults.list().catch(() => {});
    expect(calls).toHaveLength(1);
  });

  test('never retries 400, 401 or 414', async () => {
    for (const status of [400, 401, 414]) {
      const { bi, calls } = make(() => json(errorBody('x'), { status }));
      await bi.vaults.list().catch(() => {});
      expect(calls).toHaveLength(1);
    }
  });

  test('honours retry-after on 429 and exposes it on the error', async () => {
    const started = Date.now();
    const { bi, calls } = make(
      (_c, n) =>
        n === 0
          ? json(errorBody('rate_limited'), { status: 429, headers: { 'retry-after': '1' } })
          : json({ data: [], meta: listMeta(0) }),
      { retryDelayMs: 1 },
    );
    await bi.vaults.list();
    expect(calls).toHaveLength(2);
    expect(Date.now() - started).toBeGreaterThanOrEqual(950);

    const { bi: bi2 } = make(
      () => json(errorBody('rate_limited'), { status: 429, headers: { 'retry-after': '0' } }),
      {
        maxRetries: 0,
      },
    );
    const err = await bi2.vaults.list().catch((e) => e);
    expect(err.retryAfter).toBe(0);
    expect(err.code).toBe('rate_limited');
  });
});

describe('timeout and abort', () => {
  const hang = (call: { init: RequestInit }) =>
    new Promise<Response>((_res, rej) => {
      call.init.signal?.addEventListener('abort', () =>
        rej(new DOMException('aborted', 'AbortError')),
      );
    });

  test('timeout throws code timeout', async () => {
    const { bi, calls } = make(hang, { timeoutMs: 20, maxRetries: 0 });
    const err = await bi.vaults.list().catch((e) => e);
    expect(err).toBeInstanceOf(BearingInsiderError);
    expect(err.code).toBe('timeout');
    expect(calls).toHaveLength(1);
  });

  test('timeouts are retried', async () => {
    const { bi, calls } = make(
      (c, n) => (n === 0 ? hang(c) : json({ data: [], meta: listMeta(0) })),
      {
        timeoutMs: 20,
      },
    );
    await bi.vaults.list();
    expect(calls).toHaveLength(2);
  });

  test('an aborted signal rejects with code aborted and is not retried', async () => {
    const controller = new AbortController();
    const { bi, calls } = make(hang);
    const pending = bi.vaults.list({ signal: controller.signal });
    setTimeout(() => controller.abort(), 10);
    const err = await pending.catch((e) => e);
    expect(err).toBeInstanceOf(BearingInsiderError);
    expect(err.code).toBe('aborted');
    expect(calls).toHaveLength(1);
  });

  test('an already aborted signal never reaches the network body', async () => {
    const controller = new AbortController();
    controller.abort();
    const { bi } = make(hang);
    const err = await bi.vaults.get('x', { signal: controller.signal }).catch((e) => e);
    expect(err.code).toBe('aborted');
  });

  test('abort during backoff stops the retry', async () => {
    const controller = new AbortController();
    const { bi, calls } = make(() =>
      json(errorBody('x'), { status: 503, headers: { 'retry-after': '30' } }),
    );
    const pending = bi.vaults.list({ signal: controller.signal });
    setTimeout(() => controller.abort(), 20);
    const err = await pending.catch((e) => e);
    expect(err.code).toBe('aborted');
    expect(calls).toHaveLength(1);
  });
});

describe('pagination', () => {
  const rows = (from: number, n: number) =>
    Array.from({ length: n }, (_, i) => ({ slug: `v${from + i}` }) as unknown as Vault);

  test('iterate walks every page until total', async () => {
    const { bi, calls } = make((c) => {
      const u = new URL(c.url);
      const offset = Number(u.searchParams.get('offset'));
      const limit = Number(u.searchParams.get('limit'));
      return json({
        data: rows(offset, Math.min(limit, 5 - offset)),
        meta: listMeta(5, offset, limit),
      });
    });
    const slugs: string[] = [];
    for await (const v of bi.vaults.iterate({ provider: 'morpho', limit: 2 })) slugs.push(v.slug);
    expect(slugs).toEqual(['v0', 'v1', 'v2', 'v3', 'v4']);
    expect(calls.map((c) => new URL(c.url).searchParams.get('offset'))).toEqual(['0', '2', '4']);
    expect(new URL(calls[0]?.url ?? '').searchParams.get('provider')).toBe('morpho');
  });

  test('iterate starts at the given offset and stops on an empty page', async () => {
    const { bi, calls } = make((c) => {
      const offset = Number(new URL(c.url).searchParams.get('offset'));
      return json({ data: offset === 3 ? rows(3, 1) : [], meta: listMeta(99, offset) });
    });
    const out: Vault[] = [];
    for await (const v of bi.vaults.iterate({ offset: 3, limit: 2 })) out.push(v);
    expect(out).toHaveLength(1);
    expect(calls).toHaveLength(2);
  });

  test('pages yields whole envelopes and breaking early stops fetching', async () => {
    const { bi, calls } = make((c) => {
      const offset = Number(new URL(c.url).searchParams.get('offset'));
      return json({ data: rows(offset, 2), meta: listMeta(10, offset) });
    });
    for await (const page of bi.vaults.pages({ limit: 2 })) {
      expect(page.meta.total).toBe(10);
      break;
    }
    expect(calls).toHaveLength(1);
  });

  test('events, markets, providers and incidents iterate too', async () => {
    const { bi } = make(() => json({ data: [{ id: 1 }], meta: listMeta(1) }));
    for await (const _ of bi.events.iterate()) void _;
    for await (const _ of bi.markets.iterate()) void _;
    for await (const _ of bi.providers.iterate()) void _;
    for await (const _ of bi.incidents.iterate()) void _;
  });
});
