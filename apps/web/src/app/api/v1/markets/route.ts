import { guardQuery } from '@/lib/api/guards';
import { loadMarkets, marketFacts } from '@/lib/api/markets';
import { metaFor } from '@/lib/api/licensing';
import { handle, ok, options, page, parseQuery } from '@/lib/api/http';
import { marketsQuery } from '@/lib/api/schemas';

export const OPTIONS = options;

export function GET(req: Request) {
  return handle(req, 'standard', async () => {
    guardQuery(req);
    const q = parseQuery(marketsQuery, req);
    const { items, asOf, licensed } = await loadMarkets();
    const dir = q.order === 'asc' ? 1 : -1;
    const keyOf = (d: (typeof items)[number]) => marketFacts(d)[q.sort];
    const list = items
      .filter(
        (m) =>
          (!q.protocol || m.protocol === q.protocol) &&
          (q.chain === undefined || m.chainId === q.chain) &&
          (q.minSupplyUsd === undefined || (m.supplyUsd ?? 0) >= q.minSupplyUsd),
      )
      .toSorted((a, b) => {
        const x = keyOf(a);
        const y = keyOf(b);
        if (x === null && y === null) return 0;
        if (x === null) return 1;
        if (y === null) return -1;
        return dir * (x - y);
      });
    const { items: rows, ...paging } = page(list, q.limit, q.offset);
    const shown = new Set(rows.map((r) => r.id));
    return ok(rows, {
      source: 'On-chain Aave v3 reads on Ink (Tydro reserves), Morpho market parameters on-chain',
      ...metaFor(
        licensed
          .filter((l) => shown.has(l.dto.id))
          .map((l) => ({ sources: l.dto.sources, gated: l.gated })),
      ),
      asOf,
      anchor: 'markets',
      ...paging,
    });
  });
}
