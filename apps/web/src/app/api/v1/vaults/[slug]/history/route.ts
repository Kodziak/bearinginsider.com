import { getVaultDetail } from '@/lib/vault';
import { dayToIso, guardQuery, historyWindow } from '@/lib/api/guards';
import { handle, isoDay, notFound, ok, options, parseQuery } from '@/lib/api/http';
import { historyOf } from '@/lib/api/history';
import { historyQuery } from '@/lib/api/schemas';
import { licenceMeta } from '@bearing/core/api';

export const OPTIONS = options;

export function GET(req: Request, ctx: RouteContext<'/api/v1/vaults/[slug]/history'>) {
  return handle(req, 'heavy', async () => {
    guardQuery(req);
    const q = parseQuery(historyQuery, req);
    const w = historyWindow(q);
    const { slug } = await ctx.params;
    const d = await getVaultDetail(slug);
    if (!d) throw notFound(`No tracked vault with slug "${slug}".`);
    const h = historyOf(d, q.metric);
    const from = isoDay(w.from);
    const to = isoDay(w.to);
    const points = h.points.filter((p) => p.date >= from && p.date <= to);
    return ok(points, {
      source: h.withheld ? 'Withheld (licence)' : d.priceSource,
      ...licenceMeta([h.source], h.withheld ? [h.source] : []),
      asOf: dayToIso(points.at(-1)?.date),
      anchor: 'vault-history',
      slug,
      metric: q.metric,
      status: h.status,
      unit: h.unit,
      description: h.description,
      note: h.note ?? null,
      from,
      to,
      count: points.length,
    });
  });
}
