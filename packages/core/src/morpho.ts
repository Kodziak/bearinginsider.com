import { z } from 'zod';

/**
 * Morpho Blue AdaptiveCurveIRM, as the Morpho Read API reports it.
 *
 * Facts and where they come from (checked 2026-12-04):
 * - Target utilization 90% and curve steepness 4: Morpho docs (learn/concepts/blue/irm) and
 *   `borrowRateView` called on both allow-listed IRMs below. Holding rateAtTarget fixed, the rate is
 *   x0.25 at 0% utilization, x1 at 90%, x2.5 at 95% and x4 at 100%. The IRM does not expose these
 *   as public getters, so the on-chain evidence is behavioural, not a constant read.
 * - APY = exp(ratePerSecond x 31,536,000) - 1. Supply rate = borrow rate x utilization x (1 - fee),
 *   compounded after scaling (Morpho docs, "Supply APY Calculation").
 * - rateAtTarget is the per-second rate at 90% utilization, in WAD (1e18). It drifts with
 *   utilization over time, so a curve is only valid for the rateAtTarget it was drawn with.
 */
export const TARGET_UTILIZATION = 0.9;
export const CURVE_STEEPNESS = 4;
export const SECONDS_PER_YEAR = 31_536_000;

/**
 * IRM contracts verified to follow the curve above. Anything else gets no curve.
 * Add an entry only after calling `borrowRateView` on it and checking x0.25 / x1 / x2.5 / x4.
 */
export const ADAPTIVE_CURVE_IRMS: Readonly<Record<number, readonly string[]>> = {
  1: ['0x870ac11d48b15db9a138cf899d20f13f79ba00bc'],
  143: ['0x09475a3d6ea8c314c592b1a3799bde044e2f400f'],
};

export function isAdaptiveCurveIrm(chainId: number, irm: string): boolean {
  return ADAPTIVE_CURVE_IRMS[chainId]?.includes(irm.toLowerCase()) ?? false;
}

/** WAD string (1e18 = 1) to a plain number. Precision loss past 2^53 is irrelevant for rates. */
export function wadToNumber(wad: string | number | bigint): number {
  return Number(wad) / 1e18;
}

const clamp01 = (u: number) => Math.min(1, Math.max(0, u));

/**
 * Borrow rate per second at a utilization, for a market whose rate at target is `rateAtTarget`
 * (per second, as a plain number: WAD / 1e18).
 */
export function borrowRateAt(utilization: number, rateAtTarget: number): number {
  const u = clamp01(utilization);
  const err =
    u > TARGET_UTILIZATION
      ? (u - TARGET_UTILIZATION) / (1 - TARGET_UTILIZATION)
      : (u - TARGET_UTILIZATION) / TARGET_UTILIZATION;
  const coeff = err < 0 ? 1 - 1 / CURVE_STEEPNESS : CURVE_STEEPNESS - 1;
  return (coeff * err + 1) * rateAtTarget;
}

/** Supply rate per second: borrow rate x utilization x (1 - fee). `fee` is a ratio (0.1 = 10%). */
export function supplyRateAt(utilization: number, rateAtTarget: number, fee: number): number {
  return borrowRateAt(utilization, rateAtTarget) * clamp01(utilization) * (1 - fee);
}

/** Compound a per-second rate over a year, the way Morpho reports APY. */
export function rateToApy(ratePerSecond: number): number {
  return Math.expm1(ratePerSecond * SECONDS_PER_YEAR);
}

export const borrowApyAt = (utilization: number, rateAtTarget: number) =>
  rateToApy(borrowRateAt(utilization, rateAtTarget));

export const supplyApyAt = (utilization: number, rateAtTarget: number, fee: number) =>
  rateToApy(supplyRateAt(utilization, rateAtTarget, fee));

export interface CurvePoint {
  utilization: number;
  borrowApy: number;
  supplyApy: number;
}

/** Evenly spaced samples from 0 to 100%, always including the 90% kink exactly. */
export function curveSamples(rateAtTarget: number, fee: number, steps = 200): CurvePoint[] {
  const us = new Set<number>([TARGET_UTILIZATION]);
  for (let i = 0; i <= steps; i++) us.add(i / steps);
  return [...us]
    .toSorted((a, b) => a - b)
    .map((utilization) => ({
      utilization,
      borrowApy: borrowApyAt(utilization, rateAtTarget),
      supplyApy: supplyApyAt(utilization, rateAtTarget, fee),
    }));
}

/**
 * Snapshot payloads, as the indexer stores them in api_snapshots (source 'morpho' and
 * 'morpho:history'). Field names inside `config`, `state` and the like are the Read API's own
 * (https://api.morpho.org/v0, OpenAPI at https://docs.morpho.org/openapi.json).
 */
const str = z.string();
const intLike = z.union([z.number(), z.string()]);

export const morphoChainSchema = z.looseObject({
  chain_id: z.number(),
  name: str,
  last_indexed_block: intLike.nullish(),
});
export const morphoChainsResponseSchema = z.looseObject({ data: z.array(morphoChainSchema) });

export const morphoMarketConfigSchema = z.looseObject({
  chain_id: z.number(),
  market_id: str,
  loan_token: str,
  collateral_token: str,
  oracle_address: str,
  irm_address: str,
  lltv_wad: str,
  creation_block_number: intLike.optional(),
  creation_timestamp: z.number().optional(),
});
export const morphoMarketListSchema = z.looseObject({
  data: z.array(morphoMarketConfigSchema),
  cursor: z.string().nullish(),
});

export const morphoMarketStateSchema = z.looseObject({
  chain_id: z.number(),
  market_id: str,
  last_indexed_block: intLike,
  last_accrual_timestamp: z.number(),
  total_supply_assets: str,
  total_borrow_assets: str,
  fee_wad: str,
  rate_at_target_per_second_wad: str,
});
export const morphoMarketStateResponseSchema = z.looseObject({ data: morphoMarketStateSchema });

export const morphoLiquiditySchema = z.looseObject({
  market_liquidity: str,
  reallocatable_liquidity: str,
  last_indexed_block: intLike.optional(),
});
export const morphoLiquidityResponseSchema = z.looseObject({ data: morphoLiquiditySchema });

export const morphoTokenSchema = z.looseObject({
  chain_id: z.number(),
  address: str,
  symbol: str.nullable(),
  name: str.nullable().optional(),
  decimals: z.number(),
  tags: z.array(str).nullish(),
});
export const morphoTokenResponseSchema = z.looseObject({ data: morphoTokenSchema });

export const morphoPriceSchema = z.looseObject({
  address: str,
  price: z.number().nullable(),
  timestamp: intLike.nullish(),
  provider: str.nullish(),
});
export const morphoPriceResponseSchema = z.looseObject({ data: morphoPriceSchema });

export const morphoApyHistoryResponseSchema = z.looseObject({
  data: z.array(
    z.looseObject({ timestamp: z.number(), borrow_apy: z.number(), supply_apy: z.number() }),
  ),
});
export const morphoStateHistoryResponseSchema = z.looseObject({
  data: z.array(
    z.looseObject({
      timestamp: z.number(),
      total_supply_assets: str,
      total_borrow_assets: str,
    }),
  ),
});

export const morphoSnapshotSchema = z.looseObject({
  source: z.literal('morpho-read-api'),
  baseUrl: str,
  fetchedAt: str,
  chains: z.array(morphoChainSchema),
  markets: z.array(
    z.looseObject({
      config: morphoMarketConfigSchema,
      state: morphoMarketStateSchema,
      liquidity: morphoLiquiditySchema.nullable(),
    }),
  ),
  /** Keyed `${chainId}:${lowercase address}`. */
  tokens: z.record(
    str,
    z.looseObject({
      meta: morphoTokenSchema.nullable(),
      price: morphoPriceSchema.nullable(),
    }),
  ),
});
export type MorphoSnapshot = z.infer<typeof morphoSnapshotSchema>;

export const morphoHistorySnapshotSchema = z.looseObject({
  source: z.literal('morpho-read-api'),
  fetchedAt: str,
  lookback: str,
  /** What the APY fields average over. The Read API derives it from the lookback. */
  apyWindow: str,
  markets: z.array(
    z.looseObject({
      chain_id: z.number(),
      market_id: str,
      points: z.array(
        z.looseObject({
          timestamp: z.number(),
          total_supply_assets: str,
          total_borrow_assets: str,
          /** Null when the API had no APY point for this hour. */
          borrow_apy: z.number().nullable(),
          supply_apy: z.number().nullable(),
        }),
      ),
    }),
  ),
});
export type MorphoHistorySnapshot = z.infer<typeof morphoHistorySnapshotSchema>;
