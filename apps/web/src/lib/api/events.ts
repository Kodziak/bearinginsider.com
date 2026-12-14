import 'server-only';
import { productEvents } from '@bearing/db';
import type { EventDto, PROVIDER_IDS } from '@bearing/core/api';
import { and, count, desc, eq, gte, like, sql } from 'drizzle-orm';
import { NAV_SETUP_ROUNDS } from '@bearing/core';
import { getDb } from '@/lib/db';
import { SITE_URL } from '@/lib/site';
import { chainLabel } from '@/lib/format';
import { applyLicence, type SourceKey } from '@bearing/core/api';
import { eventSourceKey, LICENCE, type LicencePolicy } from './licensing';

export interface EventFilter {
  provider?: (typeof PROVIDER_IDS)[number] | undefined;
  slug?: string | undefined;
  category?: 'incident' | 'change' | undefined;
  /** Epoch ms (parsed from the query). */
  since?: number | undefined;
  limit: number;
  offset: number;
}

/** Detected events, newest first, with every filter applied in SQL so the page and total are exact. */
export async function queryEvents(
  f: EventFilter,
  policy: LicencePolicy = LICENCE,
): Promise<{ items: EventDto[]; total: number; sources: SourceKey[]; gated: SourceKey[] }> {
  const where = and(
    f.category ? eq(productEvents.category, f.category) : undefined,
    f.slug ? eq(productEvents.productSlug, f.slug) : undefined,
    f.provider ? like(productEvents.productSlug, `${f.provider}-%`) : undefined,
    f.since !== undefined ? gte(productEvents.at, new Date(f.since)) : undefined,
    // A NAV drop in a feed's set-up rounds replaces a placeholder value (see isUnreliableStored).
    sql`not (${productEvents.kind} = 'nav-drop' and coalesce(case when ${productEvents.details}->>'roundId' ~ '^[0-9]+$' then (${productEvents.details}->>'roundId')::numeric between 1 and ${NAV_SETUP_ROUNDS} end, false))`,
  );
  const db = getDb();
  const [rows, totals] = await Promise.all([
    db
      .select({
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
      })
      .from(productEvents)
      .where(where)
      .orderBy(desc(productEvents.at), desc(productEvents.id))
      .limit(f.limit)
      .offset(f.offset),
    db.select({ n: count() }).from(productEvents).where(where),
  ]);
  const items = rows.map((r): EventDto => ({
    id: r.id,
    category: r.category === 'incident' ? 'incident' : 'change',
    kind: r.kind,
    productSlug: r.productSlug,
    url: `${SITE_URL}/vaults/${r.productSlug}`,
    chainId: r.chainId,
    chain: r.chainId === null ? null : chainLabel(r.chainId),
    at: new Date(r.at).toISOString(),
    blockNumber: r.blockNumber === null ? null : Number(r.blockNumber),
    txHash: r.txHash,
    source: r.source as EventDto['source'],
    title: r.title,
    details: r.details as Record<string, unknown>,
    withheld: [],
    sources: [],
  }));
  // The title and the evidence of an event carry the numbers of the source that detected it.
  const sources = new Set<SourceKey>();
  const gated = new Set<SourceKey>();
  const licensed = items.map((e) => {
    const src = eventSourceKey(e.source);
    const r = applyLicence(
      e,
      [
        { path: 'title', sources: [src] },
        { path: 'details', sources: [src] },
      ],
      policy,
    );
    for (const s of r.sources) sources.add(s.source);
    for (const g of r.gated) gated.add(g);
    return { ...r.row, withheld: r.withheld, sources: r.sources } as EventDto;
  });
  return {
    items: licensed,
    total: totals[0]?.n ?? 0,
    sources: [...sources],
    gated: [...gated],
  };
}

export type { EventDto };
