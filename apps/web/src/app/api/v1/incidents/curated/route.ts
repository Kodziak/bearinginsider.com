import { CURATED_INCIDENTS } from '@bearing/core';
import { licenceMeta, type CuratedIncidentDto } from '@bearing/core/api';
import { dayToIso, guardQuery } from '@/lib/api/guards';
import { handle, ok, options, page, parseQuery } from '@/lib/api/http';
import { curatedQuery } from '@/lib/api/schemas';
import { SITE_URL } from '@/lib/site';

export const OPTIONS = options;

export function GET(req: Request) {
  return handle(req, 'standard', async () => {
    guardQuery(req);
    const q = parseQuery(curatedQuery, req);
    const list = CURATED_INCIDENTS.filter(
      (i) =>
        (!q.provider || i.providers.includes(q.provider)) &&
        (!q.slug ||
          i.productSlugs.includes(q.slug) ||
          i.morphoVaults.some((v) => v.slug === q.slug)),
    )
      .toSorted((a, b) => b.date.localeCompare(a.date))
      .map((i): CuratedIncidentDto => ({
        id: i.id,
        date: i.date,
        dateNote: i.dateNote ?? null,
        title: i.title,
        summary: i.summary,
        impact: i.impact,
        status: i.status,
        verifiedOn: i.verifiedAt,
        sources: i.sources,
        providers: i.providers,
        productSlugs: i.productSlugs,
        morphoVaults: i.morphoVaults.map((v) => ({
          name: v.name,
          chainId: v.chainId,
          slug: v.slug,
        })),
        curators: i.curators.map((c) => ({ name: c.name, note: c.note ?? null })),
        url: `${SITE_URL}/incidents`,
      }));
    const { items, ...paging } = page(list, q.limit, q.offset);
    return ok(items, {
      ...licenceMeta([], []),
      source:
        'Curated by hand from public sources; each entry cites its sources and the day we verified it',
      asOf: dayToIso(
        list
          .map((i) => i.verifiedOn)
          .toSorted()
          .at(-1),
      ),
      anchor: 'curated-incidents',
      ...paging,
    });
  });
}
