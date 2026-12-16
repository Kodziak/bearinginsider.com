import 'server-only';
import {
  BACKPACK_SOURCE,
  COINBASE_CATALOG_SOURCE,
  EQUITY_SUPPLY_SOURCE,
  ROBINHOOD_CATALOG_SOURCE,
  XSTOCKS_MARKET_SOURCE,
  XSTOCKS_SUPPLY_SOURCE,
} from '@bearing/core';
import { sql } from 'drizzle-orm';
import { getDb } from './db';

const EQUITY_SOURCES = [
  XSTOCKS_MARKET_SOURCE,
  XSTOCKS_SUPPLY_SOURCE,
  ROBINHOOD_CATALOG_SOURCE,
  COINBASE_CATALOG_SOURCE,
  EQUITY_SUPPLY_SOURCE,
  BACKPACK_SOURCE,
];

export interface StatusTimes {
  /** Oldest of the newest equities snapshots (xStocks, Robinhood, Coinbase, supply reads, Backpack). */
  equities: string | null;
  /** USD prices behind the Morpho markets read on-chain (the oldest price input of that run). */
  morphoPrices: string | null;
}

/** Read times the data-status widget shows that no page loader already gives it: one light query. */
export async function getStatusTimes(): Promise<StatusTimes> {
  try {
    // Only the newest row of each source, so the large payloads of older snapshots are never read.
    const sources = [...EQUITY_SOURCES, 'morpho'];
    const rows = (await getDb().execute(sql`
      select s.source, x.fetched_at, x.price_at, x.origin
      from unnest(array[${sql.join(
        sources.map((x) => sql`${x}`),
        sql`, `,
      )}]::text[]) as s(source)
      cross join lateral (
        select fetched_at,
          case when s.source = 'morpho'
            then coalesce(payload->>'loanPriceAsOf', payload->>'priceAsOf') end as price_at,
          case when s.source = 'morpho' then payload->>'origin' end as origin
        from api_snapshots a where a.source = s.source
        order by fetched_at desc limit 1
      ) x`)) as unknown as {
      source: string;
      fetched_at: Date | string;
      price_at: string | null;
      origin: string | null;
    }[];
    const eq = rows
      .filter((r) => r.source !== 'morpho')
      .map((r) => new Date(r.fetched_at).toISOString())
      .toSorted();
    const morpho = rows.find((r) => r.source === 'morpho');
    const price = morpho?.origin === 'onchain' ? morpho.price_at : null;
    return {
      equities: eq[0] ?? null,
      morphoPrices:
        price && !Number.isNaN(Date.parse(price)) ? new Date(price).toISOString() : null,
    };
  } catch {
    return { equities: null, morphoPrices: null };
  }
}
