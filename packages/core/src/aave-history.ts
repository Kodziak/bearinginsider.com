import { rayAprToApy } from './aave';
import { unitsToNumber } from './morpho-vaults';

/** One stored point of a reserve's history (a row of aave_reserve_samples minus its key). */
export interface AaveReserveSampleValues {
  supplied: number;
  borrowed: number;
  supplyApy: number;
  borrowApy: number;
  priceUsd: number | null;
  utilization: number;
}

export interface RawReserveSample {
  decimals: number;
  totalAToken: bigint;
  totalVariableDebt: bigint;
  liquidityRate: bigint;
  variableBorrowRate: bigint;
  /** Oracle price in base-currency units, null when the oracle call failed. */
  priceRaw: bigint | null;
  baseCurrencyUnit: bigint | null;
}

/** Raw on-chain reads of one reserve at one block to the numbers we store. */
export function buildReserveSample(raw: RawReserveSample): AaveReserveSampleValues {
  const supplied = unitsToNumber(raw.totalAToken, raw.decimals);
  const borrowed = unitsToNumber(raw.totalVariableDebt, raw.decimals);
  const priceUsd =
    raw.priceRaw !== null && raw.baseCurrencyUnit !== null && raw.baseCurrencyUnit > 0n
      ? Number(raw.priceRaw) / Number(raw.baseCurrencyUnit)
      : null;
  return {
    supplied,
    borrowed,
    supplyApy: rayAprToApy(raw.liquidityRate),
    borrowApy: rayAprToApy(raw.variableBorrowRate),
    priceUsd: priceUsd !== null && Number.isFinite(priceUsd) ? priceUsd : null,
    utilization: supplied > 0 ? Math.min(borrowed / supplied, 1) : 0,
  };
}

const HOUR_S = 3_600;
const DAY_S = 86_400;

/** Unix seconds truncated to the UTC hour / day. */
export const floorToHour = (ts: number): number => ts - (((ts % HOUR_S) + HOUR_S) % HOUR_S);
export const floorToDay = (ts: number): number => ts - (((ts % DAY_S) + DAY_S) % DAY_S);

/**
 * Highest block in [lo, hi] whose timestamp is <= target (lo when even lo is later). Needs
 * non-decreasing timestamps. With a `guess` it gallops outwards from there in doubling steps
 * before bisecting, so a good estimate (previous day's block plus 86400 blocks) costs ~10
 * lookups instead of ~25.
 */
export async function lastBlockAtOrBefore(
  target: number,
  timestampOf: (block: bigint) => Promise<number>,
  lo: bigint,
  hi: bigint,
  guess?: bigint,
): Promise<bigint> {
  if (hi <= lo) return lo;
  if (guess !== undefined) {
    let g = guess < lo ? lo : guess > hi ? hi : guess;
    if ((await timestampOf(g)) <= target) {
      // g is a valid floor; gallop up to find a block past target.
      let step = 256n;
      lo = g;
      while (g < hi) {
        const next = g + step > hi ? hi : g + step;
        if ((await timestampOf(next)) > target) {
          hi = next;
          break;
        }
        lo = next;
        g = next;
        step *= 2n;
      }
      if (g >= hi && lo === hi) return hi;
    } else {
      let step = 256n;
      hi = g;
      while (g > lo) {
        const next = g - step < lo ? lo : g - step;
        if ((await timestampOf(next)) <= target) {
          lo = next;
          break;
        }
        hi = next;
        g = next;
        step *= 2n;
      }
    }
  }
  // Invariant: ts(lo) <= target (or lo is the floor), ts(hi) > target or hi is the ceiling.
  if ((await timestampOf(hi)) <= target) return hi;
  while (hi - lo > 1n) {
    const mid = (lo + hi) / 2n;
    if ((await timestampOf(mid)) <= target) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Lowest block in [lo, hi] for which `test` holds, given it is monotone (false..false true..true). */
export async function firstBlockWhere(
  test: (block: bigint) => Promise<boolean>,
  lo: bigint,
  hi: bigint,
): Promise<bigint> {
  while (lo < hi) {
    const mid = (lo + hi) / 2n;
    if (await test(mid)) hi = mid;
    else lo = mid + 1n;
  }
  return lo;
}
