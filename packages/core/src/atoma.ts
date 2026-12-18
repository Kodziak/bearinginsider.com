import { z } from 'zod';
import { sharePriceApy } from './aave';

/**
 * Atoma vaults on Arbitrum: market-neutral perpetual strategies (docs.atoma.fi). Written by the
 * indexer pipeline `atoma-vaults` into api_snapshots (source ATOMA_VAULTS_SOURCE), read by the web
 * universe.
 *
 * Headline numbers are read on-chain at one block (ERC-4626 views of the AtomaVault proxy). The
 * vault's NAV is posted on-chain by Atoma's operator (updateTotalAssets, TotalAssetsUpdated
 * events), so "on-chain" here means the issuer's figure as recorded by the contract, not an
 * independent valuation of the positions on the perp venues. Atoma's own API is stored beside it
 * as a cross-check and for the venue breakdown and points, which exist nowhere else.
 */

export const ATOMA_VAULTS_SOURCE = 'atoma:vaults';
export const ATOMA_DAILY_SOURCE = 'atoma:daily';
export const ATOMA_CHAIN_ID = 42161;
export const ATOMA_API = 'https://atoma.fi/api/vault';
/** USDC on Arbitrum, the asset of both vaults. */
export const ATOMA_USDC = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831';

export const ATOMA_VAULTS = [
  {
    apiId: 1,
    slug: 'atoma-index',
    name: 'Atoma Index',
    symbol: 'AVS',
    address: '0xCC56410e1a136aF0eCEb7241c6aE394F4d8b581c',
    docs: 'https://docs.atoma.fi/vaults/atoma-index',
    app: 'https://app.atoma.fi/atoma-index',
  },
  {
    apiId: 2,
    slug: 'atoma-rwa',
    name: 'Atoma RWA',
    symbol: 'AVS2',
    address: '0x1C788E14d8e5B446e3F71B5142e2edaBcAB36da1',
    docs: 'https://docs.atoma.fi/vaults/atoma-rwa',
    app: 'https://app.atoma.fi/atoma-rwa',
  },
] as const;

export const atomaStatsUrl = (id: number) => `${ATOMA_API}/stats?vault_id=${id}`;
export const atomaHealthUrl = (id: number) => `${ATOMA_API}/health?vault_id=${id}`;
/** range_days accepts only 1, 7, 30 or 3650; 3650 is the whole history since the first deposit. */
export const atomaPerformanceUrl = (id: number) =>
  `${ATOMA_API}/performance?vault_id=${id}&range_days=3650&interval=1d`;

// --- issuer API (raw) ----------------------------------------------------------------------

const decimalString = z.union([z.string(), z.number()]).nullish();

/** GET atoma.fi/api/vault/stats?vault_id=N. Only the fields we use; numbers come as strings. */
export const atomaStatsSchema = z.looseObject({
  vault_id: z.number(),
  vault_address: z.string(),
  total_assets: decimalString,
  total_supply: decimalString,
  nav_per_share: decimalString,
  high_water_mark: decimalString,
  apr: decimalString,
  points_apr: decimalString,
  total_points_value: decimalString,
  idle_funds: decimalString,
  depositors: z.number().nullish(),
  first_deposit_ts: z.string().nullish(),
  points_breakdown: z
    .array(
      z.looseObject({
        venue: z.string(),
        points: decimalString,
        usd_per_point: decimalString,
        value: decimalString,
      }),
    )
    .nullish(),
});

/** GET atoma.fi/api/vault/health?vault_id=N. */
export const atomaHealthSchema = z.looseObject({
  updated_at: z.string().nullish(),
  total_equity: decimalString,
  total_notional: decimalString,
  venues: z
    .array(z.looseObject({ venue: z.string(), equity: decimalString, margin_ratio: decimalString }))
    .nullish(),
});

/** GET atoma.fi/api/vault/performance: daily series, cumulative ratios since the first point. */
export const atomaPerformanceSchema = z.looseObject({
  points: z
    .array(
      z.looseObject({
        ts: z.string(),
        tvl: decimalString,
        share_price: decimalString,
        roi: decimalString,
        points_roi: decimalString,
        roi_with_points: decimalString,
      }),
    )
    .nullish(),
});

const toNum = (v: string | number | null | undefined): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const round = (v: number | null, dp: number) =>
  v === null ? null : Math.round(v * 10 ** dp) / 10 ** dp;

// --- snapshot ------------------------------------------------------------------------------

/** One day of Atoma's performance series. Ratios are cumulative since the first day of the series. */
export const atomaPerformancePointSchema = z.object({
  /** Day start, unix ms UTC. */
  t: z.number(),
  tvl: z.number().nullable(),
  sharePrice: z.number().nullable(),
  /** Cumulative trading return (net revenue, share price), ratio. */
  roi: z.number().nullable(),
  /** Cumulative value of venue points at Atoma's USD-per-point figures, as a ratio of TVL. */
  pointsRoi: z.number().nullable(),
  /** roi + pointsRoi as Atoma computes it. */
  roiWithPoints: z.number().nullable(),
});
export type AtomaPerformancePoint = z.infer<typeof atomaPerformancePointSchema>;

export const atomaIssuerSchema = z.object({
  /** Trading return as the issuer states it, ratio. Window not documented: a cross-check only. */
  apr: z.number().nullable(),
  /** Points value as an APR, at Atoma's own USD-per-point estimates. Never counted in a total. */
  pointsApr: z.number().nullable(),
  navPerShare: z.number().nullable(),
  totalAssets: z.number().nullable(),
  depositors: z.number().nullable(),
  firstDepositAt: z.string().nullable(),
  points: z.array(
    z.object({
      venue: z.string(),
      points: z.number().nullable(),
      usdPerPoint: z.number().nullable(),
      valueUsd: z.number().nullable(),
    }),
  ),
  health: z
    .object({
      updatedAt: z.string().nullable(),
      totalEquity: z.number().nullable(),
      totalNotional: z.number().nullable(),
      venues: z.array(
        z.object({
          venue: z.string(),
          equity: z.number().nullable(),
          marginRatio: z.number().nullable(),
        }),
      ),
    })
    .nullable(),
  statsUrl: z.string(),
  healthUrl: z.string(),
  /** Added later: absent on older snapshots. */
  totalPointsValue: z.number().nullish(),
  idleFunds: z.number().nullish(),
  /** Daily series since the first deposit, null when the call failed. Absent on older snapshots. */
  performance: z.array(atomaPerformancePointSchema).nullish(),
  performanceUrl: z.string().nullish(),
  performanceFetchedAt: z.string().nullish(),
});
export type AtomaIssuer = z.infer<typeof atomaIssuerSchema>;

export const atomaVaultSchema = z.object({
  slug: z.string(),
  apiId: z.number(),
  name: z.string(),
  symbol: z.string(),
  address: z.string(),
  chainId: z.number(),
  shareDecimals: z.number(),
  asset: z.object({ address: z.string(), symbol: z.string(), decimals: z.number() }),
  /** Asset units (USDC), decimal-adjusted. */
  totalAssets: z.number(),
  /** Shares, decimal-adjusted. */
  totalSupply: z.number(),
  /** USDC per share: convertToAssets(1e18 share units) / 1e12. */
  sharePrice: z.number(),
  sharePrice7dAgo: z.number().nullable(),
  sharePrice30dAgo: z.number().nullable(),
  /** Actual elapsed days between the two blocks, null without the older read. */
  window7dDays: z.number().nullable(),
  window30dDays: z.number().nullable(),
  apy7d: z.number().nullable(),
  apy30d: z.number().nullable(),
  apyDerivation: z.string(),
  highWaterMark: z.number().nullable(),
  /** Deposit cap in USDC, null when unset. */
  maxTotalAssets: z.number().nullable(),
  paused: z.boolean(),
  currentEpoch: z.number().nullable(),
  epochDurationSec: z.number().nullable(),
  /** Unix seconds of the operator's last NAV post. */
  lastNavUpdateAt: z.number().nullable(),
  performanceFee: z.number().nullable(),
  withdrawalFee: z.number().nullable(),
  issuer: atomaIssuerSchema.nullable(),
  /**
   * Daily series for the chart: share price, TVL and base return read on-chain (convertToAssets
   * and totalAssets at the last block of each UTC day, see atomaHistorySchema), points from
   * Atoma's API where it has that day. Absent on older snapshots, which carry the API series in
   * issuer.performance.
   */
  performance: z.array(atomaPerformancePointSchema).nullish(),
  /** First UTC day with shares outstanding, from the on-chain series. */
  firstDayOnChain: z.number().nullish(),
});
export type AtomaVault = z.infer<typeof atomaVaultSchema>;

export const atomaSnapshotSchema = z.object({
  fetchedAt: z.string(),
  chainId: z.number(),
  blockNumber: z.number(),
  blockTimestamp: z.number(),
  vaults: z.array(atomaVaultSchema),
});
export type AtomaSnapshot = z.infer<typeof atomaSnapshotSchema>;

/** Issuer stats + health payloads to the snapshot shape. Unparseable input gives null. */
export function parseAtomaIssuer(
  id: number,
  statsRaw: unknown,
  healthRaw: unknown,
  perfRaw?: unknown,
  perfFetchedAt?: string,
): AtomaIssuer | null {
  const stats = atomaStatsSchema.safeParse(statsRaw);
  if (!stats.success) return null;
  const s = stats.data;
  const h = atomaHealthSchema.safeParse(healthRaw);
  const perf = perfRaw === undefined ? null : atomaPerformanceSchema.safeParse(perfRaw);
  const series =
    perf?.success && perf.data.points
      ? perf.data.points.flatMap((p) => {
          const t = Date.parse(p.ts);
          return Number.isFinite(t)
            ? [
                {
                  t,
                  tvl: round(toNum(p.tvl), 0),
                  sharePrice: round(toNum(p.share_price), 6),
                  roi: round(toNum(p.roi), 6),
                  pointsRoi: round(toNum(p.points_roi), 6),
                  roiWithPoints: round(toNum(p.roi_with_points), 6),
                },
              ]
            : [];
        })
      : null;
  return {
    apr: toNum(s.apr),
    pointsApr: toNum(s.points_apr),
    navPerShare: toNum(s.nav_per_share),
    totalAssets: toNum(s.total_assets),
    depositors: s.depositors ?? null,
    firstDepositAt: s.first_deposit_ts ?? null,
    points: (s.points_breakdown ?? []).map((p) => ({
      venue: p.venue,
      points: toNum(p.points),
      usdPerPoint: toNum(p.usd_per_point),
      valueUsd: toNum(p.value),
    })),
    health: h.success
      ? {
          updatedAt: h.data.updated_at ?? null,
          totalEquity: toNum(h.data.total_equity),
          totalNotional: toNum(h.data.total_notional),
          venues: (h.data.venues ?? []).map((v) => ({
            venue: v.venue,
            equity: toNum(v.equity),
            marginRatio: toNum(v.margin_ratio),
          })),
        }
      : null,
    statsUrl: atomaStatsUrl(id),
    healthUrl: atomaHealthUrl(id),
    totalPointsValue: toNum(s.total_points_value),
    idleFunds: toNum(s.idle_funds),
    performance: series && series.length > 0 ? series : null,
    performanceUrl: atomaPerformanceUrl(id),
    performanceFetchedAt: series && series.length > 0 ? (perfFetchedAt ?? null) : null,
  };
}

/** Venue ids in Atoma's API to the names its docs use. Unknown ids pass through. */
export const ATOMA_VENUE_LABEL: Record<string, string> = {
  lighter: 'Lighter',
  lighter_rh: 'Lighter Robinhood',
  extended: 'Extended',
  nado: 'NADO',
  qfex: 'QFEX',
  xyz: 'trade[XYZ]',
  trade_xyz: 'trade[XYZ]',
  ondo: 'Ondo',
};
export const atomaVenueLabel = (id: string) => ATOMA_VENUE_LABEL[id] ?? id;

// --- on-chain daily history ------------------------------------------------------------------

const DAY_MS = 86_400_000;

/** One UTC day, read at the last block of that day. */
export const atomaDailyPointSchema = z.object({
  /** Day start, unix ms UTC. */
  t: z.number(),
  block: z.number(),
  /** Timestamp of that block, unix seconds. */
  blockTimestamp: z.number(),
  /** USDC per share: convertToAssets(1e18 share units) / 1e12. */
  sharePrice: z.number(),
  /** Vault totalAssets, USDC. */
  totalAssets: z.number(),
  /** Trailing 30-day share-price APY ending at this block, null before 30 days of history. */
  apy30d: z.number().nullable(),
});
export type AtomaDailyPoint = z.infer<typeof atomaDailyPointSchema>;

/** Source ATOMA_DAILY_SOURCE: the whole series per vault, grown by the indexer a day at a time. */
export const atomaDailySnapshotSchema = z.object({
  fetchedAt: z.string(),
  chainId: z.number(),
  vaults: z.array(
    z.object({
      slug: z.string(),
      address: z.string(),
      /** Block the contract's code first appears at. */
      deployedBlock: z.number().nullable(),
      points: z.array(atomaDailyPointSchema),
    }),
  ),
});
export type AtomaDailySnapshot = z.infer<typeof atomaDailySnapshotSchema>;

/**
 * 30-day APY at point `i` of a daily series: the share price 30 days of points earlier, annualised
 * from the two blocks' own timestamps. Null when the series does not reach back that far.
 */
export function dailyApy30d(
  points: { t: number; blockTimestamp: number; sharePrice: number }[],
  i: number,
): number | null {
  const p = points[i];
  if (!p) return null;
  const base = points.find((x) => x.t === p.t - 30 * DAY_MS);
  if (!base) return null;
  const apy = sharePriceApy(p.sharePrice, base.sharePrice, p.blockTimestamp - base.blockTimestamp);
  return apy === null ? null : round(apy, 6);
}

/**
 * The chart series: share price, TVL and cumulative base return (price over the first day's price)
 * from the chain; points return from Atoma's series for the same UTC day, null where it has none.
 * roiWithPoints is base plus points as plain addition.
 */
export function mergeAtomaPerformance(
  chain: AtomaDailyPoint[],
  api: AtomaPerformancePoint[] | null | undefined,
): AtomaPerformancePoint[] {
  const first = chain[0]?.sharePrice;
  if (!first) return [];
  const apiByDay = new Map((api ?? []).map((p) => [Math.floor(p.t / DAY_MS), p]));
  return chain.map((c) => {
    const roi = round(c.sharePrice / first - 1, 6);
    const a = apiByDay.get(Math.floor(c.t / DAY_MS));
    const pointsRoi = a?.pointsRoi ?? null;
    return {
      t: c.t,
      tvl: round(c.totalAssets, 0),
      sharePrice: round(c.sharePrice, 6),
      roi,
      pointsRoi,
      roiWithPoints: pointsRoi === null || roi === null ? null : round(roi + pointsRoi, 6),
    };
  });
}
