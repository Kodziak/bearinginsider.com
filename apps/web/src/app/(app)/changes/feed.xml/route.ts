import { getChanges } from '@/lib/changes';
import { getUniverse } from '@/lib/data';
import { getEvents } from '@/lib/events';
import { eventItem, rssResponse, type FeedItem } from '@/lib/feed';
import { date, PROVIDER_NAME } from '@/lib/format';
import { SITE_NAME, SITE_URL } from '@/lib/site';

/**
 * RSS 2.0: products launched in the last 30 days, configuration changes of the last 30 days and
 * rule-detected events, labelled "Detected, unverified". Documented incidents are in
 * /incidents/feed.xml. Items carry the time of the underlying change.
 */
export async function GET() {
  const u = await getUniverse();
  const [c, changes] = await Promise.all([
    getChanges(u),
    getEvents({ sinceMs: u.now - 30 * 86_400_000, limit: 100 }),
  ]);
  const names = new Map(u.vaults.map((v) => [v.slug, v.name]));
  const items: FeedItem[] = [
    ...c.newProducts.map((p): FeedItem => ({
      guid: `${SITE_URL}/changes#launch-${p.slug}`,
      title: `${p.name} went live`,
      link: `${SITE_URL}/vaults/${p.slug}`,
      at: p.since,
      category: 'Launch',
      description: `${p.name} (${PROVIDER_NAME[p.provider] ?? p.provider}) live since ${date(p.since)}. Basis: ${p.basis}.`,
    })),
    ...changes.map((e) => eventItem(e, names.get(e.productSlug) ?? e.productSlug)),
  ];
  return rssResponse({
    title: `${SITE_NAME}: changes`,
    description:
      'New tokenized yield products, configuration changes and drops found by automatic rules (labelled "Detected, unverified") of the last 30 days, each with its source and date. Facts only, no ratings.',
    page: '/changes',
    self: '/changes/feed.xml',
    items,
  });
}
