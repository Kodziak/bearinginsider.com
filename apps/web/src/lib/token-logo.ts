import { TOKEN_LOGOS } from './token-logos.generated';

// Apart from logos.ts: the list is long, and every page's header imports that file.
const TOKENS = new Set(TOKEN_LOGOS);

/**
 * Self-hosted token mark, keyed by chain and contract address (never by symbol: symbols collide).
 * Solana mints are case-sensitive and kept as is. `null` means initials.
 */
export const tokenLogo = (chain: number | 'solana', address: string | null | undefined) => {
  if (!address) return null;
  const key = `${chain}-${chain === 'solana' ? address : address.toLowerCase()}`;
  return TOKENS.has(key) ? `/logos/tokens/${key}.webp` : null;
};
