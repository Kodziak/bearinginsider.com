import { CURATED_INCIDENTS } from '@bearing/core';
import { getUniverse } from '@/lib/data';
import { rssResponse, type FeedItem } from '@/lib/feed';
import { SITE_NAME, SITE_URL } from '@/lib/site';

/**
 * RSS 2.0: documented incidents only, newest first. Rule-detected events and changes are in
 * /changes/feed.xml. ?curator=<name> keeps the incidents naming that curator or their products.
 */
export async function GET(req: Request) {
  const curatorParam = new URL(req.url).searchParams.get('curator');
  const universe = await getUniverse();
  const curator =
    curatorParam && universe.vaults.some((v) => v.curator === curatorParam) ? curatorParam : null;
  const slugs = curator
    ? universe.vaults.filter((v) => v.curator === curator).map((v) => v.slug)
    : undefined;

  const items: FeedItem[] = CURATED_INCIDENTS.filter(
    (i) =>
      !curator ||
      i.curators.some((c) => c.name === curator) ||
      i.productSlugs.some((s) => slugs?.includes(s)),
  ).map((i): FeedItem => {
    return {
      guid: `${SITE_URL}/incidents#${i.id}`,
      title: i.title,
      link: `${SITE_URL}/incidents#${i.id}`,
      at: Date.parse(`${i.date}T00:00:00Z`),
      category: 'Documented incident',
      description: `${i.summary} Status: ${i.status}. Sources: ${i.sources.map((s) => `${s.label} (${s.url})`).join('; ')}. Verified ${i.verifiedAt}.`,
    };
  });

  return rssResponse({
    title: `${SITE_NAME}: documented incidents${curator ? ` for curator ${curator}` : ''}`,
    description:
      'Documented incidents for tokenized yield products, each with its sources and verification date. Curated by hand, not detected by rules. Facts only, no ratings.',
    page: '/incidents',
    self: `/incidents/feed.xml${curator ? `?curator=${encodeURIComponent(curator)}` : ''}`,
    items,
  });
}
