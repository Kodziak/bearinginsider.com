import { SPOT_COIN_IDS, SPOT_SOURCE, parseSimplePrice } from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { endpoint } from './coingecko-pegs';
import { Pipeline } from './base';

/** A little under the Morpho on-chain hour, so each of its runs finds a price under an hour old. */
const REFRESH_MS = 30 * 60_000 - 60_000;

/**
 * Spot USD prices for every stablecoin we price by contract address (the peg coins and the
 * lending loan tokens in SPOT_ONLY_COINS): one /simple/price call. The fallback prices behind
 * Morpho, Pendle and on-chain vault USD amounts take these when they are newer than the peg series.
 */
export class CoingeckoSpotPipeline extends Pipeline {
  readonly name = 'coingecko-spot';
  readonly intervalMs = 5 * 60_000;

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs(SPOT_SOURCE)) < REFRESH_MS) return;
    const { base, headers } = endpoint();
    const ids = SPOT_COIN_IDS.join(',');
    const res = await fetch(
      `${base}/simple/price?ids=${ids}&vs_currencies=usd&include_last_updated_at=true`,
      { headers, signal: AbortSignal.timeout(30_000) },
    );
    if (!res.ok) throw new Error(`coingecko-spot: ${res.status}`);
    const payload = parseSimplePrice(await res.json());
    const missing = SPOT_COIN_IDS.filter((id) => !payload.coins[id]);
    await this.db.insert(apiSnapshots).values({ source: SPOT_SOURCE, status: 200, payload });
    this.logger.info(
      { pipeline: this.name, coins: Object.keys(payload.coins).length, missing },
      'spot prices stored',
    );
  }
}
