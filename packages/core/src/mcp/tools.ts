import { z } from 'zod';
import {
  baseMeta,
  listMetaFields,
  BenchmarksResponse,
  CATEGORY_IDS,
  COMPARE_MAX,
  CuratedListResponse,
  DENOMINATIONS,
  envelope,
  EventListResponse,
  HISTORY_MAX_DAYS,
  HISTORY_METRICS,
  MARKET_SORTS,
  MARKET_PROTOCOLS,
  MarketListResponse,
  MarketResponse,
  OverviewResponse,
  PROVIDER_IDS,
  VaultDetail,
  VaultHistoryResponse,
  VaultListResponse,
  VaultResponse,
  VaultReturnsResponse,
} from '../api';

/**
 * Tool definitions of the BearingInsider MCP server. Pure data and zod: no web-app imports, so
 * the remote server (apps/web) and a later stdio package share them.
 *
 * Every tool but `search` maps to one or more calls of the public JSON API: `requests(args)`
 * names them. The remote server calls the route handlers in-process; a stdio client would fetch
 * the same paths over HTTP. Parameters mirror the API query parameters (docs/API-CONTRACT.md).
 */

/** Rows a list tool returns when `limit` is not given. Smaller than the API default (50): the answer goes into a model's context. */
export const MCP_LIST_DEFAULT = 20;
/** Most rows one list tool call may ask for. */
export const MCP_LIST_MAX = 100;

export interface ToolRequest {
  /** Path under the site origin, for example /api/v1/vaults. Path parameters are URL-encoded. */
  path: string;
  /** Query parameters, values already strings. */
  query: Record<string, string>;
}

export interface ToolAnnotations {
  readOnlyHint: true;
  idempotentHint: true;
  destructiveHint: false;
  openWorldHint: false;
}

export interface ToolDef<S extends z.ZodRawShape = z.ZodRawShape> {
  name: string;
  title: string;
  description: string;
  /** Raw zod shape: the SDK wraps it in an object schema. */
  inputSchema: S;
  /**
   * `{ data, meta }`, as the API answers. A light shape: it names the fields and says which
   * OpenAPI schema `data` follows, but does not inline it (the full schemas are ~170 KB for 12
   * tools, too much for every client's context).
   */
  outputSchema: z.ZodType;
  /** The full response schema (the same as the API's), for tests and stdio validation. */
  fullOutputSchema: z.ZodType;
  annotations: ToolAnnotations;
  /** The API calls behind the tool. Empty for `search`, which the server runs itself. */
  requests: (args: z.output<z.ZodObject<S>>) => ToolRequest[];
}

const annotations: ToolAnnotations = {
  readOnlyHint: true,
  idempotentHint: true,
  destructiveHint: false,
  openWorldHint: false,
};

const defineTool = <S extends z.ZodRawShape>(
  def: Omit<ToolDef<S>, 'annotations' | 'outputSchema' | 'fullOutputSchema'> & {
    output: z.ZodType;
    full: z.ZodType;
  },
): ToolDef<S> => {
  const { output, full, ...rest } = def;
  return { ...rest, outputSchema: output, fullOutputSchema: full, annotations };
};

const OPENAPI_NOTE =
  'See the openapi.json resource (bearinginsider://openapi.json) for every field.';
const items = (schema: string) =>
  z.array(z.looseObject({})).describe(`List of ${schema} objects. ${OPENAPI_NOTE}`);
const item = (schema: string) =>
  z.looseObject({}).describe(`One ${schema} object. ${OPENAPI_NOTE}`);
/** Meta is loose, and the later-added attribution and withheld are optional here so an older builder never fails a call. */
const light = (data: z.ZodType, meta: Record<string, z.ZodType> = baseMeta) =>
  z.object({
    data,
    meta: z.looseObject(
      Object.fromEntries(
        Object.entries(meta).map(([k, v]) =>
          k === 'attribution' || k === 'withheld' ? [k, v.optional()] : [k, v],
        ),
      ),
    ),
  });

/** Query values: drops undefined, stringifies the rest. */
export function query(params: Record<string, string | number | boolean | undefined>) {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) if (v !== undefined) out[k] = String(v);
  return out;
}

const enc = encodeURIComponent;

const FACTS =
  'Every result carries meta.source and meta.asOf (the time of the data). Rates are fractions (0.0642 is 6.42%), USD amounts are plain numbers, a null value means unknown, not zero. Facts only: no ratings, scores or recommendations.';

const slug = z
  .string()
  .min(1)
  .max(200)
  .describe('Vault slug, for example midas-mfone: the slug field of a vault result.');
const chain = z
  .number()
  .int()
  .positive()
  .optional()
  .describe('Chain id: 1 Ethereum, 42161 Arbitrum, 143 Monad, 57073 Ink.');
const limit = z
  .number()
  .int()
  .min(1)
  .max(MCP_LIST_MAX)
  .default(MCP_LIST_DEFAULT)
  .describe(`Rows to return, 1 to ${MCP_LIST_MAX}. Default ${MCP_LIST_DEFAULT}.`);
const offset = z.number().int().min(0).max(1_000_000).default(0).describe('Rows to skip.');
const day = (what: string) =>
  z
    .string()
    .refine((s) => !Number.isNaN(Date.parse(s)), 'must be an ISO date (2026-12-01) or time')
    .optional()
    .describe(what);
const range = {
  from: day(
    `First day to include, ISO date. Default: two years before to. A range over ${HISTORY_MAX_DAYS} days is refused.`,
  ),
  to: day('Last day to include, ISO date. Default: today.'),
};

export const SEARCH_KINDS = ['vault', 'provider', 'curator', 'market'] as const;

const SearchResult = z.object({
  kind: z.enum(SEARCH_KINDS),
  name: z.string().describe('Name of the vault, provider, curator or market.'),
  id: z
    .string()
    .nullable()
    .describe('An id: vault slug, provider id, curator name or market id (chainId:id).'),
  url: z.string().describe('Page on BearingInsider.'),
});
export const SearchResponse = envelope(
  z.array(SearchResult),
  z.object({
    ...baseMeta,
    query: z.string(),
    total: z.number().int().describe('Matches before the limit.'),
  }),
);

export const CompareResponse = envelope(
  z.array(VaultDetail),
  z.object({ ...baseMeta, count: z.number().int().describe('Products compared.') }),
);

const providerHint = `One of ${PROVIDER_IDS.join(', ')}.`;

export const TOOLS = [
  defineTool({
    name: 'search',
    title: 'Search products, providers, curators and markets',
    description: `Find vaults (tokenized yield products), providers, curators and lending markets by name, token symbol, slug or contract address. Returns up to 'limit' matches, each with a kind, a name, an id (vault slug, provider id, curator name or market id) and the BearingInsider page URL. ${FACTS}`,
    inputSchema: {
      query: z
        .string()
        .min(1)
        .max(200)
        .describe('Name, token symbol, slug or 0x address. Example: "mfone" or "usdc".'),
      kind: z.enum(SEARCH_KINDS).optional().describe('Only this kind of result.'),
      limit: z.number().int().min(1).max(50).default(10).describe('Matches to return. Default 10.'),
    },
    output: light(items('SearchResult'), {
      ...baseMeta,
      query: z.string(),
      total: z.number().int(),
    }),
    full: SearchResponse,
    requests: () => [],
  }),
  defineTool({
    name: 'list_vaults',
    title: 'List tracked vaults',
    description: `List tracked tokenized-yield products with headline numbers: TVL in USD (tvlUsd), net APY (netApy, a fraction, with apySource saying how it is measured), base APY, incentives and total APY, 30-day net flows in USD, provider, curators, category, chains and denomination, plus APY over trailing 1, 7 and 30 days with the observations behind them (apyWindows), the read time (asOf) and factual flags (belowHigh, apyOutlier). Filters: provider, category, chain, minimum TVL, denomination, curator or an APY range; sort by tvl, apy, apy1d, apy7d, apy30d, flows, name or asOf. A null number means unknown, not zero (tvlGap says why TVL is missing). Paged with limit and offset; the result reports the total. ${FACTS}`,
    inputSchema: {
      provider: z.enum(PROVIDER_IDS).optional().describe(`Provider. ${providerHint}`),
      category: z
        .enum(CATEGORY_IDS)
        .optional()
        .describe(
          `What the yield comes from, as the issuer describes it. One of ${CATEGORY_IDS.join(', ')}.`,
        ),
      chain,
      minTvl: z
        .number()
        .min(0)
        .optional()
        .describe('Minimum TVL in USD. Products with unknown TVL are left out.'),
      denomination: z
        .enum(DENOMINATIONS)
        .optional()
        .describe('Unit the product is quoted in, for example USD.'),
      curator: z
        .string()
        .min(1)
        .max(100)
        .optional()
        .describe('Curator or manager, case-insensitive substring of any credited curator.'),
      minApy: z
        .number()
        .optional()
        .describe(
          'Minimum netApy, a fraction (0.05 is 5%). Products with unknown APY are left out.',
        ),
      maxApy: z
        .number()
        .optional()
        .describe('Maximum netApy, a fraction. Products with unknown APY are left out.'),
      sort: z
        .enum(['tvl', 'apy', 'apy1d', 'apy7d', 'apy30d', 'flows', 'name', 'asOf'])
        .optional()
        .describe(
          'Sort key. apy is netApy; apy1d, apy7d, apy30d are the trailing windows. Unknown values go last. Without it: site order.',
        ),
      order: z.enum(['asc', 'desc']).optional().describe('Default desc, asc for name.'),
      limit,
      offset,
    },
    output: light(items('VaultRow'), listMetaFields),
    full: VaultListResponse,
    requests: (a) => [{ path: '/api/v1/vaults', query: query(a) }],
  }),
  defineTool({
    name: 'get_vault',
    title: 'Get the facts of one vault',
    description: `Everything tracked about one product: TVL in USD, net APY and its split into base yield, incentives and total (all fractions, each with its source), 30-day net flows, capacity used, holder concentration, curator, access (where and how to deposit and redeem, as the provider states it), price series summary, APY over trailing windows, Morpho allocations and Nest facts (Nest's own APY windows, target composition and liquidity schedule; the share rate, share count, fees, pause flags and holdings in other Nest vaults read on chain; whether Nest's public list includes the vault, and the firm its token names) where relevant, deployed contracts and contract facts read at a block. Unknown values are null, not zero. Each result includes the vault page URL. ${FACTS}`,
    inputSchema: { slug },
    output: light(item('VaultDetail')),
    full: VaultResponse,
    requests: (a) => [{ path: `/api/v1/vaults/${enc(a.slug)}`, query: {} }],
  }),
  defineTool({
    name: 'get_vault_history',
    title: 'Get the daily history of one vault',
    description: `Daily series of one product: metric price (NAV or share price, in the unit meta.unit), tvl (Morpho vaults only, USD) or flows (net flows over the last 30 days, USD). Returns points as { date, value } with UTC days, within from and to (at most ${HISTORY_MAX_DAYS} days per call). meta.status says ready, backfilling (still being indexed) or unavailable. ${FACTS}`,
    inputSchema: {
      slug,
      metric: z.enum(HISTORY_METRICS).default('price').describe('Series: price, tvl or flows.'),
      ...range,
    },
    output: light(
      z
        .array(z.object({ date: z.string(), value: z.number() }))
        .describe('Daily points, UTC days.'),
    ),
    full: VaultHistoryResponse,
    requests: (a) => [
      {
        path: `/api/v1/vaults/${enc(a.slug)}/history`,
        query: query({ metric: a.metric, from: a.from, to: a.to }),
      },
    ],
  }),
  defineTool({
    name: 'get_vault_returns',
    title: 'Get the realised returns of one vault',
    description: `Realised returns of one product, computed from its price series: trailing 7-day and 30-day APY, cumulative return over 1 month, 3 months, year to date, 1 year and since inception (all fractions), monthly returns, and the SOFR benchmark over the same windows for USD products. status is ready, backfilling (history still being indexed) or unavailable (with a reason); the last two are answers, not errors. Past returns are facts about the past. ${FACTS}`,
    inputSchema: { slug },
    output: light(item('VaultReturns (status ready, backfilling or unavailable)')),
    full: VaultReturnsResponse,
    requests: (a) => [{ path: `/api/v1/vaults/${enc(a.slug)}/returns`, query: {} }],
  }),
  defineTool({
    name: 'compare_vaults',
    title: 'Compare vaults side by side',
    description: `Facts of 2 to ${COMPARE_MAX} products side by side: the same fields as a single vault result for each slug, in the order given. The tool lines facts up. It does not rank or score them. A blank (null) cell means the source does not state it. ${FACTS}`,
    inputSchema: {
      slugs: z.array(slug).min(2).max(COMPARE_MAX).describe(`2 to ${COMPARE_MAX} vault slugs.`),
    },
    output: light(items('VaultDetail'), { ...baseMeta, count: z.number().int() }),
    full: CompareResponse,
    requests: (a) => a.slugs.map((s) => ({ path: `/api/v1/vaults/${enc(s)}`, query: {} })),
  }),
  defineTool({
    name: 'list_markets',
    title: 'List lending markets',
    description: `List lending markets across Morpho, Tydro, Aave v3 pools, SparkLend, Compound v3, Euler v2 and Curvance. Each row has supplied and borrowed USD, liquidity, utilization (a fraction), supply APY and borrow APY (fractions, without incentives), and per platform the tokens, loan-to-value limits, caps and flags. Filters: protocol, chain or minimum supplied USD; sort by supply, borrow, supplyApy, borrowApy or utilization. Figures from sources whose terms do not allow redistribution are null and listed in withheld. ${FACTS}`,
    inputSchema: {
      protocol: z
        .enum(MARKET_PROTOCOLS)
        .optional()
        .describe(`Platform. One of ${MARKET_PROTOCOLS.join(', ')}.`),
      chain,
      minSupplyUsd: z.number().min(0).optional().describe('Minimum supplied, USD.'),
      sort: z.enum(MARKET_SORTS).default('supply').describe('Sort key. Default supply.'),
      order: z.enum(['asc', 'desc']).default('desc').describe('Default desc.'),
      limit,
      offset,
    },
    output: light(items('Market'), listMetaFields),
    full: MarketListResponse,
    requests: (a) => [{ path: '/api/v1/markets', query: query(a) }],
  }),
  defineTool({
    name: 'get_market',
    title: 'Get one lending market',
    description: `One lending market by id (chainId:marketId for Morpho; chainId:assetAddress for a Tydro Core reserve; pool-assetAddress for the other Aave v3 style pools, such as aave-core-0x…, aave-prime-0x…, sparklend-0x… or tydro-euro-0x…; chainId:cometAddress for Compound v3; chainId:vaultAddress for Euler v2; chainId:lendTokenAddress for Curvance): supplied, borrowed, utilization, supply and borrow APY (fractions), and per platform tokens, LLTV or collateral factors, oracle, caps, flags and rate model. Figures from sources whose terms do not allow redistribution are null and listed in withheld. ${FACTS}`,
    inputSchema: {
      id: z
        .string()
        .min(1)
        .max(200)
        .describe(
          'Market id: chainId:0x… for Morpho, Tydro Core, Compound v3, Euler v2 and Curvance; pool-0x… for the other Aave v3 style pools (aave-core-0x…, sparklend-0x…, tydro-euro-0x…).',
        ),
    },
    output: light(item('Market')),
    full: MarketResponse,
    requests: (a) => [{ path: `/api/v1/markets/${enc(a.id)}`, query: {} }],
  }),
  defineTool({
    name: 'list_events',
    title: 'List detected incidents and changes',
    description: `Events our detectors recorded on tracked products, newest first: category incident or change, a kind (for example apy-drop or control-change), the vault slug, time, chain, transaction and the evidence. Detected automatically from on-chain data and hourly provider snapshots, so an event is a signal to check, not a verified incident. Filters: provider, vault slug, category or since date. ${FACTS}`,
    inputSchema: {
      provider: z.enum(PROVIDER_IDS).optional().describe(`Provider. ${providerHint}`),
      slug: z.string().min(1).max(200).optional().describe('Vault slug.'),
      category: z.enum(['incident', 'change']).optional().describe('incident or change.'),
      since: day('Only events at or after this ISO date.'),
      limit,
      offset,
    },
    output: light(items('Event'), listMetaFields),
    full: EventListResponse,
    requests: (a) => [{ path: '/api/v1/events', query: query(a) }],
  }),
  defineTool({
    name: 'list_incidents',
    title: 'List documented incidents',
    description: `Incidents we documented by hand from public sources, newest first: date, title, summary and impact as the sources state them, status when verified, the sources with links, the providers, products and curators named. Each entry was checked on the day in verifiedOn. Filters: provider or vault slug. ${FACTS}`,
    inputSchema: {
      provider: z.enum(PROVIDER_IDS).optional().describe(`Provider. ${providerHint}`),
      slug: z.string().min(1).max(200).optional().describe('Vault slug named by the incident.'),
      limit,
      offset,
    },
    output: light(items('CuratedIncident'), listMetaFields),
    full: CuratedListResponse,
    requests: (a) => [{ path: '/api/v1/incidents/curated', query: query(a) }],
  }),
  defineTool({
    name: 'get_overview',
    title: 'Get the market overview',
    description: `Tracked totals: TVL in USD (products and Tydro), product counts, median net APY (a fraction), and the same by provider, by category and by chain. Optionally the per-provider TVL history (daily for 90d, weekly for 1y, month starts for all). ${FACTS}`,
    inputSchema: {
      history: z
        .enum(['none', '90d', '1y', 'all'])
        .default('none')
        .describe('Per-provider TVL history to include. Default none.'),
    },
    output: light(item('Overview')),
    full: OverviewResponse,
    requests: (a) => [{ path: '/api/v1/overview', query: query(a) }],
  }),
  defineTool({
    name: 'get_benchmarks',
    title: 'Get T-bill and SOFR benchmark rates',
    description: `The 3-month (13-week) U.S. Treasury bill rate as coupon yield and APY, with the Treasury curve (4 to 52 weeks), and SOFR. All rates are fractions. The latest observation always comes back; the daily series is optional (series true, within from and to). Sources: U.S. Treasury and the Federal Reserve Bank of New York. ${FACTS}`,
    inputSchema: {
      series: z
        .boolean()
        .default(false)
        .describe('Whether the daily series is included. Default false.'),
      ...range,
    },
    output: light(item('Benchmarks')),
    full: BenchmarksResponse,
    requests: (a) => [
      {
        path: '/api/v1/benchmarks',
        query: query({ series: a.series, from: a.from, to: a.to }),
      },
    ],
  }),
] as const;

export type ToolName = (typeof TOOLS)[number]['name'];
export const TOOL_NAMES = TOOLS.map((t) => t.name) as ToolName[];

/** Rules the server states to every client. Also reused as the stdio server's instructions. */
export const SERVER_INSTRUCTIONS = [
  'BearingInsider is a read-only, facts-only data service on tokenized yield (vaults, lending markets, T-bill benchmarks). It gives no ratings, scores or investment advice.',
  '',
  'How to use the results:',
  '- Quote every number with its source and as-of time (meta.source, meta.asOf). Numbers go stale; say when they were measured.',
  '- Rates in structuredContent are fractions: 0.0642 is 6.42%. The text summaries show percentages. USD amounts are plain dollars.',
  '- null means unknown, not zero. Say "not stated" or "unknown", never 0.',
  '- Do not present the numbers as advice, and do not rank products or call any of them "best", "safe" or "recommended". Line facts up side by side and let the user decide. If asked for a recommendation, say this service only provides facts.',
  '- When citing, link to the BearingInsider page: vaults are https://bearinginsider.com/vaults/<slug>. Each result carries its url.',
  '- Lists are capped. Page with limit and offset when the total is larger than what you got.',
].join('\n');
