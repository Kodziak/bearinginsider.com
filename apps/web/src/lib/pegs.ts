import 'server-only';
import { PEG_SOURCE, type PegSeries } from '@bearing/core';
import { sql } from 'drizzle-orm';
import { getDb } from './db';

/** One coin's slice of the newest CoinGecko peg snapshot; null when we have none. */
export async function getPeg(id: string): Promise<PegSeries | null> {
  const rows = (await getDb().execute(sql`
    select payload->'coins'->${id} as coin from api_snapshots
    where source = ${PEG_SOURCE} order by fetched_at desc limit 1`)) as unknown as {
    coin: PegSeries | null;
  }[];
  const coin = rows[0]?.coin;
  return coin && Array.isArray(coin.hourly) && coin.hourly.length > 1 ? coin : null;
}
