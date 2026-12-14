import { z } from 'zod';
import { API_PUBLIC, SITE_URL } from '@/lib/site';
import {
  cacheable,
  cacheGet,
  cachePut,
  defaultCache,
  fromCache,
  TTL,
  markStale,
  type CacheLike,
} from './cache';
import { checkKey, extractKey } from './keys';
import {
  Breaker,
  BREAKER,
  checkLimit,
  MCP_PUBLIC,
  pathTemplate,
  WINDOW_SECONDS,
  type ApiEnv,
  type LimitClass,
} from './limits';
import { writeUsage } from './usage';

export type { LimitClass } from './limits';

/** Open to every origin: the API is public and read-only; a key is optional. */
export const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, HEAD, OPTIONS',
  'access-control-allow-headers': 'content-type, x-api-key',
  'access-control-expose-headers':
    'retry-after, x-ratelimit-limit, ratelimit-policy, x-cache, x-stale',
  'access-control-max-age': '86400',
} as const;

/** Data moves hourly or daily: five minutes at the edge, a stale copy while it refreshes. */
export const CACHE_CONTROL = 'public, max-age=60, s-maxage=300, stale-while-revalidate=600';

export const docsUrl = (anchor?: string) => `${SITE_URL}/docs/api${anchor ? `#${anchor}` : ''}`;

export interface Meta {
  /** Where the numbers come from, in one line. */
  source: string;
  /** Time of the oldest input the response depends on, ISO. Null when unknown. */
  asOf: string | null;
  generatedAt: string;
  docs: string;
  [extra: string]: unknown;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly issues?: { param: string; message: string }[],
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new ApiError(404, 'not_found', what);

/** Builds `{ data, meta }`. */
export function ok<T>(
  data: T,
  meta: { source: string; asOf: string | null; anchor?: string; [extra: string]: unknown },
): Response {
  const { anchor, ...rest } = meta;
  const body = {
    data,
    meta: { ...rest, generatedAt: new Date().toISOString(), docs: docsUrl(anchor) } as Meta,
  };
  return Response.json(body, { headers: { ...CORS, 'cache-control': CACHE_CONTROL } });
}

function errorResponse(e: ApiError): Response {
  return Response.json(
    { error: { code: e.code, message: e.message, ...(e.issues ? { issues: e.issues } : {}) } },
    {
      status: e.status,
      headers: { ...CORS, 'cache-control': e.status === 404 ? 'public, max-age=60' : 'no-store' },
    },
  );
}

/** Runs a handler and turns thrown ApiErrors into JSON errors. Anything else is a generic 500. */
export async function run(fn: () => Promise<Response>): Promise<Response> {
  if (!API_PUBLIC) return new Response('Not found', { status: 404 });
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ApiError) return errorResponse(e);
    console.error('api error', e);
    return errorResponse(new ApiError(500, 'internal_error', 'Something went wrong on our side.'));
  }
}

/** CORS preflight. The mcp class also answers for POST and the MCP protocol headers. */
/** Routes may also pass it as `export const OPTIONS = options`, so a Request argument means non-mcp. */
export function options(cls?: LimitClass | Request): Response {
  if (cls !== 'mcp') return new Response(null, { status: 204, headers: CORS });
  return new Response(null, {
    status: 204,
    headers: {
      ...CORS,
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers':
        'content-type, x-api-key, accept, authorization, mcp-session-id, mcp-protocol-version, last-event-id',
      'access-control-expose-headers': `${CORS['access-control-expose-headers']}, mcp-session-id`,
    },
  });
}

// --- handle(): the full request pipeline (abuse layers 2, 3, 4, 7 and 8) ---

/** What `handle` needs from the platform. Replaceable in tests. */
export interface Runtime {
  env?: ApiEnv;
  waitUntil?: (p: Promise<unknown>) => void;
  cache?: CacheLike | null;
}

async function platformRuntime(): Promise<Runtime> {
  const cache = defaultCache();
  try {
    const { getCloudflareContext } = await import('@opennextjs/cloudflare');
    const { env, ctx } = getCloudflareContext();
    return {
      env: env as unknown as ApiEnv,
      waitUntil: (p) => ctx.waitUntil(p),
      cache,
    };
  } catch {
    return { cache }; // no Cloudflare context (next start, tests): every layer is skipped
  }
}

let runtimeProvider: () => Promise<Runtime> = platformRuntime;
/** Test hook. */
export function setRuntimeProvider(fn: (() => Promise<Runtime>) | null): void {
  runtimeProvider = fn ?? platformRuntime;
}

/** Isolate-local circuit breaker (see limits.ts). */
export const breaker = new Breaker();

function jsonError(status: number, code: string, message: string, headers: HeadersInit = {}) {
  return Response.json(
    { error: { code, message } },
    { status, headers: { ...CORS, 'cache-control': 'no-store', ...headers } },
  );
}

function withHeaders(res: Response, extra: Record<string, string>): Response {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(extra)) out.headers.set(k, v);
  return out;
}

/**
 * The one entry point for public routes: flag, method, optional key, rate limit, edge cache,
 * circuit breaker, usage. The order matters: the cheapest refusal comes first, and a cache hit
 * still passes the rate limit.
 */
export async function handle(
  req: Request,
  cls: LimitClass,
  fn: () => Promise<Response>,
): Promise<Response> {
  if (!(cls === 'mcp' ? MCP_PUBLIC : API_PUBLIC)) return new Response('Not found', { status: 404 });

  const started = Date.now();
  const method = req.method.toUpperCase();
  const allowed = cls === 'mcp' ? ['GET', 'HEAD', 'OPTIONS', 'POST'] : ['GET', 'HEAD', 'OPTIONS'];
  if (!allowed.includes(method)) {
    return jsonError(405, 'method_not_allowed', `Use ${allowed.join(', ')}.`, {
      allow: allowed.join(', '),
    });
  }
  if (method === 'OPTIONS') return options(cls);

  const rt = await runtimeProvider();
  const url = new URL(req.url);
  const state = { limit: 0, limited: false, keyName: '' };

  const finish = (res: Response, extra: Record<string, string> = {}): Response => {
    const out = withHeaders(res, {
      ...(state.limit ? { 'x-ratelimit-limit': String(state.limit) } : {}),
      ...extra,
    });
    writeUsage(rt.env?.API_USAGE, {
      path: pathTemplate(url.pathname),
      cls,
      status: out.status,
      country: req.headers.get('cf-ipcountry') ?? '',
      keyName: state.keyName,
      durationMs: Date.now() - started,
      limited: state.limited,
    });
    return out;
  };

  // Optional key.
  const key = await checkKey(rt.env?.NEXT_INC_CACHE_KV, extractKey(req));
  if (key.kind === 'invalid') {
    return finish(jsonError(401, 'invalid_key', 'The API key is unknown or revoked.'));
  }
  const keyed = key.kind === 'valid';
  if (keyed) state.keyName = key.name;

  // Rate limit, before the cache lookup.
  const ip = req.headers.get('cf-connecting-ip');
  const lim = await checkLimit(rt.env, cls, keyed, keyed ? `k:${key.hash}` : ip);
  state.limit = lim.limit;
  if (lim.limited) {
    state.limited = true;
    return finish(
      jsonError(
        429,
        'rate_limited',
        `Over ${lim.limit} requests per minute. Retry in ${WINDOW_SECONDS} seconds.`,
        {
          'retry-after': String(WINDOW_SECONDS),
          'ratelimit-policy': `${lim.limit};w=${WINDOW_SECONDS}`,
        },
      ),
    );
  }

  const cache = method === 'GET' && cls !== 'mcp' ? (rt.cache ?? null) : null;
  let cached = null as Awaited<ReturnType<typeof cacheGet>>;
  if (cache) {
    try {
      cached = await cacheGet(cache, req.url);
    } catch (e) {
      console.error('cache read failed', e);
    }
    if (cached?.fresh) return finish(fromCache(cached.response), { 'x-cache': 'HIT' });
  }

  // Circuit breaker: while open, only stale copies are served. The OpenAPI document never touches
  // the data store, so it is exempt.
  if (!url.pathname.endsWith('/openapi.json') && breaker.isOpen()) {
    if (cached) return finish(await markStale(cached.response), { 'x-cache': 'HIT' });
    return finish(
      jsonError(503, 'unavailable', 'The data store is recovering. Try again shortly.', {
        'retry-after': '30',
      }),
    );
  }

  let res: Response;
  const t0 = Date.now();
  try {
    res = await fn();
  } catch (e) {
    if (e instanceof ApiError && e.status < 500) {
      res = errorResponse(e);
    } else {
      console.error('api error', e);
      breaker.failure();
      res = errorResponse(new ApiError(500, 'internal_error', 'Something went wrong on our side.'));
    }
  }
  if (Date.now() - t0 > BREAKER.slowMs) breaker.failure();

  if (cache && TTL[cls] > 0 && cacheable(res)) {
    const write = cachePut(cache, req.url, res, cls).catch((e) =>
      console.error('cache write failed', e),
    );
    rt.waitUntil?.(write);
    if (!rt.waitUntil) await write;
  }
  return finish(res, cache ? { 'x-cache': 'MISS' } : {});
}

/** Validates the query string. Unknown parameters are ignored; invalid ones give a 400. */
export function parseQuery<S extends z.ZodType>(schema: S, req: Request): z.output<S> {
  const raw: Record<string, string> = {};
  for (const [k, v] of new URL(req.url).searchParams) if (v !== '') raw[k] = v;
  const r = schema.safeParse(raw);
  if (r.success) return r.data;
  const issues = r.error.issues.map((i) => ({
    param: i.path.join('.') || 'query',
    message: i.message,
  }));
  throw new ApiError(
    400,
    'invalid_request',
    issues.map((i) => `${i.param}: ${i.message}`).join('; '),
    issues,
  );
}

/** A finite number from a query string. */
export const qNumber = z.coerce.number().finite();
/** A page size or offset. */
export const qInt = (min: number, max: number) => z.coerce.number().int().min(min).max(max);
/** YYYY-MM-DD or a full ISO time, parsed to epoch ms. */
export const qTime = z
  .string()
  .refine((s) => !Number.isNaN(Date.parse(s)), 'must be an ISO date (2026-12-01) or time')
  .transform((s) => Date.parse(s));

/** Number rounded to `digits`, null for missing or non-finite values. */
export const round = (v: number | null | undefined, digits: number) =>
  v === null || v === undefined || !Number.isFinite(v) ? null : Number(v.toFixed(digits));

/** Finite number or null (JSON cannot carry NaN or Infinity). */
export const fin = (v: number | null | undefined) =>
  v === null || v === undefined || !Number.isFinite(v) ? null : v;

export const isoTime = (ms: number | null | undefined) =>
  ms === null || ms === undefined || !Number.isFinite(ms) ? null : new Date(ms).toISOString();

/** UTC day, YYYY-MM-DD. */
export const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Oldest of several ISO times, null when none. */
export const oldest = (times: (string | null | undefined)[]): string | null =>
  times.filter((t): t is string => !!t).toSorted()[0] ?? null;

/** Applies offset and limit and reports the totals. */
export function page<T>(items: T[], limit: number | undefined, offset: number) {
  const end = limit === undefined ? undefined : offset + limit;
  return { items: items.slice(offset, end), total: items.length, limit: limit ?? null, offset };
}
