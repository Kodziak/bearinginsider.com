import { guardQuery } from '@/lib/api/guards';
import { queryEvents } from '@/lib/api/events';
import { handle, ok, options, parseQuery } from '@/lib/api/http';
import { eventsQuery } from '@/lib/api/schemas';
import { metaFor } from '@/lib/api/licensing';

export const OPTIONS = options;

export function GET(req: Request) {
  return handle(req, 'standard', async () => {
    guardQuery(req);
    const q = parseQuery(eventsQuery, req);
    const { items, total, sources, gated } = await queryEvents(q);
    return ok(items, {
      ...metaFor([{ sources: items.flatMap((e) => e.sources), gated }], sources),
      source:
        'Own indexer (on-chain events) and snapshot comparisons; events found in third-party APIs are listed without their figures',
      asOf: items[0]?.at ?? null,
      anchor: 'events',
      total,
      limit: q.limit,
      offset: q.offset,
    });
  });
}
