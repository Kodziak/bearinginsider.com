import { z } from 'zod';
import {
  CATEGORY_IDS,
  DENOMINATIONS,
  HISTORY_MAX_DAYS,
  LIST_LIMIT_DEFAULT,
  LIST_LIMIT_MAX,
  PROVIDER_IDS,
} from './common';

/** A finite number from a query string. */
export const qNumber = z.coerce.number().finite();
/** An integer from a query string, within bounds. */
export const qInt = (min: number, max: number) => z.coerce.number().int().min(min).max(max);
/** YYYY-MM-DD or a full ISO time, parsed to epoch ms (internal: responses never carry epoch ms). */
export const qTime = z
  .string()
  .refine((s) => !Number.isNaN(Date.parse(s)), 'must be an ISO date (2026-12-01) or time')
  .transform((s) => Date.parse(s));

const from = (what: string) => qTime.optional().meta({ description: what, example: '2026-11-01' });
const upper = (v: unknown) => (typeof v === 'string' ? v.toUpperCase() : v);
const chain = qInt(1, 2 ** 31 - 1)
  .optional()
  .meta({
    description:
      'Chain id, for example 1 Ethereum, 8453 Base, 42161 Arbitrum, 143 Monad, 57073 Ink.',
  });

/** limit and offset of every list. */
const paging = {
  limit: qInt(1, LIST_LIMIT_MAX)
    .default(LIST_LIMIT_DEFAULT)
    .meta({
      description: `Page size, 1 to ${LIST_LIMIT_MAX}. Default ${LIST_LIMIT_DEFAULT}.`,
    }),
  offset: qInt(0, 1_000_000).default(0).meta({ description: 'Items to skip.' }),
};

const fromBeforeTo = {
  message: 'from must not be after to',
  path: ['from'],
};

export const pageQuery = z.object(paging);

export const vaultsQuery = z.object({
  provider: z.enum(PROVIDER_IDS).optional().meta({ description: 'Provider.' }),
  category: z.enum(CATEGORY_IDS).optional().meta({ description: 'Category.' }),
  chain,
  minTvl: qNumber
    .min(0)
    .optional()
    .meta({ description: 'Minimum TVL in USD. Products with unknown TVL are left out.' }),
  denomination: z
    .preprocess(upper, z.enum(DENOMINATIONS))
    .optional()
    .meta({ description: 'Unit the product is quoted in. Case-insensitive.' }),
  curator: z.string().min(1).max(100).optional().meta({
    description:
      'Curator or manager, case-insensitive substring of any credited curator (see curators).',
  }),
  minApy: qNumber.optional().meta({
    description: 'Minimum netApy, a fraction (0.05 is 5%). Products with unknown APY are left out.',
  }),
  maxApy: qNumber
    .optional()
    .meta({ description: 'Maximum netApy, a fraction. Products with unknown APY are left out.' }),
  sort: z
    .enum(['tvl', 'apy', 'apy1d', 'apy7d', 'apy30d', 'flows', 'name', 'asOf'])
    .optional()
    .meta({
      description:
        'Sort key. apy is netApy; apy1d, apy7d and apy30d are the apyWindows; asOf is the read time. Unknown values go last. Without it the order is the site order.',
    }),
  order: z.enum(['asc', 'desc']).optional().meta({ description: 'Default desc, asc for name.' }),
  ...paging,
});

export const HISTORY_METRICS = ['price', 'tvl', 'flows'] as const;

export const historyQuery = z
  .object({
    metric: z.enum(HISTORY_METRICS).default('price').meta({
      description:
        'Series: price (NAV or share price), tvl (Morpho vaults only) or flows (last 30 days).',
    }),
    from: from(
      `First day to include, ISO date or time. Default: two years before to. A range over ${HISTORY_MAX_DAYS} days is refused.`,
    ),
    to: from('Last day to include, ISO date or time. Default: now.'),
  })
  .refine((q) => q.from === undefined || q.to === undefined || q.from <= q.to, fromBeforeTo);

export const MARKET_PROTOCOLS = [
  'morpho',
  'tydro',
  'aave',
  'spark',
  'compound',
  'euler',
  'curvance',
] as const;
export const MARKET_SORTS = ['supply', 'borrow', 'supplyApy', 'borrowApy', 'utilization'] as const;

export const marketsQuery = z.object({
  protocol: z.enum(MARKET_PROTOCOLS).optional().meta({
    description:
      'Platform: morpho, tydro (Aave v3 on Ink), aave (Aave v3 pools on Ethereum), spark (SparkLend), compound (Compound v3), euler (Euler v2) or curvance.',
  }),
  chain,
  minSupplyUsd: qNumber.min(0).optional().meta({ description: 'Minimum supplied, USD.' }),
  sort: z.enum(MARKET_SORTS).default('supply').meta({ description: 'Sort key.' }),
  order: z.enum(['asc', 'desc']).default('desc').meta({ description: 'Order.' }),
  ...paging,
});

export const rangeQuery = z
  .object({
    from: from(
      `First day to include, ISO date or time. Default: two years before to. A range over ${HISTORY_MAX_DAYS} days is refused.`,
    ),
    to: from('Last day to include, ISO date or time. Default: now.'),
  })
  .refine((q) => q.from === undefined || q.to === undefined || q.from <= q.to, fromBeforeTo);

export const eventsQuery = z.object({
  provider: z.enum(PROVIDER_IDS).optional().meta({ description: 'Provider.' }),
  slug: z.string().min(1).max(200).optional().meta({ description: 'Vault slug.' }),
  category: z.enum(['incident', 'change']).optional().meta({ description: 'Category.' }),
  since: qTime.optional().meta({
    description: 'Only events at or after this ISO date or time.',
    example: '2026-11-01',
  }),
  ...paging,
});

export const curatedQuery = z.object({
  provider: z.enum(PROVIDER_IDS).optional().meta({ description: 'Provider.' }),
  slug: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .meta({ description: 'Vault slug named by the incident.' }),
  ...paging,
});

export const providersQuery = z.object(paging);

export const overviewQuery = z.object({
  history: z.enum(['none', '90d', '1y', 'all']).default('none').meta({
    description:
      'Include the per-provider TVL history. Daily grid for 90d, weekly for 1y, month starts for all.',
  }),
});

export const benchmarksQuery = z
  .object({
    series: z
      .stringbool()
      .default(true)
      .meta({ description: 'Include the daily series. true or false.', type: 'boolean' }),
    from: from(
      `First day to include, ISO date or time. Default: two years before to. A range over ${HISTORY_MAX_DAYS} days is refused.`,
    ),
    to: from('Last day to include, ISO date or time. Default: now.'),
  })
  .refine((q) => q.from === undefined || q.to === undefined || q.from <= q.to, fromBeforeTo);

const DAY_MS = 86_400_000;

export type ResolvedRange = { ok: true; from: number; to: number } | { ok: false; message: string };

/**
 * The window of a history call. A missing `to` is `now`; a missing `from` is `HISTORY_MAX_DAYS`
 * before `to`. A window longer than that is refused, so every call is bounded.
 */
export function resolveRange(
  q: { from?: number | undefined; to?: number | undefined },
  now: number,
): ResolvedRange {
  const to = q.to ?? now;
  const from = q.from ?? to - HISTORY_MAX_DAYS * DAY_MS;
  if (to - from > HISTORY_MAX_DAYS * DAY_MS) {
    return {
      ok: false,
      message: `The range between from and to is longer than ${HISTORY_MAX_DAYS} days (two years). Ask for a shorter window and page through time.`,
    };
  }
  return { ok: true, from, to };
}

/** True when the raw query string is longer than the cap (the caller answers 414). */
export const queryTooLong = (search: string, max: number): boolean =>
  new TextEncoder().encode(search.replace(/^\?/, '')).length > max;
