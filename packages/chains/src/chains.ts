import type { Chain } from 'viem';
import { arbitrum, base, ink, mainnet, monad, plasma, plumeMainnet } from 'viem/chains';

/**
 * One public endpoint and what it can do. Capabilities are measured, not assumed
 * (docs/INDEXING.md §6), and re-probed at runtime by the indexer's RPC pool.
 */
export interface RpcEndpoint {
  url: string;
  /** Widest eth_getLogs block range this endpoint accepts. 0 = do not use for logs. */
  maxLogRange: number;
  /** Serves eth_call / eth_getCode at old blocks. */
  archive: boolean;
}

export interface ChainConfig {
  id: number;
  slug: 'ethereum' | 'arbitrum' | 'monad' | 'ink';
  name: string;
  viem: Chain;
  /** Seconds between blocks, used for timestamp → block estimates. */
  blockTimeSec: number;
  rpc: RpcEndpoint[];
}

export const CHAINS = {
  1: {
    id: 1,
    slug: 'ethereum',
    name: 'Ethereum',
    viem: mainnet,
    blockTimeSec: 12,
    rpc: [
      { url: 'https://gateway.tenderly.co/public/mainnet', maxLogRange: 100_000, archive: true },
      { url: 'https://rpc.mevblocker.io', maxLogRange: 10_000, archive: true },
      { url: 'https://rpc.flashbots.net', maxLogRange: 2_000, archive: false },
      // Recent blocks only (old logs and state need a token): head/finality checks.
      { url: 'https://ethereum-rpc.publicnode.com', maxLogRange: 0, archive: false },
    ],
  },
  42161: {
    id: 42161,
    slug: 'arbitrum',
    name: 'Arbitrum',
    viem: arbitrum,
    blockTimeSec: 0.25,
    rpc: [
      { url: 'https://arb1.arbitrum.io/rpc', maxLogRange: 500_000, archive: false },
      { url: 'https://arbitrum.gateway.tenderly.co', maxLogRange: 100_000, archive: true },
    ],
  },
  143: {
    id: 143,
    slug: 'monad',
    name: 'Monad',
    viem: monad,
    blockTimeSec: 0.4,
    rpc: [
      // Advertised 5,000; refuses log ranges above about 2,000 (2026-12-18).
      { url: 'https://rpc2.monad.xyz', maxLogRange: 2_000, archive: true },
      { url: 'https://rpc.monad.xyz', maxLogRange: 100, archive: true },
      { url: 'https://rpc-mainnet.monadinfra.com', maxLogRange: 100, archive: true },
    ],
  },
  57073: {
    id: 57073,
    slug: 'ink',
    name: 'Ink',
    viem: ink,
    blockTimeSec: 1,
    // Measured 2026-12-04: all four serve archive eth_call / eth_getCode and multicall3.
    // rpc-qnd is the logs workhorse. Pocket sits behind a balancer whose backends disagree
    // (limits seen: 500 to 10,000), so only 500 is safe. drpc's free plan caps at 100.
    rpc: [
      { url: 'https://rpc-qnd.inkonchain.com', maxLogRange: 10_000, archive: true },
      { url: 'https://rpc-gel.inkonchain.com', maxLogRange: 1_000, archive: true },
      { url: 'https://ink.api.pocket.network', maxLogRange: 500, archive: true },
      { url: 'https://ink.drpc.org', maxLogRange: 100, archive: true },
    ],
  },
} as const satisfies Record<number, ChainConfig>;

export type ReadOnlyChain = Omit<ChainConfig, 'slug'> & { slug: string };

/**
 * Chains we read state from but do not index: no log pipelines, no registry contracts. A provider
 * whose product lives only in contract reads (Wildcat) may name them; the pool in apps/indexer
 * accepts them through readChainConfig. Measured 2026-12-16: eth_call, multicall3 and eth_getLogs
 * (5,000 blocks) work on rpc.plasma.to; drpc's free plan caps logs at 100 blocks.
 *
 * Plume (98866, Nest's accounting chain), measured 2026-12-18: all three serve eth_call at old
 * blocks (a share token's totalSupply at block 50,331,648, February 2026), multicall3 and JSON-RPC
 * batches. rpc.plume.org answered eth_getLogs over 10,000,000 blocks in about a second (5,000,000
 * is configured); thirdweb caps logs at 1,000 blocks and drpc's free plan at 100. Blocks come
 * about every 0.4 s (0.41 to 0.44 s over 2026).
 */
export const READ_ONLY_CHAINS: Record<number, ReadOnlyChain> = {
  // Base (Upshift and Ember vaults), measured 2026-12-18: mainnet.base.org, Tenderly and drpc
  // answer multicall3 at a block 100 days back; publicnode keeps about 30 days of state. Logs:
  // Tenderly answers 10,000 blocks (20,000 refused), drpc's free plan 100; mainnet.base.org allows
  // 5 requests a second and is kept for reads.
  8453: {
    id: 8453,
    slug: 'base',
    name: 'Base',
    viem: base,
    blockTimeSec: 2,
    rpc: [
      { url: 'https://mainnet.base.org', maxLogRange: 0, archive: true },
      { url: 'https://base.gateway.tenderly.co', maxLogRange: 10_000, archive: true },
      { url: 'https://base.drpc.org', maxLogRange: 100, archive: true },
      { url: 'https://base-rpc.publicnode.com', maxLogRange: 0, archive: false },
    ],
  },
  9745: {
    id: 9745,
    slug: 'plasma',
    name: 'Plasma',
    viem: plasma,
    blockTimeSec: 1,
    rpc: [
      { url: 'https://rpc.plasma.to', maxLogRange: 5_000, archive: true },
      { url: 'https://plasma.drpc.org', maxLogRange: 100, archive: true },
    ],
  },
  98866: {
    id: 98866,
    slug: 'plume',
    name: 'Plume',
    viem: plumeMainnet,
    blockTimeSec: 0.4,
    rpc: [
      { url: 'https://rpc.plume.org', maxLogRange: 5_000_000, archive: true },
      { url: 'https://98866.rpc.thirdweb.com', maxLogRange: 1_000, archive: true },
      { url: 'https://plume.drpc.org', maxLogRange: 100, archive: true },
    ],
  },
};

export type ChainId = keyof typeof CHAINS;
export const CHAIN_IDS = Object.keys(CHAINS).map(Number) as ChainId[];

/** An indexed chain, or one of READ_ONLY_CHAINS. */
export function readChainConfig(id: number): ReadOnlyChain {
  const config = (CHAINS as Record<number, ChainConfig>)[id] ?? READ_ONLY_CHAINS[id];
  if (!config) throw new Error(`Unsupported chain ${id}`);
  return config;
}

export function chainConfig(id: number): ChainConfig {
  const config = (CHAINS as Record<number, ChainConfig>)[id];
  if (!config) throw new Error(`Unsupported chain ${id}`);
  return config;
}

/** `RPC_<chainId>=url1,url2` replaces the public pool (e.g. a paid endpoint later). */
export function rpcEndpoints(id: number, env: Record<string, string | undefined> = process.env) {
  const override = env[`RPC_${id}`];
  if (!override) return readChainConfig(id).rpc;
  return override
    .split(',')
    .map((url) => ({ url: url.trim(), maxLogRange: 10_000, archive: true }) satisfies RpcEndpoint);
}
