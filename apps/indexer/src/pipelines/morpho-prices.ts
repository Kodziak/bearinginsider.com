import {
  PEG_SOURCE,
  morphoFallbackPrices,
  type ChainlinkReference,
  type FallbackPrice,
  type PegSnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq } from 'drizzle-orm';
import type { PipelineDeps } from './base';

/**
 * Fallback USD prices for the Morpho on-chain overlays, from the newest coingecko:pegs and
 * chainlink rows (pipelines coingecko-pegs and reference-prices). Two reads; an empty map when
 * neither row exists, so the overlays then keep the API prices as before.
 */
export async function loadFallbackPrices(
  db: PipelineDeps['db'],
): Promise<Map<string, FallbackPrice>> {
  const latest = async (source: string) => {
    const [row] = await db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, source))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    return row?.payload ?? null;
  };
  const [pegs, chainlink] = await Promise.all([latest(PEG_SOURCE), latest('chainlink')]);
  return morphoFallbackPrices(
    (pegs as PegSnapshot | null) ?? null,
    (chainlink as ChainlinkReference | null) ?? null,
  );
}
