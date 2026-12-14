import { z } from 'zod';

/**
 * Live reward campaigns from Merkl (https://api.merkl.xyz/v4, checked 2026-12-04), keyed by the
 * address of the token or vault we track. Written by the indexer pipeline `merkl` into
 * api_snapshots (source MERKL_REWARDS_SOURCE).
 *
 * Why Merkl: the Morpho REST API has no rewards endpoint, and Morpho vault incentives (and most
 * third-party campaigns on Midas and Accountable tokens) are distributed through Merkl.
 *
 * Units. Merkl spells percentages as plain numbers (`apr: 3.32` means 3.32 %); we store ratios
 * (0.0332) like everywhere else. `aprTotal` is the REWARD APR only (Merkl `apr`): the sum of the
 * campaign rewards over the TVL, simple interest, NOT compounded. It excludes the underlying
 * yield (Merkl `nativeApr`, kept apart as `nativeApr`), so it can be added to a base yield from
 * another source without double counting. It is an APR, not an APY.
 *
 * Matching. An opportunity matches when its `identifier` is the tracked address on the same chain
 * (Morpho V2 vaults and most ERC-20 share tokens use type ERC20LOGPROCESSOR, V1 vaults MORPHOVAULT).
 * Market-level opportunities (MORPHOSUPPLY etc.) are keyed by market id and never match. Several
 * opportunities can exist for one address; the web should sum their `aprTotal`.
 */

export const MERKL_REWARDS_SOURCE = 'merkl:rewards';

const ratio = z.number().finite();

export const merklRewardTokenSchema = z.object({
  symbol: z.string(),
  address: z.string(),
  /** This token's share of the reward APR, ratio. Sums to aprTotal (up to rounding). */
  apr: ratio,
});

export const merklRewardItemSchema = z.object({
  chainId: z.number().int(),
  /** Tracked address, lowercased. */
  address: z.string(),
  opportunityId: z.string(),
  type: z.string(),
  /** Reward APR only (ratio, 0.0332 = 3.32 %), simple not compounded. */
  aprTotal: ratio,
  /** Merkl's own estimate of the underlying yield, ratio, null when absent. Not added to aprTotal. */
  nativeApr: ratio.nullable(),
  byToken: z.array(merklRewardTokenSchema),
  /** Latest end of the live campaigns, unix ms. Null when Merkl reports none. */
  endsAt: z.number().nullable(),
  liveCampaigns: z.number().int(),
  /** Merkl opportunity page. */
  url: z.string(),
  /** Protocol deposit page (e.g. app.morpho.org), when Merkl has one. */
  depositUrl: z.string().nullable(),
});

export const merklRewardsSnapshotSchema = z.object({
  fetchedAt: z.string(),
  items: z.array(merklRewardItemSchema),
  coverage: z.object({
    /** Chains asked about. */
    chains: z.array(z.number().int()),
    /** Distinct (chain, address) pairs we looked for. */
    queried: z.number().int(),
    /** Distinct pairs with at least one live opportunity. */
    matched: z.number().int(),
  }),
});

export type MerklRewardItem = z.infer<typeof merklRewardItemSchema>;
export type MerklRewardsSnapshot = z.infer<typeof merklRewardsSnapshotSchema>;

/* ---------------------------------------------------------------------------------------------
 * Merkl v4 response (only the fields we read; extra fields pass through).
 * ------------------------------------------------------------------------------------------- */

const seconds = z.union([z.string(), z.number()]).nullish();

export const merklApiOpportunitySchema = z.looseObject({
  id: z.string(),
  chainId: z.number(),
  type: z.string(),
  identifier: z.string(),
  status: z.string().optional(),
  /** Reward APR in percent. */
  apr: z.number().finite(),
  nativeApr: z.number().finite().nullish(),
  liveCampaigns: z.number().nullish(),
  latestCampaignEnd: seconds,
  depositUrl: z.string().nullish(),
  chain: z.looseObject({ name: z.string() }).nullish(),
  rewardsRecord: z
    .looseObject({
      breakdowns: z.array(
        z.looseObject({
          token: z.looseObject({ address: z.string(), symbol: z.string() }),
          value: z.number().finite(),
        }),
      ),
    })
    .nullish(),
});
export const merklApiOpportunityListSchema = z.array(merklApiOpportunitySchema);

export type MerklApiOpportunity = z.infer<typeof merklApiOpportunitySchema>;

/* ---------------------------------------------------------------------------------------------
 * Pure mapping helpers.
 * ------------------------------------------------------------------------------------------- */

/** Merkl percent to a ratio: 3.32 -> 0.0332. */
export const merklPercentToRatio = (pct: number) => pct / 100;

/** Seconds (string or number) to unix ms; null for missing or non-positive values. */
export function secondsToMs(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n * 1000 : null;
}

/** https://app.merkl.xyz/opportunities/<chain>/<TYPE>/<identifier>. */
export function merklOpportunityUrl(o: {
  chainId: number;
  type: string;
  identifier: string;
  chain?: { name: string } | null;
}): string {
  const chain = o.chain?.name.toLowerCase().replace(/\s+/g, '-') ?? String(o.chainId);
  return `https://app.merkl.xyz/opportunities/${chain}/${o.type}/${o.identifier}`;
}

/**
 * Split the reward APR across reward tokens in proportion to each token's daily reward value
 * (Merkl gives per-day values per campaign, not a per-token APR). Same token in several campaigns
 * is merged by address. Sorted by APR, largest first.
 */
export function rewardAprByToken(o: MerklApiOpportunity) {
  const total = merklPercentToRatio(o.apr);
  const values = new Map<string, { symbol: string; address: string; value: number }>();
  for (const b of o.rewardsRecord?.breakdowns ?? []) {
    if (b.value <= 0) continue;
    const key = b.token.address.toLowerCase();
    const prev = values.get(key);
    values.set(key, {
      symbol: b.token.symbol,
      address: key,
      value: (prev?.value ?? 0) + b.value,
    });
  }
  const sum = [...values.values()].reduce((s, t) => s + t.value, 0);
  if (sum <= 0) return [];
  return [...values.values()]
    .map((t) => ({ symbol: t.symbol, address: t.address, apr: (total * t.value) / sum }))
    .toSorted((a, b) => b.apr - a.apr);
}

export function mapOpportunity(o: MerklApiOpportunity): MerklRewardItem {
  return {
    chainId: o.chainId,
    address: o.identifier.toLowerCase(),
    opportunityId: o.id,
    type: o.type,
    aprTotal: merklPercentToRatio(o.apr),
    nativeApr: o.nativeApr == null ? null : merklPercentToRatio(o.nativeApr),
    byToken: rewardAprByToken(o),
    endsAt: secondsToMs(o.latestCampaignEnd),
    liveCampaigns: o.liveCampaigns ?? 0,
    url: merklOpportunityUrl(o),
    depositUrl: o.depositUrl ?? null,
  };
}

/** `${chainId}:${lowercased address}`, the key tracked addresses are matched on. */
export const merklKey = (chainId: number, address: string) => `${chainId}:${address.toLowerCase()}`;

/**
 * Keep the LIVE opportunities whose identifier is one of `wanted` (keys from merklKey), map them,
 * and report coverage. Items sorted by chain, address, then APR descending.
 */
export function buildRewardsSnapshot(
  opportunities: MerklApiOpportunity[],
  wanted: Set<string>,
  chains: number[],
  fetchedAt: string,
): MerklRewardsSnapshot {
  const seen = new Set<string>();
  const items: MerklRewardItem[] = [];
  for (const o of opportunities) {
    if (o.status !== undefined && o.status !== 'LIVE') continue;
    if (!wanted.has(merklKey(o.chainId, o.identifier))) continue;
    if (seen.has(o.id)) continue; // page boundaries can repeat a row
    seen.add(o.id);
    items.push(mapOpportunity(o));
  }
  items.sort(
    (a, b) =>
      a.chainId - b.chainId || a.address.localeCompare(b.address) || b.aprTotal - a.aprTotal,
  );
  const matched = new Set(items.map((i) => merklKey(i.chainId, i.address)));
  return {
    fetchedAt,
    items,
    coverage: { chains, queried: wanted.size, matched: matched.size },
  };
}
