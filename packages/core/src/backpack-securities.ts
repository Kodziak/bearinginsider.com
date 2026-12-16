import { z } from 'zod';
import type { IssuerToken } from './equity-issuers';
import { SOLANA_CHAIN_ID } from './kamino';

/**
 * Backpack Securities tokens: tokenized US stocks and ETFs on Solana, issued by Trek Nexus Markets
 * Ltd (British Virgin Islands) under the Backpack Securities brand.
 *
 * Sources, and what is never used:
 * - Chain only. Nothing from Backpack's API, website, CDN or metadata hosts is fetched or committed:
 *   Backpack's User Agreement (clause 17.1, and the prohibition on crawlers and data extraction)
 *   limits that data to trading. Everything below is read from Solana through the public RPC
 *   (SOLANA_PUBLIC_RPC), the way packages/core/src/jupiter-lend.ts does.
 * - A mint counts as a Backpack Securities token when its account on chain is owned by Token-2022,
 *   has the freeze authority below, and its on-chain token name ends in " - Backpack Securities".
 * - Discovery: the wallet BACKPACK_WALLET has a Token-2022 account for every mint of the issuer we
 *   know of, so one getTokenAccountsByOwner call lists the candidates, each confirmed as above.
 *   Checked 2026-12-16 against a separate sample: all 108 mints found in 1,559 of the issuer's
 *   transactions, and every mint with supply held by six other wallets in them, are in it (135
 *   mints with supply in all). Mints the last snapshot had are read again too, so one that leaves
 *   the wallet stays listed. A mint never held there would be missed.
 * - Supply: the mint's raw `supply` divided by 10^decimals (the multiplier is not applied; the
 *   Token-2022 scaled-UI multiplier is shown on its own). Only mints with supply above zero are
 *   shown.
 * - No price. The tokens trade on Backpack Exchange, whose API we do not use; no pool on a chain
 *   we read (see equity-dex-prices) holds them. No price means no value, never 0.
 * - Joined to a stock only by ticker, when the on-chain symbol matches exactly one underlying ISIN
 *   in the other issuers' data (see apps/web/src/lib/equity-groups.ts).
 */

export const BACKPACK_SOURCE = 'backpack:tokens';
/** Freeze, update and permanent-delegate authority of every Backpack Securities mint. */
export const BACKPACK_AUTHORITY = '2cVYpagTt7ZGc3mmTXBa7fAznUtx5DUu6aCq8uVDaf4a';
/** Holds a token account per Backpack Securities mint; see the file head. */
export const BACKPACK_WALLET = '43DbAvKxhXh1oSxkJSqGosNw3HpBnmsWiak6tB5wpecN';
export const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
export const BACKPACK_NAME_SUFFIX = ' - Backpack Securities';
export const BACKPACK_ISSUER_TERMS_URL =
  'https://support.backpack.exchange/legal/general-legal/user-agreement';
export const BACKPACK_TERMS_EFFECTIVE = '2026-06-10';
export const BACKPACK_ENTITY = 'Trek Nexus Markets Ltd (BVI)';

export const BACKPACK_TERMS = {
  /** The legal wording, shortened. Clause numbers are those of the Issuer Terms, effective 2026-06-10. */
  holds:
    'A token is a digital receipt for a pro rata beneficial entitlement (if any) under a bare trust the issuer declared over a pool of the underlying shares. It is not a security under BVI law and gives no right to a specific share (Issuer Terms, preamble and 3.6).',
  redeem:
    'Only the Backpack Exchange affiliate Trek Forge Ltd is recognised as holder and can submit a redemption. A holder who withdraws to their own wallet is the holder on chain only; on-chain holders have no redemption right in the ordinary course (4.1, 4.2).',
  restrictions: 'Transfer to a U.S. person is barred (4.1).',
  actions:
    'Dividends are reinvested into more of the underlying asset (3.7). Votes are cast only on the holder’s instruction (3.9).',
} as const;

export const backpackMintSchema = z.object({
  mint: z.string(),
  symbol: z.string(),
  name: z.string(),
  decimals: z.number().int(),
  /** Raw supply divided by 10^decimals; no multiplier applied. */
  supply: z.number(),
  /** Token-2022 scaled-UI multiplier in effect at the read; null when the mint has none. */
  multiplier: z.number().nullable(),
});
export type BackpackMint = z.infer<typeof backpackMintSchema>;

/** Snapshot `backpack:tokens`, one read of every known mint. */
export const backpackSnapshotSchema = z.object({
  fetchedAt: z.string(),
  slot: z.number().int(),
  blockTime: z.string().nullable(),
  tokens: z.array(backpackMintSchema),
  /** Where the mints were found: the wallet, and its Token-2022 accounts at the read. */
  discovery: z.object({ wallet: z.string(), accounts: z.number().int() }),
});
export type BackpackSnapshot = z.infer<typeof backpackSnapshotSchema>;

// ---------------------------------------------------------------- reading the chain

const extensionSchema = z.object({
  extension: z.string(),
  state: z.record(z.string(), z.unknown()),
});
export const parsedMintAccountSchema = z.object({
  owner: z.string(),
  data: z.object({
    program: z.string().optional(),
    parsed: z.object({
      type: z.string(),
      info: z.object({
        decimals: z.number().int(),
        supply: z.string(),
        freezeAuthority: z.string().nullable(),
        extensions: z.array(extensionSchema).optional(),
      }),
    }),
  }),
});

/**
 * A parsed getMultipleAccounts value as a Backpack Securities mint, or null when it is not one
 * (missing, not a Token-2022 mint, another freeze authority, or a name without the suffix).
 * The address is kept exactly as given (base58 is case-sensitive).
 */
export function backpackMintFromAccount(mint: string, value: unknown): BackpackMint | null {
  const p = parsedMintAccountSchema.safeParse(value);
  if (!p.success) return null;
  const a = p.data;
  if (a.owner !== TOKEN_2022_PROGRAM || a.data.parsed.type !== 'mint') return null;
  const info = a.data.parsed.info;
  if (info.freezeAuthority !== BACKPACK_AUTHORITY) return null;
  const ext = new Map((info.extensions ?? []).map((e) => [e.extension, e.state]));
  const meta = ext.get('tokenMetadata');
  const name = typeof meta?.name === 'string' ? meta.name : '';
  const symbol = typeof meta?.symbol === 'string' ? meta.symbol : '';
  if (!name.endsWith(BACKPACK_NAME_SUFFIX) || !symbol) return null;
  const scaled = ext.get('scaledUiAmountConfig');
  const mult = Number(scaled?.multiplier);
  const raw = Number(info.supply);
  if (!Number.isFinite(raw)) return null;
  return {
    mint,
    symbol,
    name: name.slice(0, -BACKPACK_NAME_SUFFIX.length).trim(),
    decimals: info.decimals,
    supply: raw / 10 ** info.decimals,
    multiplier: scaled && Number.isFinite(mult) && mult > 0 ? mult : null,
  };
}

/** Mints with supply above zero, sorted by symbol (what the site shows). */
export const backpackLive = (tokens: readonly BackpackMint[]): BackpackMint[] =>
  tokens.filter((t) => t.supply > 0).toSorted((a, b) => a.symbol.localeCompare(b.symbol));

/** URL slug: the lower-cased on-chain symbol with `-backpack`. */
export const backpackSlug = (symbol: string) =>
  `${symbol.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-backpack`;

/** Normalised issuer tokens (mint kept in its own case, 101 as chain). */
export function backpackIssuerTokens(tokens: readonly BackpackMint[]): IssuerToken[] {
  return tokens.map((t) => ({
    id: t.mint,
    symbol: t.symbol,
    name: t.name,
    ticker: t.symbol,
    isin: null,
    tokenIsin: null,
    kind: null,
    active: true,
    deployments: [{ chainId: SOLANA_CHAIN_ID, address: t.mint, decimals: t.decimals }],
    multiplier: t.multiplier,
    price: null,
    issuerSupply: null,
    firstMintAt: null,
    logoUrl: null,
    halted: false,
  }));
}
