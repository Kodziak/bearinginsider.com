import 'server-only';
import { sql } from 'drizzle-orm';
import { getDb } from './db';

/**
 * Daily share-price series of a Lagoon or Euler vault, from vault_tvl_daily.share_price: the
 * assets one whole share redeems for (convertToAssets(10^decimals)), read on-chain at the last
 * block at or before 00:00 UTC of each day (pipeline `vault-tvl-history`).
 *
 * The column came with migration 0004. Until that migration is deployed the query fails with
 * "column does not exist"; that case returns an empty series instead of crashing the page. Rows
 * the pipeline has not filled yet are null and left out, so a partial fill gives a shorter series.
 * Callers should show the series only when it has enough points, with its source and as-of.
 */

export interface SharePricePoint {
  /** UTC midnight of the day, epoch ms. */
  day: number;
  /** Underlying asset per one share, decimal-adjusted (1.0523 = 1 share redeems for 1.0523 asset). */
  price: number;
}

const TTL_MS = 5 * 60_000;
const cache = new Map<string, { at: number; value: SharePricePoint[] }>();

const isMissingColumn = (err: unknown) => {
  const e = err as { code?: string; message?: string; cause?: { code?: string; message?: string } };
  const code = e?.code ?? e?.cause?.code;
  const message = `${e?.message ?? ''} ${e?.cause?.message ?? ''}`;
  return code === '42703' || /share_price/.test(message);
};

/**
 * Share-price series for one vault. `address` is case-insensitive. Returns [] (never
 * throws) when the share_price column does not exist yet; other database errors propagate.
 */
export async function getVaultPriceHistory(
  chainId: number,
  address: string,
): Promise<SharePricePoint[]> {
  const vault = address.toLowerCase();
  const key = `${chainId}:${vault}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;

  let value: SharePricePoint[] = [];
  try {
    const rows = (await getDb().execute(sql`
      select day::text as day, share_price::text as share_price,
             asset_decimals as decimals, asset
      from vault_tvl_daily
      where chain_id = ${chainId} and vault = ${vault} and share_price is not null
      order by day`)) as unknown as {
      day: string;
      share_price: string;
      decimals: number;
      asset: string;
    }[];
    value = rows.flatMap((r) => {
      const price = Number(r.share_price) / 10 ** Number(r.decimals);
      return Number.isFinite(price) && price > 0
        ? [{ day: Date.parse(`${r.day}T00:00:00Z`), price }]
        : [];
    });
  } catch (err) {
    if (!isMissingColumn(err)) throw err;
  }
  cache.set(key, { at: Date.now(), value });
  return value;
}
