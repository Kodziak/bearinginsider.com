import {
  allocationShares,
  capToNumber,
  unitsToNumber,
  type MorphoVault,
  type MorphoVaultAllocation,
} from '@bearing/core';
import { parseAbi } from 'viem';

/**
 * Pure part of the on-chain Morpho vault overlay (the pipeline in morpho-vaults-onchain.ts does
 * the RPC reads). Morpho Blue math mirrors MorphoBalancesLib.expectedMarketBalances so supply
 * assets match what the contracts would return if interest were accrued right now.
 */

const WAD = 10n ** 18n;
const VIRTUAL_SHARES = 10n ** 6n;
const VIRTUAL_ASSETS = 1n;
const DAY_MS = 86_400_000;

export const MORPHO_ABI = parseAbi([
  'function position(bytes32 id, address user) view returns (uint256 supplyShares, uint128 borrowShares, uint128 collateral)',
  'function market(bytes32 id) view returns (uint128 totalSupplyAssets, uint128 totalSupplyShares, uint128 totalBorrowAssets, uint128 totalBorrowShares, uint128 lastUpdate, uint128 fee)',
  'function idToMarketParams(bytes32 id) view returns (address loanToken, address collateralToken, address oracle, address irm, uint256 lltv)',
]);
export const IRM_ABI = parseAbi([
  'function rateAtTarget(bytes32 id) view returns (int256)',
  'function borrowRateView((address loanToken, address collateralToken, address oracle, address irm, uint256 lltv) marketParams, (uint128 totalSupplyAssets, uint128 totalSupplyShares, uint128 totalBorrowAssets, uint128 totalBorrowShares, uint128 lastUpdate, uint128 fee) market) view returns (uint256)',
]);
export const VAULT_ABI = parseAbi([
  'function decimals() view returns (uint8)',
  'function totalAssets() view returns (uint256)',
  'function convertToAssets(uint256 shares) view returns (uint256)',
  // MetaMorpho v1.1
  'function withdrawQueueLength() view returns (uint256)',
  'function withdrawQueue(uint256 i) view returns (bytes32)',
  'function config(bytes32 id) view returns (uint184 cap, bool enabled, uint64 removableAt)',
  // Vault V2
  'function accrueInterestView() view returns (uint256 newTotalAssets, uint256 performanceFeeShares, uint256 managementFeeShares)',
  'function adaptersLength() view returns (uint256)',
  'function adapters(uint256 i) view returns (address)',
]);
export const ADAPTER_ABI = parseAbi([
  'function realAssets() view returns (uint256)',
  'function marketIdsLength() view returns (uint256)',
  'function marketIds(uint256 i) view returns (bytes32)',
]);
export const ERC20_ABI = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function symbol() view returns (string)',
  'function name() view returns (string)',
  'function decimals() view returns (uint8)',
]);

export interface MarketState {
  totalSupplyAssets: bigint;
  totalSupplyShares: bigint;
  totalBorrowAssets: bigint;
  totalBorrowShares: bigint;
  lastUpdate: bigint;
  fee: bigint;
}

const mulDivDown = (x: bigint, y: bigint, d: bigint) => (x * y) / d;
const wMulDown = (x: bigint, y: bigint) => mulDivDown(x, y, WAD);

/** Morpho's third-order Taylor expansion of e^(rate*elapsed) - 1, in WAD. */
export function wTaylorCompounded(rate: bigint, elapsed: bigint): bigint {
  const first = rate * elapsed;
  const second = mulDivDown(first, first, 2n * WAD);
  const third = mulDivDown(second, first, 3n * WAD);
  return first + second + third;
}

/** The market as it would be after accruing interest up to `nowSec` at the IRM's current rate. */
export function accrueMarket(
  m: MarketState,
  borrowRate: bigint | null,
  nowSec: bigint,
): MarketState {
  const elapsed = nowSec - m.lastUpdate;
  if (elapsed <= 0n || m.totalBorrowAssets === 0n || borrowRate === null) return m;
  const interest = wMulDown(m.totalBorrowAssets, wTaylorCompounded(borrowRate, elapsed));
  const totalSupplyAssets = m.totalSupplyAssets + interest;
  let totalSupplyShares = m.totalSupplyShares;
  if (m.fee !== 0n) {
    const feeAmount = wMulDown(interest, m.fee);
    totalSupplyShares += mulDivDown(
      feeAmount,
      m.totalSupplyShares + VIRTUAL_SHARES,
      totalSupplyAssets - feeAmount + VIRTUAL_ASSETS,
    );
  }
  return {
    ...m,
    totalSupplyAssets,
    totalSupplyShares,
    totalBorrowAssets: m.totalBorrowAssets + interest,
  };
}

/** Supply shares to assets, rounded down (SharesMathLib.toAssetsDown). */
export const sharesToAssets = (shares: bigint, m: MarketState): bigint =>
  mulDivDown(shares, m.totalSupplyAssets + VIRTUAL_ASSETS, m.totalSupplyShares + VIRTUAL_SHARES);

/** What can leave the market right now: its idle liquidity. */
export const marketLiquidity = (m: MarketState): bigint =>
  m.totalSupplyAssets > m.totalBorrowAssets ? m.totalSupplyAssets - m.totalBorrowAssets : 0n;

/** One vault position in a market, already accrued. `supply` is the vault's (or adapters') assets. */
export interface PositionRead {
  marketId: string;
  supply: bigint;
  liquidity: bigint;
  /** V1: config(id).cap; V2: absoluteCap of the adapter's market id. Null when the read failed. */
  cap: bigint | null;
  loanToken: string;
  /** ERC-20 symbol of the loan token, null when the read failed. */
  loanSymbol?: string | null;
  collateral: string | null;
  collateralSymbol: string | null;
}

/** Everything read for one vault, in raw units. Built by the pipeline, consumed by applyOnchain. */
export interface VaultRead {
  totalAssets: bigint;
  /** convertToAssets(1 whole share), in asset units: the share price. */
  assetsPerShare: bigint;
  /** Asset held by the vault itself (not yet allocated). */
  idle: bigint;
  positions: PositionRead[];
  /** V2: sum of the adapters' realAssets(), null when any adapter would not answer. */
  allocatedTotal: bigint | null;
}

export type Series = [number, number][];

/** Append a point unless the last one is younger than minGapMs; drop points older than keepMs. */
export function appendPoint(
  series: Series,
  nowMs: number,
  value: number,
  minGapMs = 20 * 3_600_000,
  keepMs = 95 * DAY_MS,
): Series {
  const last = series.at(-1);
  const next =
    last && nowMs - last[0] < minGapMs ? series : [...series, [nowMs, value] as [number, number]];
  return next.filter((p) => p[0] >= nowMs - keepMs);
}

/**
 * Realised APY over `days`: share price now against the stored history point nearest to `days`
 * ago (within tolerance), annualised over the real elapsed time. Null when no point is close
 * enough, so a window is never claimed that was not computed. Share price is after fees; rewards
 * are not included, same as the API's averages.
 */
export function windowApy(
  history: Series,
  nowMs: number,
  priceNow: number,
  days: number,
): number | null {
  if (!(priceNow > 0)) return null;
  const target = nowMs - days * DAY_MS;
  const tolerance = Math.max(0.5, days * 0.1) * DAY_MS;
  let best: [number, number] | null = null;
  for (const p of history) {
    if (p[1] <= 0 || p[0] >= nowMs) continue;
    if (
      Math.abs(p[0] - target) <= tolerance &&
      (!best || Math.abs(p[0] - target) < Math.abs(best[0] - target))
    )
      best = p;
  }
  if (!best) return null;
  const years = (nowMs - best[0]) / (365 * DAY_MS);
  const apy = (priceNow / best[1]) ** (1 / years) - 1;
  return Number.isFinite(apy) ? apy : null;
}

export const APY_METHOD =
  'Point-to-point share price change after fees, excluding rewards, annualised over the elapsed time, against the stored daily price nearest to each window start (null when none is close enough). Not the Morpho API averages.';

/**
 * Overlay one vault's on-chain amount reads on its base entry (metadata already read on-chain by
 * the pipeline). The asset price and createdAt stay as the base has them.
 */
export function applyOnchain(
  base: MorphoVault,
  read: VaultRead,
  nowMs: number,
  v: { v2: boolean },
): MorphoVault {
  const dec = base.asset.decimals;
  const totalAssets = unitsToNumber(read.totalAssets, dec);
  const sharePrice = read.assetsPerShare > 0n ? unitsToNumber(read.assetsPerShare, dec) : null;
  const priceUsd = base.asset.priceUsd;

  const baseAlloc = new Map(base.allocations.map((a) => [a.marketId.toLowerCase(), a]));
  const live = read.positions.filter((p) => p.supply > 0n);
  const supplies = live.map((p) => unitsToNumber(p.supply, dec));
  // V2 shares are over what the adapters report as allocated (it can include non-market adapters).
  const total =
    v.v2 && read.allocatedTotal !== null ? unitsToNumber(read.allocatedTotal, dec) : undefined;
  const shares = allocationShares(supplies, total);
  const allocations: MorphoVaultAllocation[] = live.map((p, i) => {
    const prev = baseAlloc.get(p.marketId.toLowerCase());
    const sameLoan = p.loanToken.toLowerCase() === base.asset.address.toLowerCase();
    return {
      marketId: p.marketId,
      loanSymbol: p.loanSymbol ?? (sameLoan ? base.asset.symbol : (prev?.loanSymbol ?? null)),
      // Null means an idle market; an unread symbol on a real collateral falls back to the last one.
      collateralSymbol: p.collateral
        ? (p.collateralSymbol ?? prev?.collateralSymbol ?? null)
        : null,
      supplyAssets: supplies[i]!,
      share: shares[i]!,
      supplyCap: p.cap !== null ? capToNumber(p.cap.toString(), dec) : (prev?.supplyCap ?? null),
    };
  });
  allocations.sort((a, b) => b.supplyAssets - a.supplyAssets);

  // Withdrawable = idle + what each market can pay out now. A V2 vault may also hold assets in
  // adapters this overlay cannot price for liquidity; when those exceed 0.5% of the total the
  // figure would be a misleading floor, so it is null instead.
  const reachable = read.positions.reduce(
    (s, p) => s + (p.supply < p.liquidity ? p.supply : p.liquidity),
    0n,
  );
  const marketSupply = read.positions.reduce((s, p) => s + p.supply, 0n);
  const unaccounted =
    v.v2 && read.allocatedTotal !== null && read.allocatedTotal > marketSupply
      ? read.allocatedTotal - marketSupply
      : 0n;
  const withdrawableAssets =
    v.v2 && (read.allocatedTotal === null || unaccounted * 200n > read.totalAssets)
      ? null
      : unitsToNumber(read.idle + reachable, dec);

  const history = sharePrice ? appendPoint(base.history, nowMs, sharePrice) : base.history;
  const tvlHistory = appendPoint(base.tvlHistory, nowMs, totalAssets);
  const apy = sharePrice
    ? {
        d1: windowApy(history, nowMs, sharePrice, 1),
        d7: windowApy(history, nowMs, sharePrice, 7),
        d30: windowApy(history, nowMs, sharePrice, 30),
        d90: windowApy(history, nowMs, sharePrice, 90),
      }
    : { d1: null, d7: null, d30: null, d90: null };

  return {
    ...base,
    totalAssets,
    tvlUsd: priceUsd === null ? null : totalAssets * priceUsd,
    withdrawableAssets,
    sharePrice,
    apy,
    history,
    tvlHistory,
    allocations,
    onchainAt: new Date(nowMs).toISOString(),
  };
}

const YEAR_SEC = 365 * 86_400;
const TARGET_U = 0.9;
const ADJUSTMENT_SPEED = 50 / YEAR_SEC;
const MIN_RATE_AT_TARGET = 0.001 / YEAR_SEC;
const MAX_RATE_AT_TARGET = 2 / YEAR_SEC;

/**
 * AdaptiveCurveIrm's rate at target as it stands at `nowSec`: the stored value only moves when the
 * market is touched, so it is adapted over the time since `lastUpdate` at the stored utilization
 * (rate at target x e^(speed x elapsed), clamped), as the contract would on the next interaction.
 */
export function adaptedRateAtTarget(stored: bigint, m: MarketState, nowSec: bigint): bigint {
  if (stored <= 0n) return stored;
  const supply = Number(m.totalSupplyAssets);
  const u = supply > 0 ? Number(m.totalBorrowAssets) / supply : 0;
  const err = u > TARGET_U ? (u - TARGET_U) / (1 - TARGET_U) : (u - TARGET_U) / TARGET_U;
  const elapsed = Math.max(0, Number(nowSec - m.lastUpdate));
  const start = Number(stored) / 1e18;
  const end = Math.min(
    MAX_RATE_AT_TARGET,
    Math.max(MIN_RATE_AT_TARGET, start * Math.exp(ADJUSTMENT_SPEED * err * elapsed)),
  );
  return BigInt(Math.round(end * 1e18));
}

/** One market's chain reads: Morpho Blue market(id), the IRM's view rate and rate at target. */
export interface MarketRead {
  state: MarketState;
  borrowRate: bigint | null;
  rateAtTarget: bigint | null;
  block: bigint;
}

/**
 * Overlay chain state on one market entry of the 'morpho' snapshot. Totals are accrued to
 * `nowSec`; config, token metadata and prices stay as in the base. Reallocatable liquidity depends
 * on vault caps across the market's vaults, so it stays from the base (its date is baseFetchedAt).
 */
export function applyMarketOnchain<
  S extends {
    total_supply_assets: string;
    total_borrow_assets: string;
    fee_wad: string;
    rate_at_target_per_second_wad: string;
    last_accrual_timestamp: number;
    last_indexed_block: string | number;
  },
  L extends { market_liquidity: string } | null,
>(base: { state: S; liquidity: L }, read: MarketRead, nowSec: bigint) {
  const accrued = accrueMarket(read.state, read.borrowRate, nowSec);
  const rate =
    read.rateAtTarget === null
      ? BigInt(base.state.rate_at_target_per_second_wad)
      : adaptedRateAtTarget(read.rateAtTarget, read.state, nowSec);
  return {
    state: {
      ...base.state,
      total_supply_assets: accrued.totalSupplyAssets.toString(),
      total_borrow_assets: accrued.totalBorrowAssets.toString(),
      fee_wad: read.state.fee.toString(),
      rate_at_target_per_second_wad: rate.toString(),
      last_accrual_timestamp: Number(read.state.lastUpdate),
      last_indexed_block: read.block.toString(),
    },
    liquidity: (base.liquidity
      ? { ...base.liquidity, market_liquidity: marketLiquidity(accrued).toString() }
      : base.liquidity) as L,
  };
}
