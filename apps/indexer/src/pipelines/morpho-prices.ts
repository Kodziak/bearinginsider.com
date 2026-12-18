import {
  CHAINLINK_TOKENS_SOURCE,
  PEG_SOURCE,
  SPOT_SOURCE,
  TOKEN_DEX_SOURCE,
  morphoFallbackPrices,
  type ChainlinkReference,
  type ChainlinkTokenSnapshot,
  type FallbackPrice,
  type PegSnapshot,
  type SpotSnapshot,
  type TokenDexSnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq } from 'drizzle-orm';
import type { PipelineDeps } from './base';

/**
 * Fallback USD prices for the Morpho on-chain overlays and Pendle, from the newest chainlink:tokens,
 * chainlink, onchain:token-dex-prices, coingecko:spot and coingecko:pegs rows (pipelines
 * chainlink-token-prices, reference-prices, token-dex-prices, coingecko-spot and coingecko-pegs).
 * Chainlink wins where it has a feed, then the on-chain DEX pool, then CoinGecko. Five reads; an
 * empty map when no row exists, so the overlays then keep the API prices as before.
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
  const [pegs, chainlink, spot, tokens, dex] = await Promise.all([
    latest(PEG_SOURCE),
    latest('chainlink'),
    latest(SPOT_SOURCE),
    latest(CHAINLINK_TOKENS_SOURCE),
    latest(TOKEN_DEX_SOURCE),
  ]);
  return morphoFallbackPrices(
    (pegs as PegSnapshot | null) ?? null,
    (chainlink as ChainlinkReference | null) ?? null,
    (spot as SpotSnapshot | null) ?? null,
    (tokens as ChainlinkTokenSnapshot | null) ?? null,
    [],
    (dex as TokenDexSnapshot | null) ?? null,
  );
}
