import { getAaveMarkets } from '@/lib/aave';
import { getCompound } from '@/lib/compound';
import { getCurvance } from '@/lib/curvance';
import { getMorpho } from '@/lib/morpho';
import { getEulerMarkets } from '@/lib/markets';
import { guardQuery, internalId } from '@/lib/api/guards';
import { metaFor } from '@/lib/api/licensing';
import {
  licenseMarket,
  licenseMorphoMarket,
  rawAavePoolReserve,
  rawAaveReserve,
  rawCometMarket,
  rawCurvanceMarket,
  licenseEulerMarket,
} from '@/lib/api/markets';
import { handle, notFound, ok, options } from '@/lib/api/http';

export const OPTIONS = options;

/**
 * One market by id, as /markets lists it: a Morpho market (`1:0x…` 32-byte id), a reserve of a
 * Tydro pool (`57073:0x…` asset, or `tydro-euro-0x…`), of an Aave or Spark pool (`aave-core-0x…`,
 * `sparklend-0x…`), a Compound v3 market (`1:0x…` Comet), an Euler vault (`1:0x…`) or a Curvance
 * lend token (`143:0x…`).
 */
export function GET(req: Request, ctx: RouteContext<'/api/v1/markets/[id]'>) {
  return handle(req, 'standard', async () => {
    guardQuery(req);
    const { id } = await ctx.params;
    const key = internalId(decodeURIComponent(id));
    const [morpho, pools, euler, compound, curvance] = await Promise.all([
      getMorpho(),
      getAaveMarkets(),
      getEulerMarkets(),
      getCompound(),
      getCurvance(),
    ]);
    const m = morpho?.markets.find((x) => x.id.toLowerCase() === key);
    if (m) {
      const l = licenseMorphoMarket(m);
      return ok(l.dto, {
        ...metaFor([{ sources: l.dto.sources, gated: l.gated }]),
        source: 'Morpho market snapshot and on-chain market parameters',
        asOf: morpho!.snapshotAt,
        anchor: 'market',
        blockNumber: null,
      });
    }
    for (const pool of pools) {
      const r = pool.reserves.find((x) => x.id === key);
      if (!r) continue;
      // Each pool is read at a block of its own.
      const tydro = pool.platform === 'tydro';
      const l = licenseMarket(tydro ? rawAaveReserve(r) : rawAavePoolReserve(r));
      return ok(l.dto, {
        ...metaFor([{ sources: l.dto.sources, gated: l.gated }]),
        source: `On-chain Aave v3 reads (${pool.name}), one block${pool.incentivesRead ? ', Merkl incentives' : ''}`,
        asOf: pool.carried
          ? new Date(pool.market.blockTimestamp * 1000).toISOString()
          : pool.snapshotAt,
        anchor: 'market',
        blockNumber: pool.market.blockNumber,
      });
    }
    const c = compound?.markets.find((x) => x.id === key);
    if (c) {
      const l = licenseMarket(rawCometMarket(c));
      return ok(l.dto, {
        ...metaFor([{ sources: l.dto.sources, gated: l.gated }]),
        source: 'On-chain Compound v3 reads, one block',
        asOf: compound!.snapshotAt,
        anchor: 'market',
        blockNumber: c.blockNumber,
      });
    }
    const e = euler?.rows.find((x) => `${x.chainId}-${x.address.toLowerCase()}` === key);
    if (e) {
      const l = licenseEulerMarket(e);
      return ok(l.dto, {
        ...metaFor([{ sources: l.dto.sources, gated: l.gated }]),
        source: e.onchain
          ? 'Euler vault contract read on-chain, one block (name and curator from the Euler Data API)'
          : 'Euler Data API',
        asOf: euler!.snapshotAt,
        anchor: 'market',
        blockNumber: e.blockNumber,
      });
    }
    const v = curvance?.rows.find((x) => x.id === key);
    if (v) {
      const l = licenseMarket(rawCurvanceMarket(v, curvance!.blockNumber));
      return ok(l.dto, {
        ...metaFor([{ sources: l.dto.sources, gated: l.gated }]),
        source: 'On-chain Curvance reads, one block',
        asOf: curvance!.snapshotAt,
        anchor: 'market',
        blockNumber: curvance!.blockNumber,
      });
    }
    throw notFound(`No market with id "${id}".`);
  });
}
