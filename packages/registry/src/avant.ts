import type { Product } from './types';

/**
 * Avant Bitcoin Yield on Ink (the products behind app.tydro.com/earn/avant). Hand-maintained:
 * there is no sync script. Start blocks are the first block with code (eth_getCode binary
 * search on archive RPC, 2026-12-04).
 * savkBTC is an ERC-4626 over avkBTC (24h cooldown). avkBTCx has no 4626 interface: its price
 * in avkBTC comes from PriceStorage `PriceSet` events.
 */
export const avantProducts: Product[] = [
  {
    slug: 'avant-savkbtc',
    provider: 'avant',
    name: 'savkBTC',
    category: 'other',
    deployments: [
      {
        chainId: 57073,
        contracts: [
          {
            role: 'avant.shares',
            address: '0x4Cb97DA6F8A9f9371a33A78Df9b1968C61f141Cf',
            startBlock: 52554257,
          },
        ],
      },
    ],
  },
  {
    slug: 'avant-avkbtcx',
    provider: 'avant',
    name: 'avkBTCx',
    category: 'other',
    deployments: [
      {
        chainId: 57073,
        contracts: [
          {
            role: 'avant.shares',
            address: '0x41B44772b8835b46dCd16242d60993922B23f118',
            startBlock: 52637408,
          },
          {
            role: 'avant.price_storage',
            address: '0x5A033e09f82F0301110f6b33254C2e85D5CBC2Ca',
            startBlock: 52637411,
          },
        ],
      },
    ],
  },
];
