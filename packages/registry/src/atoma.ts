import type { Product } from './types';

/**
 * Atoma vaults on Arbitrum (docs.atoma.fi/vaults). Hand-maintained: there is no sync script.
 * Both are ERC1967 proxies over AtomaVault (implementation 0x8C348Fc2391B9544924E62F16230957054a22F1C,
 * verified on Sourcify): ERC-4626-shaped share tokens over USDC with 12-decimal shares and 3-day
 * withdrawal epochs. Start blocks are the proxy deployment blocks from Sourcify (2026-12-05).
 * Atoma's API ids: vault_id=1 is Atoma Index, vault_id=2 is Atoma RWA.
 */
export const atomaProducts: Product[] = [
  {
    slug: 'atoma-index',
    provider: 'atoma',
    name: 'Atoma Index',
    category: 'other',
    deployments: [
      {
        chainId: 42161,
        contracts: [
          {
            role: 'atoma.shares',
            address: '0xCC56410e1a136aF0eCEb7241c6aE394F4d8b581c',
            startBlock: 458719073,
          },
        ],
      },
    ],
  },
  {
    slug: 'atoma-rwa',
    provider: 'atoma',
    name: 'Atoma RWA',
    category: 'other',
    deployments: [
      {
        chainId: 42161,
        contracts: [
          {
            role: 'atoma.shares',
            address: '0x1C788E14d8e5B446e3F71B5142e2edaBcAB36da1',
            startBlock: 482110722,
          },
        ],
      },
    ],
  },
];
