import { describe, expect, test } from 'bun:test';
import { emberCapUsed, emberPriceOfRate, toEmberChainOnchain } from './ember-onchain';

// PPLUS on Ethereum, read 2026-12-18 (EmberVault 0xd0ac…).
const pplus = {
  asset: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  assetDecimals: 6,
  shareDecimals: 6,
  totalSupply: 34_518_702_739_112n,
  totalAssets: 35_935_501_835_715n,
  rate: 960_573_833_000_000_000n,
  rateUpdatedAtMs: 1_797_520_139_000n,
  maxTVL: 100_000_000_000_000n,
  netBridgedOutShares: 0n,
  pause: [false, false, false] as const,
  withdrawAllowList: true,
  platformFeePercentage: 2_500_000_000_000_000n,
};
const ctx = {
  chainId: 1,
  implementation: '0xd0ac2cd802604702df874bc45aee88e8884b896d',
  block: 26_660_000,
  blockAt: '2026-12-18T14:00:00.000Z',
  assetUsd: { price: 0.9971, source: 'Chainlink USDC/ETH × ETH/USD on Ethereum', at: 'x' },
};

describe('ember on-chain reads', () => {
  test('share price is 1e18 / rate', () => {
    expect(emberPriceOfRate(960_573_833_000_000_000n)).toBeCloseTo(1.0410443899735, 12);
    // eTPLUS: about 940 USDC a share.
    expect(emberPriceOfRate(1_063_943_000_000_000n)).toBeCloseTo(939.899976, 5);
    expect(emberPriceOfRate(0n)).toBeNull();
  });

  test('a chain read: amounts, cap, pauses, fee and TVL', () => {
    const c = toEmberChainOnchain(pplus, ctx);
    expect(c.totalAssets).toBeCloseTo(35_935_501.835715, 5);
    expect(c.cap).toBe(100_000_000);
    expect(c.priceSetAt).toBe('2026-12-17T15:08:59.000Z');
    expect(c.managementFee).toBe(0.0025);
    expect(c.tvlUsd).toBeCloseTo(35_935_501.835715 * 0.9971, 2);
    expect(c.withdrawAllowList).toBe(true);
    expect(c.errors).toEqual([]);
  });

  test('an unverified implementation gives no fee figure', () => {
    expect(toEmberChainOnchain(pplus, { ...ctx, implementation: '0x1' }).managementFee).toBeNull();
  });

  test('the cap counts shares bridged out, as the contract does', () => {
    // pALPHA on Ethereum: paused, with shares bridged out to Pharos.
    const c = toEmberChainOnchain(
      {
        ...pplus,
        totalSupply: 1_223_134_723_204n,
        totalAssets: 1_328_426_261_619n,
        rate: 920_739_644_000_000_000n,
        netBridgedOutShares: 1_229_683_474_827n,
        pause: [true, true, false],
      },
      ctx,
    );
    expect(c.depositsPaused).toBe(true);
    expect(emberCapUsed(c)).toBeCloseTo((1_223_134.723204 + 1_229_683.474827) / 0.920739644, 2);
  });
});
