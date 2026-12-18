import { z } from 'zod';

/**
 * Morpho vaults (V1 MetaMorpho and V2) as products. Written by the indexer pipeline
 * `morpho-vaults` into api_snapshots (source MORPHO_VAULTS_SOURCE), read by the web universe.
 *
 * Scope: chains 1, 42161, 143. A vault is kept when its curator (or owner, when there is no
 * curator) maps to a curator Morpho marks `verified` in GET /v0/curators. That is our stand-in for
 * "listed": the REST API has no listing flag for vaults. The $100K TVL floor is applied by the
 * web app like for every other product, so the snapshot keeps smaller vaults too.
 *
 * APYs come from apy-averages: realized, from share-price change, after fees, EXCLUDING rewards.
 * Rewards are not in this snapshot (the Morpho REST API has no rewards endpoint); they come from
 * Merkl, see merkl.ts (source merkl:rewards).
 * All rates are ratios (0.0642). Raw on-chain amounts stay strings (bigint-safe).
 */

export const MORPHO_VAULTS_SOURCE = 'morpho:vaults';
export const MORPHO_VAULT_CHAINS = [1, 42161, 143] as const;

/**
 * Last UTC day whose daily share price and total assets came from a Morpho Read API row (the last
 * one, 4 Dec 2026 22:42 UTC); later days were read on-chain. A stored series that still reaches
 * back to it is, in part, the Read API's data.
 */
export const MORPHO_READ_API_LAST_DAY = '2026-12-04';

/**
 * Vaults read by selector although the list routes leave them out. GET /v0/vaults-v2 returns
 * listed vaults only (docs.morpho.org/api.md), so an unlisted V2 vault never reaches the curator
 * rule. Each entry is reviewed by hand and still has to pass that rule (a verified curator).
 *
 * - Aerie x Plume USDC Core (AxP-USDC Core), V2, curator 0xa58f…0f0f = RE7 Labs (verified in
 *   GET /v0/curators, 2026-12-15). It funds the Nest loop markets (Supply events on Morpho Blue to
 *   its adapter 0xb5bE…E975, whose parentVault() is this vault) and is the "Aerie x Plume USDC Core"
 *   row of app.plume.org/lend (read 2026-12-15). Created at block 25,754,849.
 */
export const MORPHO_SEED_VAULTS: readonly {
  chainId: number;
  address: string;
  version: 'v1' | 'v2';
}[] = [{ chainId: 1, address: '0x5E2339BCb89B42782CEE454B46C7C6f88c0E4f83', version: 'v2' }];

const ratio = z.number().finite().nullable();

export const morphoVaultAllocationSchema = z.object({
  marketId: z.string(),
  /** Loan and collateral symbols of the market, when known. Collateral null = idle market. */
  loanSymbol: z.string().nullable(),
  collateralSymbol: z.string().nullable(),
  /** Supplied by the vault, in asset units (decimal-adjusted). */
  supplyAssets: z.number().finite(),
  /**
   * supplyAssets over the denominator the indexer used: V1 = the sum of the listed non-zero
   * positions; V2 = the vault's `allocated_assets` (which can include non-market adapters, so V2
   * shares may sum to less than 1). 0..1. It is NOT over totalAssets: the web restates shares
   * against totalAssets (idle assets then show as the remainder).
   */
  share: z.number().finite(),
  /** Supply cap in asset units, null = no cap / unknown. */
  supplyCap: z.number().finite().nullable(),
});

export const morphoVaultSchema = z.object({
  chainId: z.number().int(),
  address: z.string(),
  version: z.enum(['v1', 'v2']),
  name: z.string(),
  symbol: z.string(),
  asset: z.object({
    address: z.string(),
    symbol: z.string(),
    decimals: z.number().int(),
    /** USD price at fetch time, null when Morpho has none. */
    priceUsd: z.number().finite().nullable(),
    /**
     * On-chain rows only: where priceUsd comes from when it is not the API's (see
     * MORPHO_FALLBACK_PRICE_NOTE) and the ISO time of that price. Absent otherwise.
     */
    priceSource: z.string().optional(),
    priceAt: z.string().optional(),
  }),
  curator: z.object({
    id: z.string(),
    name: z.string(),
    imageUrl: z.string().nullable(),
  }),
  /** Vault assets in asset units (decimal-adjusted). */
  totalAssets: z.number().finite(),
  /** totalAssets × priceUsd, null without a price. */
  tvlUsd: z.number().finite().nullable(),
  /** Assets that can be withdrawn right now, in asset units. Null when the API has none. */
  withdrawableAssets: z.number().finite().nullable(),
  /** Share price (assets per share), decimal. */
  sharePrice: z.number().finite().nullable(),
  /** Performance fee, ratio. */
  performanceFee: ratio,
  /** Management fee (V2 only), ratio. */
  managementFee: ratio,
  timelockSeconds: z.number().nullable(),
  /** Realized APY after fees, excluding rewards. */
  apy: z.object({ d1: ratio, d7: ratio, d30: ratio, d90: ratio }),
  /** Daily share price for the last 90 days, oldest first: [unix ms, share price]. May be empty. */
  history: z.array(z.tuple([z.number(), z.number().finite()])),
  /**
   * Daily vault total assets for the last 90 days, oldest first: [unix ms, total assets in asset
   * units]. Same request and days as `history`. Empty on snapshots written before this field.
   */
  tvlHistory: z.array(z.tuple([z.number(), z.number().finite()])).default([]),
  allocations: z.array(morphoVaultAllocationSchema),
  createdAt: z.number().nullable(),
  /**
   * On-chain rows: role and fee-recipient addresses read from the vault (lowercase; null where the
   * version has no such role or it is unset). curator is the address the curator name was mapped
   * from (owner when curator() is the zero address).
   */
  roles: z
    .object({
      curator: z.string().nullable(),
      owner: z.string().nullable(),
      guardian: z.string().nullable(),
      feeRecipient: z.string().nullable(),
      managementFeeRecipient: z.string().nullable(),
    })
    .optional(),
  /**
   * ISO time the on-chain overlay refreshed this vault's numbers (totalAssets, share price,
   * allocations, withdrawable, APY windows). Absent on API rows and on vaults the overlay could not
   * read (those keep the previous row's values).
   */
  onchainAt: z.string().optional(),
});

export const morphoVaultsSnapshotSchema = z.object({
  fetchedAt: z.string(),
  vaults: z.array(morphoVaultSchema),
  /** Vaults dropped and why (no verified curator, request failed…), for the methodology page. */
  skipped: z.object({ unverifiedCurator: z.number().int(), failed: z.number().int() }),
  /** Where the numbers came from. Absent on rows written before this field = 'api'. */
  origin: z.enum(['api', 'onchain']).optional(),
  /**
   * 'onchain' rows only. Metadata (names, curators, fees, asset price, timelock, createdAt) is
   * carried from the newest API snapshot taken at `baseFetchedAt`; amounts are read from the
   * chain at `onchainAt` (ISO). On rows with `metadataOnchain`, present only while an asset price
   * or a vault entry without roles still comes from that API snapshot.
   */
  onchainAt: z.string().optional(),
  baseFetchedAt: z.string().optional(),
  /**
   * Oldest asset USD price in use, ISO. The API snapshot's time, or later when every asset was
   * re-priced from a fallback (asset.priceAt per vault).
   */
  priceAsOf: z.string().optional(),
  /** How the apy windows of an 'onchain' row were computed (they are never the API's averages). */
  apyMethod: z.string().optional(),
  /** Vaults read on-chain vs kept from the base snapshot because a read failed. */
  onchain: z
    .object({
      refreshed: z.number().int(),
      kept: z.number().int(),
      /** Listed vaults whose curator address is not in the registry (shown by address). */
      unknownCurator: z.number().int().optional(),
      /** Factory vaults with a registry curator address that are not listed (for review). */
      unlisted: z.number().int().optional(),
    })
    .optional(),
  /** 'onchain' rows: metadata (names, curators, fees, timelock, createdAt) is read on-chain too. */
  metadataOnchain: z.boolean().optional(),
  /** `${chainId}:${block}` -> unix seconds of vault creation blocks, kept so each is read once. */
  blockTimes: z.record(z.string(), z.number()).optional(),
});

export type MorphoVault = z.infer<typeof morphoVaultSchema>;
export type MorphoVaultAllocation = z.infer<typeof morphoVaultAllocationSchema>;
export type MorphoVaultsSnapshot = z.infer<typeof morphoVaultsSnapshotSchema>;

/** URL slug of a Morpho vault product: morpho-<chainId>-<address lowercased>. */
export const morphoVaultSlug = (chainId: number, address: string) =>
  `morpho-${chainId}-${address.toLowerCase()}`;

/* ---------------------------------------------------------------------------------------------
 * Pure helpers and Read API response schemas used by the indexer pipeline (checked 2026-12-04).
 * ------------------------------------------------------------------------------------------- */

export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
/** uint128 max and above is how the API spells "no cap". */
const NO_CAP_FLOOR = 2n ** 127n;

/** Divide a bigint-like by 10^decimals without losing precision on big numbers, then Number. */
export function unitsToNumber(raw: string | bigint | null | undefined, decimals: number): number {
  if (raw === null || raw === undefined || raw === '') return 0;
  const v = BigInt(raw);
  const base = 10n ** BigInt(decimals);
  const negative = v < 0n;
  const abs = negative ? -v : v;
  const whole = abs / base;
  const frac = abs % base;
  // 15 fractional digits are far more than a double keeps for any realistic amount.
  const scale = 10n ** 15n;
  const fracScaled = (frac * scale) / base;
  const n = Number(whole) + Number(fracScaled) / 1e15;
  return negative ? -n : n;
}

/** WAD (1e18) string to a ratio, e.g. "50000000000000000" -> 0.05. Null stays null. */
export function wadToRatio(wad: string | null | undefined): number | null {
  if (wad === null || wad === undefined || wad === '') return null;
  return unitsToNumber(wad, 18);
}

/** RAY (1e27) string to a decimal, e.g. a share price. Null stays null. */
export function rayToNumber(ray: string | null | undefined): number | null {
  if (ray === null || ray === undefined || ray === '') return null;
  return unitsToNumber(ray, 27);
}

/** Supply cap in asset units; null for "no cap" (uint128/uint256 max) or a missing value. */
export function capToNumber(raw: string | null | undefined, decimals: number): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (BigInt(raw) >= NO_CAP_FLOOR) return null;
  return unitsToNumber(raw, decimals);
}

export interface VerifiedCurator {
  id: string;
  name: string;
  imageUrl: string | null;
}

export interface CuratorRow {
  curator_id: string;
  name: string;
  image_url?: string | null;
  verified: boolean;
  addresses: { chain_id: number; curator_address: string }[];
}

/** (chainId, lowercased address) -> verified curator. Unverified curators are left out. */
export function buildCuratorIndex(rows: CuratorRow[]): Map<string, VerifiedCurator> {
  const index = new Map<string, VerifiedCurator>();
  for (const row of rows) {
    if (!row.verified) continue;
    for (const a of row.addresses) {
      index.set(`${a.chain_id}:${a.curator_address.toLowerCase()}`, {
        id: row.curator_id,
        name: row.name,
        imageUrl: row.image_url ?? null,
      });
    }
  }
  return index;
}

/**
 * The vault's curator when it has one, else its owner (curator is null or the zero address on
 * vaults nobody curates); null when that address is not a verified curator on the chain.
 */
export function matchCurator(
  index: Map<string, VerifiedCurator>,
  chainId: number,
  vault: { curator?: string | null; owner?: string | null },
): VerifiedCurator | null {
  const curator = vault.curator?.toLowerCase();
  const address = curator && curator !== ZERO_ADDRESS ? curator : vault.owner?.toLowerCase();
  if (!address) return null;
  return index.get(`${chainId}:${address}`) ?? null;
}

/** Each position's share of `total` (0..1). A zero or negative total gives zeros. */
export function allocationShares(supplies: number[], total?: number): number[] {
  const denom = total ?? supplies.reduce((s, x) => s + x, 0);
  return supplies.map((x) => (denom > 0 ? x / denom : 0));
}

/** share_price_ray history to [unix ms, price], oldest first, dropping null or non-positive prices. */
export function historyPoints(
  rows: { timestamp: number; share_price_ray: string | null }[],
): [number, number][] {
  return rows
    .flatMap((r): [number, number][] => {
      const p = rayToNumber(r.share_price_ray);
      return p !== null && p > 0 ? [[r.timestamp * 1000, p]] : [];
    })
    .toSorted((a, b) => a[0] - b[0]);
}

/** Daily total_assets history to [unix ms, asset units], oldest first, dropping malformed rows. */
export function tvlHistoryPoints(
  rows: { timestamp: number; total_assets?: string | null }[],
  decimals: number,
): [number, number][] {
  return rows
    .flatMap((r): [number, number][] => {
      if (!r.total_assets) return [];
      const v = unitsToNumber(r.total_assets, decimals);
      return Number.isFinite(v) && v >= 0 ? [[r.timestamp * 1000, v]] : [];
    })
    .toSorted((a, b) => a[0] - b[0]);
}

const str = z.string();
export const morphoApiCuratorsSchema = z.looseObject({
  data: z.array(
    z.looseObject({
      curator_id: str,
      name: str,
      image_url: str.nullish(),
      verified: z.boolean(),
      addresses: z.array(z.looseObject({ chain_id: z.number(), curator_address: str })),
    }),
  ),
  cursor: str.nullish(),
});
export const morphoApiVaultListSchema = z.looseObject({
  data: z.array(
    z.looseObject({
      chain_id: z.number(),
      vault_address: str,
      name: str,
      symbol: str,
      asset_address: str,
      creation_timestamp: z.number().nullish(),
      performance_fee_wad: str.nullish(),
      management_fee_wad: str.nullish(),
      owner: str.nullish(),
      curator: str.nullish(),
    }),
  ),
  cursor: str.nullish(),
});
export const morphoApiVaultDetailSchema = z.looseObject({
  data: z.looseObject({
    asset: z.looseObject({ address: str, decimals: z.number(), symbol: str }),
    timelock_seconds: z.number().nullish(),
  }),
});
export const morphoApiVaultStateSchema = z.looseObject({
  data: z.looseObject({
    total_assets: str,
    withdrawable_assets: str.nullish(),
    allocated_assets: str.nullish(),
    share_price_ray: str.nullish(),
  }),
});
export const morphoApiApyAverageSchema = z.looseObject({
  data: z.looseObject({ apy: z.number().nullable() }),
});
export const morphoApiVaultHistorySchema = z.looseObject({
  data: z.array(
    z.looseObject({
      timestamp: z.number(),
      share_price_ray: str.nullable().optional(),
      total_assets: str.nullable().optional(),
    }),
  ),
});
export const morphoApiV1AllocationsSchema = z.looseObject({
  data: z.looseObject({
    allocations: z.array(
      z.looseObject({
        market_id: str,
        supply_assets: str,
        supply_cap: str.nullish(),
      }),
    ),
  }),
});
export const morphoApiV2AllocationsSchema = z.looseObject({
  data: z.looseObject({
    allocations: z.array(
      z.looseObject({
        adapter_kind: str.nullish(),
        caps: z.array(
          z.looseObject({
            cap_type: str,
            market_id: str.nullish(),
            allocated_assets: str,
            absolute_cap: str.nullish(),
          }),
        ),
      }),
    ),
  }),
});
export const morphoApiMarketSchema = z.looseObject({
  data: z.looseObject({ loan_token: str, collateral_token: str }),
});

/* ------------------------------------------------------------------------------------------ *
 * Long history (source morpho:vault-history), written once a day by `morpho-vault-history`.
 * The hourly morpho:vaults snapshot only carries 90 daily points; this one reaches back to the
 * vault's creation: weekly points for the last year (lookback one_year) and monthly points since
 * inception (lookback inception), one request each.
 * ------------------------------------------------------------------------------------------ */

export const MORPHO_VAULT_HISTORY_SOURCE = 'morpho:vault-history';

/** [unix ms, total assets in asset units, assets per share (null when the API had none)]. */
export const vaultHistoryPointSchema = z.tuple([
  z.number(),
  z.number().finite(),
  z.number().finite().nullable(),
]);
export type VaultHistoryPoint = z.infer<typeof vaultHistoryPointSchema>;

export const morphoVaultHistoryEntrySchema = z.object({
  chainId: z.number(),
  address: z.string(),
  version: z.enum(['v1', 'v2']),
  weekly: z.array(vaultHistoryPointSchema),
  monthly: z.array(vaultHistoryPointSchema),
});
export type MorphoVaultHistoryEntry = z.infer<typeof morphoVaultHistoryEntrySchema>;

export const morphoVaultHistorySnapshotSchema = z.object({
  fetchedAt: z.string(),
  vaults: z.array(morphoVaultHistoryEntrySchema),
  skipped: z.object({ failed: z.number() }),
});
export type MorphoVaultHistorySnapshot = z.infer<typeof morphoVaultHistorySnapshotSchema>;

/** API history rows to [ms, totalAssets, sharePrice], oldest first; rows without total_assets are dropped. */
export function vaultHistoryPoints(
  rows: { timestamp: number; total_assets?: string | null; share_price_ray?: string | null }[],
  decimals: number,
): VaultHistoryPoint[] {
  return rows
    .flatMap((r): VaultHistoryPoint[] => {
      if (!r.total_assets) return [];
      const assets = unitsToNumber(r.total_assets, decimals);
      if (!Number.isFinite(assets) || assets < 0) return [];
      const price = rayToNumber(r.share_price_ray);
      return [[r.timestamp * 1000, assets, price !== null && price > 0 ? price : null]];
    })
    .toSorted((a, b) => a[0] - b[0]);
}

/**
 * Last point of each UTC month, oldest first. The `inception` lookback is monthly for old vaults
 * but daily for young ones (a vault of 14 months came back with 428 points), so thin it to keep
 * the stored snapshot small.
 */
export function thinToMonthly(points: VaultHistoryPoint[]): VaultHistoryPoint[] {
  const byMonth = new Map<string, VaultHistoryPoint>();
  for (const p of points.toSorted((a, b) => a[0] - b[0])) {
    const d = new Date(p[0]);
    byMonth.set(`${d.getUTCFullYear()}-${d.getUTCMonth()}`, p);
  }
  return [...byMonth.values()];
}

/** One series: monthly points older than the first weekly point, then the weekly points. */
export function mergeVaultHistory(
  weekly: VaultHistoryPoint[],
  monthly: VaultHistoryPoint[],
): VaultHistoryPoint[] {
  const first = weekly[0]?.[0] ?? Infinity;
  return [...monthly.filter((p) => p[0] < first), ...weekly];
}
