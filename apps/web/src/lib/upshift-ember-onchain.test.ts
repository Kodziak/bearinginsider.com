import { describe, expect, mock, test } from 'bun:test';
import type { EmberVault, UpshiftOnchain, UpshiftVault } from '@bearing/core';

// data.ts is server-only; the summary builders under test need none of it.
mock.module('server-only', () => ({}));
const { emberSummary, upshiftSummary } = await import('./data');

const DAY = 86_400_000;
const today = Date.UTC(2026, 11, 18);
const head = today + 14 * 3_600_000;
const fetchedAt = new Date(head + 60_000).toISOString();
/** Daily points at the last block before each 00:00, growing at `apy` a year. */
const series = (days: number, apy: number, from = 1): [number, number][] =>
  Array.from({ length: days }, (_, i) => {
    const t = today - (days - 1 - i) * DAY - 12_000;
    return [t, from * (1 + apy) ** ((t - (today - 40 * DAY)) / (365 * DAY))];
  });

const onchain = (o: Partial<UpshiftOnchain> = {}): UpshiftOnchain => {
  const history = o.history ?? series(41, 0.06);
  return {
    family: 'tokenized-vault',
    implementation: null,
    implementationVerified: true,
    block: 1,
    blockAt: new Date(head).toISOString(),
    shareToken: '0x1',
    shareSymbol: 'x',
    shareDecimals: 6,
    asset: { address: '0x2', symbol: 'USDC', decimals: 6 },
    totalAssets: 2_000_000,
    totalSupply: 1_900_000,
    sharePrice: history.at(-1)![1] * (1 + 0.06) ** (14 / 24 / 365),
    navUpdatedAt: null,
    assetUsd: { price: 0.999, source: 'Chainlink USDC/ETH × ETH/USD on Ethereum', at: fetchedAt },
    tvlUsd: 1_998_000,
    depositCap: null,
    maxSupply: null,
    maxDeposit: null,
    maxWithdrawal: null,
    depositsPaused: false,
    withdrawalsPaused: false,
    lagSeconds: 259_200,
    fees: null,
    history,
    historyGaps: [],
    historyFrom: today - 40 * DAY,
    errors: [],
    ...o,
  };
};

const upshift = (o: UpshiftOnchain | null, horizon: number | null = 30): UpshiftVault => ({
  chainId: 1,
  kind: 'evm',
  address: '0x74ad2f789ed583dbd141bbdafc673fe1f033718b',
  name: 'Sentora USD',
  receiptSymbol: 'sentUSD',
  description: null,
  publicType: 'DeFi Yield',
  logoUrl: null,
  strategists: ['Sentora'],
  depositSymbol: null,
  tvlUsd: 2_100_000,
  asOf: null,
  startDate: '2026-01-01',
  apySimple: { d1: 0.07, d7: 0.07, d30: 0.07 },
  apyCompound: { d1: 0.07, d7: 0.07, d30: 0.07 },
  defaultHorizonDays: horizon,
  netApy: 0.07,
  netApyWindowDays: 30,
  netApyBasis: 'compound',
  netApyWindowStated: true,
  reportedApy: null,
  campaignTopUpApy: null,
  rewards: [],
  requiresKyc: false,
  withdrawalMarginSec: null,
  instantRedeem: null,
  feesRaw: { weeklyPerformanceFeeBps: null, managementFee: null, waived: null },
  detailUrl: 'https://api.upshift.finance/v1/tokenized_vaults/0x74ad',
  onchain: o,
});

describe('Upshift on-chain', () => {
  test('TVL and APY from the contract once 30 days are stored', () => {
    const v = upshiftSummary(upshift(onchain()), fetchedAt);
    expect(v.tvlUsd).toBe(1_998_000);
    expect(v.apySource).toBe('share-price-30d');
    expect(v.netApy).toBeCloseTo(0.06, 3);
    expect(v.dataSource).toBe('on-chain');
    expect(v.fieldSources).toEqual({ tvl: ['on-chain'], price: 'on-chain' });
    expect(v.yield?.basis).toContain('read on-chain once a day');
  });

  test('a 7-day default window gives the 7-day figure', () => {
    const v = upshiftSummary(upshift(onchain(), 7), fetchedAt);
    expect(v.apySource).toBe('share-price-7d');
    expect(v.netApy).toBeCloseTo(0.06, 2);
  });

  test('until the series covers the window, the API APY stays, tagged as the API', () => {
    const v = upshiftSummary(upshift(onchain({ historyFrom: today - 10 * DAY })), fetchedAt);
    expect(v.netApy).toBe(0.07);
    expect(v.apySource).toBe('upshift-api');
    expect(v.tvlUsd).toBe(1_998_000); // TVL is on-chain already
    expect(v.dataSource).toBe('upshift-api');
  });

  test('no USD price for the asset: the API TVL, tagged as the API', () => {
    const v = upshiftSummary(upshift(onchain({ tvlUsd: null, assetUsd: null })), fetchedAt);
    expect(v.tvlUsd).toBe(2_100_000);
    expect(v.fieldSources?.tvl).toEqual(['upshift-api']);
  });

  test('a price from CoinGecko is tagged with it', () => {
    const o = onchain({ assetUsd: { price: 1, source: 'CoinGecko AUSD/USD', at: fetchedAt } });
    expect(upshiftSummary(upshift(o), fetchedAt).fieldSources?.tvl).toEqual([
      'on-chain',
      'coingecko',
    ]);
  });

  test('a paused vault whose price has not moved has no APY, not 0%', () => {
    const flat = series(41, 0, 0.77);
    const v = upshiftSummary(
      upshift(onchain({ history: flat, sharePrice: 0.77, depositsPaused: true })),
      fetchedAt,
    );
    expect(v.netApy).toBeNull();
    expect(v.apySource).toBeNull();
  });

  test('a vault on a chain we do not read is the API row it was', () => {
    const v = upshiftSummary(upshift(null), fetchedAt);
    expect(v.tvlUsd).toBe(2_100_000);
    expect(v.netApy).toBe(0.07);
    expect(v.apySource).toBe('upshift-api');
    expect(v.fieldSources).toEqual({ tvl: ['upshift-api'], price: 'upshift-api' });
  });
});

const chainRead = (tvlUsd: number | null, o: Record<string, unknown> = {}) => ({
  block: 1,
  blockAt: new Date(head).toISOString(),
  implementation: null,
  implementationVerified: true,
  totalAssets: tvlUsd,
  totalSupply: tvlUsd,
  sharePrice: series(41, 0.08).at(-1)![1],
  priceSetAt: null,
  cap: 10_000_000,
  bridgedOutShares: 0,
  depositsPaused: false,
  withdrawalsPaused: false,
  withdrawAllowList: true,
  managementFee: 0,
  assetUsd: { price: 1, source: 'Chainlink', at: fetchedAt },
  tvlUsd,
  errors: [],
  ...o,
});

const ember = (chains: EmberVault['chains'], covered = true): EmberVault => ({
  id: 'x',
  symbol: 'eY10K',
  name: 'Y10K',
  strategy: null,
  category: null,
  description: null,
  managers: ['Y10K'],
  isPrivate: false,
  kycRequired: false,
  deprecated: false,
  withdrawalsDisabled: false,
  withdrawalAllowlist: true,
  createdAt: null,
  depositors: null,
  deposit: { symbol: 'USDC' },
  chains,
  tvlUsd: 3_000_000,
  sharePrice: series(41, 0.08).at(-1)![1],
  performanceFee: 0.2,
  managementFee: 0,
  redemptionFee: 0,
  withdrawalDays: 4,
  withdrawalText: null,
  priceUpdates: null,
  targetApy: null,
  instant: null,
  capital: null,
  heldInEmber: [],
  history: series(41, 0.1),
  tvlHistory: [],
  onchain: {
    chainId: 1,
    address: '0xa',
    history: series(41, 0.08),
    historyGaps: [],
    historyFrom: covered ? today - 40 * DAY : today - 5 * DAY,
  },
});
const chain = (chainId: number, address: string, read: unknown) => ({
  chainId,
  address,
  token: address,
  status: 'active',
  tvlUsd: 1_000_000,
  depositAddress: null,
  totalAssets: 1_000_000,
  cap: 10_000_000,
  onchain: read as never,
});

describe('Ember on-chain', () => {
  test('every chain read: TVL is the contracts’, APY from the on-chain series', () => {
    const v = emberSummary(ember([chain(1, '0xa', chainRead(2_500_000))]), fetchedAt, new Set());
    expect(v.tvlUsd).toBe(2_500_000);
    expect(v.apySource).toBe('share-price-30d');
    expect(v.netApy).toBeCloseTo(0.08, 2);
    expect(v.capacityUsed).toBeGreaterThan(0.2);
    expect(v.capacityUsed).toBeLessThan(0.3);
    expect(v.fieldSources).toMatchObject({
      tvl: ['on-chain'],
      price: 'on-chain',
      capacity: 'on-chain',
    });
    expect(v.dataSource).toBe('on-chain');
  });

  test('a chain we do not read (Sui): the API TVL; the price series is still on-chain', () => {
    const v = emberSummary(
      ember([chain(1, '0xa', chainRead(2_500_000)), chain(784, '0xsui', null)]),
      fetchedAt,
      new Set(),
    );
    expect(v.tvlUsd).toBe(3_000_000);
    expect(v.fieldSources?.tvl).toEqual(['ember-api']);
    expect(v.apySource).toBe('share-price-30d');
    expect(v.dataSource).toBe('ember-api');
  });

  test('until 30 days are read on-chain, the API series stands', () => {
    const v = emberSummary(
      ember([chain(1, '0xa', chainRead(2_500_000))], false),
      fetchedAt,
      new Set(),
    );
    expect(v.apySource).toBe('ember-api');
    expect(v.netApy).toBeCloseTo(0.1, 2);
    expect(v.fieldSources?.price).toBe('ember-api');
  });

  test('a vault only on Sui: TVL from the vault object, APY from the API series', () => {
    const v = emberSummary(
      {
        ...ember([chain(784, '0xsui', chainRead(2_600_000, { block: 357_374_226 }))]),
        onchain: null,
      },
      fetchedAt,
      new Set(),
    );
    expect(v.tvlUsd).toBe(2_600_000);
    expect(v.fieldSources).toMatchObject({ tvl: ['on-chain'], price: 'ember-api' });
    expect(v.apySource).toBe('ember-api');
    expect(v.netApy).toBeCloseTo(0.1, 2);
    expect(v.dataSource).toBe('ember-api');
  });

  test('a Sui coin with no USD price: the API TVL', () => {
    const v = emberSummary(
      {
        ...ember([
          chain(784, '0xsui', chainRead(null, { totalAssets: 4_000_000, assetUsd: null })),
        ]),
        onchain: null,
      },
      fetchedAt,
      new Set(),
    );
    expect(v.tvlUsd).toBe(3_000_000);
    expect(v.fieldSources?.tvl).toEqual(['ember-api']);
  });
});
