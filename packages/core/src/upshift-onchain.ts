import { z } from 'zod';
import { DAY_MS, utcDayStart } from './history';

/**
 * Upshift EVM vaults read from their contracts (pipeline `upshift-vaults`, the `onchain` block of
 * each vault in the upshift:vaults snapshot). Upshift's API still gives the vault list, names,
 * strategists, descriptions, rewards, KYC flag and the Solana, Sui, Stellar vaults and EVM vaults on
 * chains we have no RPC for; every figure below is a contract read through our own RPC pool.
 *
 * Two contract families, told apart by what the vault answers at the head block:
 * - `tokenized-vault` (Upshift's TokenizedVault, a proxy whose shares are a separate ERC-20 named
 *   by lpTokenAddress()): getSharePrice() is the reference asset per whole share, getTotalAssets()
 *   the operator-reported NAV in the reference asset (externalAssets, last set at assetsUpdatedOn,
 *   less fees owed), depositCap() a cap in the reference asset, lagDuration() the seconds before a
 *   redemption can be claimed.
 * - `lending-pool` (LendingPool, LendingPoolv3, GainLendingPool: the vault is its own share token,
 *   ERC-4626 style): convertToAssets(one share), totalAssets(), totalSupply(), maxSupply() in shares.
 *
 * Fee units come from the verified sources of the implementations in UPSHIFT_IMPLEMENTATIONS
 * (Sourcify, read 2026-12-18): management fee in basis points a year (`/ 1e4`), performance fee in
 * millionths (`/ 1e6`, TokenizedVault), withdrawal and instant redemption fees in basis points of
 * the amount redeemed. A vault behind an implementation not in that list keeps its share price and
 * totals (same getters, checked against each other) but no fee figures.
 *
 * Discovery stays on Upshift's API. Vaults come from deployer contracts, not one factory or
 * registry. Of the 21 Ethereum vaults listed on 2026-12-18, Blockscout named a creator for 12:
 * MasterDeployer 0x1262…e2a6 (6), 0x2701…13a8 (2), 0x5230…ee1d, 0x82eb…136a, 0xcc26…9193 and
 * 0xe5a6…f555 (1 each), all contracts; the other 9 and the Monad vaults were not checked. The
 * vault addresses are not the CREATE addresses of those deployers' nonces, and the two deployers
 * whose creation logs we read emit different events (MasterDeployer 0x26ad9f07…, 0xe5a6…
 * 0x1b5b8bc5…). No complete log scan was done. Upshift's API also hides about 120 vaults the
 * chain would show, so the API decides what is listed.
 */

export const UPSHIFT_ONCHAIN_CHECKED_AT = '2026-12-18';

/** Days of daily share price read through archive RPCs and kept. */
export const UPSHIFT_HISTORY_DAYS = 120;

export type UpshiftFamily = 'tokenized-vault' | 'lending-pool';

/**
 * Implementations whose verified source we read, by `${chainId}:${implementation}` (lowercase),
 * from the EIP-1967 slot of each proxy. Name as Sourcify gives it.
 */
export const UPSHIFT_IMPLEMENTATIONS: Record<string, { family: UpshiftFamily; name: string }> = {
  '1:0x4eac314be8fec32bfe8f7189040b64e050e801ab': {
    family: 'tokenized-vault',
    name: 'TokenizedVault',
  },
  '1:0xeb5f80acea6060764e91c185be93752ab40f01c2': {
    family: 'tokenized-vault',
    name: 'TokenizedVault',
  },
  '1:0xee95a5ab0752cfd0a251126685707fbc6ef148b9': {
    family: 'tokenized-vault',
    name: 'TokenizedVault',
  },
  '1:0xa00958a1ad0d028313b1015c0562efc22b88b187': {
    family: 'tokenized-vault',
    name: 'TokenizedVault',
  },
  '1:0xaacc687cea8cd706bd7a56be0f7ad85d420767dc': {
    family: 'tokenized-vault',
    name: 'TokenizedVault',
  },
  '143:0x7a5606730b4c7f40b0f2079d873232034560e718': {
    family: 'tokenized-vault',
    name: 'TokenizedVault',
  },
  '1:0xc0026e559da7f2d4ee573616c09a8f721fa599bd': { family: 'lending-pool', name: 'LendingPoolv3' },
  '1:0x1e367a83699119165cc748bd0714d8c2726973ce': { family: 'lending-pool', name: 'LendingPool' },
  '1:0x4ffe25598489c7259dc9686a2cba0507177bcf7f': {
    family: 'lending-pool',
    name: 'GainLendingPool',
  },
};

const assetUsdSchema = z.object({ price: z.number(), source: z.string(), at: z.string() });
const day = z.tuple([z.number(), z.number()]);

export const upshiftOnchainSchema = z.object({
  family: z.enum(['tokenized-vault', 'lending-pool']),
  /** Implementation behind the proxy (EIP-1967 slot), lowercase; null when not read. */
  implementation: z.string().nullable(),
  /** True when the implementation is one whose verified source we read (fee units known). */
  implementationVerified: z.boolean(),
  block: z.number(),
  blockAt: z.string(),
  /** The share token: lpTokenAddress() for a tokenized vault, the vault itself for a lending pool. */
  shareToken: z.string(),
  shareSymbol: z.string().nullable(),
  shareDecimals: z.number(),
  asset: z.object({ address: z.string(), symbol: z.string().nullable(), decimals: z.number() }),
  /** In the asset. */
  totalAssets: z.number().nullable(),
  /** In shares. */
  totalSupply: z.number().nullable(),
  /** Asset per share. */
  sharePrice: z.number().nullable(),
  /** assetsUpdatedOn(): when the operator last reported the NAV (tokenized vaults). ISO. */
  navUpdatedAt: z.string().nullable(),
  assetUsd: assetUsdSchema.nullable(),
  /** totalAssets × assetUsd.price; null when the asset has no USD price. */
  tvlUsd: z.number().nullable(),
  /** depositCap(), in the asset (tokenized vaults). */
  depositCap: z.number().nullable(),
  /** maxSupply(), in shares (lending pools). */
  maxSupply: z.number().nullable(),
  /** maxDepositAmount() and maxWithdrawalAmount(): per transaction, in the asset. */
  maxDeposit: z.number().nullable(),
  maxWithdrawal: z.number().nullable(),
  depositsPaused: z.boolean().nullable(),
  withdrawalsPaused: z.boolean().nullable(),
  /** lagDuration(): seconds before a redemption request can be claimed. */
  lagSeconds: z.number().nullable(),
  /** Ratios; management a year. Null when the implementation is not verified. */
  fees: z
    .object({
      management: z.number().nullable(),
      performance: z.number().nullable(),
      withdrawal: z.number().nullable(),
      instantRedemption: z.number().nullable(),
    })
    .nullable(),
  /** Share price at the last block before 00:00 UTC of each day, [block ms, price], oldest first. */
  history: z.array(day),
  /** Days (00:00 UTC ms) on which the vault answered no share price (not deployed yet). */
  historyGaps: z.array(z.number()),
  /**
   * Oldest day from which every day up to today is read, a gap, or before the vault's start: the
   * series covers windows that start on or after it. Null while the newest day is not read yet.
   */
  historyFrom: z.number().nullable(),
  errors: z.array(z.string()),
});
export type UpshiftOnchain = z.infer<typeof upshiftOnchainSchema>;

export const upshiftOnchainRunSchema = z.object({
  checkedAt: z.string(),
  /** Pinned block per chain read this run. */
  blocks: z.record(z.string(), z.object({ number: z.number(), time: z.string() })),
  /** History days still to read. */
  pendingDays: z.number(),
  errors: z.array(z.string()),
});
export type UpshiftOnchainRun = z.infer<typeof upshiftOnchainRunSchema>;

/** Head reads of one vault, raw (bigints), by getter. Missing = not answered. */
export interface UpshiftHeadReads {
  lpTokenAddress?: string;
  asset?: string;
  getSharePrice?: bigint;
  getTotalAssets?: bigint;
  convertToAssets?: bigint;
  totalAssets?: bigint;
  /** Vault totalSupply (lending pool) or LP token totalSupply (tokenized vault). */
  totalSupply?: bigint;
  shareDecimals?: number;
  shareSymbol?: string;
  assetDecimals?: number;
  assetSymbol?: string;
  assetsUpdatedOn?: bigint;
  depositCap?: bigint;
  maxSupply?: bigint;
  maxDepositAmount?: bigint;
  maxWithdrawalAmount?: bigint;
  depositsPaused?: boolean;
  withdrawalsPaused?: boolean;
  lagDuration?: bigint;
  managementFeePercent?: bigint;
  performanceFeeRate?: bigint;
  withdrawalFee?: bigint;
  instantRedemptionFee?: bigint;
}

/** Family from what the vault answered: a share token address means a tokenized vault. */
export function upshiftFamilyOf(r: Pick<UpshiftHeadReads, 'lpTokenAddress' | 'convertToAssets'>) {
  if (r.lpTokenAddress) return 'tokenized-vault' as const;
  if (r.convertToAssets !== undefined) return 'lending-pool' as const;
  return null;
}

const units = (v: bigint | undefined, decimals: number): number | null => {
  if (v === undefined) return null;
  const base = 10n ** BigInt(decimals);
  return Number(v / base) + Number(v % base) / Number(base);
};

const bps = (v: bigint | undefined) => (v === undefined ? null : Number(v) / 1e4);

/** Fee getters to ratios, by the verified units of each family. */
export function upshiftFees(family: UpshiftFamily, r: UpshiftHeadReads): UpshiftOnchain['fees'] {
  return {
    management: bps(r.managementFeePercent),
    performance:
      family === 'tokenized-vault' && r.performanceFeeRate !== undefined
        ? Number(r.performanceFeeRate) / 1e6
        : null,
    withdrawal: bps(r.withdrawalFee),
    instantRedemption: bps(r.instantRedemptionFee),
  };
}

/** Digits kept below the asset's own when dividing total assets by supply. */
const RATIO_DIGITS = 12;

/** Extra digits asked of convertToAssets so a 6-decimal asset is not quantised to 1e-6. */
export const UPSHIFT_PRICE_EXTRA_DIGITS = 6;

/**
 * Share price of one read, asset per share. Tokenized vault: total assets over the share token's
 * supply (the division getSharePrice() does, without its rounding to the asset's decimals), else
 * getSharePrice(). Lending pool: convertToAssets of 10^(decimals + 6) shares, else total assets
 * over supply.
 */
/**
 * A share price to 10 significant digits. Total assets over supply moves in its last wei on days
 * nothing happens (fee bookkeeping, rounding of a tiny transfer); that is not a price move, and an
 * unrounded float would read as one and give a paused vault an APY of -0.00%.
 */
export const upshiftTidyPrice = (x: number): number => Number(x.toPrecision(10));

export function upshiftSharePrice(
  family: UpshiftFamily,
  r: Pick<
    UpshiftHeadReads,
    'getSharePrice' | 'convertToAssets' | 'getTotalAssets' | 'totalAssets' | 'totalSupply'
  >,
  assetDecimals: number,
  shareDecimals: number,
): number | null {
  const p = rawSharePrice(family, r, assetDecimals, shareDecimals);
  return p === null ? null : upshiftTidyPrice(p);
}

function rawSharePrice(
  family: UpshiftFamily,
  r: Pick<
    UpshiftHeadReads,
    'getSharePrice' | 'convertToAssets' | 'getTotalAssets' | 'totalAssets' | 'totalSupply'
  >,
  assetDecimals: number,
  shareDecimals: number,
): number | null {
  const ta = family === 'tokenized-vault' ? r.getTotalAssets : r.totalAssets;
  // In integers first, so the same totals always give the same price (no float noise that would
  // read as a price move).
  const ratio =
    ta !== undefined && ta > 0n && r.totalSupply !== undefined && r.totalSupply > 0n
      ? units(
          (ta * 10n ** BigInt(shareDecimals + RATIO_DIGITS)) / r.totalSupply,
          assetDecimals + RATIO_DIGITS,
        )
      : null;
  if (family === 'tokenized-vault') {
    if (ratio !== null) return ratio;
    return r.getSharePrice !== undefined && r.getSharePrice > 0n
      ? units(r.getSharePrice, assetDecimals)
      : null;
  }
  if (r.convertToAssets !== undefined && r.convertToAssets > 0n)
    return units(r.convertToAssets, assetDecimals + UPSHIFT_PRICE_EXTRA_DIGITS);
  return ratio;
}

/** The vault's own price getter, for the cross-check: getSharePrice() or convertToAssets. */
function statedPrice(
  family: UpshiftFamily,
  r: UpshiftHeadReads,
  assetDecimals: number,
): number | null {
  if (family === 'tokenized-vault')
    return r.getSharePrice !== undefined && r.getSharePrice > 0n
      ? units(r.getSharePrice, assetDecimals)
      : null;
  return r.convertToAssets !== undefined && r.convertToAssets > 0n
    ? units(r.convertToAssets, assetDecimals + UPSHIFT_PRICE_EXTRA_DIGITS)
    : null;
}

/** Most a share price may differ from total assets over supply before the read is flagged. */
export const UPSHIFT_PRICE_TOLERANCE = 0.01;

/** One vault's head reads to its on-chain block (history passed in). */
export function toUpshiftOnchain(
  family: UpshiftFamily,
  r: UpshiftHeadReads,
  ctx: {
    vault: string;
    chainId: number;
    implementation: string | null;
    block: number;
    blockAt: string;
    assetUsd: UpshiftOnchain['assetUsd'];
    history: [number, number][];
    historyGaps: number[];
    historyFrom: number | null;
  },
): UpshiftOnchain {
  const errors: string[] = [];
  const aDec = r.assetDecimals;
  const sDec = r.shareDecimals;
  if (aDec === undefined) errors.push('asset decimals not read');
  if (sDec === undefined) errors.push('share decimals not read');
  const ad = aDec ?? 18;
  const sd = sDec ?? 18;
  const totalAssets = units(family === 'tokenized-vault' ? r.getTotalAssets : r.totalAssets, ad);
  const totalSupply = units(r.totalSupply, sd);
  const sharePrice =
    aDec === undefined || sDec === undefined ? null : upshiftSharePrice(family, r, ad, sd);
  if (sharePrice === null) errors.push('share price not read');
  if (totalAssets === null) errors.push('total assets not read');
  // The vault's price getter and its totals must tell the same story; a mismatch means a getter
  // is not what the verified source says, and the read is not used.
  const stated = aDec === undefined ? null : statedPrice(family, r, ad);
  if (stated !== null && totalAssets !== null && totalSupply !== null && totalSupply > 0) {
    const implied = totalAssets / totalSupply;
    if (Math.abs(implied / stated - 1) > UPSHIFT_PRICE_TOLERANCE)
      errors.push(
        `share price ${stated} and total assets / supply ${implied} differ by more than ${UPSHIFT_PRICE_TOLERANCE * 100}%`,
      );
  }
  const key = ctx.implementation ? `${ctx.chainId}:${ctx.implementation}` : null;
  const verified = key !== null && UPSHIFT_IMPLEMENTATIONS[key]?.family === family;
  const consistent = !errors.some((e) => e.startsWith('share price '));
  const tvlUsd =
    consistent && totalAssets !== null && ctx.assetUsd ? totalAssets * ctx.assetUsd.price : null;
  return {
    family,
    implementation: ctx.implementation,
    implementationVerified: verified,
    block: ctx.block,
    blockAt: ctx.blockAt,
    shareToken: (family === 'tokenized-vault' ? r.lpTokenAddress! : ctx.vault).toLowerCase(),
    shareSymbol: r.shareSymbol ?? null,
    shareDecimals: sd,
    asset: { address: (r.asset ?? '').toLowerCase(), symbol: r.assetSymbol ?? null, decimals: ad },
    totalAssets,
    totalSupply,
    sharePrice: consistent ? sharePrice : null,
    navUpdatedAt:
      r.assetsUpdatedOn !== undefined && r.assetsUpdatedOn > 0n
        ? new Date(Number(r.assetsUpdatedOn) * 1000).toISOString()
        : null,
    assetUsd: ctx.assetUsd,
    tvlUsd,
    depositCap: family === 'tokenized-vault' ? units(r.depositCap, ad) : null,
    maxSupply: family === 'lending-pool' ? units(r.maxSupply, sd) : null,
    maxDeposit: units(r.maxDepositAmount, ad),
    maxWithdrawal: units(r.maxWithdrawalAmount, ad),
    depositsPaused: r.depositsPaused ?? null,
    withdrawalsPaused: r.withdrawalsPaused ?? null,
    lagSeconds: r.lagDuration === undefined ? null : Number(r.lagDuration),
    fees: verified ? upshiftFees(family, r) : null,
    history: ctx.history,
    historyGaps: ctx.historyGaps,
    historyFrom: ctx.historyFrom,
    errors,
  };
}

/**
 * Oldest day of an unbroken run of read days ending today: each day from `today` back is a point,
 * a recorded gap, or before `startDay` (the vault did not exist). Null when today is not covered.
 */
export function historyCoveredFrom(
  have: ReadonlySet<number>,
  gaps: ReadonlySet<number>,
  today: number,
  startDay: number | null,
  maxDays: number,
): number | null {
  let from: number | null = null;
  for (let i = 0; i <= maxDays; i++) {
    const d = today - i * DAY_MS;
    if (have.has(d) || gaps.has(d) || (startDay !== null && d < startDay)) from = d;
    else break;
  }
  return from;
}

/**
 * True when the stored series can measure a window of `days` ending at `atMs`: every day back to
 * the window start was read (or the vault did not exist yet, in which case the window simply has
 * no figure, as the API's rule gives).
 */
export function onchainSeriesCovers(
  o: { historyFrom: number | null } | null | undefined,
  days: number,
  atMs: number,
): boolean {
  if (!o || o.historyFrom === null) return false;
  return o.historyFrom <= utcDayStart(atMs) - days * DAY_MS;
}

/** The read is usable for TVL and APY: no error that makes its figures untrustworthy. */
export const upshiftOnchainUsable = (o: UpshiftOnchain | null | undefined): o is UpshiftOnchain =>
  !!o && o.sharePrice !== null;
