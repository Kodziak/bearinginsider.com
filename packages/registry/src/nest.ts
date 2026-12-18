/**
 * Nest (Plume) vaults we list, by share token address on Plume (lowercase). Which Nest vaults exist,
 * and their accountants and tellers, is read on Plume (the indexer's `nest-vaults` pipeline scans
 * the logs of the CreateX deployer Nest deploys through). This list adds what the chain does not
 * hold: the slug our pages use (Nest's own slug, so app.plume.org/vaults/<slug> resolves) and, where
 * Nest's app names a vault differently from its token, the display name and symbol.
 *
 * Seeded from Nest's public vault list (api.nest.credit/v1/vaults, read 2026-12-18): its 19 vaults
 * on Plume. A vault found on chain but not here is listed only while Nest's API lists it (with
 * Nest's slug and the token's own name); the rest are counted in the snapshot, not shown: they
 * include test vaults, pUSD (Plume's USDC wrapper) and partner vaults Nest's app does not list.
 * Not here: nUSDGO+ (0x6f81…c22d), Nest's one vault with no deployment on Plume (Morph and
 * Ethereum), not read on chain.
 */
export interface NestListing {
  /** Nest's slug; our page slug is `nest-<slug without nest->`. */
  slug: string;
  /** Display name where Nest's app differs from the token's name(). */
  name?: string;
  /** Symbol where Nest's app differs from the token's symbol(). */
  symbol?: string;
}

export const NEST_LISTING_CHECKED_AT = '2026-12-18';

export const NEST_VAULT_LISTING: Readonly<Record<string, NestListing>> = {
  '0x593ccca4c4bf58b7526a4c164ceef4003c6388db': { slug: 'nest-alpha-vault' },
  '0xe72fe64840f4ef80e3ec73a1c749491b5c938cb9': {
    slug: 'nest-treasury-vault',
    name: 'Nest Treasury Vault',
  },
  '0x11113ff3a60c2450f4b22515cb760417259ee94b': {
    slug: 'nest-basis-vault',
    name: 'Nest Basis Vault',
  },
  '0xa5f78b2a0ab85429d2dfbf8b60abc70f4cec066c': { slug: 'nest-credit-vault' },
  '0x2a3e301dbd45c143dfbb7b1ce1c55bf0bbf161cb': {
    slug: 'nest-acrdx-vault',
    name: 'Nest ACRDX Vault',
  },
  '0x29bf22381a5811dec89dc7b46a5ce57ad02c0240': {
    slug: 'nest-wisdom-vault',
    name: 'Nest Wisdom Vault',
  },
  '0x119dd7daff816f29d7ee47596ae5e4bdc4299165': { slug: 'nest-opal-vault' },
  '0xdf45b8322ea4ce898331602e2d1f3d1a67ae0ee8': { slug: 'nest-lcrd-vault' },
  '0x7488b23f4c26b44eef2e0766896be47443e86d79': { slug: 'nest-axi-vault' },
  '0x066d10e240999aea6798b2e2ca0bdac2923cbdff': {
    slug: 'nest-falconx-clo',
    name: 'Nest FalconX CLO Vault',
  },
  '0x63810d7f1c7b4dbfb60c173ba120a2be98b59e13': {
    slug: 'nest-cloa-vault',
    name: 'Nest PGIM AAA CLO ETF Vault',
    symbol: 'nCLOA',
  },
  '0x6e28fb79ba12b808c439fddb22c09753a83057fc': { slug: 'nest-bnd-vault' },
  '0x1939531162b2780e2fb5e01d68c6f545467a786d': {
    slug: 'nest-onre-vault',
    name: 'Nest OnRe Vault',
    symbol: 'nONRE',
  },
  '0x6fec234e8801ed88964bc058a0f9fbcc9fcbd2eb': { slug: 'nprime' },
  '0x579c5f22bd274a54b3df17d5f372733feb5c6fab': { slug: 'plume-drakewell-vault' },
  '0x01b6d2a3f2efc08281924578c37a5c9200a011ec': { slug: 'rwac' },
  '0x3aca44e0052b2125f1d446c1c2eee891fe91834f': { slug: 'nest-re-vault' },
  '0xa6734a73f604e14e558f176565d28102b701f2b4': { slug: 'nest-usdai-vault' },
  '0x1f37620a0e0660db3cdbb8cdbf62d8099f959925': { slug: 'plume-factor-vault' },
};
