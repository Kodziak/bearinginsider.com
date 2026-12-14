import type { ToolRequest } from '@bearing/core/mcp';
import { GET as benchmarksGET } from '@/app/api/v1/benchmarks/route';
import { GET as eventsGET } from '@/app/api/v1/events/route';
import { GET as incidentsGET } from '@/app/api/v1/incidents/curated/route';
import { GET as marketGET } from '@/app/api/v1/markets/[id]/route';
import { GET as marketsGET } from '@/app/api/v1/markets/route';
import { GET as overviewGET } from '@/app/api/v1/overview/route';
import { GET as historyGET } from '@/app/api/v1/vaults/[slug]/history/route';
import { GET as returnsGET } from '@/app/api/v1/vaults/[slug]/returns/route';
import { GET as vaultGET } from '@/app/api/v1/vaults/[slug]/route';
import { GET as vaultsGET } from '@/app/api/v1/vaults/route';
import { SITE_URL } from '@/lib/site';

/** What a tool call gets back: the API envelope. */
export interface ApiEnvelope {
  data: unknown;
  meta: Record<string, unknown> & { source?: string; asOf?: string | null };
}

/** An API error, as the route answers it. */
export class ToolApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

type Handler = (req: Request, param?: string) => Response | Promise<Response>;

/** Path of a public API route to its handler. Params are the decoded last segment. */
const ROUTES: { re: RegExp; handler: Handler }[] = [
  { re: /^\/api\/v1\/vaults$/, handler: (r) => vaultsGET(r) },
  {
    re: /^\/api\/v1\/vaults\/([^/]+)$/,
    handler: (r, slug) => vaultGET(r, { params: Promise.resolve({ slug: slug! }) }),
  },
  {
    re: /^\/api\/v1\/vaults\/([^/]+)\/history$/,
    handler: (r, slug) => historyGET(r, { params: Promise.resolve({ slug: slug! }) }),
  },
  {
    re: /^\/api\/v1\/vaults\/([^/]+)\/returns$/,
    handler: (r, slug) => returnsGET(r, { params: Promise.resolve({ slug: slug! }) }),
  },
  { re: /^\/api\/v1\/markets$/, handler: (r) => marketsGET(r) },
  {
    re: /^\/api\/v1\/markets\/([^/]+)$/,
    // The route decodes the id itself.
    handler: (r, id) => marketGET(r, { params: Promise.resolve({ id: encodeURIComponent(id!) }) }),
  },
  { re: /^\/api\/v1\/events$/, handler: (r) => eventsGET(r) },
  { re: /^\/api\/v1\/incidents\/curated$/, handler: (r) => incidentsGET(r) },
  { re: /^\/api\/v1\/overview$/, handler: (r) => overviewGET(r) },
  { re: /^\/api\/v1\/benchmarks$/, handler: (r) => benchmarksGET(r) },
];

/**
 * Runs one API call in-process: the route's own GET with a synthetic Request, so the data comes
 * from exactly the code the public API runs (same builders, same edge cache, same breaker). The
 * request has no client IP, so the per-IP API limits do not count it again; /mcp has its own.
 */
export async function callApi(r: ToolRequest): Promise<ApiEnvelope> {
  const url = new URL(r.path, SITE_URL);
  for (const [k, v] of Object.entries(r.query)) url.searchParams.set(k, v);
  const route = ROUTES.map((x) => ({ x, m: url.pathname.match(x.re) })).find((c) => c.m);
  if (!route?.m) throw new ToolApiError(404, 'not_found', `No route for ${url.pathname}.`);
  const param = route.m[1] === undefined ? undefined : decodeURIComponent(route.m[1]);
  const req = new Request(url, {
    headers: { accept: 'application/json', 'user-agent': 'bearinginsider-mcp' },
  });
  const res = await route.x.handler(req, param);
  if (res.ok) return (await res.json()) as ApiEnvelope;
  let code = 'internal_error';
  let message = `The data service answered ${res.status}.`;
  try {
    const body = (await res.json()) as { error?: { code?: string; message?: string } };
    if (body.error) {
      code = body.error.code ?? code;
      message = body.error.message ?? message;
    }
  } catch {
    if (res.status === 404) message = 'Not found.';
  }
  throw new ToolApiError(res.status, code, message);
}
