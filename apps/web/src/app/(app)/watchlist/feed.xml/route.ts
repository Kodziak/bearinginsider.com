import type { NextRequest } from 'next/server';
import { getUniverse } from '@/lib/data';
import { getEvents } from '@/lib/events';
import { eventItem, rssResponse } from '@/lib/feed';
import { SITE_NAME } from '@/lib/site';
import { parseWatch, WATCH_DAYS, watchlistFeedPath, watchlistPath } from '@/lib/watchlist';

/**
 * RSS 2.0: incidents, changes and detected events of the products named in `?slugs=`. The list is
 * in the address, nothing about the reader is stored, so anyone with the link reads the same feed.
 */
export async function GET(req: NextRequest) {
  const u = await getUniverse();
  const names = new Map(u.vaults.map((v) => [v.slug, v.name]));
  const slugs = parseWatch(req.nextUrl.searchParams.get('slugs')).filter((s) => names.has(s));
  if (!slugs.length)
    return new Response('Name at least one tracked product: ?slugs=midas-mhyper', { status: 400 });
  const events = await getEvents({
    slugs,
    sinceMs: u.now - WATCH_DAYS * 86_400_000,
    limit: 200,
  });
  return rssResponse({
    title: `${SITE_NAME}: watchlist, ${slugs.length} product${slugs.length === 1 ? '' : 's'}`,
    description: `Incidents, configuration changes and drops found by automatic rules (labelled "Detected, unverified") in the last ${WATCH_DAYS} days for ${slugs.map((s) => names.get(s)).join(', ')}. Facts only, no ratings.`,
    page: watchlistPath(slugs),
    self: watchlistFeedPath(slugs),
    items: events.map((e) => eventItem(e, names.get(e.productSlug) ?? e.productSlug)),
  });
}
