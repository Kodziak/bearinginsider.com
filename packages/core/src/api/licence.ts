/**
 * Licence policy of the public API. One constant, `LICENCE`, says per data source whether its
 * figures may be re-served. A figure whose source is not public becomes `null` in the API output
 * (and in the MCP tools, which reuse the same builders), is listed in the row's `withheld`, and
 * comes back when the flag is flipped to `true`: no version change, because every gateable field is
 * already nullable in the schema.
 */

export interface SourcePolicy {
  /** True: figures from this source may be served. False: they are withheld (null). */
  public: boolean;
  /** Line a consumer must show when figures of this source are in a response. */
  attribution?: string;
  /** Where the source publishes the data or its terms. */
  url?: string;
}

/** Added to every response. */
export const BASE_ATTRIBUTION = 'Data: BearingInsider, https://bearinginsider.com';

/**
 * THE SWITCH. Flip `public` to true once written permission (or a clear licence) exists.
 * Keys are the source ids the builders use; the `*-api` ids match `dataSource` and `apySource`.
 */
export const LICENCE = {
  /** Our own reads of public chains, and our figures derived from them (APY from share price). */
  'on-chain': { public: true },
  'us-treasury': {
    public: true,
    attribution: 'Source: U.S. Department of the Treasury',
    url: 'https://home.treasury.gov/resource-center/data-chart-center/interest-rates',
  },
  'ny-fed-sofr': {
    public: true,
    attribution:
      '© Federal Reserve Bank of New York. Content from the New York Fed subject to the Terms of Use at newyorkfed.org.',
    url: 'https://www.newyorkfed.org/privacy/termsofuse',
  },
  merkl: {
    public: true,
    attribution: 'Incentive data: Merkl, https://merkl.xyz',
    url: 'https://merkl.xyz',
  },
  /** Open registry of verified contract metadata. */
  sourcify: { public: true, url: 'https://sourcify.dev' },
  /**
   * Policy since 2026-12-12: a third-party source is served unless its terms say no. Served with an
   * attribution line: the ones with no terms on the data.
   */
  'morpho-api': { public: false, url: 'https://morpho.org/terms-of-use' },
  'upshift-api': { public: false, url: 'https://docs.upshift.finance/resources/terms-of-use' },
  coingecko: { public: false, url: 'https://www.coingecko.com/en/api_terms' },
  'accountable-api': {
    public: false,
    attribution: 'Source: Accountable API, https://yield.accountable.capital',
    url: 'https://yield.accountable.capital/terms-of-service',
  },
  /** Nest Core API: no API terms found; interface terms do not cover data reuse. */
  'nest-api': {
    public: true,
    attribution: 'Source: Nest API (Plume), https://api.nest.credit',
    url: 'https://docs.nest.credit/security-and-compliance/terms-and-conditions',
  },
  /** Ember's terms (2026-09-29, 4.3): internal use only, no reproduction or distribution. */
  'ember-api': {
    public: false,
    attribution: 'Source: Ember API, https://ember.so',
    url: 'https://learn.ember.so/ember-protocol/legal/terms-and-conditions',
  },
  'euler-api': {
    public: false,
    attribution: 'Source: Euler Data API, https://euler.finance',
    url: 'https://euler.finance/terms',
  },
  'kamino-api': {
    public: true,
    attribution: 'Source: Kamino API, https://kamino.com',
    url: 'https://api-docs.kamino.com',
  },
  'lagoon-api': {
    public: false,
    attribution: 'Source: Lagoon API, https://lagoon.finance',
    url: 'https://docs.lagoon.finance/resources/terms-of-use',
  },
  /**
   * Wildcat: market state read from the contracts on Ethereum and Plasma, prices from Chainlink
   * feeds on Ethereum. Public chain data; no Wildcat server, subgraph or app is called.
   */
  'wildcat-onchain': {
    public: true,
    attribution: 'Source: Wildcat contracts on Ethereum and Plasma, read on chain',
  },
  /** Atoma's own API: the points valuation. No API terms found. */
  'atoma-api': { public: true, attribution: 'Source: Atoma API, https://atoma.fi' },
} as const satisfies Record<string, SourcePolicy>;

export type SourceKey = keyof typeof LICENCE;
export type LicencePolicy = Record<SourceKey, SourcePolicy>;
export const SOURCE_KEYS = Object.keys(LICENCE) as SourceKey[];

/** A copy of the policy with some sources overridden. For tests and for callers that opt in. */
export const withPolicy = (over: Partial<Record<SourceKey, boolean>>): LicencePolicy => {
  const out = { ...LICENCE } as LicencePolicy;
  for (const [k, v] of Object.entries(over) as [SourceKey, boolean][]) {
    out[k] = { ...out[k], public: v };
  }
  return out;
};

export const isPublic = (key: SourceKey, policy: LicencePolicy = LICENCE): boolean =>
  policy[key].public;

/** True when every source behind a figure may be served. An empty list is on-chain by definition. */
export const allPublic = (keys: readonly SourceKey[], policy: LicencePolicy = LICENCE): boolean =>
  keys.every((k) => isPublic(k, policy));

/** The attribution lines for the sources present in a response, without duplicates. */
export function attributionFor(
  keys: Iterable<SourceKey>,
  policy: LicencePolicy = LICENCE,
): string[] {
  const out = [BASE_ATTRIBUTION];
  for (const k of new Set(keys)) {
    const a = policy[k].attribution;
    if (a && policy[k].public && !out.includes(a)) out.push(a);
  }
  return out;
}

/** Which source fed a field of a row. `field` is a top-level field or a group such as `access`. */
export interface SourceTag {
  field: string;
  source: SourceKey;
}

/** One gateable field: its path, the sources behind it and what it becomes when withheld. */
export interface FieldRule {
  /** Dotted path inside the row, for example `tvlUsd` or `morpho.apy.d30`. */
  path: string;
  /** Every source that contributed. One gated source is enough to withhold the field. */
  sources: readonly SourceKey[];
  /** Value when withheld. Default null; use [] for arrays. */
  blank?: null | [];
}

const isBlank = (v: unknown) =>
  v === null || v === undefined || (Array.isArray(v) && v.length === 0);

/** Sets a dotted path on a plain object tree, copying objects on the way. Skips missing parents. */
function setPath(obj: Record<string, unknown>, path: string, value: unknown): boolean {
  const keys = path.split('.');
  const head = keys[0]!;
  if (keys.length === 1) {
    if (!(head in obj)) return false;
    obj[head] = value;
    return true;
  }
  const child = obj[head];
  if (child === null || typeof child !== 'object' || Array.isArray(child)) return false;
  const copy = { ...(child as Record<string, unknown>) };
  if (!setPath(copy, keys.slice(1).join('.'), value)) return false;
  obj[head] = copy;
  return true;
}

function getPath(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const k of path.split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}

export interface Licensed<T> {
  row: T;
  /** Field paths that carried a value and were nulled because a source is not public. */
  withheld: string[];
  /** For each field that is still present, the source of its value. */
  sources: SourceTag[];
  /** The non-public sources behind the withheld fields. */
  gated: SourceKey[];
}

/**
 * Applies the rules to one row. Gated fields get their blank value; only fields that held a value
 * are listed in `withheld`. Fields that stay and have a value are listed in `sources`, one entry
 * per source, so a consumer can tell on-chain figures from third-party ones.
 */
export function applyLicence<T extends object>(
  row: T,
  rules: readonly FieldRule[],
  policy: LicencePolicy = LICENCE,
): Licensed<T> {
  const out = { ...row } as Record<string, unknown>;
  const withheld: string[] = [];
  const sources: SourceTag[] = [];
  const gated = new Set<SourceKey>();
  for (const r of rules) {
    const before = getPath(row, r.path);
    if (allPublic(r.sources, policy)) {
      if (!isBlank(before)) for (const s of r.sources) sources.push({ field: r.path, source: s });
      continue;
    }
    if (isBlank(before)) continue;
    if (setPath(out, r.path, r.blank === undefined ? null : r.blank)) {
      withheld.push(r.path);
      for (const s of r.sources) if (!isPublic(s, policy)) gated.add(s);
    }
  }
  return { row: out as T, withheld, sources, gated: [...gated] };
}

/** Source ids of a response's rows, for `meta.attribution`. */
export const sourcesOf = (rows: Iterable<{ sources: readonly SourceTag[] }>): SourceKey[] => {
  const keys = new Set<SourceKey>();
  for (const r of rows) for (const s of r.sources) keys.add(s.source);
  return [...keys];
};

/** What every response's meta carries about licensing. */
export interface LicenceMeta {
  attribution: string[];
  withheld: SourceKey[];
}

/** Builds the licence part of `meta` from the rows' tags and the sources that were withheld. */
export function licenceMeta(
  sources: Iterable<SourceKey>,
  gated: Iterable<SourceKey>,
  policy: LicencePolicy = LICENCE,
): LicenceMeta {
  return {
    attribution: attributionFor(sources, policy),
    withheld: [...new Set(gated)].toSorted(),
  };
}
