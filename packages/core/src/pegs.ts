/**
 * Stablecoin prices against their peg, from CoinGecko. One api_snapshots row (source
 * PEG_SOURCE) holds every coin; each fetch restates all of them, so only the newest row is kept.
 *
 * Coins are keyed by CoinGecko id, and a vault reaches its coin through the asset's contract
 * address (PEG_ASSETS), never by symbol: symbols collide (USDS, EURe, USDT0 is not Tether's USDT).
 * Each address was resolved with CoinGecko's /coins/{platform}/contract/{address}.
 */

export const PEG_SOURCE = 'coingecko:pegs';

export type PegCurrency = 'usd' | 'eur';

export interface PegCoin {
  symbol: string;
  peg: PegCurrency;
}

export const PEG_COINS: Record<string, PegCoin> = {
  'usd-coin': { symbol: 'USDC', peg: 'usd' },
  tether: { symbol: 'USDT', peg: 'usd' },
  usdt0: { symbol: 'USDT0', peg: 'usd' },
  'agora-dollar': { symbol: 'AUSD', peg: 'usd' },
  'global-dollar': { symbol: 'USDG', peg: 'usd' },
  'paypal-usd': { symbol: 'PYUSD', peg: 'usd' },
  'ripple-usd': { symbol: 'RLUSD', peg: 'usd' },
  'frax-usd': { symbol: 'frxUSD', peg: 'usd' },
  usds: { symbol: 'USDS', peg: 'usd' },
  dai: { symbol: 'DAI', peg: 'usd' },
  usdtb: { symbol: 'USDtb', peg: 'usd' },
  'usd1-wlfi': { symbol: 'USD1', peg: 'usd' },
  'metamask-usd': { symbol: 'mUSD', peg: 'usd' },
  'electronic-usd': { symbol: 'eUSD', peg: 'usd' },
  'euro-coin': { symbol: 'EURC', peg: 'eur' },
  'societe-generale-forge-eurcv': { symbol: 'EURCV', peg: 'eur' },
  'monerium-eur-money-2': { symbol: 'EURe', peg: 'eur' },
  'schuman-europ': { symbol: 'EUROP', peg: 'eur' },
};

/** `${chainId}:${lowercase address}` -> CoinGecko id. */
export const PEG_ASSETS: Record<string, string> = {
  '1:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': 'usd-coin',
  '42161:0xaf88d065e77c8cc2239327c5edb3a432268e5831': 'usd-coin',
  '143:0x754704bc059f8c67012fed69bc8a327a5aafb603': 'usd-coin',
  '1:0xdac17f958d2ee523a2206206994597c13d831ec7': 'tether',
  '42161:0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9': 'usdt0',
  '1:0x00000000efe302beaa2b3e6e1b18d08d69a9012a': 'agora-dollar',
  '143:0x00000000efe302beaa2b3e6e1b18d08d69a9012a': 'agora-dollar',
  '1:0xe343167631d89b6ffc58b88d6b7fb0228795491d': 'global-dollar',
  '42161:0x004b506865409877c9fa29bfb1eba929984b9bbc': 'global-dollar',
  '1:0x6c3ea9036406852006290770bedfcaba0e23a0e8': 'paypal-usd',
  '1:0x8292bb45bf1ee4d140127049757c2e0ff06317ed': 'ripple-usd',
  '1:0xcacd6fd266af91b8aed52accc382b4e165586e29': 'frax-usd',
  '1:0xdc035d45d973e3ec169d2276ddab16f1e407384f': 'usds',
  '1:0x6b175474e89094c44da98b954eedeac495271d0f': 'dai',
  '1:0xc139190f447e929f090edeb554d95abb8b18ac1c': 'usdtb',
  '143:0x111111d2bf19e43c34263401e0cad979ed1cdb61': 'usd1-wlfi',
  '1:0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d': 'usd1-wlfi',
  '143:0xaca92e438df0b2401ff60da7e4337b687a2435da': 'metamask-usd',
  '1:0xa0d69e286b938e21cbf7e51d71f6a4c8918f482f': 'electronic-usd',
  '1:0x1abaea1f7c830bd89acc67ec4af516284b1bc33c': 'euro-coin',
  '1:0x5f7827fdeb7c20b443265fc2f40845b715385ff2': 'societe-generale-forge-eurcv',
  '42161:0x0c06ccf38114ddfc35e07427b9424adcca9f44f8': 'monerium-eur-money-2',
  '1:0x888883b5f5d21fb10dfeb70e8f9722b9fb0e5e51': 'schuman-europ',
};

export const pegCoinOf = (chainId: number, address: string): string | null =>
  PEG_ASSETS[`${chainId}:${address.toLowerCase()}`] ?? null;

/** [unix ms, price] */
export type PricePoint = [number, number];

/** Structural parse of /coins/{id}/market_chart. Throws on drift or an empty series. */
export function parseMarketChart(payload: unknown): PricePoint[] {
  const prices = (payload as { prices?: unknown } | null)?.prices;
  if (!Array.isArray(prices)) throw new Error('market_chart: prices missing');
  if (prices.length === 0) throw new Error('market_chart: empty prices');
  return prices.map((p, i) => {
    if (
      !Array.isArray(p) ||
      typeof p[0] !== 'number' ||
      typeof p[1] !== 'number' ||
      !Number.isFinite(p[0]) ||
      !Number.isFinite(p[1]) ||
      p[1] <= 0
    ) {
      throw new Error(`market_chart: bad point ${i}`);
    }
    return [Math.round(p[0]), Number(p[1].toPrecision(7))] as PricePoint;
  });
}

export interface Extreme {
  price: number;
  at: number;
}

export interface PegStats {
  /** Latest price and when CoinGecko stamped it. */
  price: number;
  at: number;
  /** Over the hourly series (about 90 days). */
  low: Extreme;
  high: Extreme;
  /** Over the daily series (about a year), one price per day. */
  yearLow: Extreme | null;
  yearHigh: Extreme | null;
}

const lowest = (s: PricePoint[]): Extreme =>
  s.reduce((a, p) => (p[1] < a.price ? { price: p[1], at: p[0] } : a), {
    price: s[0]![1],
    at: s[0]![0],
  });
const highest = (s: PricePoint[]): Extreme =>
  s.reduce((a, p) => (p[1] > a.price ? { price: p[1], at: p[0] } : a), {
    price: s[0]![1],
    at: s[0]![0],
  });

export function pegStats(hourly: PricePoint[], daily: PricePoint[]): PegStats {
  if (hourly.length === 0) throw new Error('pegStats: empty hourly series');
  const last = hourly.at(-1)!;
  return {
    price: last[1],
    at: last[0],
    low: lowest(hourly),
    high: highest(hourly),
    yearLow: daily.length ? lowest(daily) : null,
    yearHigh: daily.length ? highest(daily) : null,
  };
}

export interface PegSeries {
  id: string;
  symbol: string;
  peg: PegCurrency;
  /** When we fetched this coin (it can be older than the snapshot if a later fetch failed). */
  fetchedAt: string;
  stats: PegStats;
  hourly: PricePoint[];
  daily: PricePoint[];
}

export interface PegSnapshot {
  coins: Record<string, PegSeries>;
}

/**
 * Spot USD prices from CoinGecko's /simple/price, one call for every coin, about every 30 minutes.
 * The peg series above refresh twice a day for the charts; these keep the USD amounts built on
 * the same coins current. One api_snapshots row (source SPOT_SOURCE) holds every coin.
 */
export const SPOT_SOURCE = 'coingecko:spot';

/** Coins priced only for USD amounts (lending-market loan tokens), not shown as peg charts. */
export const SPOT_ONLY_COINS: Record<string, { symbol: string }> = {
  'usual-usd': { symbol: 'USD0' },
  'resolv-usr': { symbol: 'USR' },
};

/** `${chainId}:${lowercase address}` -> CoinGecko id, resolved like PEG_ASSETS. */
export const SPOT_ONLY_ASSETS: Record<string, string> = {
  '1:0x73a15fed60bf67631dc6cd7bc5b6e8da8190acf5': 'usual-usd',
  '1:0x66a1e37c9b0eaddca17d3662d6c05f4decf3e110': 'resolv-usr',
};

/** Every coin the spot fetch asks for: the peg coins and the spot-only ones. */
export const SPOT_COIN_IDS: readonly string[] = [
  ...new Set([...Object.keys(PEG_COINS), ...Object.keys(SPOT_ONLY_COINS)]),
];

/** Symbol of a spot coin, for source labels. */
export const spotSymbolOf = (id: string): string | null =>
  PEG_COINS[id]?.symbol ?? SPOT_ONLY_COINS[id]?.symbol ?? null;

export interface SpotSnapshot {
  /** CoinGecko id -> USD price and CoinGecko's own last-updated time (unix ms). */
  coins: Record<string, { usd: number; at: number }>;
}

/**
 * Structural parse of /simple/price?vs_currencies=usd&include_last_updated_at=true. Coins with no
 * positive price or no timestamp are left out; throws when nothing usable came back.
 */
export function parseSimplePrice(payload: unknown): SpotSnapshot {
  if (!payload || typeof payload !== 'object') throw new Error('simple/price: not an object');
  const coins: SpotSnapshot['coins'] = {};
  for (const [id, v] of Object.entries(payload as Record<string, unknown>)) {
    const r = v as { usd?: unknown; last_updated_at?: unknown } | null;
    const usd = r?.usd;
    const t = r?.last_updated_at;
    if (typeof usd !== 'number' || !Number.isFinite(usd) || usd <= 0) continue;
    if (typeof t !== 'number' || !Number.isFinite(t) || t <= 0) continue;
    coins[id] = { usd, at: t * 1000 };
  }
  if (!Object.keys(coins).length) throw new Error('simple/price: no prices');
  return { coins };
}
