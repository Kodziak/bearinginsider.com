import { z } from 'zod';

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
