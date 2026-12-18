import { describe, expect, test } from 'bun:test';
import { DAY_MS } from './history';
import {
  historyCoveredFrom,
  onchainSeriesCovers,
  toUpshiftOnchain,
  upshiftFamilyOf,
  upshiftFees,
  upshiftSharePrice,
} from './upshift-onchain';

// sentUSD on Ethereum, read 2026-12-18 (TokenizedVault 0x4eac…).
const sentUsd = {
  lpTokenAddress: '0xe8aA1A9eC6b9BC455D8f33E4BDC685dedFf82407',
  asset: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
  getSharePrice: 1_060_375n,
  getTotalAssets: 120_773_257_729_695n,
  totalSupply: 113_898_000_000_000n,
  shareDecimals: 6,
  shareSymbol: 'sentUSD',
  assetDecimals: 6,
  assetSymbol: 'USDC',
  assetsUpdatedOn: 1_797_508_043n,
  depositCap: 1_000_000_000_000_000n,
  maxDepositAmount: 100_000_000_000_000n,
  maxWithdrawalAmount: 100_000_000_000_000n,
  depositsPaused: false,
  withdrawalsPaused: false,
  lagDuration: 259_200n,
  managementFeePercent: 50n,
  performanceFeeRate: 200_000n,
  withdrawalFee: 0n,
  instantRedemptionFee: 20n,
};
const ctx = {
  vault: '0x74ad2f789ed583dbd141bbdafc673fe1f033718b',
  chainId: 1,
  implementation: '0x4eac314be8fec32bfe8f7189040b64e050e801ab',
  block: 26_660_000,
  blockAt: '2026-12-18T14:00:00.000Z',
  assetUsd: { price: 0.9971, source: 'Chainlink USDC/ETH × ETH/USD on Ethereum', at: 'x' },
  history: [] as [number, number][],
  historyGaps: [],
  historyFrom: null,
};

describe('upshift on-chain reads', () => {
  test('family: a share token address means a tokenized vault', () => {
    expect(upshiftFamilyOf({ lpTokenAddress: '0x1' })).toBe('tokenized-vault');
    expect(upshiftFamilyOf({ convertToAssets: 1n })).toBe('lending-pool');
    expect(upshiftFamilyOf({})).toBeNull();
  });

  test('fees: basis points a year, performance in millionths', () => {
    expect(upshiftFees('tokenized-vault', sentUsd)).toEqual({
      management: 0.005,
      performance: 0.2,
      withdrawal: 0,
      instantRedemption: 0.002,
    });
    // A lending pool has no performance fee getter of this unit.
    expect(upshiftFees('lending-pool', { managementFeePercent: 100n })?.performance).toBeNull();
  });

  test('share price: total assets over supply for a tokenized vault, else its getter', () => {
    const p = upshiftSharePrice('tokenized-vault', sentUsd, 6, 6)!;
    expect(p).toBeCloseTo(120_773_257.729695 / 113_898_000, 9);
    // Ten significant digits: last-wei noise in the totals is not a price move.
    expect(
      upshiftSharePrice(
        'tokenized-vault',
        { ...sentUsd, getTotalAssets: sentUsd.getTotalAssets! + 1n },
        6,
        6,
      ),
    ).toBe(p);
    expect(upshiftSharePrice('tokenized-vault', { getSharePrice: 1_060_375n }, 6, 6)).toBe(
      1.060375,
    );
    // Lending pool: convertToAssets of 10^(decimals + 6) shares.
    expect(
      upshiftSharePrice('lending-pool', { convertToAssets: 1_077_347_310_187n }, 6, 6),
    ).toBeCloseTo(1.077347310187, 9);
  });

  test('the same totals always give the same price (no float noise)', () => {
    const r = {
      getTotalAssets: 1_079_471_020_634_686_599_793_863n,
      totalSupply: 1_401_593n * 10n ** 18n,
    };
    expect(upshiftSharePrice('tokenized-vault', r, 18, 18)).toBe(
      upshiftSharePrice('tokenized-vault', { ...r }, 18, 18),
    );
  });

  test('a verified implementation gives fees, TVL is total assets times the USD price', () => {
    const o = toUpshiftOnchain('tokenized-vault', sentUsd, ctx);
    expect(o.implementationVerified).toBe(true);
    expect(o.fees?.management).toBe(0.005);
    expect(o.tvlUsd).toBeCloseTo(120_773_257.729695 * 0.9971, 2);
    expect(o.shareToken).toBe('0xe8aa1a9ec6b9bc455d8f33e4bdc685dedff82407');
    expect(o.lagSeconds).toBe(259_200);
    expect(o.navUpdatedAt).toBe('2026-12-17T11:47:23.000Z');
    expect(o.errors).toEqual([]);
  });

  test('an unknown implementation keeps price and totals but no fees', () => {
    const o = toUpshiftOnchain('tokenized-vault', sentUsd, { ...ctx, implementation: '0xabc' });
    expect(o.implementationVerified).toBe(false);
    expect(o.fees).toBeNull();
    expect(o.sharePrice).not.toBeNull();
  });

  test('a getter that disagrees with the totals is not used', () => {
    const o = toUpshiftOnchain('tokenized-vault', { ...sentUsd, getSharePrice: 2_000_000n }, ctx);
    expect(o.sharePrice).toBeNull();
    expect(o.tvlUsd).toBeNull();
    expect(o.errors.join()).toContain('differ');
  });

  test('no USD price: no TVL, the amounts stay', () => {
    const o = toUpshiftOnchain('tokenized-vault', sentUsd, { ...ctx, assetUsd: null });
    expect(o.tvlUsd).toBeNull();
    expect(o.totalAssets).toBeCloseTo(120_773_257.729695, 4);
  });

  test('a paused vault is a fact, not an error', () => {
    const o = toUpshiftOnchain('tokenized-vault', { ...sentUsd, depositsPaused: true }, ctx);
    expect(o.depositsPaused).toBe(true);
    expect(o.errors).toEqual([]);
  });
});

describe('history coverage', () => {
  const today = Date.UTC(2026, 11, 18);
  const days = (n: number) => new Set(Array.from({ length: n }, (_, i) => today - i * DAY_MS));

  test('an unbroken run back from today', () => {
    expect(historyCoveredFrom(days(31), new Set(), today, null, 120)).toBe(today - 30 * DAY_MS);
    // A hole stops the run.
    const have = days(31);
    have.delete(today - 5 * DAY_MS);
    expect(historyCoveredFrom(have, new Set(), today, null, 120)).toBe(today - 4 * DAY_MS);
    // Today not read: nothing covered.
    expect(historyCoveredFrom(new Set(), new Set(), today, null, 120)).toBeNull();
  });

  test('gaps and days before the start count as read', () => {
    const start = today - 3 * DAY_MS;
    const from = historyCoveredFrom(days(4), new Set(), today, start, 120);
    expect(from).toBe(today - 120 * DAY_MS);
    expect(historyCoveredFrom(days(2), new Set([today - 2 * DAY_MS]), today, null, 120)).toBe(
      today - 2 * DAY_MS,
    );
  });

  test('a series covers a window when it reaches back to its start', () => {
    const at = today + 14 * 3_600_000;
    expect(onchainSeriesCovers({ historyFrom: today - 30 * DAY_MS }, 30, at)).toBe(true);
    expect(onchainSeriesCovers({ historyFrom: today - 29 * DAY_MS }, 30, at)).toBe(false);
    expect(onchainSeriesCovers({ historyFrom: today - 29 * DAY_MS }, 7, at)).toBe(true);
    expect(onchainSeriesCovers(null, 7, at)).toBe(false);
  });
});
