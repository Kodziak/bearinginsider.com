import {
  PEG_COINS,
  PEG_SOURCE,
  parseMarketChart,
  pegStats,
  type PegSeries,
  type PegSnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq } from 'drizzle-orm';
import { Pipeline } from './base';

/** Refetch twice a day: the card shows hourly prices over 90 days, not a live quote. */
const REFRESH_MS = 12 * 3_600_000;

/**
 * Keyless calls share CoinGecko's public limit with everyone on the IP, so they go slowly. A key
 * (COINGECKO_API_KEY, plan in COINGECKO_API_PLAN: demo | pro) moves to the keyed endpoint.
 */
export function endpoint(): { base: string; headers: Record<string, string>; gapMs: number } {
  const key = process.env.COINGECKO_API_KEY?.trim();
  const plan = process.env.COINGECKO_API_PLAN?.trim() === 'pro' ? 'pro' : 'demo';
  const headers: Record<string, string> = {
    accept: 'application/json',
    'user-agent': 'bearing-indexer',
  };
  if (!key) return { base: 'https://api.coingecko.com/api/v3', headers, gapMs: 20_000 };
  if (plan === 'pro') {
    headers['x-cg-pro-api-key'] = key;
    return { base: 'https://pro-api.coingecko.com/api/v3', headers, gapMs: 500 };
  }
  headers['x-cg-demo-api-key'] = key;
  return { base: 'https://api.coingecko.com/api/v3', headers, gapMs: 2_500 };
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Price of every stablecoin a tracked vault holds, against its peg, from CoinGecko: about 90 days
 * hourly (days=90 returns hourly points) and a year daily. A coin whose fetch fails keeps its
 * previous series, with its own fetchedAt, so one 429 never blanks a card.
 */
export class CoingeckoPegsPipeline extends Pipeline {
  readonly name = 'coingecko-pegs';
  readonly intervalMs = 30 * 60_000;

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs(PEG_SOURCE)) < REFRESH_MS) return;
    const { base, headers, gapMs } = endpoint();

    const [prev] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, PEG_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const coins: PegSnapshot['coins'] = { ...(prev?.payload as PegSnapshot | undefined)?.coins };

    const get = async (path: string) => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const res = await fetch(`${base}${path}`, { headers });
        if (res.status === 429) {
          await pause(60_000);
          continue;
        }
        if (!res.ok) throw new Error(`coingecko ${res.status} ${path}`);
        return parseMarketChart(await res.json());
      }
      throw new Error(`coingecko 429 ${path}`);
    };

    let ok = 0;
    const failed: string[] = [];
    for (const [id, coin] of Object.entries(PEG_COINS)) {
      try {
        const hourly = await get(`/coins/${id}/market_chart?vs_currency=${coin.peg}&days=90`);
        await pause(gapMs);
        const daily = await get(
          `/coins/${id}/market_chart?vs_currency=${coin.peg}&days=365&interval=daily`,
        );
        await pause(gapMs);
        const series: PegSeries = {
          id,
          symbol: coin.symbol,
          peg: coin.peg,
          fetchedAt: new Date().toISOString(),
          stats: pegStats(hourly, daily),
          hourly,
          daily,
        };
        coins[id] = series;
        ok++;
      } catch (err) {
        failed.push(id);
        this.logger.warn({ pipeline: this.name, id, err: String(err) }, 'peg fetch failed');
      }
    }
    // Coins dropped from the list fall out of the snapshot.
    for (const id of Object.keys(coins)) if (!PEG_COINS[id]) delete coins[id];
    if (ok === 0) throw new Error(`coingecko-pegs: every fetch failed (${failed.join(', ')})`);

    const payload: PegSnapshot = { coins };
    await this.db.insert(apiSnapshots).values({ source: PEG_SOURCE, status: 200, payload });
    this.logger.info({ pipeline: this.name, ok, failed }, 'peg snapshot stored');
  }
}
