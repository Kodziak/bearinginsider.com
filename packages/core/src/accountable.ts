import { z } from 'zod';
import { lagoonSpan, lagoonWindowStart, type LagoonDailyPrice } from './lagoon';

/**
 * Accountable public API (GET https://yield.accountable.capital/api/loan).
 * Only the fields we rely on are typed. The full payload is stored raw.
 * Units verified 2026-12-04 (docs/INDEXING.md §3):
 * - total_return_all is a percent (1.015 = +1.015%)
 * - performance_fee is in 1e6 units (100000 = 10%)
 */
const pointsBoostSchema = z.looseObject({
  boosts_by_points: z
    .array(z.looseObject({ point_name: z.string(), apy_boost_percent: z.number().nullable() }))
    .default([]),
  total_apy_boost_percent: z.number().nullable().optional(),
});
const tokenBoostSchema = z.looseObject({
  boosts_by_token: z
    .array(
      z.looseObject({
        source: z.string().nullish(),
        token_symbol: z.string(),
        apy_boost_percent: z.number().nullable(),
        excluded_from_apy: z.boolean().nullish(),
      }),
    )
    .default([]),
  total_apy_boost_percent: z.number().nullable().optional(),
});

export const accountableLoanSchema = z.looseObject({
  id: z.number(),
  loan_name: z.string(),
  loan_implementation: z.string(),
  chain_id: z.number(),
  loan_address: z.string(),
  shares_address: z.string().nullable(),
  asset_address: z.string().nullable(),
  asset_symbol: z.string(),
  asset_decimals: z.number(),
  tvl_in_usd: z.number().nullable(),
  apy_7d: z.number().nullable(),
  apy_30d: z.number().nullable(),
  net_apy: z.number().nullable(),
  performance_fee: z.number().nullable(),
  total_return_all: z.number().nullable(),
  company_name: z.string().nullable(),
  apy: z.number().nullish(),
  indicative_apy: z.number().nullish(),
  is_rewards_included: z.boolean().nullish(),
  all_points_apy_boost: pointsBoostSchema.nullish(),
  rewards_apy_boost: tokenBoostSchema.nullish(),
});
export type AccountableLoan = z.infer<typeof accountableLoanSchema>;

export const accountableListSchema = z.looseObject({
  items: z.array(accountableLoanSchema),
  private_items: z.array(accountableLoanSchema).default([]),
  total_count: z.number(),
});

export const performanceFeeToRatio = (fee: number) => fee / 1_000_000;
export const percentToRatio = (pct: number) => pct / 100;

export interface YieldIncentive {
  name: string;
  form: 'points' | 'token' | 'unknown';
  /** APY-equivalent as a ratio (0.005 = 0.5%). */
  apy: number | null;
  /** True when the reported net APY already contains this incentive. */
  inTotal: boolean;
  note?: string;
}

export interface YieldBreakdown {
  /** Yield without incentives, ratio. Null when it cannot be separated reliably. */
  base: number | null;
  incentives: YieldIncentive[];
  /** Net APY as reported (ratio). */
  total: number | null;
  /** One sentence on how the numbers relate, with the reason when base is null. */
  basis: string;
}

/**
 * Empirical findings, snapshot of 2026-12-04 (49 loans, `/tmp/acc-latest.json`).
 *
 * Units: `apy` is 1e6 units (75000 = 7.5%); `net_apy`, `apy_7d`, `all_points_apy_boost.*apy_boost_percent`
 * and `rewards_apy_boost.*apy_boost_percent` are percents. `performance_fee` is 1e6 units.
 *
 * `net_apy` IS AFTER the incentives. Both are APY-equivalent percentages (additive), not multipliers.
 * On fixed-rate vaults `net_apy = apy * (1 - fee) + points boost + token rewards (when included)`:
 *  - RWA Backed Lending (602061541): 6.75 * (1 - 0.03) + 0.5 (ACC points) = 7.0475 = net_apy.
 *  - Aegis Yield Vault (512221757): 0.15 * (1 - 0.15) + 14 (Aegis Points) = 14.1275 = net_apy.
 *  - K3 x Galaxy Lending (606111140): 7.4935 * (1 - 0.10) + 0.4 (AUSD via Merkl) = 7.144 = net_apy.
 *
 * Forms: points programmes (`all_points_apy_boost.boosts_by_points`, point_name e.g. "ACC", a
 * dollar-equivalent estimate by Accountable) and liquid token rewards distributed through Merkl
 * (`rewards_apy_boost.boosts_by_token`, token_symbol e.g. AUSD, WMON, PIKU). A token with
 * `excluded_from_apy: true` (Morini, PIKU 6.98%) or a vault with `is_rewards_included: false`
 * (Tori, WMON 0.45%) is NOT part of net_apy.
 *
 * Not decomposable: where `apy` is 0 or net_apy does not reproduce the formula (NAV-derived,
 * indicative or manager-set values such as Hyperithm 10 -> 10.5, sUSN 7 -> 7.33, Tenbin 1.5), we
 * cannot prove how much of net_apy is incentive, so base is null and the reason is stated.
 */
export function yieldBreakdown(item: {
  net_apy?: number | null;
  apy?: number | null;
  performance_fee?: number | null;
  is_rewards_included?: boolean | null;
  all_points_apy_boost?: z.infer<typeof pointsBoostSchema> | null;
  rewards_apy_boost?: z.infer<typeof tokenBoostSchema> | null;
}): YieldBreakdown {
  const net = item.net_apy ?? null;
  const incentives: YieldIncentive[] = [];
  const rewardsIncluded = item.is_rewards_included === true;

  for (const p of item.all_points_apy_boost?.boosts_by_points ?? []) {
    if (!p.apy_boost_percent) continue;
    incentives.push({
      name: p.point_name,
      form: 'points',
      apy: percentToRatio(p.apy_boost_percent),
      inTotal: true,
      note: 'Points programme, APY-equivalent estimated by Accountable',
    });
  }
  for (const t of item.rewards_apy_boost?.boosts_by_token ?? []) {
    if (!t.apy_boost_percent) continue;
    const inTotal = rewardsIncluded && !t.excluded_from_apy;
    incentives.push({
      name: t.token_symbol,
      form: 'token',
      apy: percentToRatio(t.apy_boost_percent),
      inTotal,
      note: inTotal
        ? `Token reward${t.source ? ` via ${t.source}` : ''}`
        : 'Token reward, not included in net APY',
    });
  }

  if (net === null) {
    return {
      base: null,
      incentives,
      total: null,
      basis: 'Accountable reports no net APY for this vault.',
    };
  }
  const total = percentToRatio(net);
  const inTotal = incentives.filter((i) => i.inTotal).reduce((a, i) => a + (i.apy ?? 0), 0);

  if (inTotal === 0) {
    return {
      base: total,
      incentives,
      total,
      basis: 'No incentives counted in net APY, so it is all base yield.',
    };
  }

  const apy = item.apy ?? 0;
  const fee = item.performance_fee ?? 0;
  const expected = percentToRatio((apy / 10_000) * (1 - performanceFeeToRatio(fee))) + inTotal;
  if (apy > 0 && Math.abs(expected - total) < 1e-6) {
    return {
      base: total - inTotal,
      incentives,
      total,
      basis:
        'Net APY includes incentives. Base is the quoted rate after performance fee; it reproduces net APY exactly with the incentives added.',
    };
  }
  return {
    base: null,
    incentives,
    total,
    basis:
      'Incentives are listed, but net APY is NAV-derived or manager-set here and does not reproduce as base plus incentives, so the split cannot be proven.',
  };
}

/**
 * Snapshot `accountable:vaults`: every Accountable vault on the chains we read, from its share
 * contract (an ERC-7540 vault whose `strategy()` is the loan) and its loan at a finalized block.
 *
 * - List: the share vaults Accountable's vault factories announced (accountable:discovery, see
 *   vault-discovery.ts) once a chain's scan reached its head; until then the API list's vaults.
 *   Which vaults are public (`visible`, `private_items`), their names, borrowers (company_name),
 *   points and token rewards, verification level and the deposit flag stay Accountable's API:
 *   no contract holds them. A discovered vault the API does not list has `id` null.
 * - `sharePrice`: convertToAssets(10^decimals) in asset units, the same call evm-state stores daily
 *   in state_samples, so both ends of a window are one function.
 * - `tvlAsset`: totalSupply x sharePrice. The share contract's own totalAssets() is only the cash it
 *   holds (`idleAssets`); the rest sits with the loan or strategy.
 * - Windows start from the newest 00:00 UTC sample at least 7 or 30 days old (or the first day with
 *   shares for a younger vault); APY is compounded over the real window, none below seven days.
 * - USD: the asset's price from our price feeds (Chainlink first). Without one, the API's
 *   tvl_in_usd stays, tagged `accountable-api` (`priceSource` null, `tvlUsd` null here).
 * - Terms: permissionLevel() and transferableShares() on the share vault; the loan's `loan()`
 *   struct (maxCapacity, deposit and withdrawal periods, duration, terms time), paused() and
 *   loanState(); the fee rates from the loan's FeeManager (`performanceFee(loan)`,
 *   `managementFee(loan)`, `establishmentFee(loan)`, 1e6 = 100%). The FeeManager is not verified:
 *   its getters are the signature-database names of its selectors, and performanceFee matched the
 *   API's performance_fee on all 33 listed vaults on 2026-12-18 (dry run), as did maxCapacity the
 *   API's capacity and permissionLevel the API's permissionLevel.
 */
export const ACCOUNTABLE_VAULTS_SOURCE = 'accountable:vaults';

const dailyPointSchema = z.object({ day: z.string(), sharePrice: z.number() });

/** A loan's terms read on-chain (amounts in asset units, times in unix seconds). */
export const accountableTermsSchema = z.object({
  /** Raw loanState(); the enum is not in the ABI, so it is not labelled. */
  loanState: z.number().nullable(),
  paused: z.boolean().nullable(),
  depositPeriodSeconds: z.number(),
  withdrawalPeriodSeconds: z.number(),
  /** 0 = no fixed term. */
  durationSeconds: z.number(),
  startTime: z.number().nullable(),
  termsSetTime: z.number().nullable(),
  /** startTime + duration, when both are set. */
  maturityAt: z.number().nullable(),
  /** termsSetTime + depositPeriod for a loan that has not started, when both are set. */
  depositClosesAt: z.number().nullable(),
  minDeposit: z.number(),
});
export type AccountableTerms = z.infer<typeof accountableTermsSchema>;

export const accountableOnchainSchema = z.object({
  /** Accountable's API id; null for a discovered vault the API does not list. */
  id: z.number().nullable(),
  chainId: z.number(),
  shares: z.string(),
  blockNumber: z.number(),
  blockTime: z.number(),
  decimals: z.number(),
  asset: z.object({ address: z.string(), symbol: z.string().nullable(), decimals: z.number() }),
  /** Whole shares. */
  totalSupply: z.number(),
  /** Asset per share. */
  sharePrice: z.number(),
  tvlAsset: z.number(),
  idleAssets: z.number().nullable(),
  reservedLiquidity: z.number().nullable(),
  /** Shares waiting in the redemption queue. */
  queuedShares: z.number().nullable(),
  priceUsd: z.number().nullable(),
  priceSource: z.string().nullable(),
  tvlUsd: z.number().nullable(),
  from7d: dailyPointSchema.nullable(),
  from30d: dailyPointSchema.nullable(),
  return7d: z.number().nullable(),
  return30d: z.number().nullable(),
  window7dDays: z.number().nullable(),
  window30dDays: z.number().nullable(),
  apy7d: z.number().nullable(),
  apy30d: z.number().nullable(),
  /** strategy(), when its vault() is this share vault. */
  loan: z.string().nullable().optional(),
  permissionLevel: z.number().nullable().optional(),
  transferable: z.boolean().nullable().optional(),
  /** FeeManager rates as ratios; a getter that reverts is null. */
  fees: z
    .object({
      performance: z.number().nullable(),
      management: z.number().nullable(),
      establishment: z.number().nullable(),
    })
    .nullable()
    .optional(),
  /** loan().maxCapacity, asset units. */
  capacity: z.number().nullable().optional(),
  terms: accountableTermsSchema.nullable().optional(),
});
export type AccountableOnchain = z.infer<typeof accountableOnchainSchema>;

export const accountableVaultsSnapshotSchema = z.object({
  /** Time of the contract reads. */
  fetchedAt: z.string(),
  /** Time of the API list the vaults came from. */
  apiFetchedAt: z.string(),
  chains: z.array(
    z.object({ chainId: z.number(), blockNumber: z.number(), blockTime: z.number() }),
  ),
  items: z.array(accountableOnchainSchema),
  /** Where each chain's list came from, and how many vaults the factories created there. */
  lists: z
    .array(
      z.object({
        chainId: z.number(),
        source: z.enum(['factory-logs', 'api']),
        discovered: z.number(),
        read: z.number(),
      }),
    )
    .optional(),
});
export type AccountableVaultsSnapshot = z.infer<typeof accountableVaultsSnapshotSchema>;

/** The figures of one vault from its contract reads and its daily share prices. */
export function accountableOnchain(input: {
  id: number | null;
  chainId: number;
  shares: string;
  blockNumber: number;
  blockTime: number;
  decimals: number;
  asset: { address: string; symbol: string | null; decimals: number };
  totalSupply: number;
  sharePrice: number;
  idleAssets: number | null;
  reservedLiquidity: number | null;
  queuedShares: number | null;
  price: { usd: number; source: string } | null;
  /** 00:00 UTC share prices on days the vault had shares, any order. */
  history: readonly LagoonDailyPrice[];
  loan?: string | null;
  permissionLevel?: number | null;
  transferable?: boolean | null;
  fees?: AccountableOnchain['fees'];
  capacity?: number | null;
  terms?: AccountableTerms | null;
}): AccountableOnchain {
  const { history, price, ...rest } = input;
  const from7d = lagoonWindowStart(history, input.blockTime, 7);
  const from30d = lagoonWindowStart(history, input.blockTime, 30, true);
  const w7 = lagoonSpan(input.sharePrice, from7d, input.blockTime, true);
  const w30 = lagoonSpan(input.sharePrice, from30d, input.blockTime, true);
  const tvlAsset = input.totalSupply * input.sharePrice;
  return {
    ...rest,
    tvlAsset,
    priceUsd: price?.usd ?? null,
    priceSource: price?.source ?? null,
    tvlUsd: price ? tvlAsset * price.usd : null,
    from7d,
    from30d,
    return7d: w7.ret,
    return30d: w30.ret,
    window7dDays: w7.days,
    window30dDays: w30.days,
    apy7d: w7.apy,
    apy30d: w30.apy,
  };
}

/** A loan's terms from its `loan()` struct (raw integers, viem shapes) and getters. */
export function accountableTerms(
  loan: Record<string, unknown>,
  assetDecimals: number,
  extra: { loanState: number | null; paused: boolean | null },
): AccountableTerms | null {
  const big = (k: string) => {
    const v = loan[k];
    return typeof v === 'bigint' ? v : null;
  };
  const n = (k: string) => {
    const v = big(k);
    return v === null ? null : Number(v);
  };
  const dp = n('depositPeriod');
  const wp = n('withdrawalPeriod');
  const dur = n('duration');
  const minDep = big('minDeposit');
  if (dp === null || wp === null || dur === null || minDep === null) return null;
  const start = n('startTime') || null;
  const set = n('termsSetTime') || null;
  const base = 10n ** BigInt(assetDecimals);
  return {
    ...extra,
    depositPeriodSeconds: dp,
    withdrawalPeriodSeconds: wp,
    durationSeconds: dur,
    startTime: start,
    termsSetTime: set,
    maturityAt: start !== null && dur > 0 ? start + dur : null,
    depositClosesAt: start === null && set !== null && dp > 0 ? set + dp : null,
    minDeposit: Number(minDep / base) + Number(minDep % base) / Number(base),
  };
}
