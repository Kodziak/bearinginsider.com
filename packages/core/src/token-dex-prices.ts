/**
 * USD prices read on-chain from DEX pools, for tokens that have no Chainlink feed (neither in the
 * Feed Registry nor among CHAINLINK_DIRECT_FEEDS). One api_snapshots row (source
 * TOKEN_DEX_SOURCE) holds every token the run priced.
 *
 * Rule, the same pool rule as the equities' DEX prices (DEX_RULE): pools found through the
 * official Uniswap v3 factory of the chain (four fee tiers) and, on Ethereum, Curve pools found
 * through the Curve MetaRegistry that hold exactly the token and a quote token. Quote tokens are
 * USDC and USDT (and EURC on Curve), each valued at its own Chainlink USD price read in the same
 * run, never taken at face value. A pool counts when it has in-range liquidity (v3) and at least
 * DEX_LIQUIDITY_FLOOR_USD on each side; the deepest pool (largest quote side) per token and chain is
 * kept. The price is the pool's spot price at one block; Curve's is the quote for one token
 * grossed up by the pool fee, so it is the pool's own rate, not a swap price.
 *
 * Ranking: below Chainlink and above CoinGecko (see morphoFallbackPrices). A snapshot older than
 * TOKEN_DEX_MAX_AGE_MS is not used.
 */
import type { FallbackPrice } from './morpho';

export const TOKEN_DEX_SOURCE = 'onchain:token-dex-prices';
/** Curve MetaRegistry on Ethereum (docs.curve.finance, Meta Registry deployment). */
export const CURVE_META_REGISTRY = '0xF98B45FA17DE75FB1aD0e7aFD971b0ca00e379fC';
/** A run is due every 30 minutes; three hours is six missed runs. */
export const TOKEN_DEX_MAX_AGE_MS = 3 * 3_600_000;

export interface TokenDexPrice {
  /** USD per token: pool price × the quote token's Chainlink USD price. */
  usd: number;
  symbol: string;
  chainId: number;
  dex: 'uniswap-v3' | 'curve';
  pool: string;
  /** Fee tier (v3, hundredths of a basis point) or pool fee (Curve, 1e10 scale as the pool states it). */
  fee: number | null;
  quoteSymbol: string;
  quoteAddress: string;
  /** Quote tokens per token, from the pool. */
  quotePrice: number;
  /** The quote token's USD price and the Chainlink pair it came from. */
  quoteUsd: number;
  quoteUsdSource: string;
  /** Tokens held by the pool, per side. */
  quoteBalance: number;
  tokenBalance: number;
  block: number;
  /** ISO time of `block`. */
  at: string;
}

export interface TokenDexSnapshot {
  readAt: string;
  chains: Record<string, { block: number; blockTime: string }>;
  /** Chains whose read failed this run; their tokens are absent. */
  failed: number[];
  /** `${chainId}:${lowercase address}` -> price. */
  prices: Record<string, TokenDexPrice>;
}

const CHAIN_NAME: Record<number, string> = { 1: 'Ethereum', 42161: 'Arbitrum', 143: 'Monad' };

/** "Uniswap v3 EURCV/USDC pool 0x… on Ethereum", with the quote's Chainlink pair when it is not USD. */
export function tokenDexLabel(p: TokenDexPrice): string {
  const dex = p.dex === 'curve' ? 'Curve' : 'Uniswap v3';
  const chain = CHAIN_NAME[p.chainId] ?? `chain ${p.chainId}`;
  const base = `${dex} ${p.symbol}/${p.quoteSymbol} pool ${p.pool} on ${chain}`;
  return p.quoteSymbol === 'EURC' ? `${base} × Chainlink ${p.quoteUsdSource}` : base;
}

/**
 * Fallback prices from a snapshot, dated by the block's time. Empty when the snapshot is missing or
 * older than `maxAgeMs`; a price older than that is left out too.
 */
export function tokenDexFallback(
  snap: TokenDexSnapshot | null,
  now: number = Date.now(),
  maxAgeMs: number = TOKEN_DEX_MAX_AGE_MS,
): Map<string, FallbackPrice> {
  const out = new Map<string, FallbackPrice>();
  if (!snap) return out;
  const readMs = Date.parse(snap.readAt);
  if (!Number.isFinite(readMs) || now - readMs > maxAgeMs) return out;
  for (const [key, p] of Object.entries(snap.prices)) {
    const at = Date.parse(p.at);
    if (!(p.usd > 0) || !Number.isFinite(at) || now - at > maxAgeMs) continue;
    out.set(key.toLowerCase(), { price: p.usd, at: p.at, source: tokenDexLabel(p) });
  }
  return out;
}

/** True for a fallback source label that is a DEX pool read on-chain. */
export const isTokenDexSource = (source: string): boolean => /^(Uniswap|Curve) /.test(source);
