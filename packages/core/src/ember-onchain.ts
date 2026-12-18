import { z } from 'zod';

/**
 * Ember vault contracts and Sui vault objects, read by the pipeline `ember-vaults` (the `onchain`
 * blocks in the ember:vaults snapshot). Ember's API still gives the vault list, names, managers,
 * strategy text, the performance fee, the withdrawal period, target APY, depositor count, the
 * capital report, the instant exit (Ember Atomic) terms and the Pharos vaults (no RPC of ours).
 *
 * EVM, EmberVault (Sourcify-verified source, read 2026-12-18; every Ethereum vault runs the same
 * implementation, the Monad one answers the same getters and version string but has no verified
 * source) is ERC-4626 with a rate the vault's rate manager sets: `rate().value` is shares per unit
 * of the deposit coin in 1e18, so one share is 1e18 / rate of the coin, and totalAssets() is
 * supply / rate. `rate().lastUpdatedAt` (ms) is when the price was last set. `maxTVL()` is the
 * deposit cap in the coin, enforced on this chain's supply plus the shares bridged out
 * (`netBridgedOutShares`). `platformFee().platformFeePercentage` is a yearly fee in 1e18.
 * `pauseStatus()` gives the deposit and withdrawal pauses; `enforcesWithdrawAllowList()` the
 * withdrawal allow-list. The vault's `vaultValidator()` (EmberVaultValidator, Sourcify-verified,
 * read 2026-12-18) holds the redemption fee: `withdrawalFee(vault)` is a permanent fee on every
 * withdrawal and a time-based fee charged when the owner's last deposit is younger than the
 * threshold (ms), both in 1e18 (FixedPointMath.mul, BASE 1e18); `depositAllowListCount(vault)` the
 * accounts allowed to deposit when the vault keeps a list.
 *
 * Sui, Ember's Move package 0xc83d…976f (`vault::Vault<Deposit, Receipt>`), read through Sui's
 * public GraphQL service (the public JSON-RPC answers "deprecated" since 2026): `rate.value` is
 * shares per coin in 1e9 (every vault starts at 1e9, VaultCreatedEvent), so one share is
 * 1e9 / rate; the receipt coin's total supply sits in `receipt_token_treasury_cap`, so total
 * assets are supply / rate; `max_tvl` is the cap in the coin; `fee_percentage` the platform fee a
 * year and the `withdrawal_fee` dynamic field the permanent and time-based redemption fees, both
 * in 1e9 (PPLUS's 1,000,000 is the 0.1% Ember states; all ten vaults with the field match the API);
 * `paused` is the vault-wide pause, read as
 * both deposits and withdrawals paused (single-operation flags: see ember-sui.ts).
 *
 * Discovery: EVM vaults stay on Ember's API. They are proxies deployed by an account, not by a
 * factory (creation transactions of PPLUS and eEARN on Ethereum, checked 2026-12-18), and the
 * protocol config contract keeps no vault list. On Sui, Ember's package emits VaultCreatedEvent
 * for every vault (34 by 2026-12-18): the pipeline reads that list each run and reads only Sui
 * vaults in it.
 */

export const EMBER_ONCHAIN_CHECKED_AT = '2026-12-18';
export const EMBER_HISTORY_DAYS = 120;

/** Implementations whose verified source we read, by `${chainId}:${implementation}`. */
export const EMBER_IMPLEMENTATIONS: Record<string, { name: string }> = {
  '1:0xd0ac2cd802604702df874bc45aee88e8884b896d': { name: 'EmberVault' },
};

/** Ember's Sui package: the type of every vault object it created. */
export const EMBER_SUI_PACKAGE =
  '0xc83d5406fd355f34d3ce87b35ab2c0b099af9d309ba96c17e40309502a49976f';
export const EMBER_SUI_GRAPHQL = 'https://graphql.mainnet.sui.io/graphql';

/**
 * Coins with no USD price of their own on their chain, priced as the same coin on Ethereum:
 * Circle's native USDC on Sui and Base, and Coinbase's cbBTC on Base (the same token).
 */
export const EMBER_COIN_EQUIVALENT: Readonly<Record<string, string>> = {
  '784:0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::usdc':
    '1:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  '8453:0x833589fcd6edb6e08f4c7c32d4f71b54bda02913': '1:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  '8453:0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf': '1:0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf',
};

/** The fallback price key for a coin: its own, else its Ethereum equivalent. */
export function emberPriceKeys(chainId: number, coin: string): string[] {
  const own = `${chainId}:${coin.toLowerCase()}`;
  const eq = EMBER_COIN_EQUIVALENT[own];
  return eq ? [own, eq] : [own];
}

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
  /** Permanent redemption fee, ratio of the amount withdrawn. Absent in snapshots before 2026-12-18. */
  redemptionFee: z.number().nullable().optional(),
  /** Time-based redemption fee and the age of the owner's last deposit below which it applies. */
  earlyRedemptionFee: z.object({ fee: z.number(), withinMs: z.number() }).nullable().optional(),
  /** The vault keeps a deposit allow-list (EVM: depositAllowListCount above 0). */
  depositAllowList: z.boolean().nullable().optional(),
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
  /** Per chain; on Sui (784) the checkpoint. */
  blocks: z.record(z.string(), z.object({ number: z.number(), time: z.string() })),
  pendingDays: z.number(),
  errors: z.array(z.string()),
  /** Vaults Ember's Sui package created (VaultCreatedEvent), and how many of them are listed. */
  sui: z.object({ created: z.number(), read: z.number() }).optional(),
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
  /** EmberVaultValidator.withdrawalFee(vault): permanent %, time-based %, threshold ms. */
  withdrawalFee?: readonly [bigint, bigint, bigint];
  depositAllowListCount?: bigint;
}

const units = (v: bigint | undefined, decimals: number): number | null => {
  if (v === undefined) return null;
  const neg = v < 0n;
  const a = neg ? -v : v;
  const base = 10n ** BigInt(decimals);
  const n = Number(a / base) + Number(a % base) / Number(base);
  return neg ? -n : n;
};

/** Deposit coin per share from the vault rate (shares per coin, 1e18 on EVM, 1e9 on Sui). */
export const emberPriceOfRate = (rate: bigint | undefined, base = 1e18): number | null =>
  rate === undefined || rate <= 0n ? null : base / Number(rate);

/** The redemption fees of a withdrawalFee tuple, scaled by `base`. */
function redemptionFees(w: readonly [bigint, bigint, bigint] | undefined, base: number) {
  if (!w) return { redemptionFee: null, earlyRedemptionFee: null };
  const early = Number(w[1]) / base;
  return {
    redemptionFee: Number(w[0]) / base,
    earlyRedemptionFee: early > 0 ? { fee: early, withinMs: Number(w[2]) } : null,
  };
}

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
    ...(verified
      ? redemptionFees(r.withdrawalFee, 1e18)
      : { redemptionFee: null, earlyRedemptionFee: null }),
    depositAllowList: r.depositAllowListCount === undefined ? null : r.depositAllowListCount > 0n,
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

/** The fields of a Sui vault object we read (`vault::Vault`, json as Sui GraphQL gives it). */
export interface EmberSuiVaultJson {
  paused?: boolean;
  rate?: { value?: string; last_updated_at?: string };
  fee_percentage?: string;
  max_tvl?: string;
  receipt_token_treasury_cap?: { total_supply?: { value?: string } };
}

/** The `withdrawal_fee` dynamic field of a Sui vault. */
export interface EmberSuiWithdrawalFee {
  permanent_fee_percentage?: string;
  time_based_fee_percentage?: string;
  time_based_fee_threshold?: string;
}

const big = (v: string | undefined) => {
  if (v === undefined || !/^\d+$/.test(v)) return undefined;
  return BigInt(v);
};

/** One Sui vault object to a chain read, in the same shape as an EVM one. */
export function toEmberSuiOnchain(
  v: EmberSuiVaultJson,
  fee: EmberSuiWithdrawalFee | null,
  ctx: {
    /** Move package of the vault's type. */
    implementation: string;
    coinDecimals: number | undefined;
    receiptDecimals: number | undefined;
    checkpoint: number;
    checkpointAt: string;
    assetUsd: EmberChainOnchain['assetUsd'];
  },
): EmberChainOnchain {
  const errors: string[] = [];
  if (ctx.coinDecimals === undefined) errors.push('coin decimals not read');
  if (ctx.receiptDecimals === undefined) errors.push('receipt decimals not read');
  const rate = big(v.rate?.value);
  const cd = ctx.coinDecimals;
  const rd = ctx.receiptDecimals;
  // One raw share is 1e9 / rate raw coin; in whole units the decimals of both coins enter.
  const rawPrice = emberPriceOfRate(rate, 1e9);
  const sharePrice =
    rawPrice === null || cd === undefined || rd === undefined ? null : rawPrice * 10 ** (rd - cd);
  if (rawPrice === null) errors.push('rate not read');
  const supplyRaw = big(v.receipt_token_treasury_cap?.total_supply?.value);
  const totalSupply = rd === undefined ? null : units(supplyRaw, rd);
  // supply / rate, in integers first: raw coin = raw shares × 1e9 / rate.
  const totalAssets =
    supplyRaw !== undefined && rate !== undefined && rate > 0n && cd !== undefined
      ? units((supplyRaw * 1_000_000_000n) / rate, cd)
      : null;
  if (totalAssets === null) errors.push('total assets not read');
  const updated = big(v.rate?.last_updated_at);
  const permanent = big(fee?.permanent_fee_percentage);
  const w =
    permanent === undefined
      ? undefined
      : ([
          permanent,
          big(fee?.time_based_fee_percentage) ?? 0n,
          big(fee?.time_based_fee_threshold) ?? 0n,
        ] as const);
  const platform = big(v.fee_percentage);
  return {
    block: ctx.checkpoint,
    blockAt: ctx.checkpointAt,
    implementation: ctx.implementation,
    implementationVerified: ctx.implementation === EMBER_SUI_PACKAGE,
    totalAssets,
    totalSupply,
    sharePrice,
    priceSetAt:
      updated !== undefined && updated > 0n ? new Date(Number(updated)).toISOString() : null,
    cap: cd === undefined ? null : units(big(v.max_tvl), cd),
    bridgedOutShares: null,
    depositsPaused: v.paused ?? null,
    withdrawalsPaused: v.paused ?? null,
    withdrawAllowList: null,
    managementFee: platform === undefined ? null : Number(platform) / 1e9,
    // No withdrawal_fee field (vBTCvc on 2026-12-18): not set on-chain, so not read; the API's stands.
    ...redemptionFees(w, 1e9),
    depositAllowList: null,
    assetUsd: ctx.assetUsd,
    tvlUsd: totalAssets !== null && ctx.assetUsd ? totalAssets * ctx.assetUsd.price : null,
    errors,
  };
}

/**
 * Fees of a vault read on-chain: the value when every chain it is open on was read and they agree,
 * else null (the API figure stands).
 */
export function emberOnchainFee(
  chains: { status: string | null; onchain?: EmberChainOnchain | null }[],
  pick: (c: EmberChainOnchain) => number | null | undefined,
): number | null {
  const open = chains.filter((c) => c.status === 'active');
  if (open.length === 0) return null;
  const values = open.map((c) => (c.onchain ? pick(c.onchain) : undefined));
  if (values.some((x) => x === null || x === undefined)) return null;
  const first = values[0]!;
  return values.every((x) => Math.abs(x! - first) < 1e-12) ? first : null;
}
