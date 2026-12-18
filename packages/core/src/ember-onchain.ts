import { z } from 'zod';

/**
 * Ember vault contracts on EVM chains we have an RPC for, read by the pipeline `ember-vaults`
 * (the `onchain` blocks in the ember:vaults snapshot). Ember's API still gives the vault list,
 * names, managers, strategy text, performance and redemption fees, the withdrawal period, target
 * APY, depositor count, the capital report and the Sui, Pharos and Base vaults (no RPC of ours).
 *
 * EmberVault (Sourcify-verified source, read 2026-12-18; every Ethereum vault runs the same
 * implementation, the Monad one answers the same getters and version string) is ERC-4626 with a
 * rate the vault's rate manager sets: `rate().value` is shares per unit of the deposit coin in
 * 1e18, so one share is 1e18 / rate of the coin, and totalAssets() is supply / rate.
 * `rate().lastUpdatedAt` (ms) is when the price was last set. `maxTVL()` is the deposit cap in the
 * coin, enforced on this chain's supply plus the shares bridged out (`netBridgedOutShares`).
 * `platformFee().platformFeePercentage` is a yearly fee in 1e18. `pauseStatus()` gives the deposit
 * and withdrawal pauses; `enforcesWithdrawAllowList()` the withdrawal allow-list.
 *
 * Discovery stays on Ember's API: the protocol config contract keeps no vault list, and the
 * vault proxies were deployed by plain accounts.
 */

export const EMBER_ONCHAIN_CHECKED_AT = '2026-12-18';
export const EMBER_HISTORY_DAYS = 120;

/** Implementations whose verified source we read, by `${chainId}:${implementation}`. */
export const EMBER_IMPLEMENTATIONS: Record<string, { name: string }> = {
  '1:0xd0ac2cd802604702df874bc45aee88e8884b896d': { name: 'EmberVault' },
};

const assetUsdSchema = z.object({ price: z.number(), source: z.string(), at: z.string() });

/** One chain's contract reads. */
export const emberChainOnchainSchema = z.object({
  block: z.number(),
  blockAt: z.string(),
  implementation: z.string().nullable(),
  implementationVerified: z.boolean(),
  /** In the deposit coin: supply / rate. */
  totalAssets: z.number().nullable(),
  totalSupply: z.number().nullable(),
  /** Deposit coin per share: 1e18 / rate. */
  sharePrice: z.number().nullable(),
  /** When the rate manager last set the price. ISO. */
  priceSetAt: z.string().nullable(),
  /** maxTVL(), in the coin. */
  cap: z.number().nullable(),
  /** Shares bridged out to other chains (negative: more redeemed here than deposited). */
  bridgedOutShares: z.number().nullable(),
  depositsPaused: z.boolean().nullable(),
  withdrawalsPaused: z.boolean().nullable(),
  withdrawAllowList: z.boolean().nullable(),
  /** Platform fee a year, ratio. Null when the implementation is not verified. */
  managementFee: z.number().nullable(),
  assetUsd: assetUsdSchema.nullable(),
  tvlUsd: z.number().nullable(),
  errors: z.array(z.string()),
});
export type EmberChainOnchain = z.infer<typeof emberChainOnchainSchema>;

/** The vault's share price series, read on one chain (the largest one we read). */
export const emberVaultOnchainSchema = z.object({
  chainId: z.number(),
  address: z.string(),
  /** [block ms, price] at the last block before 00:00 UTC of each day, oldest first. */
  history: z.array(z.tuple([z.number(), z.number()])),
  historyGaps: z.array(z.number()),
  /** Oldest day from which every day up to today is read (see historyCoveredFrom). */
  historyFrom: z.number().nullable(),
});
export type EmberVaultOnchain = z.infer<typeof emberVaultOnchainSchema>;

export const emberOnchainRunSchema = z.object({
  checkedAt: z.string(),
  blocks: z.record(z.string(), z.object({ number: z.number(), time: z.string() })),
  pendingDays: z.number(),
  errors: z.array(z.string()),
});

export interface EmberHeadReads {
  asset?: string;
  assetDecimals?: number;
  shareDecimals?: number;
  totalSupply?: bigint;
  totalAssets?: bigint;
  rate?: bigint;
  rateUpdatedAtMs?: bigint;
  maxTVL?: bigint;
  netBridgedOutShares?: bigint;
  pause?: readonly [boolean, boolean, boolean];
  withdrawAllowList?: boolean;
  platformFeePercentage?: bigint;
}

const units = (v: bigint | undefined, decimals: number): number | null => {
  if (v === undefined) return null;
  const neg = v < 0n;
  const a = neg ? -v : v;
  const base = 10n ** BigInt(decimals);
  const n = Number(a / base) + Number(a % base) / Number(base);
  return neg ? -n : n;
};

/** Deposit coin per share from the vault rate (shares per coin, 1e18). */
export const emberPriceOfRate = (rate: bigint | undefined): number | null =>
  rate === undefined || rate <= 0n ? null : 1e18 / Number(rate);

export function toEmberChainOnchain(
  r: EmberHeadReads,
  ctx: {
    chainId: number;
    implementation: string | null;
    block: number;
    blockAt: string;
    assetUsd: EmberChainOnchain['assetUsd'];
  },
): EmberChainOnchain {
  const errors: string[] = [];
  if (r.assetDecimals === undefined) errors.push('asset decimals not read');
  if (r.shareDecimals === undefined) errors.push('share decimals not read');
  const ad = r.assetDecimals ?? 18;
  const sd = r.shareDecimals ?? 18;
  const sharePrice = emberPriceOfRate(r.rate);
  if (sharePrice === null) errors.push('rate not read');
  const totalAssets = r.assetDecimals === undefined ? null : units(r.totalAssets, ad);
  if (totalAssets === null) errors.push('total assets not read');
  const verified =
    ctx.implementation !== null &&
    EMBER_IMPLEMENTATIONS[`${ctx.chainId}:${ctx.implementation}`] !== undefined;
  return {
    block: ctx.block,
    blockAt: ctx.blockAt,
    implementation: ctx.implementation,
    implementationVerified: verified,
    totalAssets,
    totalSupply: r.shareDecimals === undefined ? null : units(r.totalSupply, sd),
    sharePrice,
    priceSetAt:
      r.rateUpdatedAtMs !== undefined && r.rateUpdatedAtMs > 0n
        ? new Date(Number(r.rateUpdatedAtMs)).toISOString()
        : null,
    cap: r.assetDecimals === undefined ? null : units(r.maxTVL, ad),
    bridgedOutShares: r.shareDecimals === undefined ? null : units(r.netBridgedOutShares, sd),
    depositsPaused: r.pause?.[0] ?? null,
    withdrawalsPaused: r.pause?.[1] ?? null,
    withdrawAllowList: r.withdrawAllowList ?? null,
    managementFee:
      verified && r.platformFeePercentage !== undefined
        ? Number(r.platformFeePercentage) / 1e18
        : null,
    assetUsd: ctx.assetUsd,
    tvlUsd: totalAssets !== null && ctx.assetUsd ? totalAssets * ctx.assetUsd.price : null,
    errors,
  };
}

/**
 * What the cap is measured against on this chain: supply plus shares bridged out, in the coin
 * (EmberVault._capTVL; read as 0 when negative). Null when not read.
 */
export function emberCapUsed(c: EmberChainOnchain): number | null {
  if (c.totalSupply === null || c.sharePrice === null) return null;
  return Math.max(0, c.totalSupply + (c.bridgedOutShares ?? 0)) * c.sharePrice;
}
