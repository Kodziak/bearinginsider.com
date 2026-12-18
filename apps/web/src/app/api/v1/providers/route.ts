import type { ProviderDto } from '@bearing/core/api';
import { getAave, tydroStats } from '@/lib/aave';
import { getUniverse } from '@/lib/data';
import { PROVIDER_ORDER, PROVIDERS, providerStats } from '@/lib/providers';
import { SITE_URL } from '@/lib/site';
import { guardQuery } from '@/lib/api/guards';
import { handle, ok, options, page, parseQuery, round } from '@/lib/api/http';
import { providersQuery } from '@/lib/api/schemas';
import { gateUniverse, PROVIDER_SOURCE, tagsOf } from '@/lib/api/licensing';
import { allPublic, licenceMeta, type SourceKey } from '@bearing/core/api';

export const OPTIONS = options;

export function GET(req: Request) {
  return handle(req, 'standard', async () => {
    guardQuery(req);
    const q = parseQuery(providersQuery, req);
    const [raw, aave] = await Promise.all([getUniverse(), getAave()]);
    const u = gateUniverse(raw);
    const gatedSources = new Set<SourceKey>();
    const list = PROVIDER_ORDER.map((id): ProviderDto => {
      const p = PROVIDERS[id];
      const s = providerStats(u, id);
      // A provider whose headline source is withheld has no totals, not zero ones. Nor does one
      // where any product's TVL or APY is withheld (a CoinGecko price, say): the sum would be partial.
      const mine = u.vaults.filter((v) => v.provider === id);
      const rowsWithheld = new Set(mine.flatMap((v) => tagsOf(v).withheld));
      const out = !allPublic([PROVIDER_SOURCE[id]]);
      const tvlOut = out || rowsWithheld.has('tvlUsd');
      const apyOut = out || tvlOut || rowsWithheld.has('netApy');
      const withheld = [
        ...(tvlOut ? ['listedProducts', 'tvlUsd'] : []),
        ...(apyOut ? ['medianApy'] : []),
        ...(tvlOut ? ['curators.tvlUsd'] : []),
      ];
      if (out) gatedSources.add(PROVIDER_SOURCE[id]);
      else if (withheld.length)
        for (const v of mine) for (const g of tagsOf(v).gated) gatedSources.add(g);
      const t = id === 'tydro' && aave ? tydroStats(aave) : null;
      return {
        id,
        name: p.name,
        role: p.role,
        url: p.url,
        about: p.about,
        dataSources: p.dataSources,
        page: `${SITE_URL}/providers/${id}`,
        products: s.products,
        listedProducts: tvlOut ? null : s.listed,
        tvlUsd: tvlOut ? null : round(s.tvl, 0),
        chains: t ? t.chains : s.chains,
        medianApy: apyOut ? null : round(s.medianApy, 6),
        curators: s.curators.map((c) => ({
          name: c.name,
          tvlUsd: tvlOut ? null : round(c.tvl, 0),
          products: c.products,
        })),
        backfillProgress: round(s.backfill, 4) ?? 0,
        withheld,
        lendingMarket: t
          ? {
              reserves: t.reserves,
              listedReserves: t.listed,
              suppliedUsd: round(t.suppliedUsd, 0),
              borrowedUsd: round(t.borrowedUsd, 0),
              blockNumber: t.blockNumber,
            }
          : null,
      };
    });
    const { items, ...paging } = page(list, q.limit, q.offset);
    return ok(items, {
      source:
        'BearingInsider: aggregated from on-chain reads and the figures of sources that allow redistribution',
      ...licenceMeta([], [...gatedSources]),
      asOf: u.updatedAt,
      anchor: 'providers',
      ...paging,
    });
  });
}
