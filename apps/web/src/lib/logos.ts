import type { VaultSummary } from './data';
import {
  CURATOR_LOGOS,
  LIGHT_LOGOS,
  PRODUCT_LOGOS,
  PROVIDER_LOGOS,
  WORDMARK_LOGOS,
} from './logos.generated';
import { EQUITY_LIGHT_LOGOS, EQUITY_LOGOS } from './equity-logos.generated';
import { TOKEN_LOGOS } from './token-logos.generated';
import { CHAIN_LOGOS } from './chain-logos.generated';

/** Same rule as scripts/sync-logos.ts. */
export const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const path = (key: string) => `/logos/${key}.webp`;
const square = (dir: string, list: readonly string[], slug: string) =>
  list.includes(slug) && !WORDMARK_LOGOS.includes(`${dir}/${slug}`) ? path(`${dir}/${slug}`) : null;

/** Light marks were made for dark backgrounds; render them on a dark tile. */
export const isLightLogo = (src: string) =>
  LIGHT_LOGOS.some((k) => src === path(k)) ||
  EQUITY_LIGHT_LOGOS.some((k) => src === `/logos/equities/${k}.webp`);

export const providerLogo = (id: string): string | null => square('providers', PROVIDER_LOGOS, id);

/** Square curator mark, or null when the curator only publishes a wide wordmark. */
export const curatorLogo = (name: string): string | null =>
  square('curators', CURATOR_LOGOS, slugify(name));

/** The curator's wide wordmark, for places with room for it. */
export const curatorWordmark = (name: string): string | null => {
  const key = `curators/${slugify(name)}`;
  return WORDMARK_LOGOS.includes(key) ? path(key) : null;
};

/**
 * Square mark for a product. Order: its own logo, then its curator's (curated vaults)
 * or its provider's (issuer products).
 * `null` means initials; we never show a stand-in image.
 */
export const productLogo = (
  v: Pick<VaultSummary, 'slug' | 'curator' | 'provider'>,
): string | null =>
  square('products', PRODUCT_LOGOS, v.slug) ??
  // A curated vault without a square curator mark gets the curator's initials, not the
  // platform logo: thirty identical platform marks in a column say nothing. Accountable products
  // are the exception: their curator publishes only a wide wordmark, and the Accountable mark is
  // the honest stand-in (the product is listed on Accountable) rather than initials.
  (v.curator
    ? (curatorLogo(v.curator) ??
      (v.provider === 'accountable' ? providerLogo('accountable') : null))
    : providerLogo(v.provider));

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

const EQUITIES = new Set(EQUITY_LOGOS);

/** Self-hosted xStock mark, keyed by the asset slug (lowercase symbol). `null` means initials. */
export const equityLogo = (slug: string) =>
  EQUITIES.has(slug) ? `/logos/equities/${slug}.webp` : null;

const CHAINS = new Set(CHAIN_LOGOS);

/**
 * Self-hosted chain mark, keyed by chain id (501 Solana, 784 Sui, 148 Stellar) or `ton` / `tron`.
 * `null` means initials.
 */
export const chainLogo = (id: number | string | null | undefined) => {
  if (id === null || id === undefined) return null;
  const key = String(id).toLowerCase();
  return CHAINS.has(key) ? `/logos/chains/${key}.webp` : null;
};
