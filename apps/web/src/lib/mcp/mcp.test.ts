import { beforeAll, describe, expect, mock, test } from 'bun:test';
import { TOOLS, TOOL_NAMES, formatToolText } from '@bearing/core/mcp';
import { SAMPLES } from '@/lib/api/samples';

/**
 * In-process protocol test: Requests go straight into the /mcp route handler. The data layer needs
 * a request scope and the database, so the API calls are answered from the contract fixtures
 * (lib/api/samples.ts). Live check against a running dev server (reads the real database):
 *
 *   MCP_TEST_URL=http://localhost:3000/mcp bun test src/lib/mcp   (API_PUBLIC must be on)
 *   Add MCP_TEST_STRICT=1 to also parse live answers against the full API response schemas.
 */
mock.module('server-only', () => ({}));
import * as site from '@/lib/site';
mock.module('@/lib/site', () => ({ ...site, API_PUBLIC: true }));

const real = await import('@/lib/mcp/api');

const SAMPLE_KEY: [RegExp, string][] = [
  [/^\/api\/v1\/vaults$/, '/api/v1/vaults'],
  [/^\/api\/v1\/vaults\/[^/]+$/, '/api/v1/vaults/{slug}'],
  [/^\/api\/v1\/vaults\/[^/]+\/history$/, '/api/v1/vaults/{slug}/history'],
  [/^\/api\/v1\/vaults\/[^/]+\/returns$/, '/api/v1/vaults/{slug}/returns'],
  [/^\/api\/v1\/markets$/, '/api/v1/markets'],
  [/^\/api\/v1\/markets\/[^/]+$/, '/api/v1/markets/{id}'],
  [/^\/api\/v1\/events$/, '/api/v1/events'],
  [/^\/api\/v1\/incidents\/curated$/, '/api/v1/incidents/curated'],
  [/^\/api\/v1\/overview$/, '/api/v1/overview'],
  [/^\/api\/v1\/benchmarks$/, '/api/v1/benchmarks'],
];

const calls: { path: string; query: Record<string, string> }[] = [];
mock.module('@/lib/mcp/api', () => ({
  ...real,
  callApi: async (r: { path: string; query: Record<string, string> }) => {
    calls.push(r);
    if (r.path.includes('no-such-vault')) {
      throw new real.ToolApiError(404, 'not_found', 'No tracked vault with slug "no-such-vault".');
    }
    const key = SAMPLE_KEY.find(([re]) => re.test(r.path))?.[1];
    if (!key) throw new real.ToolApiError(404, 'not_found', `No route for ${r.path}`);
    return JSON.parse(SAMPLES[key]!.json);
  },
}));
mock.module('@/lib/mcp/search', () => ({
  runSearch: async (a: { query: string }) => ({
    data: [
      {
        kind: 'vault',
        name: 'mFONE',
        id: 'midas-mfone',
        url: 'https://bearinginsider.com/vaults/midas-mfone',
      },
    ],
    meta: {
      source: 'index',
      asOf: '2026-12-08T10:00:00.000Z',
      generatedAt: '2026-12-08T10:00:01.000Z',
      docs: 'https://bearinginsider.com/docs/api',
      attribution: ['Data: BearingInsider, https://bearinginsider.com'],
      withheld: [],
      query: a.query,
      total: 1,
    },
  }),
}));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
type Rpc = (method: string, params?: unknown) => Promise<{ result?: Json; error?: Json }>;

let route: { POST: Json; GET: Json; DELETE: Json; OPTIONS: Json };
beforeAll(async () => {
  route = (await import('@/app/mcp/route')) as never;
});

let nextId = 1;
const body = (method: string, params?: unknown) =>
  JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params });
const HEADERS = {
  'content-type': 'application/json',
  accept: 'application/json, text/event-stream',
};

const inProcess: Rpc = async (method, params) => {
  const res = await route.POST(
    new Request('http://localhost/mcp', {
      method: 'POST',
      headers: HEADERS,
      body: body(method, params),
    }),
  );
  expect(res.status).toBe(200);
  return res.json();
};

const live: Rpc = async (method, params) => {
  const res = await fetch(process.env.MCP_TEST_URL!, {
    method: 'POST',
    headers: HEADERS,
    body: body(method, params),
  });
  expect(res.status).toBe(200);
  return res.json();
};

/** Arguments that satisfy every input schema. */
const ARGS: Record<string, Record<string, unknown>> = {
  search: { query: 'mfone', limit: 5 },
  list_vaults: { provider: 'midas', sort: 'tvl', limit: 2 },
  get_vault: { slug: 'midas-mfone' },
  get_vault_history: { slug: 'midas-mfone', metric: 'price' },
  get_vault_returns: { slug: 'midas-mfone' },
  compare_vaults: { slugs: ['midas-mfone', 'midas-mf-one'] },
  list_markets: { limit: 2 },
  get_market: { id: '1:0x0000000000000000000000000000000000000000000000000000000000000000' },
  list_events: { limit: 2 },
  list_incidents: { limit: 2 },
  get_overview: {},
  get_benchmarks: { series: false },
};

function suite(rpc: Rpc, isLive: boolean) {
  const call = async (name: string, args: Record<string, unknown>) =>
    (await rpc('tools/call', { name, arguments: args })).result;

  test('initialize', async () => {
    const { result } = await rpc('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    });
    expect(result.serverInfo.name).toBe('bearinginsider');
    expect(result.serverInfo.version).toBeTruthy();
    expect(result.capabilities.tools).toBeDefined();
    expect(result.instructions).toContain('fractions');
    expect(result.instructions).toContain('null means unknown');
    expect(result.instructions).toContain('https://bearinginsider.com/vaults/<slug>');
  });

  test('tools/list: 12 tools with input and output schemas, read-only', async () => {
    const { result } = await rpc('tools/list');
    const names = result.tools.map((t: { name: string }) => t.name);
    expect(names.toSorted()).toEqual([...TOOL_NAMES].toSorted());
    expect(names).toHaveLength(12);
    for (const t of result.tools) {
      expect(t.description.length).toBeGreaterThan(80);
      expect(t.description).toContain('fractions');
      // Descriptions state what a tool returns: no instructions to the model, no other tool names.
      const text = JSON.stringify([t.description, t.inputSchema]);
      expect(text).not.toMatch(
        /\b(search|list_vaults|get_vault|compare_vaults|list_markets|get_market|list_events|list_incidents|get_overview|get_benchmarks|get_vault_history|get_vault_returns)\b/,
      );
      expect(text).not.toMatch(/\b(should|must|cite|quote|do not|never)\b/i);
      expect(t.inputSchema.type).toBe('object');
      expect(t.outputSchema.type).toBe('object');
      expect(Object.keys(t.outputSchema.properties)).toEqual(['data', 'meta']);
      expect(t.annotations.readOnlyHint).toBe(true);
      expect(t.annotations.openWorldHint).toBe(false);
    }
    // Light schemas keep the list small: every client loads it.
    expect(JSON.stringify(result).length).toBeLessThan(60_000);
  });

  test('prompts and resources', async () => {
    const prompts = (await rpc('prompts/list')).result.prompts.map((p: { name: string }) => p.name);
    expect(prompts.toSorted()).toEqual(['due_diligence', 'yields_above_tbill']);
    const p = await rpc('prompts/get', {
      name: 'due_diligence',
      arguments: { slug: 'midas-mfone' },
    });
    expect(p.result.messages[0].content.text).toContain('midas-mfone');
    const y = await rpc('prompts/get', {
      name: 'yields_above_tbill',
      arguments: { category: 'tbill', minTvl: '1000000' },
    });
    expect(y.result.messages[0].content.text).toContain('minTvl 1000000');
    const uris = (await rpc('resources/list')).result.resources.map((r: { uri: string }) => r.uri);
    expect(uris).toContain('bearinginsider://methodology');
    expect(uris).toContain('bearinginsider://openapi.json');
    const o = await rpc('resources/read', { uri: 'bearinginsider://openapi.json' });
    expect(JSON.parse(o.result.contents[0].text).openapi).toStartWith('3.1');
    const m = await rpc('resources/read', { uri: 'bearinginsider://methodology' });
    expect(m.result.contents[0].text.length).toBeGreaterThan(1000);
  });

  for (const tool of TOOLS) {
    test(`tool ${tool.name}`, async () => {
      const r = await call(tool.name, isLive ? liveArgs[tool.name]!() : ARGS[tool.name]!);
      if (r.isError) throw new Error(r.content[0].text);
      const text: string = r.content[0].text;
      expect(text).toContain('Source:');
      expect(text).toContain('As of:');
      expect(text).toContain('Facts only');
      expect(r.structuredContent.meta.source).toBeTruthy();
      expect(r.structuredContent.data).toBeDefined();
      // The text is a pure function of the envelope. Live data must fit the full API schema (the
      // fixtures are checked by lib/api/contract.test.ts).
      expect(formatToolText(tool.name, r.structuredContent)).toBe(text);
      if (
        isLive &&
        process.env.MCP_TEST_STRICT &&
        tool.name !== 'search' &&
        tool.name !== 'compare_vaults'
      ) {
        const parsed = tool.fullOutputSchema.safeParse(r.structuredContent);
        if (!parsed.success) throw new Error(JSON.stringify(parsed.error.issues.slice(0, 3)));
      }
      if (tool.name.startsWith('list_') && tool.name !== 'list_events') {
        expect(text).toMatch(/Showing \d+ of \d+/);
      }
    });
  }

  test('errors become isError results with the API message', async () => {
    const r = await call('get_vault', { slug: 'no-such-vault' });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain('No tracked vault');
  });

  test('invalid arguments are refused', async () => {
    const one = await rpc('tools/call', { name: 'compare_vaults', arguments: { slugs: ['a'] } });
    expect(one.result?.isError ?? one.error).toBeTruthy();
    const bad = await rpc('tools/call', { name: 'list_vaults', arguments: { limit: 100000 } });
    expect(bad.result?.isError ?? bad.error).toBeTruthy();
  });
}

// Slugs and ids of the live database, found by the first calls.
const found = { slug: '', slug2: '', market: '' };
const liveArgs: Record<string, () => Record<string, unknown>> = {
  search: () => ({ query: found.slug.split('-').pop(), limit: 5 }),
  list_vaults: () => ({ sort: 'tvl', limit: 5 }),
  get_vault: () => ({ slug: found.slug }),
  get_vault_history: () => ({ slug: found.slug }),
  get_vault_returns: () => ({ slug: found.slug }),
  compare_vaults: () => ({ slugs: [found.slug, found.slug2] }),
  list_markets: () => ({ limit: 3 }),
  get_market: () => ({ id: found.market }),
  list_events: () => ({ limit: 5 }),
  list_incidents: () => ({ limit: 5 }),
  get_overview: () => ({}),
  get_benchmarks: () => ({}),
};

describe('in-process (fixtures)', () => {
  suite(inProcess, false);

  test('tool arguments become API queries', async () => {
    calls.length = 0;
    await inProcess('tools/call', {
      name: 'list_vaults',
      arguments: { provider: 'midas', minTvl: 1000, chain: 1, limit: 3 },
    });
    expect(calls[0]!.path).toBe('/api/v1/vaults');
    expect(calls[0]!.query).toMatchObject({
      provider: 'midas',
      minTvl: '1000',
      chain: '1',
      limit: '3',
    });
    calls.length = 0;
    await inProcess('tools/call', {
      name: 'get_vault_history',
      arguments: { slug: 'a b', from: '2026-01-01' },
    });
    expect(calls[0]!.path).toBe('/api/v1/vaults/a%20b/history');
    expect(calls[0]!.query.from).toBe('2026-01-01');
  });

  test('GET and DELETE answer 405, OPTIONS answers the preflight, a bare Accept is tolerated', async () => {
    expect((await route.GET(new Request('http://localhost/mcp'))).status).toBe(405);
    expect(
      (await route.DELETE(new Request('http://localhost/mcp', { method: 'DELETE' }))).status,
    ).toBe(405);
    const pre = route.OPTIONS();
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-methods')).toContain('POST');
    const res = await route.POST(
      new Request('http://localhost/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: body('ping'),
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
  });

  test('a notification gets 202 and no body', async () => {
    const res = await route.POST(
      new Request('http://localhost/mcp', {
        method: 'POST',
        headers: HEADERS,
        body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      }),
    );
    expect(res.status).toBe(202);
  });

  test('an oversized body is refused with 413', async () => {
    const res = await route.POST(
      new Request('http://localhost/mcp', {
        method: 'POST',
        headers: HEADERS,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'ping',
          params: { x: 'a'.repeat(70_000) },
        }),
      }),
    );
    expect(res.status).toBe(413);
  });
});

describe.skipIf(!process.env.MCP_TEST_URL)('live dev server (real database)', () => {
  test('find a vault and a market', async () => {
    const v = (
      await live('tools/call', { name: 'list_vaults', arguments: { sort: 'tvl', limit: 5 } })
    ).result;
    found.slug = v.structuredContent.data[0].slug;
    found.slug2 = v.structuredContent.data[1].slug;
    const m = (await live('tools/call', { name: 'list_markets', arguments: { limit: 3 } })).result;
    found.market = m.structuredContent.data[0].id;
    expect(found.slug).toBeTruthy();
  });
  suite(live, true);
});
