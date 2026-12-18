import 'server-only';
import {
  EVENT_COVERAGE,
  PROVIDER_EVENT_COVERAGE,
  collapseNavDrops,
  isHeldBack,
  isUnreliableStored,
  ONCHAIN_PROVIDERS,
  readCategory,
  type EventSource,
} from '@bearing/core';
import { productEvents } from '@bearing/db';
import { and, desc, eq, gte, inArray, like, ne, notInArray, or, sql } from 'drizzle-orm';
import { getUniverse } from './data';
import { getDb } from './db';

/** Slug prefix of the products an event belongs to: a provider slug, or `tydro`. */
export type EventProvider = string;

export interface ProductEvent {
  id: number;
  /**
   * incident: curated and documented (the Incidents page); change: a fact that changed;
   * detected: found by an automatic rule, unverified (shown under Changes as "Detected, unverified").
   */
  category: 'incident' | 'change' | 'detected';
  kind: string;
  productSlug: string;
  chainId: number | null;
  at: string;
  blockNumber: number | null;
  txHash: string | null;
  source: string;
  title: string;
  details: Record<string, unknown>;
  /** Set when several near-identical NAV updates of one feed were folded into this event. */
  merged?: { count: number; from: string; to: string };
  /** First stored snapshot of the source this provider is watched through, ISO. */
  trackedSince?: string;
}

export type EventCategory = ProductEvent['category'];

const COLUMNS = {
  id: productEvents.id,
  category: productEvents.category,
  kind: productEvents.kind,
  productSlug: productEvents.productSlug,
  chainId: productEvents.chainId,
  at: productEvents.at,
  blockNumber: productEvents.blockNumber,
  txHash: productEvents.txHash,
  source: productEvents.source,
  title: productEvents.title,
  details: productEvents.details,
};

type DbRow = Omit<ProductEvent, 'category' | 'at' | 'blockNumber'> & {
  category: string;
  at: Date;
  blockNumber: number | null;
};

const toEvent = (r: DbRow): ProductEvent => ({
  ...r,
  // Rows written before rules stopped publishing incidents are reclassified here.
  category: readCategory(r.category, r.source),
  at: new Date(r.at).toISOString(),
  blockNumber: r.blockNumber === null ? null : Number(r.blockNumber),
});

/** Slug prefix of a provider, to the api_snapshots source whose first row starts its tracking. */
const SNAPSHOT_SOURCE_OF_PREFIX: Record<string, string> = {
  accountable: 'accountable',
  morpho: 'morpho:vaults',
  lagoon: 'lagoon:vaults',
  euler: 'euler:vaults',
  atoma: 'atoma:vaults',
  tydro: 'aave:markets',
  avant: 'aave:markets',
  kamino: 'kamino:vaults',
  upshift: 'upshift:vaults',
  nest: 'nest:vaults',
  ember: 'ember:vaults',
  pareto: 'pareto:vaults',
  wildcat: 'wildcat:markets',
  // Event slugs of a Curvance market token (the vault's prefix, curvance, is an on-chain product).
  curvancemarket: 'curvance:markets',
  concrete: 'concrete:vaults',
  blockhouse: 'blockhouse:vaults',
  ...Object.fromEntries(ONCHAIN_PROVIDERS.map((p) => [p, 'onchain:vaults'])),
};

const sourceOfSlug = (slug: string) => SNAPSHOT_SOURCE_OF_PREFIX[slug.split('-')[0] ?? ''] ?? '';

async function trackingStarts(): Promise<Record<string, number>> {
  const sources = [...new Set(Object.values(SNAPSHOT_SOURCE_OF_PREFIX))];
  const rows = (await getDb().execute(
    sql`select source, min(fetched_at) as first from api_snapshots
        where source in (${sql.join(
          sources.map((x) => sql`${x}`),
          sql`, `,
        )})
        group by source`,
  )) as unknown as { source: string; first: Date | string | null }[];
  return Object.fromEntries(
    rows.flatMap((r) => (r.first ? [[r.source, new Date(r.first).getTime()] as const] : [])),
  );
}

/**
 * What the pages and feeds may show, applied to every read:
 * - rows that are not facts: the first reading of a control field, an APY drop that was judged
 *   on one snapshot pair (both written before the stricter rules);
 * - events observed from snapshots in the first 7 days of that provider's tracking (held back);
 * - runs of near-identical NAV updates of one feed (folded into the largest).
 */
function clean(events: ProductEvent[], starts: Record<string, number>): ProductEvent[] {
  const visible = events.flatMap((e) => {
    if (isUnreliableStored(e.kind, e.details)) return [];
    if (!Array.isArray(e.details.observedBetween)) return [e];
    const start = starts[sourceOfSlug(e.productSlug)];
    if (start === undefined) return [e];
    return isHeldBack(e.at, start) ? [] : [{ ...e, trackedSince: new Date(start).toISOString() }];
  });
  return collapseNavDrops(visible);
}

/** Stored categories behind each shown category. Only curated rows are incidents. */
function categoryFilter(category: EventCategory | undefined) {
  if (!category) return undefined;
  if (category === 'incident')
    return and(eq(productEvents.category, 'incident'), eq(productEvents.source, 'curated'));
  if (category === 'detected')
    return or(
      eq(productEvents.category, 'detected'),
      and(eq(productEvents.category, 'incident'), ne(productEvents.source, 'curated')),
    );
  return eq(productEvents.category, 'change');
}

/** Events of one product, newest first (changes and detected; curated incidents live in core). */
export async function getProductEvents(slug: string, limit = 200): Promise<ProductEvent[]> {
  // Products the issuer does not show publicly have no events here (Universe.hidden).
  if ((await getUniverse()).hidden.includes(slug)) return [];
  const [rows, starts] = await Promise.all([
    getDb()
      .select(COLUMNS)
      .from(productEvents)
      .where(eq(productEvents.productSlug, slug))
      .orderBy(desc(productEvents.at))
      .limit(limit * 2),
    trackingStarts(),
  ]);
  return clean(rows.map(toEvent), starts).slice(0, limit);
}

interface EventQuery {
  category?: EventCategory;
  provider?: EventProvider;
  /** Only these products (an empty list matches nothing). */
  slugs?: string[];
  chainId?: number;
  kind?: string;
  /** Events at or after this time, ms since epoch. */
  sinceMs?: number;
  limit?: number;
}

/**
 * Newest events across products, optionally one category and one provider (slug prefix:
 * midas-, accountable-, morpho-). Uses product_events_at.
 */
export async function getEvents(opts: EventQuery): Promise<ProductEvent[]> {
  if (opts.slugs && opts.slugs.length === 0) return [];
  const hidden = (await getUniverse()).hidden;
  const where = and(
    categoryFilter(opts.category),
    opts.provider ? like(productEvents.productSlug, `${opts.provider}-%`) : undefined,
    opts.slugs ? inArray(productEvents.productSlug, opts.slugs) : undefined,
    hidden.length ? notInArray(productEvents.productSlug, hidden) : undefined,
    opts.chainId !== undefined ? eq(productEvents.chainId, opts.chainId) : undefined,
    opts.kind ? eq(productEvents.kind, opts.kind) : undefined,
    opts.sinceMs !== undefined ? gte(productEvents.at, new Date(opts.sinceMs)) : undefined,
  );
  const limit = opts.limit ?? 300;
  const [rows, starts] = await Promise.all([
    getDb()
      .select(COLUMNS)
      .from(productEvents)
      .where(where)
      .orderBy(desc(productEvents.at))
      .limit(limit * 2),
    trackingStarts(),
  ]);
  return clean(rows.map(toEvent), starts).slice(0, limit);
}

/**
 * Rule-detected events, unverified: APY, NAV and share price drops, and pauses seen from
 * snapshots. These are NOT incidents. The Changes page lists them with the label "Detected,
 * unverified" (see the notes in the coordinator report); the Incidents page never does.
 */
export const getDetectedEvents = (opts: Omit<EventQuery, 'category'> = {}) =>
  getEvents({ ...opts, category: 'detected' });

/** Facts that changed (no detections), same cleaning as getEvents. */
export const getChangeEvents = (opts: Omit<EventQuery, 'category'> = {}) =>
  getEvents({ ...opts, category: 'change' });

/** How many events of each category exist after cleaning, for filter labels. */
export async function getEventCounts(
  provider?: EventProvider,
  slugs?: string[],
): Promise<{ incident: number; change: number; detected: number }> {
  if (slugs && slugs.length === 0) return { incident: 0, change: 0, detected: 0 };
  const all = await getEvents({ provider, slugs, limit: 5000 });
  const n = (c: EventCategory) => all.filter((e) => e.category === c).length;
  return { incident: n('incident'), change: n('change'), detected: n('detected') };
}

/**
 * When snapshot-based tracking started. With a product slug: the first snapshot of the source that
 * product is watched through, null when none watches it. Without one: the first snapshot of any
 * source. Providers added later start later, so a page that shows this date says so; each event
 * carries its own source's start (`trackedSince`).
 */
export async function getSnapshotTrackingStart(slug?: string): Promise<string | null> {
  const starts = await trackingStarts();
  if (slug !== undefined) {
    const at = starts[sourceOfSlug(slug)];
    return at === undefined ? null : new Date(at).toISOString();
  }
  const firsts = Object.values(starts);
  return firsts.length ? new Date(Math.min(...firsts)).toISOString() : null;
}

/** Slugs of products that have at least one stored event (to tell covered providers apart). */
export async function getSlugsWithEvents(): Promise<string[]> {
  const rows = await getDb()
    .selectDistinct({ slug: productEvents.productSlug })
    .from(productEvents);
  return rows.map((r) => r.slug);
}

/**
 * What the change log watches for one provider, from core's PROVIDER_EVENT_COVERAGE. Null when no
 * rule runs for the provider, so the page says "not covered" instead of showing an empty list.
 */
export function providerCoverage(provider: string): { how: string; tracks: string[] } | null {
  const c = PROVIDER_EVENT_COVERAGE[provider];
  if (!c) return null;
  return {
    how: c.sources.map((s: EventSource) => EVENT_COVERAGE[s].method).join(' '),
    tracks: c.tracks,
  };
}
