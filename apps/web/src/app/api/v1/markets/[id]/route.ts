import { getAave, getAaveMarkets } from '@/lib/aave';
import { getMorpho } from '@/lib/morpho';
import { guardQuery, internalId } from '@/lib/api/guards';
import { metaFor } from '@/lib/api/licensing';
import { licenseMarket, rawAaveReserve, rawMorphoMarket } from '@/lib/api/markets';
import { handle, notFound, ok, options } from '@/lib/api/http';

export const OPTIONS = options;

/** One market by id: a Morpho market (`1:0x…` 32-byte id) or a Tydro reserve (`57073:0x…` asset). */
export function GET(req: Request, ctx: RouteContext<'/api/v1/markets/[id]'>) {
  return handle(req, 'standard', async () => {
    guardQuery(req);
    const { id } = await ctx.params;
    const key = internalId(decodeURIComponent(id));
    const [morpho, aave] = await Promise.all([getMorpho(), getAave()]);
    const m = morpho?.markets.find((x) => x.id.toLowerCase() === key);
    if (m) {
      const l = licenseMarket(rawMorphoMarket(m));
      return ok(l.dto, {
        ...metaFor([{ sources: l.dto.sources, gated: l.gated }]),
        source: 'Morpho market snapshot and on-chain market parameters',
        asOf: morpho!.snapshotAt,
        anchor: 'market',
        blockNumber: null,
      });
    }
    const r = aave?.reserves.find((x) => x.id === key);
    if (r) {
      // The pool the reserve sits in: each is read at a block of its own.
      const pool = (await getAaveMarkets()).find((p) => p.key === r.marketKey) ?? aave!;
      const l = licenseMarket(rawAaveReserve(r));
      return ok(l.dto, {
        ...metaFor([{ sources: l.dto.sources, gated: l.gated }]),
        source: 'On-chain Aave v3 reads on Ink, one block',
        asOf: aave!.snapshotAt,
        anchor: 'market',
        blockNumber: pool.market.blockNumber,
      });
    }
    throw notFound(`No market with id "${id}".`);
  });
}
