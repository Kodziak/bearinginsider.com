import type {
  AdminFacts,
  ContractFacts,
  CuratedIncident,
  FeedFacts,
  Terms,
  TokenFacts,
  VaultFacts,
} from '@bearing/core';
import type { ProviderAudits } from '@bearing/registry';

/**
 * Risk facts: the same six facts for every product, each with its source and as-of. Facts only,
 * no score, rating or verdict. A fact we do not hold is `null` value with the reason, never a zero.
 *
 * This file is pure (it runs on the client for the table and in tests); the batched loader is in
 * risk-facts.server.ts.
 */

export type RiskKey = 'audits' | 'control' | 'price' | 'holders' | 'exit' | 'incidents';
export const RISK_KEYS: RiskKey[] = ['audits', 'control', 'price', 'holders', 'exit', 'incidents'];

export const RISK_LABEL: Record<RiskKey, string> = {
  audits: 'Audits',
  control: 'Admin and timelock',
  price: 'Price or NAV source',
  holders: 'Top 10 holders',
  exit: 'Exit',
  incidents: 'Incidents',
};

/** One fact: a short text for a cell, the longer detail, and where and when it was read. */
export interface RiskFact {
  /** False: not recorded; `text` is "Not recorded" and `detail` says why. */
  known: boolean;
  text: string;
  detail: string;
  source: string;
  /** ISO date or time of the oldest input behind the fact. Null when the source carries none. */
  asOf: string | null;
}

/** Who holds owner or upgrade power, resolved one or two levels through contract admins. */
export type ControlKind = 'timelock' | 'safe' | 'single-key' | 'contract' | 'unread';
export type PriceKind =
  'nav-feed' | 'operator-nav' | 'price-storage' | 'erc4626' | 'onchain-reads' | 'provider-api';

export interface RiskFacts {
  audits: RiskFact & { count: number | null; newest: string | null };
  control: RiskFact & {
    kinds: ControlKind[];
    /** Shortest delay before an owner or curator change takes effect, seconds. Null: none read. */
    timelockSeconds: number | null;
  };
  price: RiskFact & { kind: PriceKind | null };
  holders: RiskFact & { top10Share: number | null; count: number | null };
  exit: RiskFact & { term: Terms['exit'] | null };
  incidents: RiskFact & { count: number };
}

export type RiskBySlug = Record<string, RiskFacts>;

/* -------------------------------------------------------------------------------------------- */
/* Inputs                                                                                        */
/* -------------------------------------------------------------------------------------------- */

/** The rows of contract_facts the mapper reads, as lib/facts.ts returns them. */
export interface FactRowLike<F extends ContractFacts = ContractFacts> {
  chainId: number;
  address: string;
  facts: F;
  blockNumber: number;
  checkedAt: string;
}

export interface RiskInput {
  slug: string;
  provider: string;
  providerName: string;
  /** Time of the read behind the summary (VaultSummary.asOf). */
  asOf: string | null;
  /** Share-token history fully indexed (the vault page shows holders only then). */
  holdersIndexed: boolean;
  /** Vault, token and feed rows of the product. */
  contracts: FactRowLike[];
  /** Admin rows by `chainId:address` (lowercase). */
  admins: Map<string, FactRowLike<AdminFacts>>;
  /** The product has an Avant PriceStorage contract in the registry. */
  priceStorage: boolean;
  /**
   * We read the share price on-chain ourselves (Morpho's on-chain read, our daily convertToAssets
   * samples behind a house APY), as the headline source line on the vault page says.
   */
  sharePriceOnchain: boolean;
  /** Price source from the product's reviewed config, where it has one (savings tokens read on-chain). */
  reviewedPrice?: { kind: PriceKind; text: string; detail: string; source: string };
  holders: { count: number; top10Share: number } | null;
  /** The batched holders read failed on this load: holders are not recorded, not zero. */
  holdersFailed?: boolean;
  terms: Terms | null;
  audits: ProviderAudits | null;
  /** Date our audit record was last checked, for the "not recorded" line. */
  auditsCheckedAt: string;
  incidents: readonly CuratedIncident[];
  /** Newest verifiedAt of the curated incident record. */
  incidentsCheckedAt: string;
}

/** Providers whose share token we index from Transfer events (lib/vault.ts). */
export const HOLDER_PROVIDERS = new Set(['midas', 'accountable', 'avant', 'atoma']);

const NOT_RECORDED = 'Not recorded';
const key = (chainId: number, address: string) => `${chainId}:${address.toLowerCase()}`;
const isZero = (a: string) => /^0x0{40}$/i.test(a);

function oldestIso(dates: (string | null | undefined)[]): string | null {
  const ms = dates.map((d) => (d ? Date.parse(d) : NaN)).filter(Number.isFinite);
  return ms.length ? new Date(Math.min(...ms)).toISOString() : null;
}

/** Seconds as whole days, hours or minutes. */
export function delayText(seconds: number): string {
  if (seconds === 0) return 'no delay';
  if (seconds % 86_400 === 0) return `${seconds / 86_400} ${seconds === 86_400 ? 'day' : 'days'}`;
  if (seconds % 3_600 === 0) return `${seconds / 3_600} ${seconds === 3_600 ? 'hour' : 'hours'}`;
  return `${Math.round(seconds / 60)} min`;
}

/** "2025-09" or "2025-09-15" as "Sep 2025" or "Sep 15, 2025", UTC. */
export function auditDate(d: string): string {
  const [y, m, day] = d.split('-');
  if (!y || !m) return d;
  const t = Date.UTC(Number(y), Number(m) - 1, day ? Number(day) : 1);
  return new Date(t).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    year: 'numeric',
    ...(day ? { day: 'numeric' } : {}),
  });
}

/* -------------------------------------------------------------------------------------------- */
/* The six facts                                                                                 */
/* -------------------------------------------------------------------------------------------- */

function auditsFact(i: RiskInput): RiskFacts['audits'] {
  const a = i.audits;
  if (!a || a.reports.length === 0)
    return {
      known: false,
      text: NOT_RECORDED,
      detail: `No audit list recorded by us for ${i.providerName}. Our record only, not a statement that no audit exists.`,
      source: 'Bearing audit record',
      asOf: i.auditsCheckedAt,
      count: null,
      newest: null,
    };
  const newest = a.reports.map((r) => r.date).toSorted((x, y) => y.localeCompare(x))[0]!;
  const n = a.reports.length;
  const scans = a.reports.filter((r) => r.kind === 'automated-scan').length;
  return {
    known: true,
    text: `${n} on our list, newest ${auditDate(newest)}`,
    detail: `${n} ${n === 1 ? 'report' : 'reports'} of ${i.providerName}’s contracts on our list${scans ? ` (${scans} automated ${scans === 1 ? 'scan' : 'scans'})` : ''}, newest ${auditDate(newest)}. ${a.note} They cover the provider’s contracts, not necessarily this product’s deployment.`,
    source: `${i.providerName}’s audit list`,
    asOf: a.checkedAt,
    count: n,
    newest,
  };
}

type Power = { relation: string; chainId: number; address: string };

/** Owner and upgrade power of the product's vault and token contracts. */
function powersOf(rows: FactRowLike[]): Power[] {
  const out: Power[] = [];
  for (const r of rows) {
    const f = r.facts;
    if (f.kind !== 'vault' && f.kind !== 'token') continue;
    for (const c of f.controllers)
      if (c.relation === 'owner' || c.relation === 'proxyAdmin')
        out.push({ relation: c.relation, chainId: r.chainId, address: c.address });
    if (f.proxy.admin && !f.controllers.some((c) => c.address === f.proxy.admin))
      out.push({ relation: 'proxyAdmin', chainId: r.chainId, address: f.proxy.admin });
  }
  return out;
}

/** Follows a contract admin's owner (a ProxyAdmin owned by a Safe) up to two levels. */
function resolve(
  p: { chainId: number; address: string },
  admins: RiskInput['admins'],
  depth = 2,
): FactRowLike<AdminFacts> | null {
  const a = admins.get(key(p.chainId, p.address)) ?? null;
  if (!a) return null;
  const f = a.facts;
  if ((f.type === 'contract' || f.type === 'proxy-admin') && f.owner && depth > 0) {
    const up = resolve({ chainId: p.chainId, address: f.owner }, admins, depth - 1);
    if (up) return up;
  }
  return a;
}

function kindOf(a: FactRowLike<AdminFacts> | null): ControlKind {
  if (!a) return 'unread';
  const t = a.facts.type;
  return t === 'eoa'
    ? 'single-key'
    : t === 'safe'
      ? 'safe'
      : t === 'timelock'
        ? 'timelock'
        : 'contract';
}

function controlFact(i: RiskInput): RiskFacts['control'] {
  const own = i.contracts.filter(
    (r): r is FactRowLike<VaultFacts | TokenFacts> =>
      r.facts.kind === 'vault' || r.facts.kind === 'token',
  );
  const none = (detail: string): RiskFacts['control'] => ({
    known: false,
    text: NOT_RECORDED,
    detail,
    source: 'Contract reads',
    asOf: oldestIso(own.map((r) => r.checkedAt)),
    kinds: [],
    timelockSeconds: null,
  });
  if (own.length === 0)
    return none(
      `We do not check the owner and upgrade rights of ${i.providerName} contracts yet, so who can upgrade or own them is not recorded.`,
    );
  const powers = powersOf(own).filter((p) => !isZero(p.address));
  const resolved = powers.map((p) => ({ p, a: resolve(p, i.admins) }));
  const morphoLocks = own.flatMap((r) =>
    r.facts.morpho?.timelockSeconds != null ? [r.facts.morpho.timelockSeconds] : [],
  );
  const adminLocks = resolved.flatMap(({ a }) =>
    a?.facts.timelock ? [a.facts.timelock.minDelaySeconds] : [],
  );
  const locks = [...morphoLocks, ...adminLocks];
  const timelockSeconds = locks.length ? Math.min(...locks) : null;
  const kinds = [...new Set(resolved.map(({ a }) => kindOf(a)))];
  if (morphoLocks.some((s) => s > 0) && !kinds.includes('timelock')) kinds.push('timelock');
  const upgradeable = own.some((r) =>
    ['eip1967', 'eip1967-beacon', 'eip1822'].includes(r.facts.proxy.pattern),
  );
  if (powers.length === 0)
    return none(
      upgradeable
        ? 'The contracts are upgradeable proxies, but no owner or upgrade admin was found in the reads (the admin slot is empty and no owner() answered).'
        : 'No owner or upgrade admin was found in the contract reads.',
    );
  const safes = [
    ...new Set(resolved.flatMap(({ a }) => (a?.facts.safe ? [a.facts.safe.summary] : []))),
  ];
  const parts: string[] = [];
  if (safes.length) parts.push(`Safe ${safes.join(', ')}`);
  if (kinds.includes('single-key')) parts.push('single key');
  if (kinds.includes('contract')) parts.push('other contract');
  if (kinds.includes('unread')) parts.push('type not read');
  const lockText =
    adminLocks.length > 0
      ? `timelock ${delayText(Math.min(...adminLocks))}`
      : morphoLocks.length > 0
        ? `vault timelock ${delayText(Math.min(...morphoLocks))}`
        : 'no timelock read';
  parts.push(lockText);
  const relations = [
    ...new Set(powers.map((p) => (p.relation === 'owner' ? 'owner' : 'upgrade admin'))),
  ];
  const text = parts.join(', ');
  return {
    known: true,
    text: text.charAt(0).toUpperCase() + text.slice(1),
    detail:
      `${relations.join(' and ')} of ${own.length === 1 ? 'the one contract' : `the ${own.length} contracts`} read${upgradeable ? ' (upgradeable proxies)' : ''}: ${parts.join(', ')}.`.replace(
        /^./,
        (c) => c.toUpperCase(),
      ),
    source: 'Contract reads on-chain',
    asOf: oldestIso(own.map((r) => r.checkedAt)),
    kinds,
    timelockSeconds,
  };
}

function priceFact(i: RiskInput): RiskFacts['price'] {
  const feeds = i.contracts.filter((r): r is FactRowLike<FeedFacts> => r.facts.kind === 'feed');
  const read = oldestIso(i.contracts.map((r) => r.checkedAt));
  if (i.provider === 'midas') {
    const updated = feeds.flatMap((f) =>
      f.facts.updatedAt ? [new Date(f.facts.updatedAt * 1000).toISOString()] : [],
    );
    return {
      known: true,
      kind: 'nav-feed',
      text: 'Midas NAV feed',
      detail: `NAV per token from Midas’s price feed contract on-chain${feeds.length ? ` (${feeds.length} ${feeds.length === 1 ? 'feed' : 'feeds'} read)` : ''}.`,
      source: 'Midas NAV feed, on-chain',
      asOf: oldestIso([...updated, read]) ?? i.asOf,
    };
  }
  if (i.provider === 'atoma')
    return {
      known: true,
      kind: 'operator-nav',
      text: 'Operator-posted NAV',
      detail: 'NAV per share the operator posts on-chain (TotalAssetsUpdated events).',
      source: 'Atoma vault contract, on-chain',
      asOf: i.asOf,
    };
  if (i.priceStorage)
    return {
      known: true,
      kind: 'price-storage',
      text: 'Avant PriceStorage',
      detail: 'Price per token set in Avant’s PriceStorage contract (PriceSet events, on-chain).',
      source: 'Avant PriceStorage, on-chain',
      asOf: i.asOf,
    };
  if (i.reviewedPrice) return { known: true, ...i.reviewedPrice, asOf: i.asOf };
  const erc4626 = i.contracts.some(
    (r) => (r.facts.kind === 'vault' || r.facts.kind === 'token') && r.facts.standards.erc4626,
  );
  if (erc4626)
    return {
      known: true,
      kind: 'erc4626',
      text: 'Vault contract (ERC-4626)',
      detail:
        'The share price is the vault contract’s own ERC-4626 conversion (convertToAssets), read on-chain.',
      source: 'Contract reads on-chain',
      asOf: read,
    };
  if (i.sharePriceOnchain)
    return {
      known: true,
      kind: 'onchain-reads',
      text: 'Share price read on-chain',
      detail:
        'We read the vault’s share price on-chain. Our contract reads did not record an ERC-4626 conversion for it, so how the contract sets the price is not recorded.',
      source: 'On-chain share-price reads',
      asOf: i.asOf,
    };
  return {
    known: false,
    kind: 'provider-api',
    text: NOT_RECORDED,
    detail:
      i.contracts.length > 0
        ? `The share price we show comes from the ${i.providerName} API. Our contract reads found no ERC-4626 conversion on this vault, so how the contract sets the price is not recorded.`
        : `The share price we show comes from the ${i.providerName} API. How the contract sets it is not recorded: we do not read this provider’s contracts yet.`,
    source: `${i.providerName} API`,
    asOf: i.asOf,
  };
}

function holdersFact(i: RiskInput): RiskFacts['holders'] {
  const base = { source: 'Own indexer, share-token Transfer events', asOf: i.asOf };
  if (!HOLDER_PROVIDERS.has(i.provider))
    return {
      ...base,
      known: false,
      text: NOT_RECORDED,
      detail: `We do not index the share token of ${i.providerName} products, so holders are not recorded.`,
      source: 'Own indexer',
      asOf: null,
      top10Share: null,
      count: null,
    };
  if (i.holdersFailed)
    return {
      ...base,
      known: false,
      text: NOT_RECORDED,
      detail: 'The holders read did not complete on this load; it runs again on the next one.',
      top10Share: null,
      count: null,
    };
  if (!i.holdersIndexed)
    return {
      ...base,
      known: false,
      text: NOT_RECORDED,
      detail: 'The share token’s history is still backfilling; holders appear when it completes.',
      top10Share: null,
      count: null,
    };
  if (!i.holders)
    return {
      ...base,
      known: false,
      text: NOT_RECORDED,
      detail: 'No address holds a balance of the share token in the indexed history.',
      top10Share: null,
      count: null,
    };
  const h = i.holders;
  const share = `${(h.top10Share * 100).toFixed(0)}%`;
  return {
    ...base,
    known: true,
    text: `${share} of supply`,
    detail: `The 10 largest of ${h.count.toLocaleString('en-US')} holders hold ${share} of the share-token supply.`,
    top10Share: h.top10Share,
    count: h.count,
  };
}

const EXIT_TEXT: Record<Terms['exit'], string> = {
  instant: 'Instant',
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  'open-ended': 'Open-ended',
  'fixed-term': 'Fixed term',
  unknown: NOT_RECORDED,
};

function exitFact(i: RiskInput): RiskFacts['exit'] {
  const t = i.terms;
  if (!t || t.exit === 'unknown')
    return {
      known: false,
      text: NOT_RECORDED,
      detail:
        t?.exitBasis ??
        `The ${i.providerName} data we read does not state how or when holders can redeem.`,
      source: `${i.providerName} data`,
      asOf: i.asOf,
      term: t ? t.exit : null,
    };
  return {
    known: true,
    text: EXIT_TEXT[t.exit],
    detail: t.exitBasis ?? EXIT_TEXT[t.exit],
    source: `${i.providerName} data`,
    asOf: i.asOf,
    term: t.exit,
  };
}

function incidentsFact(i: RiskInput): RiskFacts['incidents'] {
  const n = i.incidents.length;
  const latest = i.incidents
    .map((x) => x.date)
    .toSorted()
    .at(-1);
  return {
    known: true,
    text: n === 0 ? 'None documented' : `${n} documented`,
    detail:
      n === 0
        ? 'No incident in our curated record names this product. The record lists events documented by public sources; it is not exhaustive.'
        : `${n} ${n === 1 ? 'incident in our curated record names' : 'incidents in our curated record name'} this product, the latest on ${auditDate(latest!)}.`,
    source: 'Bearing incident record',
    asOf: i.incidentsCheckedAt,
    count: n,
  };
}

export function riskFactsOf(i: RiskInput): RiskFacts {
  return {
    audits: auditsFact(i),
    control: controlFact(i),
    price: priceFact(i),
    holders: holdersFact(i),
    exit: exitFact(i),
    incidents: incidentsFact(i),
  };
}

/* -------------------------------------------------------------------------------------------- */
/* Filters                                                                                       */
/* -------------------------------------------------------------------------------------------- */

export const AUDITS_LABEL = { listed: 'Audit reports listed', none: 'Not recorded' } as const;
export const AUDITS_ORDER = ['listed', 'none'] as const;
export const auditsBucket = (r: RiskFacts) => (r.audits.known ? 'listed' : 'none');

export const CONTROL_LABEL: Record<ControlKind | 'none', string> = {
  timelock: 'Timelock or vault timelock',
  safe: 'Safe multisig',
  'single-key': 'Single key (EOA)',
  contract: 'Other contract',
  unread: 'Admin type not read',
  none: 'Not recorded',
};
export const CONTROL_ORDER = ['timelock', 'safe', 'single-key', 'contract', 'none'] as const;
/** A product matches a control value when any owner or upgrade admin is of that kind. */
export const controlMatches = (r: RiskFacts, v: string) =>
  v === 'none' ? !r.control.known : (r.control.kinds as string[]).includes(v);

export const PRICE_LABEL: Record<PriceKind, string> = {
  'nav-feed': 'Issuer NAV feed or oracle',
  'operator-nav': 'Operator-posted NAV',
  'price-storage': 'Price contract (PriceStorage)',
  erc4626: 'Vault contract (ERC-4626)',
  'onchain-reads': 'Share price read on-chain',
  'provider-api': 'Not recorded (provider API)',
};
export const PRICE_ORDER: PriceKind[] = [
  'erc4626',
  'nav-feed',
  'operator-nav',
  'price-storage',
  'onchain-reads',
  'provider-api',
];

export const TOP10_LABEL = {
  lt50: 'Under 50%',
  '50-90': '50% to 90%',
  gte90: '90% or more',
  none: 'Not recorded',
} as const;
export const TOP10_ORDER = ['lt50', '50-90', 'gte90', 'none'] as const;
export function top10Bucket(r: RiskFacts): (typeof TOP10_ORDER)[number] {
  const s = r.holders.top10Share;
  if (s === null) return 'none';
  return s < 0.5 ? 'lt50' : s < 0.9 ? '50-90' : 'gte90';
}

export const INCIDENTS_LABEL = { some: 'One or more documented', none: 'None documented' } as const;
export const INCIDENTS_ORDER = ['some', 'none'] as const;
export const incidentsBucket = (r: RiskFacts) => (r.incidents.count > 0 ? 'some' : 'none');

/** Coverage of each fact: how many products have it recorded. */
export function riskCoverage(all: RiskFacts[]): Record<RiskKey, number> {
  return Object.fromEntries(
    RISK_KEYS.map((k) => [k, all.filter((r) => r[k].known).length]),
  ) as Record<RiskKey, number>;
}
