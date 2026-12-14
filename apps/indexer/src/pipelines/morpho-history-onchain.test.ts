import { describe, expect, test } from 'bun:test';
import { hoursToRead, mergePoint, pointOf } from './morpho-history-onchain';
import type { MarketState } from './morpho-onchain';

const H = 3_600;
const YEAR = 365 * 86_400;
const ETH_CURVE_IRM = '0x870ac11d48b15db9a138cf899d20f13f79ba00bc';

const state = (borrow: bigint, lastUpdate = 1_000_000n): MarketState => ({
  totalSupplyAssets: 1_000_000n,
  totalSupplyShares: 1_000_000n * 10n ** 6n,
  totalBorrowAssets: borrow,
  totalBorrowShares: borrow * 10n ** 6n,
  lastUpdate,
  fee: 0n,
});

describe('hours to read', () => {
  test('first run backfills 168 whole hours ending at the current hour', () => {
    const now = 1_000 * H + 1_234;
    const hs = hoursToRead(null, now);
    expect(hs.length).toBe(168);
    expect(hs.at(-1)).toBe(1_000 * H);
    expect(hs.every((t) => t % H === 0)).toBe(true);
  });
  test('later runs read only the hours after the newest sample', () => {
    expect(hoursToRead(998 * H + 13, 1_000 * H + 5)).toEqual([999 * H, 1_000 * H]);
    expect(hoursToRead(999 * H - 13, 1_000 * H + 5)).toEqual([1_000 * H]);
    expect(hoursToRead(1_000 * H - 1, 1_000 * H + 5)).toEqual([]);
    expect(hoursToRead(1_000 * H + 1, 1_000 * H + 5)).toEqual([]);
  });
});

describe('hourly sample', () => {
  const rate = BigInt(Math.round((0.04 / YEAR) * 1e18));
  test('at 90% utilization the borrow APY is the rate at target', () => {
    const p = pointOf({ chainId: 1, irm: ETH_CURVE_IRM }, state(900_000n), rate, 1_000_000);
    expect(p.borrow_apy!).toBeCloseTo(Math.expm1(0.04), 6);
    expect(p.supply_apy!).toBeCloseTo(Math.expm1(0.04 * 0.9), 6);
  });
  test('accrues totals to the block time', () => {
    const p = pointOf(
      { chainId: 1, irm: ETH_CURVE_IRM },
      state(900_000n),
      rate,
      1_000_000 + YEAR / 12,
    );
    expect(BigInt(p.total_borrow_assets)).toBeGreaterThan(900_000n);
  });
  test('no APY for an unverified rate model or an empty market', () => {
    const other = pointOf(
      { chainId: 1, irm: '0x' + '1'.repeat(40) },
      state(900_000n),
      rate,
      1_000_000,
    );
    expect(other.borrow_apy).toBeNull();
    expect(other.total_borrow_assets).toBe('900000');
    const empty = { ...state(0n), totalSupplyAssets: 0n };
    expect(
      pointOf({ chainId: 1, irm: ETH_CURVE_IRM }, empty, rate, 1_000_000).borrow_apy,
    ).toBeNull();
  });
});

test('merge keeps time order and replaces a repeated timestamp', () => {
  const p = (timestamp: number, borrow_apy: number) => ({
    timestamp,
    total_supply_assets: '1',
    total_borrow_assets: '0',
    borrow_apy,
    supply_apy: 0,
  });
  const out = mergePoint(mergePoint([p(1, 1), p(3, 3)], p(2, 2)), p(3, 9));
  expect(out.map((x) => [x.timestamp, x.borrow_apy])).toEqual([
    [1, 1],
    [2, 2],
    [3, 9],
  ]);
});
