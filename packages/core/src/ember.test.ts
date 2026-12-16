import { describe, expect, test } from 'bun:test';
import {
  emberInScope,
  emberLastMove,
  emberPriceMoved,
  emberScaled,
  emberSeries,
  emberTokenIndex,
  emberVaultRawSchema,
  readEmberPoc,
  toEmberVault,
  type EmberVaultRaw,
} from './ember';
import { emberExitDays } from './vault-terms';

const VAULT = '0xC3AaCb558aFB635307B66FDb405188138576fc4c';
// oxlint-disable-next-line typescript/no-explicit-any
const raw = (over: Record<string, any> = {}): EmberVaultRaw =>
  emberVaultRawSchema.parse({
    id: 'a',
    name: 'Test vault ',
    vaultType: 'VAULT',
    status: 'active',
    strategy: 'Lending',
    createdAt: 1_760_000_000_000,
    activeDepositorsCount: '12',
    managementFeePercentE18: '10000000000000000',
    weeklyPerformanceFeeBpsE9: '200000000',
    redemptionFeePercentageE18: '500000000000000',
    withdrawalPeriodDays: 0,
    withdrawalPeriod: 'Up to 7 days',
    rateE18: '800000000000000000',
    totalDepositsInUsdE9: '250000000000000',
    managers: [
      { name: 'Second', rank: 1 },
      { name: 'First', rank: 0 },
    ],
    tags: [{ name: 'Kyc_Required' }],
    reportedApy: { targetApyE9: '100000000' },
    detailsByChain: {
      ethereum: {
        address: VAULT,
        status: 'active',
        baseDepositCoin: { symbol: 'USDC', address: '0xA0B8', decimals: 6 },
        receiptCoin: { symbol: 'eTEST', address: VAULT, decimals: 6 },
        totalDeposits: '250000000000',
        totalDepositsInUsdE9: '250000000000000',
        maxDepositsAllowed: '1000000000000',
      },
    },
    ...over,
  });
const extras = { history: [], tvlHistory: [], capital: null, heldInEmber: [] };

describe('toEmberVault', () => {
  test('scales fees, price, deposits and caps', () => {
    const v = toEmberVault(raw(), extras);
    expect(v).toMatchObject({
      symbol: 'eTEST',
      name: 'Test vault',
      managers: ['First', 'Second'],
      performanceFee: 0.2,
      managementFee: 0.01,
      redemptionFee: 0.0005,
      targetApy: 0.1,
      tvlUsd: 250_000,
      depositors: 12,
      kycRequired: true,
      isPrivate: false,
      withdrawalDays: null,
      withdrawalText: 'Up to 7 days',
    });
    // The API's rate is shares per deposit coin.
    expect(v.sharePrice).toBeCloseTo(1.25);
    expect(v.chains[0]).toMatchObject({
      chainId: 1,
      address: VAULT.toLowerCase(),
      totalAssets: 250_000,
      cap: 1_000_000,
    });
  });
  test('a chain we have no id for is dropped, an unset target is not a 0% target', () => {
    const one = raw().detailsByChain.ethereum!;
    const v = toEmberVault(
      raw({ detailsByChain: { ethereum: one, canton: one }, reportedApy: { targetApyE9: '0' } }),
      extras,
    );
    expect(v.chains.map((c) => c.chainId)).toEqual([1]);
    expect(v.targetApy).toBeNull();
  });
  test('a missing number is null, not zero', () => {
    expect(emberScaled(null, 9)).toBeNull();
    expect(emberScaled('', 9)).toBeNull();
    expect(emberScaled('x', 9)).toBeNull();
  });
});

describe('scope', () => {
  test('live vaults with a receipt token; the ATOMIC pool and beta vaults are left out', () => {
    expect(emberInScope(raw())).toBe(true);
    expect(emberInScope(raw({ status: 'beta' }))).toBe(false);
    expect(emberInScope(raw({ vaultType: 'ATOMIC' }))).toBe(false);
    expect(emberInScope(raw({ detailsByChain: {} }))).toBe(false);
  });
});

describe('proof of capital', () => {
  const chain = (address: string, symbol: string) => ({
    ethereum: { address, receiptCoin: { symbol, address } },
  });
  const index = emberTokenIndex([
    raw({ id: 'own', detailsByChain: chain('0x01', 'eOWN') }),
    raw({ id: 'other', detailsByChain: chain('0x02', 'eOTHER') }),
    raw({
      id: 'pool',
      vaultType: 'ATOMIC',
      status: 'beta',
      referenceVaultId: 'own',
      detailsByChain: chain('0x03', 'poolSHARE'),
    }),
    raw({ id: 'beta', status: 'beta', detailsByChain: chain('0x04', 'eBETA') }),
  ]);
  const usd = (n: number) => String(n * 1e9);
  const poc = {
    generatedAt: 1_765_800_000,
    systemNavUsdE9: usd(1000),
    wallets: {
      wallets: [
        {
          protocols: [
            {
              name: 'suilend',
              valueUsdE9: usd(100),
              assets: [{ address: '0xdead', side: 'supply', valueUsdE9: usd(100) }],
            },
            {
              name: 'Ember',
              valueUsdE9: usd(70),
              assets: [
                { address: '0xusdc', side: 'supply', valueUsdE9: usd(50) },
                { address: '0x02', side: 'borrow', valueUsdE9: usd(20) },
              ],
            },
          ],
          tokens: [
            { address: '0x02', valueUsdE9: usd(300) },
            { address: '0x03', valueUsdE9: usd(400) },
            { address: '0xusdc', valueUsdE9: usd(10) },
          ],
        },
        { protocols: [{ name: 'Suilend', valueUsdE9: usd(5), assets: [] }], tokens: [] },
      ],
    },
  };
  test('the pool behind a vault counts as that vault; a beta vault is unknown', () => {
    expect(index.get('0x03')).toBe('eOWN');
    expect(index.has('0x04')).toBe(false);
  });
  test('shares of other vaults, the part named only as Ember, and no own pool or debt', () => {
    const r = readEmberPoc(poc, 'eOWN', index);
    expect(r.heldInEmber.toSorted((a, b) => a.usd - b.usd)).toEqual([
      { symbol: null, usd: 50 },
      { symbol: 'eOTHER', usd: 300 },
    ]);
    expect(r.capital.protocols).toEqual([
      { name: 'Suilend', usd: 105 },
      { name: 'Ember', usd: 70 },
    ]);
    expect(r.capital.at).toBe(new Date(1_765_800_000_000).toISOString());
  });
});

describe('share price', () => {
  const D = 86_400_000;
  test('series: one point per day, sorted, zero is not a price', () => {
    expect(
      emberSeries([
        { timestamp: 2 * D, value: '1100000000' },
        { timestamp: D, value: '1000000000' },
        { timestamp: 3 * D, value: '0' },
      ]),
    ).toEqual([
      [D, 1],
      [2 * D, 1.1],
    ]);
  });
  test('last move and whether it is inside the window', () => {
    const h: [number, number][] = [1, 1, 1.01, 1.01, 1.01].map((v, i) => [i * D, v]);
    expect(emberLastMove(h)).toBe(2 * D);
    expect(emberPriceMoved(h, 3)).toBe(true);
    expect(emberPriceMoved(h, 1)).toBe(false);
    expect(emberPriceMoved([[0, 1]], 30)).toBe(false);
    expect(emberPriceMoved([], 30)).toBe(false);
  });
});

test('withdrawal period: the text wins over the number, an unknown text is not guessed', () => {
  const d = (withdrawalText: string | null, withdrawalDays: number | null = null) =>
    emberExitDays({ withdrawalText, withdrawalDays });
  expect(d('Up to 7 days', 1)).toBe(7);
  expect(d('2 Weeks')).toBe(14);
  expect(d('Quarterly')).toBe(90);
  expect(d('When the fund allows', 3)).toBeNull();
  expect(d(null, 4)).toBe(4);
  expect(d(null)).toBeNull();
});
