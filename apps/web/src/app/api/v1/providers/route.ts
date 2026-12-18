import type { ProviderDto } from '@bearing/core/api';
import { getAave, tydroStats } from '@/lib/aave';
import { getUniverse } from '@/lib/data';
import { PROVIDER_ORDER, PROVIDERS, providerStats } from '@/lib/providers';
import { SITE_URL } from '@/lib/site';
import { guardQuery } from '@/lib/api/guards';
import { handle, ok, options, page, parseQuery, round } from '@/lib/api/http';
import { providersQuery } from '@/lib/api/schemas';
import { gateUniverse, PROVIDER_SOURCE } from '@/lib/api/licensing';
import { allPublic, licenceMeta, type SourceKey } from '@bearing/core/api';

export const OPTIONS = options;

/**
 * Source of a provider's totals. Lagoon and Accountable figures are read on-chain, but some of their
 * products are valued with CoinGecko's or the provider's own price, so their sums stay under the
 * provider's API terms, as before the move.
 */
const TOTALS_SOURCE: Record<keyof typeof PROVIDER_SOURCE, SourceKey> = {
  ...PROVIDER_SOURCE,
  accountable: 'accountable-api',
  lagoon: 'lagoon-api',
};

export function GET(req: Request) {
  return handle(req, 'standard', async () => {
    guardQuery(req);
    const q = parseQuery(providersQuery, req);
    const [raw, aave] = await Promise.all([getUniverse(), getAave()]);
    const u = gateUniverse(raw);
    const list = PROVIDER_ORDER.map((id): ProviderDto => {
      const p = PROVIDERS[id];
      const s = providerStats(u, id);
      // A provider whose headline source is withheld has no totals, not zero ones.
      const out = !allPublic([TOTALS_SOURCE[id]]);
      const withheld = out ? ['listedProducts', 'tvlUsd', 'medianApy', 'curators.tvlUsd'] : [];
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
        listedProducts: out ? null : s.listed,
        tvlUsd: out ? null : round(s.tvl, 0),
        chains: t ? t.chains : s.chains,
        medianApy: out ? null : round(s.medianApy, 6),
        curators: s.curators.map((c) => ({
          name: c.name,
          tvlUsd: out ? null : round(c.tvl, 0),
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
      ...licenceMeta(
        [],
        list.flatMap((p) => (p.withheld.length ? [TOTALS_SOURCE[p.id]] : [])),
      ),
      asOf: u.updatedAt,
      anchor: 'providers',
      ...paging,
    });
  });
}
