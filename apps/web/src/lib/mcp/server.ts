import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { METHODOLOGY_VERSION } from '@bearing/core';
import {
  formatToolText,
  SERVER_INSTRUCTIONS,
  TOOLS,
  type Envelope,
  type ToolDef,
} from '@bearing/core/mcp';
import { z } from 'zod';
import { llmsFullTxt } from '@/lib/api/llms';
import { OPENAPI } from '@/lib/api/openapi';
import { SITE_URL } from '@/lib/site';
import { callApi, ToolApiError, type ApiEnvelope } from './api';
import { runSearch } from './search';

export const MCP_SERVER_NAME = 'bearinginsider';
export const MCP_SERVER_VERSION = '0.1.0';
/** POST bodies are small JSON-RPC messages. */
export const MAX_BODY_BYTES = 64 * 1024;

const oldest = (times: unknown[]): string | null =>
  times.filter((t): t is string => typeof t === 'string').toSorted()[0] ?? null;

const union = (lists: unknown[]): string[] => [
  ...new Set(lists.flatMap((l) => (Array.isArray(l) ? (l as string[]) : []))),
];

/** Runs the API calls behind a tool and returns one envelope. */
async function runTool(tool: ToolDef, args: Record<string, unknown>): Promise<ApiEnvelope> {
  if (tool.name === 'search') return runSearch(args as Parameters<typeof runSearch>[0]);
  const calls = await Promise.all(tool.requests(args as never).map(callApi));
  if (calls.length === 1) return calls[0]!;
  // A tool over several calls (compare_vaults): one data array, the oldest as-of.
  return {
    data: calls.map((c) => c.data),
    meta: {
      source: calls[0]!.meta.source,
      asOf: oldest(calls.map((c) => c.meta.asOf)),
      generatedAt: new Date().toISOString(),
      docs: calls[0]!.meta.docs,
      attribution: union(calls.map((c) => c.meta.attribution)),
      withheld: union(calls.map((c) => c.meta.withheld)),
      count: calls.length,
    },
  };
}

function toolError(e: unknown): CallToolResult {
  if (e instanceof ToolApiError) {
    return { isError: true, content: [{ type: 'text', text: `Error (${e.code}): ${e.message}` }] };
  }
  console.error('mcp tool error', e);
  return {
    isError: true,
    content: [{ type: 'text', text: 'Error (internal_error): Something went wrong on our side.' }],
  };
}

const userText = (text: string) => ({
  messages: [{ role: 'user' as const, content: { type: 'text' as const, text } }],
});

/** One server per request: the transport is stateless and cannot be shared. */
export function createMcpServer(): McpServer {
  const server = new McpServer(
    { name: MCP_SERVER_NAME, title: 'BearingInsider', version: MCP_SERVER_VERSION },
    { instructions: SERVER_INSTRUCTIONS },
  );

  for (const tool of TOOLS as unknown as readonly ToolDef[]) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        outputSchema: tool.outputSchema as z.ZodObject,
        annotations: tool.annotations,
      },
      async (args: Record<string, unknown>): Promise<CallToolResult> => {
        try {
          const result = await runTool(tool, args);
          return {
            content: [{ type: 'text', text: formatToolText(tool.name, result as Envelope) }],
            structuredContent: result as unknown as Record<string, unknown>,
          };
        } catch (e) {
          return toolError(e);
        }
      },
    );
  }

  server.registerPrompt(
    'due_diligence',
    {
      title: 'Due diligence on a vault',
      description:
        'Collect the tracked facts on one vault: yield, flows, returns, access, contracts, incidents. Facts only, no verdict.',
      argsSchema: { slug: z.string().describe('Vault slug, for example midas-mfone.') },
    },
    ({ slug }) =>
      userText(
        `Prepare a facts-only due-diligence file on the vault "${slug}" with the BearingInsider tools.

1. get_vault for "${slug}": provider, curator, category, TVL, the yield split (base, incentives, total), access and contracts.
2. get_vault_returns: realised returns against the SOFR benchmark where it exists.
3. get_vault_history with metric price (and tvl or flows when available): how the series moved.
4. list_events and list_incidents with slug "${slug}": detected events and documented incidents.
5. get_benchmarks: the 3-month T-bill rate for context.

Write it in sections (what it is, size and flows, yield and where it comes from, returns, access and contracts, incidents and events, what is unknown). Quote every number with its source and as-of from the result. Rates are fractions in the data; write them as percentages. Say "unknown" for null values. Do not rate, score or recommend, and do not say the product is safe or unsafe. End with the vault page link ${SITE_URL}/vaults/${slug}.`,
      ),
  );

  server.registerPrompt(
    'yields_above_tbill',
    {
      title: 'Compare yields above the T-bill',
      description:
        'List tracked products whose net APY is above the 3-month T-bill rate, with the gap, as plain facts.',
      argsSchema: {
        category: z
          .string()
          .optional()
          .describe('Category filter, for example tbill, private-credit, basis, lending.'),
        minTvl: z.string().optional().describe('Minimum TVL in USD, for example 1000000.'),
      },
    },
    ({ category, minTvl }) =>
      userText(
        `Show which tracked products yield more than the 3-month T-bill, using the BearingInsider tools.

1. get_benchmarks (series false): note the T-bill APY and its date.
2. list_vaults${category ? ` with category "${category}"` : ''}${minTvl ? ` and minTvl ${minTvl}` : ''}, sort apy, order desc, limit 50.
3. Keep the rows whose netApy is above the T-bill APY. For each give name, provider, category, TVL, net APY and the gap in percentage points. Skip rows where netApy or TVL is unknown, and say how many you skipped.

Quote the source and as-of of both calls. Net APY is measured differently by product (see apySource), so the gap is not like for like: say that, and that a higher yield comes with different risks the data does not rate. Do not call any product the best, safe or recommended. Link each product to ${SITE_URL}/vaults/<slug>.`,
      ),
  );

  server.registerResource(
    'methodology',
    'bearinginsider://methodology',
    {
      title: 'Methodology: metric dictionary',
      description: `Every metric with its definition, formula, sources and caveats. Methodology version ${METHODOLOGY_VERSION}.`,
      mimeType: 'text/plain',
    },
    (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/plain', text: llmsFullTxt() }] }),
  );
  server.registerResource(
    'openapi',
    'bearinginsider://openapi.json',
    {
      title: 'OpenAPI 3.1 description of the JSON API',
      description: 'Machine-readable description of /api/v1, the API behind these tools.',
      mimeType: 'application/json',
    },
    (uri) => ({
      contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(OPENAPI) }],
    }),
  );

  return server;
}

const jsonError = (status: number, code: number, message: string) =>
  Response.json({ jsonrpc: '2.0', error: { code, message }, id: null }, { status });

/** Handles one MCP POST in stateless, JSON-response mode. */
export async function handleMcpPost(req: Request): Promise<Response> {
  const declared = Number(req.headers.get('content-length') ?? 0);
  if (declared > MAX_BODY_BYTES) return jsonError(413, -32000, 'Request body too large.');
  const body = await req.text();
  if (new TextEncoder().encode(body).length > MAX_BODY_BYTES) {
    return jsonError(413, -32000, 'Request body too large.');
  }
  // Clients differ on Accept; the transport wants both types. Tolerate a bare application/json.
  const headers = new Headers(req.headers);
  headers.delete('content-length');
  const accept = headers.get('accept') ?? '';
  if (!accept.includes('application/json') || !accept.includes('text/event-stream')) {
    headers.set('accept', 'application/json, text/event-stream');
  }
  // A plain Request: the one handed in may be a framework subclass.
  const plain = new Request(req.url, { method: 'POST', headers, body });

  const server = createMcpServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    enableJsonResponse: true,
    maxRequestBodySize: MAX_BODY_BYTES,
  });
  await server.connect(transport);
  try {
    return await transport.handleRequest(plain);
  } finally {
    // The response body is already built in JSON mode.
    void server.close();
  }
}
