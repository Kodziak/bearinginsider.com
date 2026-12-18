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

export interface ChainlinkTokenPrice {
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
    const eth = chainlinkKeyFor(key);
    const p = eth ? snap.tokens[eth] : undefined;
    if (!p || !(p.usd > 0)) continue;
    const upd = Date.parse(p.updatedAt);
    if (!Number.isFinite(upd)) continue;
    const fresh = readMs - upd <= CHAINLINK_FRESH_MS;
    out.set(key.toLowerCase(), {
      price: p.usd,
      at: iso(fresh ? readMs : upd),
      source: `Chainlink ${p.pair.replaceAll(' / ', '/')} on Ethereum`,
    });
  }
  return out;
}
