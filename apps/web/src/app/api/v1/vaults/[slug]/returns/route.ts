import { getUniverse } from '@/lib/data';
import { getReturns } from '@/lib/returns';
import { guardQuery, toIso } from '@/lib/api/guards';
import { handle, notFound, ok, options } from '@/lib/api/http';
import { returnsDto } from '@/lib/api/returns';
import { priceSourceKey } from '@/lib/api/licensing';
import { allPublic, isPublic, licenceMeta } from '@bearing/core/api';

export const OPTIONS = options;

/** Backfilling and unavailable are answers, not errors: status says which, with HTTP 200. */
export function GET(req: Request, ctx: RouteContext<'/api/v1/vaults/[slug]/returns'>) {
  return handle(req, 'heavy', async () => {
    guardQuery(req);
    const { slug } = await ctx.params;
    const u = await getUniverse();
    const v = u.vaults.find((x) => x.slug === slug);
    if (!v) throw notFound(`No tracked vault with slug "${slug}".`);
    const src = priceSourceKey(v);
    // Returns are computed from the price series: withheld with it.
    if (!allPublic([src])) {
      return ok(
        {
          status: 'unavailable' as const,
          slug,
          reason:
            'Withheld: the price series behind returns comes from a source whose licence does not allow redistribution yet.',
        },
        {
          source: 'Own indexer',
          asOf: u.updatedAt,
          anchor: 'vault-returns',
          benchmarkSource: null,
          ...licenceMeta([], [src]),
        },
      );
    }
    const r = await getReturns(slug);
    if (r.status !== 'ready') {
      return ok(
        r.status === 'backfilling'
          ? { status: r.status, slug, backfillProgress: Number(r.progress.toFixed(4)) }
          : { status: r.status, slug, reason: r.reason },
        {
          source: 'Own indexer',
          asOf: u.updatedAt,
          anchor: 'vault-returns',
          benchmarkSource: null,
          ...licenceMeta([], []),
        },
      );
    }
    const sofr = !!r.benchmark && isPublic('ny-fed-sofr');
    const dto = returnsDto(r);
    if (!sofr) dto.benchmark = null;
    return ok(dto, {
      source: r.source,
      asOf: toIso(r.asOf),
      anchor: 'vault-returns',
      benchmarkSource: sofr ? 'SOFR, Federal Reserve Bank of New York' : null,
      ...licenceMeta(
        sofr ? ['on-chain', 'ny-fed-sofr'] : ['on-chain'],
        !!r.benchmark && !sofr ? ['ny-fed-sofr'] : [],
      ),
    });
  });
}
