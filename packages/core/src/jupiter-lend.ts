import { z } from 'zod';
import { KAMINO_USD_MINTS } from './kamino';

/**
 * Jupiter Lend Earn (Solana), read from the chain. Written by the indexer pipeline `jupiter-lend` into
 * api_snapshots (source JUPITER_LEND_SOURCE). Nothing on the web reads it yet.
 *
 * Why on-chain: Jupiter's SDK & API License Agreement (https://developers.jup.ag/docs/legal/sdk-api-license-agreement,
 * read 2026-12-15) licenses the API "solely for the purpose of Licensee's internal development
 * efforts" (2.1), lets it be used only "with the Keys issued to the Licensee by Jupiter" (5.1) and
 * bars sharing "any content obtained through the API" with third parties (3.2(d)) and combining it
 * with content from outside the API (3.2(g)). Jupiter's Terms of Use cover the jup.ag interface; they
 * describe the protocol as open source software deployed permissionlessly. Reading the Earn program's
 * public accounts through a public Solana RPC uses neither the API nor the interface.
 *
 * Layout: the Anchor IDL `target/idl/lending.json` in github.com/jup-ag/jupiter-lend at commit
 * JUPITER_LEND_IDL_COMMIT (borsh, no padding). Program id from
 * https://developers.jup.ag/docs/lend/program-addresses (read 2026-12-15).
 * - `Lending` (196 bytes): 8-byte discriminator, mint, f_token_mint (the jlToken), lending_id u16,
 *   decimals u8, rewards_rate_model, liquidity_exchange_price u64, token_exchange_price u64,
 *   last_update_timestamp u64, token_reserves_liquidity, supply_position_on_liquidity, bump.
 * - Exchange prices are scaled 1e12 (docs, "Earn overview"). token_exchange_price is underlying per
 *   jlToken including rewards; liquidity_exchange_price is the liquidity layer's, excluding rewards.
 *   Both are as of last_update_timestamp, the pool's last interaction, not the read time.
 *
 * APY: none from a single read. The house metric (30-day realised share-price change) needs a
 * token_exchange_price from 30 days back, and public Solana RPCs serve no historical account state,
 * so it becomes available only once this pipeline's own snapshots span 30 days.
 */

export const JUPITER_LEND_SOURCE = 'jupiter-lend:earn';
export const JUPITER_LEND_PROGRAM = 'jup3YeL8QhtSx1e253b2FDvsMNC87fDrgQZivbrndc9';
export const JUPITER_LEND_IDL_COMMIT = '0ab370a0dff439ff895bb8e78f085ec9bb11b168';
export const JUPITER_LEND_IDL_URL = `https://github.com/jup-ag/jupiter-lend/blob/${JUPITER_LEND_IDL_COMMIT}/target/idl/lending.json`;
/** Solana Foundation's public endpoint: rate-limited, fine for two calls an hour. */
export const SOLANA_PUBLIC_RPC = 'https://api.mainnet-beta.solana.com';

/** Anchor account discriminator of `Lending` (IDL `accounts[].discriminator`). */
export const LENDING_DISCRIMINATOR = [135, 199, 82, 16, 249, 131, 182, 241] as const;
export const LENDING_SIZE = 196;
const PRICE_SCALE = 1e12;

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

/** Base58 (Bitcoin alphabet), the encoding of Solana addresses. */
export function base58(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = '';
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = '1' + out;
  }
  return out;
}

export interface LendingAccount {
  address: string;
  mint: string;
  fTokenMint: string;
  lendingId: number;
  decimals: number;
  /** Underlying per jlToken, including rewards (1e12 scale removed). */
  tokenExchangePrice: number;
  /** The liquidity layer's exchange price, excluding rewards (1e12 scale removed). */
  liquidityExchangePrice: number;
  /** Unix seconds of the pool's last update: the as-of of both prices. */
  lastUpdate: number;
}

/** Decode one `Lending` account; null when the size or discriminator does not match. */
export function decodeLending(address: string, data: Uint8Array): LendingAccount | null {
  if (data.length !== LENDING_SIZE) return null;
  if (LENDING_DISCRIMINATOR.some((b, i) => data[i] !== b)) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return {
    address,
    mint: base58(data.subarray(8, 40)),
    fTokenMint: base58(data.subarray(40, 72)),
    lendingId: view.getUint16(72, true),
    decimals: data[74]!,
    liquidityExchangePrice: Number(view.getBigUint64(107, true)) / PRICE_SCALE,
    tokenExchangePrice: Number(view.getBigUint64(115, true)) / PRICE_SCALE,
    lastUpdate: Number(view.getBigUint64(123, true)),
  };
}

export const jupiterLendPoolSchema = z.object({
  address: z.string(),
  mint: z.string(),
  fTokenMint: z.string(),
  lendingId: z.number(),
  decimals: z.number(),
  /** USD stablecoin symbol when the mint is one we treat as USD (KAMINO_USD_MINTS), else null. */
  usdSymbol: z.string().nullable(),
  tokenExchangePrice: z.number(),
  liquidityExchangePrice: z.number(),
  lastUpdate: z.string(),
  /** jlToken supply in whole tokens (the mint's supply over its decimals). */
  fTokenSupply: z.number().nullable(),
  /** fTokenSupply × tokenExchangePrice, in underlying tokens. */
  totalAssets: z.number().nullable(),
  /** totalAssets for USD stablecoin mints (one token counted as $1), else null. */
  tvlUsd: z.number().nullable(),
});
export type JupiterLendPool = z.infer<typeof jupiterLendPoolSchema>;

export const jupiterLendSnapshotSchema = z.object({
  fetchedAt: z.string(),
  source: z.string(),
  /** Solana slot of the account read (getProgramAccounts context). */
  slot: z.number(),
  pools: z.array(jupiterLendPoolSchema),
});
export type JupiterLendSnapshot = z.infer<typeof jupiterLendSnapshotSchema>;

/** A pool row from its decoded account and its jlToken mint supply (raw base units). */
export function jupiterLendPool(
  a: LendingAccount,
  fTokenSupplyRaw: bigint | null,
): JupiterLendPool {
  // jlTokens carry the underlying's decimals (checked on every mint read; see the pipeline).
  const supply = fTokenSupplyRaw === null ? null : Number(fTokenSupplyRaw) / 10 ** a.decimals;
  const totalAssets = supply === null ? null : supply * a.tokenExchangePrice;
  const usdSymbol = KAMINO_USD_MINTS[a.mint] ?? null;
  return {
    address: a.address,
    mint: a.mint,
    fTokenMint: a.fTokenMint,
    lendingId: a.lendingId,
    decimals: a.decimals,
    usdSymbol,
    tokenExchangePrice: a.tokenExchangePrice,
    liquidityExchangePrice: a.liquidityExchangePrice,
    lastUpdate: new Date(a.lastUpdate * 1000).toISOString(),
    fTokenSupply: supply,
    totalAssets,
    tvlUsd: usdSymbol && totalAssets !== null ? totalAssets : null,
  };
}

/**
 * Realised APY between two exchange prices `days` apart, compounded to a year. The house metric
 * when the two reads are about 30 days apart; null for non-positive inputs.
 */
export function realisedApy(priceThen: number, priceNow: number, days: number): number | null {
  if (!(priceThen > 0) || !(priceNow > 0) || !(days > 0)) return null;
  return Math.pow(priceNow / priceThen, 365 / days) - 1;
}
