import { getAave, getReserveHistory } from '@/lib/aave';
import { guardQuery, historyWindow, internalId } from '@/lib/api/guards';
import { handle, isoTime, notFound, ok, options, parseQuery, round } from '@/lib/api/http';
import { rangeQuery } from '@/lib/api/schemas';
import { licenceMeta, type ReservePointDto } from '@bearing/core/api';

export const OPTIONS = options;

/** Stored samples of a Tydro reserve: daily since launch, hourly going forward. */
export function GET(req: Request, ctx: RouteContext<'/api/v1/markets/aave/[id]/history'>) {
  return handle(req, 'heavy', async () => {
    guardQuery(req);
    const q = parseQuery(rangeQuery, req);
    const w = historyWindow(q);
    const { id } = await ctx.params;
    const aave = await getAave();
    const r = aave?.reserves.find((x) => x.id === internalId(decodeURIComponent(id)));
    if (!r) throw notFound(`No Tydro reserve with id "${id}".`);
    const all = await getReserveHistory(r.chainId, r.asset);
    const points = all
      .filter((p) => p.t >= w.from && p.t <= w.to)
      .map((p): ReservePointDto => ({
        at: isoTime(p.t)!,
        supplyApy: round(p.supplyApy, 6),
        borrowApy: round(p.borrowApy, 6),
        utilization: round(p.utilization, 6),
        suppliedUsd: round(p.suppliedUsd, 0),
        borrowedUsd: round(p.borrowedUsd, 0),
      }));
    return ok(points, {
      ...licenceMeta(['on-chain'], []),
      source: 'aave_reserve_samples: on-chain Aave v3 reads on Ink, daily since launch then hourly',
      asOf: points.at(-1)?.at ?? null,
      anchor: 'market-history',
      id: `${r.chainId}:${r.asset.toLowerCase()}`,
      symbol: r.symbol,
      from: isoTime(w.from)!,
      to: isoTime(w.to)!,
      count: points.length,
    });
  });
}
