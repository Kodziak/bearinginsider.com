/**
 * USD prices read on-chain from Chainlink, per token, through the Feed Registry on Ethereum. The
 * registry answers getFeed(token, quote) for every token Chainlink lists, so no feed address is
 * kept by hand. A token with no USD feed is tried against ETH and BTC and converted with the ETH/USD
 * or BTC/USD feed. One api_snapshots row (source CHAINLINK_TOKENS_SOURCE) holds every token.
 *
 * Dating: Chainlink pushes a new round when the price moves past the feed's deviation threshold
 * or when its heartbeat runs out (up to 24 hours for stablecoin feeds). A round younger than
 * CHAINLINK_FRESH_MS is therefore the feed's current price at the block we read, and the price is
 * dated by that read. An older round is dated by its own update time, so it shows as stale.
 */

import type { FallbackPrice } from './morpho';
import { PEG_ASSETS, SPOT_ONLY_ASSETS } from './pegs';

export const CHAINLINK_TOKENS_SOURCE = 'chainlink:tokens';

/** Chainlink Feed Registry on Ethereum mainnet. */
export const CHAINLINK_FEED_REGISTRY = '0x47Fb2585D2C56Fe188D0E6ec628a38b74fCeeeDf';
/** Denominations the registry uses for quotes (Chainlink's Denominations library). */
export const CHAINLINK_DENOM = {
  USD: '0x0000000000000000000000000000000000000348',
  ETH: '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE',
  BTC: '0xbBbBBBBbbBBBbbbBbbBbbbbBBbBbbbbBbBbbBBbB',
} as const;

/** Longest heartbeat of the feeds we read (24 hours) plus an hour of slack. */
export const CHAINLINK_FRESH_MS = 25 * 3_600_000;

/**
 * Tokens on other chains that are the same asset as an Ethereum token with a feed, beyond the
 * stablecoins PEG_ASSETS already ties together by CoinGecko id. `${chainId}:${address}` ->
 * Ethereum `1:${address}`.
 */
export const CHAINLINK_ETHEREUM_EQUIVALENT: Readonly<Record<string, string>> = {
  // cbBTC on Monad is Coinbase's cbBTC, the same token as on Ethereum.
  '143:0xd18b7ec58cdf4876f6afebd3ed1730e4ce10414b': '1:0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf',
};

/**
 * Chainlink USD feeds the Feed Registry does not list, read straight from the feed contract
 * (description, decimals, latestRoundData by eth_call; the aggregators refuse Multicall3). Found in
 * Chainlink's reference data directory (reference-data-directory.vercel.app/feeds-mainnet.json and
 * feeds-monad-mainnet.json, read 2026-12-18); each feed's description() was read on-chain and
 * matches `pair`, and each token's symbol() matches its name here. Only plain "X / USD" market
 * feeds are listed: no exchange-rate or NAV feeds. Keyed by `${chainId}:${lowercase token address}`;
 * the token, not the symbol, is what the feed is bound to. A direct feed replaces the registry's
 * (or the ETH-crossed) price for the same key.
 */
export interface ChainlinkDirectFeed {
  chainId: number;
  /** Feed proxy address on `chainId`. */
  feed: string;
  /** description() the feed must answer, e.g. "RLUSD / USD"; a feed that answers otherwise is skipped. */
  pair: string;
  /** Added to the stored pair, e.g. when a wrapped token takes the price of its native asset. */
  note?: string;
}
export const CHAINLINK_DIRECT_FEEDS: Readonly<Record<string, ChainlinkDirectFeed>> = {
  // Ethereum
  '1:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': {
    chainId: 1,
    feed: '0x8fFfFfd4AfB6115b954Bd326cbe7B4BA576818f6',
    pair: 'USDC / USD',
  },
  '1:0xdac17f958d2ee523a2206206994597c13d831ec7': {
    chainId: 1,
    feed: '0x3E7d1eAB13ad0104d2750B8863b489D65364e32D',
    pair: 'USDT / USD',
  },
  '1:0x6b175474e89094c44da98b954eedeac495271d0f': {
    chainId: 1,
    feed: '0xAed0c38402a5d19df6E4c03F4E2DceD6e29c1ee9',
    pair: 'DAI / USD',
  },
  '1:0x6c3ea9036406852006290770bedfcaba0e23a0e8': {
    chainId: 1,
    feed: '0x8f1dF6D7F2db73eECE86a18b4381F4707b918FB1',
    pair: 'PYUSD / USD',
  },
  '1:0xc139190f447e929f090edeb554d95abb8b18ac1c': {
    chainId: 1,
    feed: '0x66704DAD467A7cA508B3be15865D9B9F3E186c90',
    pair: 'USDtb / USD',
  },
  '1:0xdc035d45d973e3ec169d2276ddab16f1e407384f': {
    chainId: 1,
    feed: '0xfF30586cD0F29eD462364C7e81375FC0C71219b1',
    pair: 'USDS / USD',
  },
  '1:0xcacd6fd266af91b8aed52accc382b4e165586e29': {
    chainId: 1,
    feed: '0x9B4a96210bc8D9D55b1908B465D8B0de68B7fF83',
    pair: 'frxUSD / USD',
  },
  '1:0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d': {
    chainId: 1,
    feed: '0xF0d9bb015Cd7BfAb877B7156146dc09Bf461370d',
    pair: 'USD1 / USD',
  },
  '1:0x8292bb45bf1ee4d140127049757c2e0ff06317ed': {
    chainId: 1,
    feed: '0x26C46B7aD0012cA71F2298ada567dC9Af14E7f2A',
    pair: 'RLUSD / USD',
  },
  '1:0x73a15fed60bf67631dc6cd7bc5b6e8da8190acf5': {
    chainId: 1,
    feed: '0x7e891DEbD8FA0A4Cf6BE58Ddff5a8ca174FebDCB',
    pair: 'USD0 / USD',
  },
  '1:0x1abaea1f7c830bd89acc67ec4af516284b1bc33c': {
    chainId: 1,
    feed: '0x04F84020Fdf10d9ee64D1dcC2986EDF2F556DA11',
    pair: 'EURC / USD',
  },
  '1:0x00000000efe302beaa2b3e6e1b18d08d69a9012a': {
    chainId: 1,
    feed: '0xB00341502DfEA6Ced8A5786b4059d29dA5E4D1FD',
    pair: 'AUSD / USD',
  },
  '1:0xe343167631d89b6ffc58b88d6b7fb0228795491d': {
    chainId: 1,
    feed: '0x14f0737d6b705259e521EA6E9E3506AC78dBd311',
    pair: 'USDG / USD',
  },
  '1:0x4c9edd5852cd905f086c759e8383e09bff1e68b3': {
    chainId: 1,
    feed: '0xa569d910839Ae8865Da8F8e70FfFb0cBA869F961',
    pair: 'USDe / USD',
  },
  // Monad
  '143:0x00000000efe302beaa2b3e6e1b18d08d69a9012a': {
    chainId: 143,
    feed: '0x91D9c75fe73e25f22d9F5e0C6a2a5eC48B6bFBeB',
    pair: 'AUSD / USD',
  },
  '143:0x111111d2bf19e43c34263401e0cad979ed1cdb61': {
    chainId: 143,
    feed: '0xa63564f2A626f69130C1CCA87f984351B26Cf2f1',
    pair: 'USD1 / USD',
  },
  '143:0xaca92e438df0b2401ff60da7e4337b687a2435da': {
    chainId: 143,
    feed: '0x78470CDDC272E0540757fFbd5160D7877a060681',
    pair: 'MUSD / USD',
  },
  '143:0x5d3a1ff2b6bab83b63cd9ad0787074081a52ef34': {
    chainId: 143,
    feed: '0x6b5902EABcE27C23FC97ea136504395b4d22C1FD',
    pair: 'USDE / USD',
  },
  '143:0x770a579ea200784723b31b8668b0773ba80393c9': {
    chainId: 143,
    feed: '0x1839176252D58bdB4e0FC31B75b67DACD40d8406',
    pair: 'TRUSD / USD',
  },
  '143:0x3bd359c1119da7da1d913d1c4d2b7c461115433a': {
    chainId: 143,
    feed: '0xBcD78f76005B7515837af6b50c7C52BCf73822fb',
    pair: 'MON / USD',
    note: 'WMON is MON one for one',
  },
};

const CHAIN_NAME: Record<number, string> = { 1: 'Ethereum', 143: 'Monad' };

export interface ChainlinkTokenPrice {
  /** Chain the feed was read on; absent (Ethereum) on registry rows. */
  chainId?: number;
  usd: number;
  /** Update time of the round (the older of the two when converted). */
  updatedAt: string;
  /** Feed description, e.g. "USDC / USD", or "WBTC / BTC × BTC / USD". */
  pair: string;
  feed: string;
}

export interface ChainlinkTokenSnapshot {
  /** When the feeds were read, and the Ethereum block. */
  readAt: string;
  block: string;
  /** `1:${lowercase address}` -> price. */
  tokens: Record<string, ChainlinkTokenPrice>;
}

/** Ethereum token keys the registry is asked about besides the ones a caller adds. */
export function chainlinkCandidateKeys(extra: Iterable<string> = []): string[] {
  const keys = new Set<string>();
  for (const k of [
    ...Object.keys(PEG_ASSETS),
    ...Object.keys(SPOT_ONLY_ASSETS),
    ...Object.values(CHAINLINK_ETHEREUM_EQUIVALENT),
    ...extra,
  ]) {
    const key = k.toLowerCase();
    if (key.startsWith('1:0x') && key.length === 44) keys.add(key);
  }
  return [...keys].toSorted();
}

/**
 * The Ethereum key whose Chainlink price stands for `key`: itself on Ethereum, the explicit
 * equivalent, or the Ethereum address of the same CoinGecko peg coin.
 */
export function chainlinkKeyFor(key: string): string | null {
  const k = key.toLowerCase();
  if (k.startsWith('1:')) return k;
  const eq = CHAINLINK_ETHEREUM_EQUIVALENT[k];
  if (eq) return eq;
  const id = PEG_ASSETS[k] ?? SPOT_ONLY_ASSETS[k];
  if (!id) return null;
  const onEthereum = Object.entries({ ...PEG_ASSETS, ...SPOT_ONLY_ASSETS }).find(
    ([key1, id1]) => id1 === id && key1.startsWith('1:'),
  );
  return onEthereum?.[0] ?? null;
}

const iso = (ms: number) => new Date(ms).toISOString();

/**
 * Fallback prices from a chainlink:tokens snapshot: every Ethereum token in it, and every key in
 * `keys` (any chain) that maps to an Ethereum token with a feed. Dated by the read when the round is fresh, else by the round.
 */
export function chainlinkTokenFallback(
  snap: ChainlinkTokenSnapshot | null,
  keys: Iterable<string>,
): Map<string, FallbackPrice> {
  const out = new Map<string, FallbackPrice>();
  if (!snap) return out;
  const readMs = Date.parse(snap.readAt);
  if (!Number.isFinite(readMs)) return out;
  for (const key of new Set([...Object.keys(snap.tokens), ...keys])) {
    // The token's own row first (a direct feed on its chain), else its Ethereum equivalent's.
    const eth = snap.tokens[key.toLowerCase()] ? key.toLowerCase() : chainlinkKeyFor(key);
    const p = eth ? snap.tokens[eth] : undefined;
    if (!p || !(p.usd > 0)) continue;
    const upd = Date.parse(p.updatedAt);
    if (!Number.isFinite(upd)) continue;
    const fresh = readMs - upd <= CHAINLINK_FRESH_MS;
    out.set(key.toLowerCase(), {
      price: p.usd,
      at: iso(fresh ? readMs : upd),
      source: `Chainlink ${p.pair.replaceAll(' / ', '/')} on ${CHAIN_NAME[p.chainId ?? 1] ?? `chain ${p.chainId}`}`,
    });
  }
  return out;
}
