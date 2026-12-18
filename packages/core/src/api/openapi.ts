import { z } from 'zod';
import { ListMeta, Meta } from './common';
import { METHODOLOGY_VERSION } from '../metrics';
import {
  HISTORY_MAX_DAYS,
  LIST_LIMIT_DEFAULT,
  LIST_LIMIT_MAX,
  MAX_QUERY_BYTES,
  ErrorSchema,
} from './common';
import {
  benchmarksQuery,
  curatedQuery,
  eventsQuery,
  historyQuery,
  marketsQuery,
  overviewQuery,
  providersQuery,
  rangeQuery,
  vaultsQuery,
} from './query';
import * as R from './responses';

type Json = Record<string, unknown>;

/** Every schema that gets a name under components.schemas. Order is the order in the document. */
const NAMED: z.ZodType[] = [
  ErrorSchema,
  Meta,
  ListMeta,
  R.Incentive,
  R.SourceTagSchema,
  R.ApySpan,
  R.VaultRow,
  R.ConfigValue,
  R.VaultAccess,
  R.MorphoVaultFacts,
  R.NestVaultFacts,
  R.ApiContractFacts,
  R.VaultDetail,
  R.VaultListResponse,
  R.VaultResponse,
  R.VaultHistoryResponse,
  R.VaultReturns,
  R.VaultReturnsResponse,
  R.MorphoMarket,
  R.TydroReserve,
  R.AaveReserve,
  R.CompoundMarket,
  R.EulerMarket,
  R.CurvanceMarket,
  R.Market,
  R.MarketListResponse,
  R.MarketResponse,
  R.ReserveHistoryResponse,
  R.Event,
  R.EventListResponse,
  R.CuratedIncident,
  R.CuratedListResponse,
  R.Provider,
  R.ProviderListResponse,
  R.Overview,
  R.OverviewResponse,
  R.Benchmarks,
  R.BenchmarksResponse,
];

const idOf = (s: z.ZodType): string => {
  const id = (s.meta() as { id?: string } | undefined)?.id;
  if (!id) throw new Error('schema without an id in the OpenAPI registry');
  return id;
};

/** Tidies zod's JSON Schema for OpenAPI 3.1: no dialect markers, no strictness, no noise. */
function clean(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(clean);
  if (node === null || typeof node !== 'object') return node;
  const o = { ...(node as Json) };
  delete o.$schema;
  delete o.$id;
  // Clients must tolerate new fields inside v1 (additive changes), so objects are open.
  if (o.additionalProperties === false) delete o.additionalProperties;
  // z.number().int() is bounded to the safe integers; the bounds say nothing useful.
  if (o.minimum === -9007199254740991) delete o.minimum;
  if (o.maximum === 9007199254740991) delete o.maximum;
  // The format already says it; zod adds a long regex next to it.
  if (o.format === 'date-time' || o.format === 'date') delete o.pattern;
  for (const k of Object.keys(o)) o[k] = clean(o[k]);
  return o;
}

function componentSchemas(): Json {
  const reg = z.registry<{ id: string }>();
  for (const s of NAMED) reg.add(s, { id: idOf(s) });
  const out = z.toJSONSchema(reg, { uri: (id) => `#/components/schemas/${id}` }) as {
    schemas: Json;
  };
  const schemas = clean(out.schemas) as Json;
  // zod emits a plain oneOf for a discriminated union; OpenAPI 3.1 can say which key picks the member.
  const market = schemas.Market as Json | undefined;
  if (market) {
    market.discriminator = {
      propertyName: 'protocol',
      mapping: {
        morpho: '#/components/schemas/MorphoMarket',
        tydro: '#/components/schemas/TydroReserve',
        aave: '#/components/schemas/AaveReserve',
        spark: '#/components/schemas/AaveReserve',
        compound: '#/components/schemas/CompoundMarket',
        euler: '#/components/schemas/EulerMarket',
        curvance: '#/components/schemas/CurvanceMarket',
      },
    };
  }
  return schemas;
}

/** Query parameters from a zod object: names, docs and types come from the schema. */
function queryParameters(schema: z.ZodType): Json[] {
  const js = z.toJSONSchema(schema, { io: 'input' }) as {
    properties?: Record<string, Json>;
  };
  return Object.entries(js.properties ?? {}).map(([name, raw]) => {
    const { description, example, ...rest } = clean(raw) as Json;
    return {
      name,
      in: 'query',
      required: false,
      description: description ?? '',
      ...(example === undefined ? {} : { example }),
      schema: rest,
    };
  });
}

const pathParam = (name: string, description: string, example: string): Json => ({
  name,
  in: 'path',
  required: true,
  description,
  example,
  schema: { type: 'string' },
});

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const respRef = (name: string) => ({ $ref: `#/components/responses/${name}` });

interface Op {
  path: string;
  id: string;
  tag: 'Vaults' | 'Markets' | 'Events' | 'Aggregates';
  summary: string;
  description: string;
  query?: z.ZodType;
  pathParams?: Json[];
  response: z.ZodType;
  notFound?: boolean;
}

const slugParam = pathParam('slug', 'Vault slug, for example midas-mfone.', 'midas-mfone');
const marketIdParam = (what: string) =>
  pathParam(
    'id',
    `${what} Form chainId:address; chainId-address is accepted too.`,
    '57073:0x0200c29006150606b650577bbe7b6248f58470c1',
  );

const OPS: Op[] = [
  {
    path: '/api/v1/vaults',
    id: 'listVaults',
    tag: 'Vaults',
    summary: 'List vaults',
    description: `Every tracked vault and product with its headline numbers, paged (limit default ${LIST_LIMIT_DEFAULT}, at most ${LIST_LIMIT_MAX}). meta.total counts the matches before paging.`,
    query: vaultsQuery,
    response: R.VaultListResponse,
  },
  {
    path: '/api/v1/vaults/{slug}',
    id: 'getVault',
    tag: 'Vaults',
    summary: 'One vault',
    description:
      'Summary, yield basis, access pathway, holders, Morpho allocations and contract facts (standards, proxy, roles, paused state) read at a block.',
    pathParams: [slugParam],
    response: R.VaultResponse,
    notFound: true,
  },
  {
    path: '/api/v1/vaults/{slug}/history',
    id: 'getVaultHistory',
    tag: 'Vaults',
    summary: 'Daily series of a vault',
    description: `price: NAV or share price, last value of each UTC day. flows: net flows for the last 30 days (USD for Midas and Avant, asset units for Accountable; not tracked for Morpho). tvl: daily TVL, for Morpho vaults only (90 days); other vaults answer with meta.status "unavailable" and a reason. While the history is still being indexed meta.status is "backfilling". One call covers at most ${HISTORY_MAX_DAYS} days; a longer range answers 400.`,
    query: historyQuery,
    pathParams: [slugParam],
    response: R.VaultHistoryResponse,
    notFound: true,
  },
  {
    path: '/api/v1/vaults/{slug}/returns',
    id: 'getVaultReturns',
    tag: 'Vaults',
    summary: 'Monthly and periodic returns',
    description:
      'Returns computed from the daily price series, with SOFR over the same windows for USD products. data.status is ready, backfilling or unavailable (HTTP 200 in all three).',
    pathParams: [slugParam],
    response: R.VaultReturnsResponse,
    notFound: true,
  },
  {
    path: '/api/v1/markets',
    id: 'listMarkets',
    tag: 'Markets',
    summary: 'List lending markets',
    description: `Lending markets of Morpho, Tydro (Aave v3 on Ink), Aave v3 pools on Ethereum, SparkLend, Compound v3, Euler v2 and Curvance in one flat list, paged (limit default ${LIST_LIMIT_DEFAULT}, at most ${LIST_LIMIT_MAX}). The protocol field says which; each item has the same fields as /markets/{id}.`,
    query: marketsQuery,
    response: R.MarketListResponse,
  },
  {
    path: '/api/v1/markets/{id}',
    id: 'getMarket',
    tag: 'Markets',
    summary: 'One market',
    description:
      'A market by the id /markets lists: Morpho chainId:marketId; Tydro chainId:asset address (tydro-euro-asset address in the Euro pool); Aave and Spark pool-asset address (aave-core-0x…, sparklend-0x…); Compound chainId:Comet address; Euler chainId:vault address; Curvance chainId:lend token address. Morpho: tokens, LLTV, oracle, IRM, fee. Tydro, Aave, Spark: caps, risk parameters, rate model, incentives. Compound: collateral factors and rate model. Euler: asset, curator, collateral. Curvance: tokens, limits, flags. Figures from sources that do not allow redistribution are null and listed in withheld.',
    pathParams: [marketIdParam('Market id from /markets.')],
    response: R.MarketResponse,
    notFound: true,
  },
  {
    path: '/api/v1/markets/aave/{id}/history',
    id: 'getReserveHistory',
    tag: 'Markets',
    summary: 'History of a Tydro reserve',
    description: `Stored samples: daily since launch, hourly going forward. APYs exclude incentives. One call covers at most ${HISTORY_MAX_DAYS} days; a longer range answers 400.`,
    query: rangeQuery,
    pathParams: [marketIdParam('Reserve id from /markets.')],
    response: R.ReserveHistoryResponse,
    notFound: true,
  },
  {
    path: '/api/v1/events',
    id: 'listEvents',
    tag: 'Events',
    summary: 'Detected incidents and changes',
    description: `Events found by rules: NAV and share price drops, pauses, configuration changes. Newest first, paged (limit default ${LIST_LIMIT_DEFAULT}, at most ${LIST_LIMIT_MAX}). See the methodology page for definitions and coverage.`,
    query: eventsQuery,
    response: R.EventListResponse,
  },
  {
    path: '/api/v1/incidents/curated',
    id: 'listCuratedIncidents',
    tag: 'Events',
    summary: 'Documented incidents',
    description:
      'Curated by hand from public sources. Only confirmed events are listed; each carries its sources and the day we verified it. Newest first.',
    query: curatedQuery,
    response: R.CuratedListResponse,
  },
  {
    path: '/api/v1/providers',
    id: 'listProviders',
    tag: 'Aggregates',
    summary: 'Providers',
    description:
      'Every issuer and platform behind the tracked products, with what each does, where its data comes from and its totals.',
    query: providersQuery,
    response: R.ProviderListResponse,
  },
  {
    path: '/api/v1/overview',
    id: 'getOverview',
    tag: 'Aggregates',
    summary: 'Tracked TVL and breakdowns',
    description:
      'Tracked TVL (measured products plus Tydro supplied), groups by provider, category and chain, and optionally the per-provider TVL history.',
    query: overviewQuery,
    response: R.OverviewResponse,
  },
  {
    path: '/api/v1/benchmarks',
    id: 'getBenchmarks',
    tag: 'Aggregates',
    summary: 'T-bill and SOFR',
    description: `The 13-week U.S. Treasury bill and SOFR: latest value and daily series. Every rate is a fraction. The series covers at most ${HISTORY_MAX_DAYS} days per call.`,
    query: benchmarksQuery,
    response: R.BenchmarksResponse,
  },
];

const errorResponses: Json = {
  BadRequest: {
    description:
      'A query parameter is invalid (code invalid_request), or a history range is too long.',
    content: { 'application/json': { schema: ref('Error') } },
  },
  NotFound: {
    description: 'No such vault, market or reserve (code not_found).',
    content: { 'application/json': { schema: ref('Error') } },
  },
  UriTooLong: {
    description: `The query string is longer than ${MAX_QUERY_BYTES} bytes (code uri_too_long).`,
    content: { 'application/json': { schema: ref('Error') } },
  },
  TooManyRequests: {
    description: 'Over the rate limit (code rate_limited). Wait for the time in retry-after.',
    headers: {
      'Retry-After': { schema: { type: 'integer' }, description: 'Seconds to wait.' },
    },
    content: { 'application/json': { schema: ref('Error') } },
  },
  ServerError: {
    description:
      'Something went wrong on our side (code internal_error), or the data store is recovering (unavailable).',
    content: { 'application/json': { schema: ref('Error') } },
  },
};

function operation(o: Op): Json {
  const parameters = [...(o.pathParams ?? []), ...(o.query ? queryParameters(o.query) : [])];
  const responses: Json = {
    '200': {
      description: 'Success.',
      headers: {
        'Cache-Control': { schema: { type: 'string' }, description: 'public, s-maxage=300' },
        'Access-Control-Allow-Origin': { schema: { type: 'string', const: '*' } },
      },
      content: { 'application/json': { schema: ref(idOf(o.response)) } },
    },
  };
  if (o.query) responses['400'] = respRef('BadRequest');
  if (o.notFound) responses['404'] = respRef('NotFound');
  responses['414'] = respRef('UriTooLong');
  responses['429'] = respRef('TooManyRequests');
  responses['500'] = respRef('ServerError');
  return {
    get: {
      operationId: o.id,
      tags: [o.tag],
      summary: o.summary,
      description: o.description,
      ...(parameters.length ? { parameters } : {}),
      responses,
    },
  };
}

/** The OpenAPI 3.1 document of /api/v1. Pure: the same input gives the same document. */
export function buildOpenApi(siteUrl: string): Json {
  return {
    openapi: '3.1.0',
    info: {
      title: 'BearingInsider API',
      version: '1.0.0',
      summary: 'Read-only facts about tokenized yield products and lending markets.',
      description: `Free, JSON, CORS open. Every number carries a source and an as-of time; there are no ratings. Conventions: keys are camelCase; rates are fractions (0.0642 is 6.42%); money is USD unless a field says otherwise; instants are ISO 8601 UTC and calendar days are YYYY-MM-DD; an unknown value is null, never omitted. Figures whose source does not allow redistribution yet are null and listed in the row's withheld; meta.attribution lists the credit lines to show. Methodology version ${METHODOLOGY_VERSION}. Please credit "Data: BearingInsider" with a link to ${siteUrl}.`,
      license: { name: 'Free to use with attribution', url: `${siteUrl}/docs/api#attribution` },
      contact: { name: 'BearingInsider', url: siteUrl },
    },
    servers: [{ url: siteUrl }],
    externalDocs: { description: 'Human documentation', url: `${siteUrl}/docs/api` },
    security: [{}, { apiKey: [] }],
    tags: [
      { name: 'Vaults', description: 'Tokenized yield products: figures, history and returns.' },
      {
        name: 'Markets',
        description:
          'Lending markets: Morpho, Tydro, Aave, SparkLend, Compound, Euler and Curvance.',
      },
      { name: 'Events', description: 'Detected and documented incidents and changes.' },
      { name: 'Aggregates', description: 'Providers, totals and benchmark rates.' },
    ],
    paths: Object.fromEntries(OPS.map((o) => [o.path, operation(o)])),
    components: {
      schemas: componentSchemas(),
      responses: errorResponses,
      securitySchemes: {
        apiKey: {
          type: 'apiKey',
          in: 'header',
          name: 'x-api-key',
          description: 'Optional. Without a key the per-IP limits apply.',
        },
      },
    },
  };
}

/** Path to schema: what the contract tests and the live check validate responses against. */
export const RESPONSE_SCHEMAS: Record<string, z.ZodType> = Object.fromEntries(
  OPS.map((o) => [o.path, o.response]),
);
export { OPS as API_OPERATIONS };
