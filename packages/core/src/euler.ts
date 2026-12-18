import { z } from 'zod';
import { lagoonUnits } from './lagoon';

/**
 * Euler v2 (EVK vaults). Written by the indexer pipeline `euler-vaults` into api_snapshots (source
 * EULER_VAULTS_SOURCE), read by the web universe.
 *
 * Source: Euler's public Data API V3 (v3.euler.finance/v3, spec at /v3/openapi.json, no key,
 * 1,000 requests a minute). The vault list carries TVL, rates and Euler's own visibility verdict;
 * the batch detail adds caps, cash, governor, interest rate model, hooks and the collaterals a
 * vault accepts with their LTVs; the labels endpoints name the product and the curator entity
 * (the same data as the euler-labels GitHub repo, served by the API); the rewards endpoint lists
 * Merkl and other campaigns per vault; the intrinsic endpoint states the deposit asset's own yield.
 *
 * Units in the API: public APYs (`supplyApy`, `apr`, `apy`) are percent; utilization and the
 * interest fee are ratios; LTVs are basis-point strings; token amounts are integer strings; an
 * uncapped supply or borrow cap is type(uint256).max and "0" is a zero cap.
 *
 * Since 2026-12-18 every figure of a vault is read from the vault contract on-chain (see
 * `EulerOnchainRead` and `withEulerOnchain`); a vault row with `onchainAt` set carries on-chain
 * figures. The API stays the catalog: which vaults Euler lists (its visibility verdict and
 * deprecations), the product and curator labels, reward campaigns, the deposit asset's intrinsic
 * yield, the vault's creation time and the interest rate model's type name. Those have no chain
 * path (the verdict and labels are Euler's own off-chain data) or would need a full log scan.
 */

export const EULER_VAULTS_SOURCE = 'euler:vaults';
export const EULER_API = 'https://v3.euler.finance/v3';
export const EULER_DOCS = `${EULER_API}/docs`;

const NETWORK: Record<number, string> = { 1: 'ethereum', 42161: 'arbitrum', 143: 'monad' };

export const eulerListUrl = (chainIds: number[] | string, offset = 0, extra = '') =>
  `${EULER_API}/evk/vaults?chainId=${Array.isArray(chainIds) ? chainIds.join(',') : chainIds}&limit=100&offset=${offset}${extra}`;
export const eulerBatchUrl = `${EULER_API}/evk/vaults/batch`;
export const eulerLabelsUrl = (chainId: number, addresses: string[]) =>
  `${EULER_API}/labels/vaults?chainId=${chainId}&limit=100${addresses.map((a) => `&address=${a}`).join('')}`;
export const eulerEntitiesUrl = `${EULER_API}/labels/entities?limit=100`;
export const eulerRewardsUrl = (chainIds: number[]) =>
  `${EULER_API}/apys/rewards?chainId=${chainIds.join(',')}`;
export const eulerIntrinsicUrl = (chainIds: number[]) =>
  `${EULER_API}/apys/intrinsic?chainId=${chainIds.join(',')}&limit=100`;
export const eulerChainsUrl = `${EULER_API}/chains`;
export const eulerVaultUrl = (chainId: number, address: string) =>
  `${EULER_API}/evk/vaults/${chainId}/${address}`;
export const eulerAppUrl = (chainId: number, address: string) =>
  `https://app.euler.finance/vault/${address}?network=${NETWORK[chainId] ?? chainId}`;
export const eulerVaultSlug = (chainId: number, address: string) =>
  `euler-${chainId}-${address.toLowerCase()}`;

// --- raw API -------------------------------------------------------------------------------

const num = z.number().nullish();
const int = z.union([z.string(), z.number()]).nullish();
const token = z.looseObject({
  address: z.string(),
  symbol: z.string(),
  decimals: z.number(),
  name: z.string().nullish(),
});
const visibility = z
  .looseObject({
    status: z.string(),
    explorableLend: z.boolean().nullish(),
    decidedBy: z.string().nullish(),
    reason: z.string().nullish(),
  })
  .nullish();

export const eulerPageSchema = z.looseObject({
  data: z.array(z.unknown()),
  meta: z.looseObject({ total: z.number().nullish() }).nullish(),
});

export const eulerListItemSchema = z.looseObject({
  chainId: z.number(),
  address: z.string(),
  isEscrow: z.boolean().nullish(),
  name: z.string(),
  asset: z.looseObject({ address: z.string(), symbol: z.string().nullish() }),
  totalSupplyUsd: num,
  visibility,
});
export type EulerListItem = z.infer<typeof eulerListItemSchema>;

const collateral = z.looseObject({
  collateral: z.string(),
  asset: z.string(),
  assetSymbol: z.string().nullish(),
  borrowLTV: int,
  liquidationLTV: int,
  targetTimestamp: z.string().nullish(),
  rampDuration: int,
});

export const eulerDetailSchema = z.looseObject({
  chainId: z.number(),
  address: z.string(),
  isEscrow: z.boolean().nullish(),
  name: z.string(),
  symbol: z.string(),
  decimals: z.number(),
  asset: token,
  unitOfAccount: z.looseObject({ symbol: z.string().nullish() }).nullish(),
  creator: z.string().nullish(),
  governor: z.string().nullish(),
  supplyCap: int,
  borrowCap: int,
  totalAssets: int,
  totalBorrowed: int,
  cash: int,
  exchangeRate: int,
  fees: z.looseObject({ interestFee: num }).nullish(),
  hooks: z
    .looseObject({
      hookedOperations: z.record(z.string(), z.boolean()).nullish(),
      hookTarget: z.string().nullish(),
    })
    .nullish(),
  liquidation: z
    .looseObject({ maxLiquidationDiscount: num, socializeDebt: z.boolean().nullish() })
    .nullish(),
  interestRateModel: z
    .looseObject({ address: z.string().nullish(), type: z.string().nullish() })
    .nullish(),
  totalSupplyUsd: z.union([z.number(), z.string()]).nullish(),
  totalBorrowsUsd: z.union([z.number(), z.string()]).nullish(),
  utilization: z.union([z.number(), z.string()]).nullish(),
  supplyApy: z.union([z.number(), z.string()]).nullish(),
  borrowApy: z.union([z.number(), z.string()]).nullish(),
  snapshotTimestamp: z.string().nullish(),
  createdAt: z.string().nullish(),
  collaterals: z.array(collateral).nullish(),
});
export type EulerDetail = z.infer<typeof eulerDetailSchema>;

export const eulerLabelSchema = z.looseObject({
  chainId: z.number(),
  address: z.string(),
  productId: z.string().nullish(),
  entityId: z.string().nullish(),
  name: z.string().nullish(),
  description: z.string().nullish(),
  isDeprecated: z.boolean().nullish(),
  resolved: z
    .looseObject({
      name: z.string().nullish(),
      description: z.string().nullish(),
      deprecated: z.boolean().nullish(),
      entityId: z.string().nullish(),
      url: z.string().nullish(),
    })
    .nullish(),
});
export type EulerLabel = z.infer<typeof eulerLabelSchema>;

export const eulerEntitySchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  url: z.string().nullish(),
});
export type EulerEntity = z.infer<typeof eulerEntitySchema>;

export const eulerRewardRowSchema = z.looseObject({
  chainId: z.number(),
  vault: z.string(),
  campaigns: z.array(
    z.looseObject({
      provider: z.string().nullish(),
      apr: num,
      rewardToken: z.looseObject({ symbol: z.string() }).nullish(),
      status: z.string().nullish(),
      campaignType: z.string().nullish(),
      sourceUrl: z.string().nullish(),
      endTimestamp: z.string().nullish(),
    }),
  ),
});
export type EulerRewardRow = z.infer<typeof eulerRewardRowSchema>;

export const eulerIntrinsicRowSchema = z.looseObject({
  chainId: z.number(),
  address: z.string(),
  apy: num,
  provider: z.string().nullish(),
  description: z.string().nullish(),
  source: z.string().nullish(),
});
export type EulerIntrinsicRow = z.infer<typeof eulerIntrinsicRowSchema>;

// --- snapshot ------------------------------------------------------------------------------

const tally = z.object({ vaults: z.number(), tvlUsd: z.number() });

export const eulerVaultSchema = z.object({
  chainId: z.number(),
  address: z.string(),
  /** Display name: "<asset> in <Euler product>" from the labels, or the on-chain name without one. */
  name: z.string(),
  /** ERC-20 name of the vault share, for example "EVK Vault eUSDC-2". */
  onchainName: z.string(),
  symbol: z.string(),
  asset: z.object({
    address: z.string(),
    symbol: z.string(),
    decimals: z.number(),
    name: z.string().nullable(),
  }),
  product: z
    .object({ id: z.string(), name: z.string().nullable(), description: z.string().nullable() })
    .nullable(),
  /** Curator entity from Euler's labels. */
  entity: z.object({ id: z.string(), name: z.string(), url: z.string().nullable() }).nullable(),
  governor: z.string().nullable(),
  creator: z.string().nullable(),
  /** Unit the vault's oracle router quotes in (USD, WETH…). */
  unitOfAccount: z.string().nullable(),
  /** totalSupplyUsd: (cash + total borrows) × asset price. */
  tvlUsd: z.number().nullable(),
  totalBorrowsUsd: z.number().nullable(),
  /** Asset units, decimal-adjusted. */
  totalAssets: z.number().nullable(),
  totalBorrowed: z.number().nullable(),
  /** Assets held by the vault and not lent: what can be withdrawn now. */
  cash: z.number().nullable(),
  cashUsd: z.number().nullable(),
  /** Ratio. */
  utilization: z.number().nullable(),
  /** Current supply rate, ratio, from the interest rate model at the snapshot (no rewards). */
  supplyApy: z.number().nullable(),
  borrowApy: z.number().nullable(),
  /** Asset units; null when uncapped. 0 means deposits are capped at zero. */
  supplyCap: z.number().nullable(),
  borrowCap: z.number().nullable(),
  /** Share of interest the governor and protocol take, ratio. */
  interestFee: z.number().nullable(),
  irm: z.object({ address: z.string(), type: z.string().nullable() }).nullable(),
  /** Assets per share. */
  sharePrice: z.number().nullable(),
  hooks: z.object({
    target: z.string().nullable(),
    /** Operations routed through the hook contract (deposit, withdraw…). */
    operations: z.array(z.string()),
  }),
  maxLiquidationDiscount: z.number().nullable(),
  /** Bad debt left after a liquidation is spread over depositors (the vault's config flag). */
  socializeDebt: z.boolean().nullable(),
  collaterals: z.array(
    z.object({
      vault: z.string(),
      asset: z.string(),
      symbol: z.string().nullable(),
      /** Ratios. */
      borrowLtv: z.number(),
      liquidationLtv: z.number(),
      /** An LTV ramp down is still in progress at the snapshot. */
      ramping: z.boolean(),
    }),
  ),
  /** Active lend-side reward campaigns (borrow-side campaigns are left out). */
  rewards: z.array(
    z.object({
      token: z.string(),
      provider: z.string().nullable(),
      /** Ratio; null when the campaign states none. */
      apr: z.number().nullable(),
      /** 'points' when the campaign has no APR (Turtle shells and similar). */
      form: z.enum(['token', 'points']),
      endsAt: z.string().nullable(),
      url: z.string().nullable(),
    }),
  ),
  /** Yield of the deposit asset itself, as Euler's API states it. */
  intrinsic: z
    .object({
      apy: z.number(),
      provider: z.string().nullable(),
      description: z.string().nullable(),
      source: z.string().nullable(),
    })
    .nullable(),
  /** Euler's visibility verdict: 'visible', or 'warning' with Euler's reason. */
  visibility: z.object({ status: z.string(), reason: z.string().nullable() }),
  createdAt: z.string().nullable(),
  rateAt: z.string().nullable(),
  detailUrl: z.string(),
  appUrl: z.string(),
  /**
   * When the figures were read on-chain (block time), with the block. Absent on rows whose
   * figures came from Euler's API (every snapshot before 2026-12-18, and a chain whose on-chain
   * read failed while the API answered).
   */
  onchainAt: z.string().nullish(),
  blockNumber: z.number().nullish(),
  /** Oracle router the vault prices collateral and debt with, and its unit of account (address). */
  oracle: z.string().nullish(),
  unitOfAccountAddress: z.string().nullish(),
  /**
   * USD price of one deposit asset behind tvlUsd, totalBorrowsUsd and cashUsd, and where it came
   * from: the vault's own oracle router (getQuote into the unit of account, then the unit to USD)
   * or our fallback prices (Chainlink by token, else CoinGecko). Set on on-chain rows only.
   */
  assetUsd: z.object({ price: z.number(), source: z.string(), at: z.string() }).nullish(),
});
export type EulerVault = z.infer<typeof eulerVaultSchema>;

export const eulerSnapshotSchema = z.object({
  fetchedAt: z.string(),
  floorUsd: z.number(),
  vaults: z.array(eulerVaultSchema),
  /** Per indexed chain where Euler is deployed: what Euler lists and what was left out, and why. */
  chains: z.array(
    z.object({
      chainId: z.number(),
      /** Vaults Euler lists (visible or with a warning). */
      listed: z.number(),
      included: tally,
      deprecated: tally,
      /** Euler lists the vault but not for lending. */
      notLendable: tally,
      /** Accepts no collateral, so nothing can be borrowed from it and it pays no interest. */
      collateralOnly: tally,
      belowFloor: tally,
      /** No USD value in the API. */
      unpriced: z.number(),
    }),
  ),
  /** Vaults Euler hides from its app (failed checks), at or above the floor, per chain. */
  hidden: z.array(z.object({ chainId: z.number(), vaults: z.number(), tvlUsd: z.number() })),
  /** Chains Euler serves that we do not index: listed vaults at or above the floor. */
  otherChains: z.array(
    z.object({ chainId: z.number(), name: z.string(), vaults: z.number(), tvlUsd: z.number() }),
  ),
  /** Indexed chains whose list or detail failed at this run (left out). */
  failedChains: z.array(z.number()),
  labelsOk: z.boolean(),
  rewardsOk: z.boolean(),
  intrinsicOk: z.boolean(),
  /**
   * Chains whose on-chain read failed at this run: their vaults keep the API's figures
   * (`onchainAt` unset). Absent on snapshots before the on-chain reads.
   */
  onchainFailed: z.array(z.number()).optional(),
  /**
   * Chains whose catalog (vault list, labels) Euler's API did not answer at this run: the vault set
   * and labels are the previous snapshot's, the figures are read on-chain afresh.
   */
  catalogCarried: z.array(z.number()).optional(),
});
export type EulerSnapshot = z.infer<typeof eulerSnapshotSchema>;

// --- pure helpers --------------------------------------------------------------------------

const UINT_MAX_FLOOR = 2n ** 255n;

const toNum = (v: number | string | null | undefined) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const pctToRatio = (v: number | string | null | undefined) => {
  const n = toNum(v);
  return n === null ? null : n / 100;
};
const bps = (v: number | string | null | undefined) => (toNum(v) ?? 0) / 10_000;

/** Cap in asset units; null when uncapped (type(uint256).max). "0" stays 0: a zero cap. */
export function eulerCap(raw: number | string | null | undefined, decimals: number) {
  if (raw === null || raw === undefined || raw === '') return null;
  try {
    if (BigInt(raw) >= UINT_MAX_FLOOR) return null;
  } catch {
    return null;
  }
  return lagoonUnits(raw, decimals);
}

/**
 * A lending vault accepts at least one collateral with a borrow LTV above zero, so its deposits can
 * be borrowed and earn interest. Any other vault (escrow, or a plain collateral vault with no
 * borrowing configured) only holds collateral for borrows elsewhere.
 */
export function isEulerLendingVault(d: Pick<EulerDetail, 'collaterals'>): boolean {
  return (d.collaterals ?? []).some((c) => bps(c.borrowLTV) > 0);
}

/** Euler's listing verdict: deprecated and not-for-lending vaults are out, warnings stay in. */
export function eulerListing(
  i: Pick<EulerListItem, 'visibility'>,
): 'listed' | 'deprecated' | 'not-lendable' {
  const v = i.visibility;
  if (v?.decidedBy === 'deprecated') return 'deprecated';
  if (v && v.explorableLend === false) return 'not-lendable';
  return 'listed';
}

/**
 * Active lend-side campaigns of one vault, one row per reward token and provider (several Merkl
 * campaigns paying the same token add up; the latest end and the largest campaign's link are kept).
 * Borrow-side campaigns pay borrowers: left out. A token APR counts only on a euler_lend campaign;
 * a campaign without an APR (Turtle shells and similar) is points.
 */
export function eulerLendRewards(row: EulerRewardRow | undefined): EulerVault['rewards'] {
  if (!row) return [];
  const out = new Map<string, EulerVault['rewards'][number] & { top: number }>();
  for (const c of row.campaigns) {
    if (c.status !== 'active' || c.campaignType === 'euler_borrow') continue;
    const pct = c.apr !== null && c.apr !== undefined && c.apr > 0 ? c.apr : 0;
    const counted = pct > 0 && (c.campaignType ?? 'euler_lend') === 'euler_lend';
    const symbol = c.rewardToken?.symbol ?? c.provider ?? 'reward';
    const form = counted ? ('token' as const) : ('points' as const);
    const key = `${form}:${c.provider ?? ''}:${symbol}`;
    const prev = out.get(key);
    const endsAt =
      [prev?.endsAt, c.endTimestamp]
        .filter((x): x is string => Boolean(x))
        .toSorted()
        .at(-1) ?? null;
    out.set(key, {
      token: symbol,
      provider: c.provider ?? null,
      apr: counted ? (prev?.apr ?? 0) + pct / 100 : null,
      form,
      endsAt,
      url: prev && prev.top >= pct ? prev.url : (c.sourceUrl ?? prev?.url ?? null),
      top: Math.max(prev?.top ?? 0, pct),
    });
  }
  return [...out.values()].map(({ top: _top, ...r }) => r);
}

/**
 * State of a set of operations under the vault's hook config. EVK: a hooked operation calls the
 * hook target, and with no target (address zero) it reverts with E_OperationDisabled.
 */
export function eulerHookState(
  hooks: { target: string | null; operations: string[] },
  ops: string[],
): 'free' | 'hooked' | 'disabled' {
  if (!hooks.operations.some((o) => ops.includes(o))) return 'free';
  return hooks.target === null ? 'disabled' : 'hooked';
}

/** Display name: a vault-level label name, else "<asset> in <product>", else the on-chain name. */
export function eulerDisplayName(d: Pick<EulerDetail, 'name' | 'asset'>, label?: EulerLabel) {
  if (label?.name?.trim()) return label.name.trim();
  const product = label?.resolved?.name?.trim();
  return product ? `${d.asset.symbol} in ${product}` : d.name.trim();
}

export interface EulerExtras {
  label?: EulerLabel;
  entities?: Map<string, EulerEntity>;
  rewards?: EulerRewardRow;
  intrinsic?: EulerIntrinsicRow;
  visibility?: EulerListItem['visibility'];
  /** Epoch ms of the snapshot, for LTV ramps. */
  now?: number;
}

/** One batch detail entry (with collaterals) plus labels and rewards to a snapshot row. */
export function toEulerVault(d: EulerDetail, x: EulerExtras = {}): EulerVault {
  const dec = d.asset.decimals;
  const totalAssets = lagoonUnits(d.totalAssets, dec);
  const cash = lagoonUnits(d.cash, dec);
  const tvlUsd = toNum(d.totalSupplyUsd);
  const price = tvlUsd !== null && totalAssets ? tvlUsd / totalAssets : null;
  const now = x.now ?? Date.now();
  const entityId = x.label?.entityId ?? x.label?.resolved?.entityId ?? null;
  const entity = entityId ? x.entities?.get(entityId) : undefined;
  const ops = Object.entries(d.hooks?.hookedOperations ?? {})
    .filter(([, on]) => on)
    .map(([op]) => op);
  const irmAddr = d.interestRateModel?.address ?? null;
  const ZERO = /^0x0{40}$/i;
  const rate = toNum(d.exchangeRate);
  return {
    chainId: d.chainId,
    address: d.address.toLowerCase(),
    name: eulerDisplayName(d, x.label),
    onchainName: d.name.trim(),
    symbol: d.symbol,
    asset: {
      address: d.asset.address.toLowerCase(),
      symbol: d.asset.symbol,
      decimals: dec,
      name: d.asset.name ?? null,
    },
    product: x.label?.productId
      ? {
          id: x.label.productId,
          name: x.label.resolved?.name ?? null,
          description: x.label.description?.trim() || x.label.resolved?.description?.trim() || null,
        }
      : null,
    entity: entityId
      ? {
          id: entityId,
          name: entity?.name ?? entityId,
          url: entity?.url ?? x.label?.resolved?.url ?? null,
        }
      : null,
    governor: d.governor && !ZERO.test(d.governor) ? d.governor.toLowerCase() : null,
    creator: d.creator?.toLowerCase() ?? null,
    unitOfAccount: d.unitOfAccount?.symbol ?? null,
    tvlUsd,
    totalBorrowsUsd: toNum(d.totalBorrowsUsd),
    totalAssets,
    totalBorrowed: lagoonUnits(d.totalBorrowed, dec),
    cash,
    cashUsd: price !== null && cash !== null ? cash * price : null,
    utilization: toNum(d.utilization),
    supplyApy: pctToRatio(d.supplyApy),
    borrowApy: pctToRatio(d.borrowApy),
    supplyCap: eulerCap(d.supplyCap, dec),
    borrowCap: eulerCap(d.borrowCap, dec),
    interestFee: d.fees?.interestFee ?? null,
    irm:
      irmAddr && !ZERO.test(irmAddr)
        ? { address: irmAddr.toLowerCase(), type: d.interestRateModel?.type ?? null }
        : null,
    // exchangeRate is assets per share scaled by 1e18.
    sharePrice: rate !== null && rate > 0 ? rate / 1e18 : null,
    hooks: {
      target:
        d.hooks?.hookTarget && !ZERO.test(d.hooks.hookTarget)
          ? d.hooks.hookTarget.toLowerCase()
          : null,
      operations: ops,
    },
    maxLiquidationDiscount: d.liquidation?.maxLiquidationDiscount ?? null,
    socializeDebt: d.liquidation?.socializeDebt ?? null,
    collaterals: (d.collaterals ?? []).map((c) => {
      const end = c.targetTimestamp ? Date.parse(c.targetTimestamp) : NaN;
      return {
        vault: c.collateral.toLowerCase(),
        asset: c.asset.toLowerCase(),
        symbol: c.assetSymbol ?? null,
        borrowLtv: bps(c.borrowLTV),
        liquidationLtv: bps(c.liquidationLTV),
        ramping: (toNum(c.rampDuration) ?? 0) > 0 && Number.isFinite(end) && end > now,
      };
    }),
    rewards: eulerLendRewards(x.rewards),
    intrinsic:
      x.intrinsic &&
      x.intrinsic.apy !== null &&
      x.intrinsic.apy !== undefined &&
      x.intrinsic.apy > 0
        ? {
            apy: x.intrinsic.apy / 100,
            provider: x.intrinsic.provider ?? null,
            description: x.intrinsic.description ?? null,
            source: x.intrinsic.source ?? null,
          }
        : null,
    visibility: {
      status: x.visibility?.status ?? 'visible',
      reason: x.visibility?.reason?.trim() || null,
    },
    createdAt: d.createdAt ?? null,
    rateAt: d.snapshotTimestamp ?? null,
    detailUrl: eulerVaultUrl(d.chainId, d.address),
    appUrl: eulerAppUrl(d.chainId, d.address),
  };
}

// --- on-chain ------------------------------------------------------------------------------

/**
 * Seconds in a year as Euler's lens contracts and Data API annualise rates (365.2425 days). With
 * it, the APYs computed below match the API's to the sixth decimal (dry run, 2026-12-18).
 */
export const EULER_SECONDS_PER_YEAR = 365.2425 * 86_400;

/** EVK hookable operations: bit i of hookedOps is OP_* = 1 << i (EVault/shared/Constants.sol). */
export const EULER_HOOK_OPS = [
  'deposit',
  'mint',
  'withdraw',
  'redeem',
  'transfer',
  'skim',
  'borrow',
  'repay',
  'repayWithShares',
  'pullDebt',
  'convertFees',
  'liquidate',
  'flashloan',
  'touch',
  'vaultStatusCheck',
] as const;

/** configFlags bit: CFG_DONT_SOCIALIZE_DEBT (Constants.sol). */
const CFG_DONT_SOCIALIZE_DEBT = 1;
/** Euler's CONFIG_SCALE: fees, LTVs and the liquidation discount are in 1e4. */
const CONFIG_SCALE = 10_000;

/** Operation names set in a hookedOps bitmask, in bit order. */
export function eulerHookedOps(bits: number): string[] {
  return EULER_HOOK_OPS.filter((_, i) => (bits & (1 << i)) !== 0);
}

/**
 * An EVK AmountCap (uint16) in asset units: 0 is no cap (null here), otherwise
 * 10^(raw & 63) × (raw >> 6) / 100 base units (EVault/shared/types/AmountCap.sol). A non-zero raw
 * with mantissa 0 is a zero cap.
 */
export function eulerAmountCap(raw: number, decimals: number): number | null {
  if (raw === 0) return null;
  const base = (10n ** BigInt(raw & 63) * BigInt(raw >> 6)) / 100n;
  return lagoonUnits(base.toString(), decimals);
}

/**
 * Borrow and supply APY of an EVK vault, as Euler's lens computes them: the borrow rate per second
 * (interestRate(), 1e27 scale) compounded every second over EULER_SECONDS_PER_YEAR; the supply
 * APY is the borrow APY × utilization × (1 − interest fee). Utilization is total borrows over
 * cash plus total borrows. Ratios. A vault with nothing in it has utilization 0 and pays nothing.
 */
export function eulerApys(
  interestRate: bigint,
  cash: bigint,
  totalBorrows: bigint,
  interestFee: number,
): { borrowApy: number; supplyApy: number; utilization: number } {
  const spy = Number(interestRate) / 1e27;
  const borrowApy = Math.expm1(EULER_SECONDS_PER_YEAR * Math.log1p(spy));
  const total = cash + totalBorrows;
  const utilization = total === 0n ? 0 : Number((totalBorrows * 10n ** 18n) / total) / 1e18;
  const supplyApy = borrowApy * utilization * (1 - interestFee / CONFIG_SCALE);
  return { borrowApy, supplyApy, utilization };
}

/** Euler (and Chainlink Denominations) addresses for units that are not tokens. */
const DENOMINATION: Record<string, string> = {
  '0x0000000000000000000000000000000000000348': 'USD',
  '0x00000000000000000000000000000000000003d2': 'EUR',
  '0x000000000000000000000000000000000000033a': 'GBP',
  '0x0000000000000000000000000000000000000188': 'JPY',
  '0x00000000000000000000000000000000000002f4': 'CHF',
  '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb': 'BTC',
  '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee': 'ETH',
};
export const EULER_USD = '0x0000000000000000000000000000000000000348';

/** Symbol of a unit of account: the ISO 4217 or BTC/ETH denomination, else the token's symbol. */
export const eulerUnitSymbol = (address: string, tokenSymbol: string | null) =>
  DENOMINATION[address.toLowerCase()] ?? tokenSymbol;

/** Everything the indexer reads from one vault at one block, raw. */
export interface EulerOnchainRead {
  chainId: number;
  address: string;
  blockNumber: number;
  /** Block time, ISO. */
  readAt: string;
  name: string;
  symbol: string;
  asset: { address: string; symbol: string; decimals: number; name: string | null };
  totalAssets: bigint;
  cash: bigint;
  totalBorrows: bigint;
  /** Borrow rate per second, 1e27 scale. */
  interestRate: bigint;
  /** 1e4 scale. */
  interestFee: number;
  /** Raw AmountCap values. */
  supplyCap: number;
  borrowCap: number;
  irm: string;
  hookTarget: string;
  hookedOps: number;
  governor: string;
  creator: string;
  oracle: string;
  unitOfAccount: string;
  unitSymbol: string | null;
  /** 1e4 scale. */
  maxLiquidationDiscount: number;
  configFlags: number;
  /** convertToAssets(shares) for a large `shares`, so the share price keeps its digits. */
  sharePrice: { shares: bigint; assets: bigint } | null;
  /** Every entry of LTVList(), with LTVFull() and the current LTVLiquidation(). */
  collaterals: {
    vault: string;
    asset: string | null;
    symbol: string | null;
    /** 1e4 scale. */
    borrowLtv: number;
    /** In force now (during a ramp, between the initial and the target value). */
    liquidationLtv: number;
    targetTimestamp: number;
    rampDuration: number;
  }[];
  price: { usd: number; source: string; at: string } | null;
}

const ZERO_ADDR = /^0x0{40}$/i;
const lowerOrNull = (a: string) => (ZERO_ADDR.test(a) ? null : a.toLowerCase());

/**
 * A vault row with every figure replaced by its on-chain read. `base` is the catalog row (from
 * the API's batch detail, or the previous snapshot) and keeps the labels, rewards, intrinsic yield,
 * visibility, creation time and the rate model's type name. A collateral that was removed (borrow
 * and liquidation LTV both 0 now) is left out, as Euler's API leaves it out. Pure.
 */
export function withEulerOnchain(base: EulerVault, r: EulerOnchainRead): EulerVault {
  const dec = r.asset.decimals;
  const units = (v: bigint) => lagoonUnits(v.toString(), dec);
  const totalAssets = units(r.totalAssets);
  const totalBorrowed = units(r.totalBorrows);
  const cash = units(r.cash);
  const apy = eulerApys(r.interestRate, r.cash, r.totalBorrows, r.interestFee);
  const usd = (n: number | null) => (n === null || r.price === null ? null : n * r.price.usd);
  const nowSec = Date.parse(r.readAt) / 1000;
  const irm = lowerOrNull(r.irm);
  const sharePrice =
    r.sharePrice && r.sharePrice.shares > 0n && r.sharePrice.assets > 0n
      ? Number((r.sharePrice.assets * 10n ** 18n) / r.sharePrice.shares) / 1e18
      : null;
  const priorSymbol = new Map(base.collaterals.map((c) => [c.vault, c.symbol]));
  return {
    ...base,
    onchainName: r.name.trim(),
    // A vault without a label is named by its on-chain name, which is now read on-chain.
    name: base.name === base.onchainName ? r.name.trim() : base.name,
    symbol: r.symbol,
    asset: {
      address: r.asset.address.toLowerCase(),
      symbol: r.asset.symbol,
      decimals: dec,
      name: r.asset.name ?? base.asset.name,
    },
    governor: lowerOrNull(r.governor),
    creator: lowerOrNull(r.creator),
    unitOfAccount: r.unitSymbol ?? base.unitOfAccount,
    unitOfAccountAddress: r.unitOfAccount.toLowerCase(),
    oracle: lowerOrNull(r.oracle),
    tvlUsd: usd(totalAssets),
    totalBorrowsUsd: usd(totalBorrowed),
    totalAssets,
    totalBorrowed,
    cash,
    cashUsd: usd(cash),
    utilization: apy.utilization,
    supplyApy: apy.supplyApy,
    borrowApy: apy.borrowApy,
    supplyCap: eulerAmountCap(r.supplyCap, dec),
    borrowCap: eulerAmountCap(r.borrowCap, dec),
    interestFee: r.interestFee / CONFIG_SCALE,
    irm: irm
      ? { address: irm, type: base.irm?.address === irm ? (base.irm.type ?? null) : null }
      : null,
    sharePrice,
    hooks: { target: lowerOrNull(r.hookTarget), operations: eulerHookedOps(r.hookedOps) },
    maxLiquidationDiscount: r.maxLiquidationDiscount / CONFIG_SCALE,
    socializeDebt: (r.configFlags & CFG_DONT_SOCIALIZE_DEBT) === 0,
    collaterals: r.collaterals
      .filter((c) => c.borrowLtv > 0 || c.liquidationLtv > 0)
      .map((c) => {
        const vault = c.vault.toLowerCase();
        return {
          vault,
          asset: (c.asset ?? vault).toLowerCase(),
          symbol: c.symbol ?? priorSymbol.get(vault) ?? null,
          borrowLtv: c.borrowLtv / CONFIG_SCALE,
          liquidationLtv: c.liquidationLtv / CONFIG_SCALE,
          ramping: c.rampDuration > 0 && c.targetTimestamp > nowSec,
        };
      }),
    rateAt: r.readAt,
    onchainAt: r.readAt,
    blockNumber: r.blockNumber,
    assetUsd: r.price ? { price: r.price.usd, source: r.price.source, at: r.price.at } : null,
  };
}

/** Collateral-only by the same rule as before: no accepted collateral with a borrow LTV above 0. */
export const isEulerLendingRow = (v: Pick<EulerVault, 'collaterals'>) =>
  v.collaterals.some((c) => c.borrowLtv > 0);
