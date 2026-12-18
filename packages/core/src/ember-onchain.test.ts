import { describe, expect, test } from 'bun:test';
import {
  EMBER_SUI_PACKAGE,
  emberCapUsed,
  emberOnchainFee,
  emberPriceKeys,
  emberPriceOfRate,
  toEmberChainOnchain,
  toEmberSuiOnchain,
} from './ember-onchain';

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

  test('the validator gives the redemption fee in 1e18 and the deposit allow-list', () => {
    const c = toEmberChainOnchain(
      {
        ...pplus,
        withdrawalFee: [1_000_000_000_000_000n, 0n, 0n],
        depositAllowListCount: 3n,
      },
      ctx,
    );
    expect(c.redemptionFee).toBe(0.001);
    expect(c.earlyRedemptionFee).toBeNull();
    expect(c.depositAllowList).toBe(true);
    const early = toEmberChainOnchain(
      { ...pplus, withdrawalFee: [0n, 5_000_000_000_000_000n, 604_800_000n] },
      ctx,
    );
    expect(early.earlyRedemptionFee).toEqual({ fee: 0.005, withinMs: 604_800_000 });
    // Units known only from the verified source.
    expect(
      toEmberChainOnchain(
        { ...pplus, withdrawalFee: [1n, 0n, 0n] },
        { ...ctx, implementation: '0x1' },
      ).redemptionFee,
    ).toBeNull();
  });
});

// PPLUS on Sui, vault object 0x33b4…ea53 read 2026-12-18 (checkpoint 357,374,226).
const suiPplus = {
  paused: false,
  rate: { value: '960436960', last_updated_at: '1797608253993' },
  fee_percentage: '0',
  max_tvl: '20000000000000',
  receipt_token_treasury_cap: { total_supply: { value: '6960836903545' } },
};
const suiCtx = {
  implementation: EMBER_SUI_PACKAGE,
  coinDecimals: 6,
  receiptDecimals: 6,
  checkpoint: 357_374_226,
  checkpointAt: '2026-12-18T17:39:25.094Z',
  assetUsd: { price: 0.9998, source: 'Chainlink USDC/USD on Ethereum', at: 'x' },
};

describe('ember sui vault objects', () => {
  test('supply ÷ rate in 1e9, cap, fees', () => {
    const c = toEmberSuiOnchain(
      suiPplus,
      { permanent_fee_percentage: '1000000', time_based_fee_percentage: '0' },
      suiCtx,
    );
    expect(c.sharePrice).toBeCloseTo(1.04119275, 7);
    // Ember's API gave 7,247,572.920918 USDC for this chain at the same supply.
    expect(c.totalAssets).toBeCloseTo(7_247_572.92, 1);
    expect(c.cap).toBe(20_000_000);
    expect(c.managementFee).toBe(0);
    expect(c.redemptionFee).toBe(0.001);
    expect(c.tvlUsd).toBeCloseTo(7_247_572.92 * 0.9998, 0);
    expect(c.block).toBe(357_374_226);
    expect(c.errors).toEqual([]);
  });

  test('no withdrawal_fee field: no redemption fee read', () => {
    expect(toEmberSuiOnchain(suiPplus, null, suiCtx).redemptionFee).toBeNull();
  });

  test('missing decimals give no amounts', () => {
    const c = toEmberSuiOnchain(suiPplus, null, { ...suiCtx, coinDecimals: undefined });
    expect(c.totalAssets).toBeNull();
    expect(c.errors).toContain('coin decimals not read');
  });

  test('Sui and Base USDC take the Ethereum USDC price', () => {
    expect(
      emberPriceKeys(
        784,
        '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC',
      ).at(-1),
    ).toBe('1:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48');
    expect(emberPriceKeys(784, '0x2::sui::SUI')).toEqual(['784:0x2::sui::sui']);
  });

  test('a vault fee is on-chain only when every open chain was read and agrees', () => {
    const read = toEmberSuiOnchain(suiPplus, { permanent_fee_percentage: '1000000' }, suiCtx);
    const pick = (c: { redemptionFee?: number | null }) => c.redemptionFee;
    expect(
      emberOnchainFee(
        [
          { status: 'active', onchain: read },
          { status: 'active', onchain: read },
        ],
        pick,
      ),
    ).toBe(0.001);
    expect(
      emberOnchainFee(
        [
          { status: 'active', onchain: read },
          { status: 'active', onchain: null },
        ],
        pick,
      ),
    ).toBeNull();
    expect(
      emberOnchainFee(
        [
          { status: 'active', onchain: read },
          { status: 'paused', onchain: null },
        ],
        pick,
      ),
    ).toBe(0.001);
  });
});
