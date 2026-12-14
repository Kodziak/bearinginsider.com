import type { VaultSummary } from './data';
import { classify, type Classified } from './yield-sources';

/**
 * One row of the Vaults list: a product, or several deployments of the same product on different
 * chains. `agg` is what the row shows and sorts by: for a group, the summed TVL, the TVL-weighted
 * APY and the union of chains; for a single product, the product itself.
 */
export interface VaultEntry {
  key: string;
  /** Largest deployment first. */
  members: VaultSummary[];
  agg: VaultSummary;
  cls: Classified;
}

const groupKey = (v: VaultSummary) =>
  `${v.provider}|${v.curator ?? ''}|${v.name.trim().toLowerCase()}`;

/** TVL-weighted mean of the values that exist. Unweighted when no member has a TVL. Null when none. */
export function weightedMean(
  members: VaultSummary[],
  pick: (v: VaultSummary) => number | null,
): number | null {
  const have = members.flatMap((v) => {
    const x = pick(v);
    return x === null ? [] : [{ x, w: v.tvlUsd ?? 0 }];
  });
  if (have.length === 0) return null;
  const wSum = have.reduce((a, h) => a + h.w, 0);
  return wSum > 0
    ? have.reduce((a, h) => a + h.x * h.w, 0) / wSum
    : have.reduce((a, h) => a + h.x, 0) / have.length;
}

function aggregate(members: VaultSummary[]): VaultSummary {
  const [rep] = members;
  if (members.length === 1) return rep!;
  const known = members.filter((m) => m.tvlUsd !== null);
  const ys = members.map((m) => m.yield);
  const allYield = ys.every((y) => y !== null);
  const tracked = allYield && ys.every((y) => y!.incentivesTracked);
  const base = allYield ? weightedMean(members, (m) => m.yield?.base ?? null) : null;
  const total = tracked ? weightedMean(members, (m) => m.yield?.total ?? null) : null;
  return {
    ...rep!,
    chains: [...new Set(members.flatMap((m) => m.chains))],
    tvlUsd: known.length ? known.reduce((a, m) => a + (m.tvlUsd ?? 0), 0) : null,
    netApy: weightedMean(members, (m) => m.netApy),
    capacityUsed: members.reduce<number | null>(
      (a, m) => (m.capacityUsed === null ? a : Math.max(a ?? 0, m.capacityUsed)),
      null,
    ),
    apyOutlier: members.some((m) => m.apyOutlier) || undefined,
    // The deepest fall of any deployment: the group's APY mixes them.
    belowHigh: members
      .flatMap((m) => (m.belowHigh ? [m.belowHigh] : []))
      .toSorted((a, b) => b.pct - a.pct)[0],
    yield: allYield
      ? {
          ...rep!.yield!,
          base,
          total,
          incentives: members.flatMap((m) => m.yield?.incentives ?? []),
          incentivesTracked: tracked,
        }
      : null,
  };
}

/** Group deployments of one product (same provider, curator and name), keeping first-seen order. */
export function groupVaults(
  vaults: VaultSummary[],
  tbillApy: number | null,
  merge = true,
): VaultEntry[] {
  const by = new Map<string, VaultSummary[]>();
  for (const v of vaults) {
    const k = merge ? groupKey(v) : v.slug;
    by.set(k, [...(by.get(k) ?? []), v]);
  }
  return [...by.entries()].map(([key, list]) => {
    const members = list.toSorted((a, b) => (b.tvlUsd ?? -1) - (a.tvlUsd ?? -1));
    const agg = aggregate(members);
    return { key, members, agg, cls: classify(agg, tbillApy) };
  });
}
