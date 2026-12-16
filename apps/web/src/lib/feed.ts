import type { ProductEvent } from '@/lib/events';
import { SITE_URL } from '@/lib/site';

export interface FeedItem {
  guid: string;
  title: string;
  link: string;
  at: number;
  category: string;
  description: string;
}

const esc = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');

export const FEED_SOURCE_LABEL: Record<string, string> = {
  'on-chain': 'On-chain, own indexer',
  'accountable-api': 'Accountable API snapshots',
  'morpho-api': 'Morpho API snapshots',
  'lagoon-api': 'Lagoon API',
  'euler-api': 'Euler API',
  'kamino-api': 'Kamino API',
  'upshift-api': 'Upshift API',
  'nest-api': 'Nest API',
  'ember-api': 'Ember API',
  'wildcat-onchain': 'Wildcat contracts',
  'onchain-snapshot': 'On-chain reads',
  'contract-facts': 'Contract checks',
  curated: 'Curated',
};

/** RSS 2.0 response, newest item first. `self` is the feed's own path, `page` the page it mirrors. */
export function rssResponse(opts: {
  title: string;
  description: string;
  page: string;
  self: string;
  items: FeedItem[];
}): Response {
  const items = opts.items.toSorted((a, b) => b.at - a.at);
  const newest = items[0]?.at ?? Date.now();
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>${esc(opts.title)}</title>
<link>${esc(`${SITE_URL}${opts.page}`)}</link>
<description>${esc(opts.description)}</description>
<language>en</language>
<lastBuildDate>${new Date(newest).toUTCString()}</lastBuildDate>
<atom:link href="${esc(`${SITE_URL}${opts.self}`)}" rel="self" type="application/rss+xml" />
${items
  .map(
    (i) => `<item>
<title>${esc(i.title)}</title>
<link>${esc(i.link)}</link>
<guid isPermaLink="false">${esc(i.guid)}</guid>
<pubDate>${new Date(i.at).toUTCString()}</pubDate>
<category>${esc(i.category)}</category>
<description>${esc(i.description)}</description>
</item>`,
  )
  .join('\n')}
</channel>
</rss>
`;
  return new Response(xml, {
    headers: {
      'content-type': 'application/rss+xml; charset=utf-8',
      'cache-control': 'public, max-age=300, s-maxage=900',
      'access-control-allow-origin': '*',
    },
  });
}

const FEED_CATEGORY: Record<ProductEvent['category'], string> = {
  incident: 'Incident',
  change: 'Change',
  detected: 'Detected, unverified',
};

/**
 * Feed item of a stored event. `at` is the time of the underlying event (a block time, or the
 * snapshot the change was seen in), never the time we processed it, so a re-run or a backfill
 * does not make old events look new. Detected events say so: nobody has verified them.
 */
export const eventItem = (e: ProductEvent, name: string): FeedItem => ({
  guid: `${SITE_URL}/${e.category === 'incident' ? 'incidents' : 'changes'}#event-${e.id}`,
  title: `${name}: ${e.title}`,
  link: `${SITE_URL}/vaults/${e.productSlug}`,
  at: Date.parse(e.at),
  category: FEED_CATEGORY[e.category],
  description: `${FEED_CATEGORY[e.category]} for ${name} on ${e.at.slice(0, 10)}. Source: ${FEED_SOURCE_LABEL[e.source] ?? e.source}.${e.txHash ? ` Transaction ${e.txHash}.` : ''}${e.merged ? ` Stands for ${e.merged.count} updates between ${e.merged.from.slice(0, 16).replace('T', ' ')} and ${e.merged.to.slice(0, 16).replace('T', ' ')} UTC.` : ''} ${e.category === 'detected' ? 'Found by an automatic rule and not verified. Not an incident.' : 'Recorded by a written rule.'}`,
});
