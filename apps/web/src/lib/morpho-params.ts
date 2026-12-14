import 'server-only';
import {
  MORPHO_MARKET_PARAMS_SOURCE,
  morphoMarketKey,
  type MorphoMarketTokens,
} from '@bearing/core';
import { sql } from 'drizzle-orm';
import { getDb } from './db';

/** Loan and collateral token of each market id on a chain, read on-chain by the indexer. */
export async function getMarketTokens(
  chainId: number,
  marketIds: string[],
): Promise<Map<string, MorphoMarketTokens>> {
  const out = new Map<string, MorphoMarketTokens>();
  if (marketIds.length === 0) return out;
  const rows = (await getDb().execute(sql`
    select payload->'params' as params from api_snapshots
    where source = ${MORPHO_MARKET_PARAMS_SOURCE} order by fetched_at desc limit 1`)) as unknown as {
    params: Record<string, MorphoMarketTokens> | null;
  }[];
  const params = rows[0]?.params;
  if (!params) return out;
  for (const id of marketIds) {
    const t = params[morphoMarketKey(chainId, id)];
    if (t) out.set(id, t);
  }
  return out;
}
