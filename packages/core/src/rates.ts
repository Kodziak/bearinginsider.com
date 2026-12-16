/**
 * The arithmetic the browser needs, as `@bearing/core/rates`. Client components import from here:
 * the package's index also carries the schemas (zod) and the incident texts, about 90 KB of
 * compressed JavaScript. Nothing in this file may import a module that uses zod.
 */
export * from './leverage';
export { compareToBenchmark, type YieldVsBenchmark } from './benchmark';
export { apy, type Apy } from './returns';

/** Utilization the Morpho AdaptiveCurveIRM steers to (see morpho.ts). */
export const TARGET_UTILIZATION = 0.9;

/**
 * Tydro's INK APY calculator (app.tydro.com, read from its bundle 2026-12-04): one TydroInkPoint
 * is valued as one INK, FDV = INK price x 1e9 supply, APR = points per $1,000 a day x price x
 * 365 / 1000, then compounded daily. A hypothetical for a user-entered valuation, never a yield.
 */
export const INK_TOTAL_SUPPLY = 1e9;

export function impliedPointsApy(
  points: { perDay: number; tvlUsd: number | null },
  fdvUsd: number,
): number | null {
  if (!points.tvlUsd || points.tvlUsd <= 0 || !(fdvUsd > 0)) return null;
  const price = fdvUsd / INK_TOTAL_SUPPLY;
  const apr = ((points.perDay / points.tvlUsd) * 1000 * price * 365) / 1000;
  return (1 + apr / 365) ** 365 - 1;
}
