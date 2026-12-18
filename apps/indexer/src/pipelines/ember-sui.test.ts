import { describe, expect, test } from 'bun:test';
import { EMBER_SUI_PACKAGE, type EmberVault } from '@bearing/core';
import { readEmberSui, suiVaultCoins } from './ember-sui';

const USDC = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';
const RECEIPT = '0x42e5::pplus::PPLUS';
const ID = '0x33b41edcd060eea264f7c37417ec2891ea12fcbc8b4c8d15d0d5d9ecc917ea53';
const STRANGER = '0x9999';

const vault = {
  symbol: 'PPLUS',
  chains: [
    { chainId: 784, address: ID },
    { chainId: 784, address: STRANGER },
    { chainId: 1, address: '0xbc5d3722376d44f3bc316c6ea61c9bd553be8cbe' },
  ],
} as unknown as EmberVault;

/** Answers the three queries the reader makes, and counts them. */
function fakeSui() {
  let calls = 0;
  const fn = async (_url: string, init: RequestInit) => {
    calls += 1;
    const { query } = JSON.parse(String(init.body)) as { query: string };
    const data = query.includes('events(')
      ? {
          events: {
            nodes: [{ contents: { json: { vault_id: ID } } }],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        }
      : query.includes('multiGetObjects')
        ? {
            checkpoint: { sequenceNumber: 357374226, timestamp: '2026-12-18T17:39:25.094Z' },
            multiGetObjects: [
              {
                address: ID,
                asMoveObject: {
                  contents: {
                    type: { repr: `${EMBER_SUI_PACKAGE}::vault::Vault<${USDC},${RECEIPT}>` },
                    json: {
                      paused: false,
                      rate: { value: '960436960', last_updated_at: '1797608253993' },
                      fee_percentage: '0',
                      max_tvl: '20000000000000',
                      receipt_token_treasury_cap: { total_supply: { value: '6960836903545' } },
                    },
                  },
                },
                dynamicFields: {
                  nodes: [
                    {
                      name: { json: Buffer.from('withdrawal_fee').toString('base64') },
                      value: { json: { permanent_fee_percentage: '1000000' } },
                    },
                  ],
                },
              },
            ],
          }
        : { c0: { decimals: 6 }, c1: { decimals: 6 } };
    return new Response(JSON.stringify({ data }));
  };
  return { fn, calls: () => calls };
}

describe('ember sui reader', () => {
  test('coin types of a vault object', () => {
    expect(suiVaultCoins(`${EMBER_SUI_PACKAGE}::vault::Vault<${USDC},${RECEIPT}>`)).toEqual({
      deposit: USDC,
      receipt: RECEIPT,
    });
    expect(suiVaultCoins(`0x1::vault::Vault<${USDC},${RECEIPT}>`)).toBeNull();
  });

  test('reads announced vaults only, in three requests, priced as Ethereum USDC', async () => {
    const sui = fakeSui();
    const r = await readEmberSui({
      vaults: [vault],
      fallback: new Map([
        [
          '1:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
          { price: 1, source: 'Chainlink USDC/USD on Ethereum', at: 'x' },
        ],
      ]),
      fetch: sui.fn,
    });
    expect(sui.calls()).toBe(3);
    expect(r.created).toBe(1);
    expect([...r.chains.keys()]).toEqual([`784:${ID}`]);
    const c = r.chains.get(`784:${ID}`)!;
    expect(c.totalAssets).toBeCloseTo(7_247_572.92, 1);
    expect(c.redemptionFee).toBe(0.001);
    expect(c.assetUsd?.source).toBe('Chainlink USDC/USD on Ethereum');
    expect(r.errors).toEqual([`sui ${STRANGER}: not created by Ember's vault package, not read`]);
    expect(r.checkpoint.number).toBe(357374226);
  });
});
