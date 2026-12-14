import { notFound } from 'next/navigation';
import { getUniverse } from '@/lib/data';
import { getProductEvents } from '@/lib/events';
import { eventItem, rssResponse } from '@/lib/feed';
import { SITE_NAME } from '@/lib/site';

/** RSS 2.0: the latest events of one product, newest first. */
export async function GET(_req: Request, ctx: RouteContext<'/vaults/[slug]/feed.xml'>) {
  const { slug } = await ctx.params;
  const universe = await getUniverse();
  const vault = universe.vaults.find((v) => v.slug === slug);
  if (!vault) notFound();
  const events = await getProductEvents(slug, 100);
  return rssResponse({
    title: `${SITE_NAME}: ${vault.name} incidents and changes`,
    description: `Incidents and changes recorded for ${vault.name}, each with its source and date. Facts only, no ratings.`,
    page: `/vaults/${slug}`,
    self: `/vaults/${slug}/feed.xml`,
    items: events.map((e) => eventItem(e, vault.name)),
  });
}
