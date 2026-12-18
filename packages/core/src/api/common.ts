import { z } from 'zod';
import { SOURCE_KEYS, type SourceKey } from './licence';

/**
 * Building blocks of the public API contract (v1). Conventions, all written down in
 * docs/API-CONTRACT.md:
 * - JSON keys are camelCase.
 * - Rates are fractions: 0.0642 is 6.42%. A percent never appears in a response.
 * - Money is USD unless the field name says otherwise (`tvlUsd`, `supplyAssets` in token units).
 * - Instants are ISO 8601 UTC strings (`...At`). Calendar days are `YYYY-MM-DD` (`date`, `...Date`, `...On`).
 * - Nothing is omitted: an unknown or inapplicable value is `null`.
 */

/** Source ids of the licence policy, for enums in the schemas. */
export const SOURCE_KEYS_ENUM = z.enum(SOURCE_KEYS as [SourceKey, ...SourceKey[]]);

export const LIST_LIMIT_DEFAULT = 50;
export const LIST_LIMIT_MAX = 500;
/** Longest range one history call may cover, in days (two years). */
export const HISTORY_MAX_DAYS = 730;
/** Longest query string accepted, in bytes. Longer requests get 414. */
export const MAX_QUERY_BYTES = 2048;
/** Most products one comparison may name. No v1 endpoint takes such a list yet. */
export const COMPARE_MAX = 5;

export const PROVIDER_IDS = [
  'midas',
  'accountable',
  'morpho',
  'avant',
  'atoma',
  'lagoon',
  'euler',
  'kamino',
  'upshift',
  'nest',
  'ember',
  'pareto',
  'concrete',
  'blockhouse',
  'sky',
  'ethena',
  'spark',
  'maple',
  'fluid',
  'circle',
  'centrifuge',
  'tydro',
  'wildcat',
  'curvance',
] as const;
export const CATEGORY_IDS = [
  'tbill',
  'fixed-income',
  'private-credit',
  'basis',
  'lending',
  'strategy',
  'leveraged-yield',
  'other',
] as const;
export const DENOMINATIONS = ['USD', 'BTC', 'ETH', 'XAU', 'EUR', 'OTHER'] as const;
export const APY_SOURCES = [
  'nav-30d',
  'accountable-api',
  'morpho-api',
  'morpho-onchain',
  'share-price-7d',
  'share-price-30d',
  'lagoon-api',
  'euler-api',
  'euler-onchain',
  'kamino-api',
  'kamino-share-price',
  'upshift-api',
  'nest-api',
  'ember-api',
  'wildcat-onchain',
] as const;
export const DATA_SOURCES = [
  'on-chain',
  'accountable-api',
  'morpho-api',
  'lagoon-api',
  'euler-api',
  'kamino-api',
  'upshift-api',
  'nest-api',
  'ember-api',
  'wildcat-onchain',
] as const;
export const EVENT_SOURCE_IDS = [
  'on-chain',
  'accountable-api',
  'morpho-api',
  'curated',
  'lagoon-api',
  'euler-api',
  'onchain-snapshot',
  'contract-facts',
  'kamino-api',
  'upshift-api',
  'nest-api',
  'ember-api',
  'wildcat-onchain',
] as const;

/** ISO 8601 instant in UTC, for example 2026-12-05T12:11:26.481Z. */
export const iso = z.iso.datetime().meta({ format: 'date-time' });
/** Calendar day in UTC, YYYY-MM-DD. */
export const isoDay = z.iso.date().meta({ format: 'date' });
/** A fraction: 0.0642 is 6.42%. */
export const fraction = z.number();
/** Chain id: 1 Ethereum, 42161 Arbitrum, 143 Monad, 57073 Ink. */
export const chainId = z.number().int();

/** Documented number or string: adds the description (and an example) to a schema. */
export const d = <T extends z.ZodType>(s: T, description: string, example?: unknown): T =>
  s.meta(example === undefined ? { description } : { description, example });

export const nullableOf = <T extends z.ZodType>(s: T, description: string, example?: unknown) =>
  d(s.nullable(), description, example);

/** Meta every response carries. Endpoint-specific keys are added next to these. */
export const baseMeta = {
  source: d(z.string(), 'Where the numbers come from, in one line.'),
  asOf: nullableOf(
    iso,
    'Time of the data the response depends on. The oldest input when there are several. Null when unknown.',
  ),
  generatedAt: d(iso, 'Time the response was built.'),
  docs: d(z.string(), 'Link to this endpoint in the docs.'),
  attribution: d(
    z.array(z.string()),
    'Lines to show when you use this data. Always "Data: BearingInsider, https://bearinginsider.com", plus one line for each third-party source whose figures are in the response (for example Merkl, the New York Fed).',
  ),
  withheld: d(
    z.array(SOURCE_KEYS_ENUM),
    'Sources whose figures were left out of this response because their licence does not allow redistribution yet. Fields that were nulled carry the same information per row in `withheld`. Empty when nothing was withheld.',
  ),
};

/** Provenance of every response: source, as-of, build time and attribution. */
export const Meta = z.object(baseMeta).meta({ id: 'Meta' });
export const MetaSchema = Meta;

/** Meta of a paged list: `total` counts every match, before `limit` and `offset`. */
export const pagingMeta = {
  total: d(z.number().int(), 'Items that match the filters, before limit and offset.'),
  limit: d(z.number().int(), 'Page size used.'),
  offset: d(z.number().int(), 'Items skipped.'),
};
export const ListMeta = z.object({ ...baseMeta, ...pagingMeta }).meta({ id: 'ListMeta' });
/** @deprecated raw shape kept for callers that extend it; prefer ListMeta. */
export const listMetaFields = { ...baseMeta, ...pagingMeta };

/** Meta schema: the shared one, plus the endpoint's own keys when it has any. */
export const metaWith = <M extends z.ZodRawShape>(base: z.ZodType, extra: M) =>
  z.intersection(base, z.object(extra));

export const ERROR_CODES = [
  'invalid_request',
  'not_found',
  'uri_too_long',
  'rate_limited',
  'invalid_key',
  'method_not_allowed',
  'unavailable',
  'internal_error',
] as const;

export const ErrorSchema = z
  .object({
    error: z.object({
      code: d(z.enum(ERROR_CODES), 'Stable machine-readable code.'),
      message: d(z.string(), 'What went wrong, in one sentence.'),
      issues: d(
        z.array(z.object({ param: z.string(), message: z.string() })).optional(),
        'Present on invalid_request: one entry per bad parameter.',
      ),
    }),
  })
  .meta({ id: 'Error', description: 'Body of every non-2xx answer.' });

/** `{ data, meta }`. */
export const envelope = <D extends z.ZodType, M extends z.ZodType>(data: D, meta: M) =>
  z.object({ data, meta });
