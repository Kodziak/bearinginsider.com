import { describe, expect, test } from 'bun:test';
import type { Log } from 'viem';
import { foldLogs } from './morpho-discovery';
import { curatorOf } from './morpho-vaults-onchain';

const empty = { scannedTo: 0, head: 0, markets: {}, vaults: {} };
const log = (eventName: string, args: Record<string, unknown>, address = '0xF', block = 7n) =>
  ({ eventName, args, address, blockNumber: block }) as unknown as Log;

describe('foldLogs', () => {
  test('markets and vaults, lowercased, with their block', () => {
    const out = foldLogs(empty, [
      log('CreateMarket', {
        id: '0xABC',
        marketParams: {
          loanToken: '0xA0',
          collateralToken: '0xB0',
          oracle: '0xC0',
          irm: '0xD0',
          lltv: 860000000000000000n,
        },
      }),
      log('CreateMetaMorpho', { metaMorpho: '0xV1', asset: '0xA0' }, '0xFAC1', 8n),
      log('CreateVaultV2', { newVaultV2: '0xV2', asset: '0xA0' }, '0xFAC2', 9n),
    ]);
    expect(out.markets).toEqual({
      '0xabc': ['0xa0', '0xb0', '0xc0', '0xd0', '860000000000000000', 7],
    });
    expect(out.vaults).toEqual({
      '0xv1': ['v1', '0xfac1', '0xa0', 8],
      '0xv2': ['v2', '0xfac2', '0xa0', 9],
    });
    expect(empty.markets).toEqual({});
  });
});

describe('curatorOf', () => {
  test('a registry address names the curator; the owner stands in when curator() is zero', () => {
    const steak = curatorOf(1, {
      curatorAddress: '0x0000000000000000000000000000000000000000',
      owner: '0x827e86072b06674a077f592a531dce4590adecdb',
    });
    expect(steak.known).toBe(true);
    expect(steak.curator.name).toBe('Steakhouse Financial');
    expect(steak.address).toBe('0x827e86072b06674a077f592a531dce4590adecdb');
  });
  test('an unknown address is shown as the address', () => {
    const c = curatorOf(1, {
      curatorAddress: '0x1111111111111111111111111111111111111111',
      owner: null,
    });
    expect(c).toEqual({
      curator: {
        id: '0x1111111111111111111111111111111111111111',
        name: '0x1111111111111111111111111111111111111111',
        imageUrl: null,
      },
      address: '0x1111111111111111111111111111111111111111',
      known: false,
    });
  });
});
