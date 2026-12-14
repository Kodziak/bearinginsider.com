import { METHODOLOGY_VERSION } from '@bearing/core';
import { getUniverse, type VaultSummary } from '@/lib/data';
import { guardQuery } from '@/lib/api/guards';
import { handle, ok, options, page, parseQuery } from '@/lib/api/http';
import { vaultsQuery } from '@/lib/api/schemas';
import { universeSources, vaultRow, vaultSourceLine } from '@/lib/api/vaults';
import { gateUniverse, metaFor, tagsOf } from '@/lib/api/licensing';

export const OPTIONS = options;

const asOfMs = (v: VaultSummary) => (v.asOf ? Date.parse(v.asOf) : null);
const SORT_KEY: Record<string, (v: VaultSummary) => number | null> = {
  tvl: (v) => v.tvlUsd,
  apy: (v) => v.netApy,
  apy1d: (v) => v.apyWindows?.d1 ?? null,
  apy7d: (v) => v.apyWindows?.d7 ?? null,
  apy30d: (v) => v.apyWindows?.d30 ?? null,
  flows: (v) => v.netFlows30dUsd,
  asOf: asOfMs,
};

const curatorMatch = (v: VaultSummary, needle: string) =>
  (v.curators ?? (v.curator ? [v.curator] : [])).some((c) => c.toLowerCase().includes(needle));

export function GET(req: Request) {
  return handle(req, 'standard', async () => {
    guardQuery(req);
    const q = parseQuery(vaultsQuery, req);
    // Gate first: filters and sorts must not run on figures that are withheld, or the order
    // would give them away.
    const u = gateUniverse(await getUniverse());

    let list = u.vaults.filter(
      (v) =>
        (!q.provider || v.provider === q.provider) &&
        (!q.category || v.category === q.category) &&
        (q.chain === undefined || v.chains.includes(q.chain)) &&
        (q.minTvl === undefined || (v.tvlUsd !== null && v.tvlUsd >= q.minTvl)) &&
        (!q.denomination || v.denomination === q.denomination) &&
        (!q.curator || curatorMatch(v, q.curator.toLowerCase())) &&
        (q.minApy === undefined || (v.netApy !== null && v.netApy >= q.minApy)) &&
        (q.maxApy === undefined || (v.netApy !== null && v.netApy <= q.maxApy)),
    );
    if (q.sort) {
      const dir = (q.order ?? (q.sort === 'name' ? 'asc' : 'desc')) === 'asc' ? 1 : -1;
      if (q.sort === 'name') list = list.toSorted((a, b) => dir * a.name.localeCompare(b.name));
      else {
        const key = SORT_KEY[q.sort]!;
        // Unknown values go last whichever way the list is sorted.
        list = list.toSorted((a, b) => {
          const x = key(a);
          const y = key(b);
          if (x === null && y === null) return 0;
          if (x === null) return 1;
          if (y === null) return -1;
          return dir * (x - y);
        });
      }
    }

    const { items, ...paging } = page(list, q.limit, q.offset);
    return ok(
      items.map((v) => vaultRow(v)),
      {
        source: vaultSourceLine(),
        ...metaFor(items.map(tagsOf)),
        asOf: u.updatedAt,
        anchor: 'vaults',
        methodologyVersion: METHODOLOGY_VERSION,
        sources: universeSources(u),
        ...paging,
      },
    );
  });
}
