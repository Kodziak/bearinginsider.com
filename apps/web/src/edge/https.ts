// Plain-HTTP requests to the production host move to HTTPS with the same path and query.
// 308 keeps the method and body, so an API or MCP client posting over http is not turned into a GET.

const HOSTS = new Set(['bearinginsider.com']);

/** Strict-Transport-Security for responses on the production host. One year, apex only. */
export const HSTS = 'max-age=31536000';

const overHttp = (request: Request, url: URL) => {
  if (url.protocol === 'http:') return true;
  if (request.headers.get('x-forwarded-proto') === 'http') return true;
  return /"scheme"\s*:\s*"http"/.test(request.headers.get('cf-visitor') ?? '');
};

/** The redirect for a plain-HTTP request to the production host, or null to serve it. */
export function httpsRedirect(request: Request): Response | null {
  const url = new URL(request.url);
  if (!HOSTS.has(url.hostname) || !overHttp(request, url)) return null;
  url.protocol = 'https:';
  url.port = '';
  return new Response(null, { status: 308, headers: { location: url.toString() } });
}

/** Adds HSTS to an HTTPS response from the production host. */
export function withHsts(request: Request, response: Response): Response {
  if (
    response.status === 101 ||
    !HOSTS.has(new URL(request.url).hostname) ||
    response.headers.has('strict-transport-security')
  )
    return response;
  const out = new Response(response.body, response);
  out.headers.set('strict-transport-security', HSTS);
  return out;
}
