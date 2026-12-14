import type { ApiEnvelope } from './api';
import { GET as searchIndexGET } from '@/app/search-index/route';
import { getUniverse } from '@/lib/data';
import { apiId } from '@/lib/api/guards';
import { search, type SearchItem, type SearchKind } from '@/lib/search';
import { SITE_URL } from '@/lib/site';

type Kind = 'vault' | 'provider' | 'curator' | 'market';

function toResult(i: SearchItem) {
  const tail = i.h.split('?')[0]!.split('/').pop() ?? '';
  const id =
    i.k === 'market'
      ? apiId(tail)
      : i.k === 'curator'
        ? i.l
        : i.k === 'vault' || i.k === 'provider'
          ? tail
          : null;
  return { kind: i.k as Kind, name: i.l, id, url: `${SITE_URL}${i.h}` };
}

/**
 * The same index and the same scoring as the site's command palette (app/search-index and
 * lib/search). Pages are left out, and the secondary line too: it carries unsourced figures.
 */
export async function runSearch(args: {
  query: string;
  kind?: Kind | undefined;
  limit: number;
}): Promise<ApiEnvelope> {
  const [res, u] = await Promise.all([searchIndexGET(), getUniverse()]);
  const items = (await res.json()) as SearchItem[];
  const wanted = (k: SearchKind) => k !== 'page' && (!args.kind || k === args.kind);
  const hits = search(
    items.filter((i) => wanted(i.k)),
    args.query,
    args.limit,
  );
  return {
    data: hits.slice(0, args.limit).map(toResult),
    meta: {
      source: 'BearingInsider index of tracked vaults, providers, curators and lending markets',
      asOf: u.updatedAt,
      generatedAt: new Date().toISOString(),
      docs: `${SITE_URL}/docs/api`,
      attribution: [`Data: BearingInsider, ${SITE_URL}`],
      withheld: [],
      query: args.query,
      total: hits.length,
    },
  };
}
