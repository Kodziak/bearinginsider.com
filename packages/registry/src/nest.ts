/**
 * Nest (Plume) vaults we list, by share token address on Plume (lowercase). Which Nest vaults exist,
 * and their accountants and tellers, is read on Plume (the indexer's `nest-vaults` pipeline scans
 * the logs of the CreateX deployer Nest deploys through). This list adds what the chain does not
 * hold: the slug our pages use (Nest's own slug, so app.plume.org/vaults/<slug> resolves) and, where
 * Nest's app names a vault differently from its token, the display name and symbol.
 *
 * Seeded from Nest's public vault list (api.nest.credit/v1/vaults, read 2026-12-18): its 19 vaults
 * on Plume. Then, on 2026-12-19, the 11 vaults Nest's deployers created that hold a fresh posted
 * share count but that Nest's list does not include (`nestList: false`): partner vaults (Etherfi,
 * Bybit, Grvt, Perena) and others. Their slugs follow Nest's pattern; `nhinc` and `wrapped-onyc`
 * are the ids Nest's API already uses for them in other vaults' target composition. A vault found
 * on chain but not here is listed only while Nest's API lists it (with Nest's slug and the token's
 * own name); the rest are counted in the snapshot, not shown.
 *
 * Not here:
 * - pUSD (0xdddd…6f3f, "Plume USD"): Plume's USDC wrapper, not a yield product. Its accountant
 *   rate is 1 and was last updated 2025-03-08, and Nest's vaults take it as a deposit asset and
 *   count it as one USDC (NEST_BASE_ASSETS in @bearing/core).
 * - Vaults with no fresh share count (nREAH2: $4.7M posted on 2026-11-12, no shares on Plume,
 *   Ethereum or Monad), test vaults, and deprecated optimizer and institutional vaults (under $15K
 *   each by their Plume supply).
 * - nUSDGO+ (0x6f81…c22d), Nest's one vault with no deployment on Plume (Morph and Ethereum).
 */
export interface NestListing {
  /** Nest's slug; our page slug is `nest-<slug without nest->`. */
  slug: string;
  /** Display name where Nest's app differs from the token's name(). */
  name?: string;
  /** Symbol where Nest's app differs from the token's symbol(). */
  symbol?: string;
  /**
   * A firm the vault's token name names (its partner or the asset's issuer), as the name spells it.
   * Not a curator: neither Nest nor the contract says who manages the vault.
   */
  partner?: string;
  /**
   * False for a vault Nest's public list did not include when it was added here; used only when
   * Nest's API cannot be read (the API's list decides otherwise).
   */
  nestList?: false;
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
  // Not in Nest's public list (2026-12-19); names as the tokens state them.
  '0x7f80d7a9c0dfe52de38692f4642a5aa3d3a7f5dd': {
    slug: 'nest-etherfi-vault',
    partner: 'Etherfi',
    nestList: false,
  },
  '0x8e95a7d99812190bf9691c1df0eef3405165e0fe': {
    slug: 'nest-bybit-vault-1',
    partner: 'Bybit',
    nestList: false,
  },
  '0x138c1ad7ca9b54be83c398c6bb465d707681b5a8': {
    slug: 'nest-bybit-vault-2',
    partner: 'Bybit',
    nestList: false,
  },
  '0x3275094a30d4a9d154e936134357ba017f0001e6': {
    slug: 'nest-bybit-vault-3',
    partner: 'Bybit',
    nestList: false,
  },
  // Not the empty "Nest Bybit Vault 4" at 0xadf6…a265 (no shares).
  '0x74c6530e8e00843e727cff39a9d599d55bacff1d': {
    slug: 'nest-bybit-vault-4',
    partner: 'Bybit',
    nestList: false,
  },
  '0x600384e24e8edbc86bf7bf9aff4de429ad5f2598': {
    slug: 'nest-grvt-balanced-vault',
    partner: 'Grvt',
    nestList: false,
  },
  '0x1d46bc6ba4fb882bf569363b1dbbc37f1cea813a': {
    slug: 'nest-grvt-opportunistic-vault',
    partner: 'Grvt',
    nestList: false,
  },
  '0x663f9e031879cccf20d99ddfad7f6e0bfe8cc261': {
    slug: 'nhinc',
    partner: 'Neuberger, Securitize',
    nestList: false,
  },
  '0xd99076fcfd61b3695c5a00740364a84ac8c46cba': {
    slug: 'nest-perena-vault',
    partner: 'Perena',
    nestList: false,
  },
  '0xa2d8b0e4d3870ac2f1ca96376c68e23ff5fb4d09': { slug: 'wrapped-onyc', nestList: false },
  '0x79a4883586d089028218177b2e89be101f1dc95c': {
    slug: 'nest-jbbb-vault',
    partner: 'Janus Henderson',
    nestList: false,
  },
};
