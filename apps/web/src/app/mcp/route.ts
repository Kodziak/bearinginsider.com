import { CORS, handle, options } from '@/lib/api/http';
import { handleMcpPost } from '@/lib/mcp/server';

/**
 * The MCP endpoint: Streamable HTTP, stateless, JSON responses. Same pipeline as the API
 * (`handle`: flag, optional key, rate limit, usage). Answers 404 until MCP_PUBLIC is on.
 */

export const OPTIONS = () => options('mcp');

const MCP_CORS = options('mcp').headers;

function withCors(res: Response): Response {
  const out = new Response(res.body, res);
  for (const [k, v] of new Headers(MCP_CORS)) out.headers.set(k, v);
  out.headers.set('cache-control', 'no-store');
  return out;
}

const notSupported = (allow: string) =>
  Response.json(
    {
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'This server is stateless: it has no server-initiated stream. Use POST.',
      },
      id: null,
    },
    { status: 405, headers: { ...CORS, allow, 'cache-control': 'no-store' } },
  );

export function POST(req: Request) {
  return handle(req, 'mcp', async () => withCors(await handleMcpPost(req)));
}

/** No SSE stream and no sessions. */
export function GET(req: Request) {
  return handle(req, 'mcp', async () => notSupported('POST, OPTIONS'));
}

/** Stateless: there is no session to end. */
export function DELETE(req: Request) {
  return handle(req, 'mcp', async () => notSupported('POST, OPTIONS'));
}
