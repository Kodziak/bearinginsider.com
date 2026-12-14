import type { Chain } from 'viem';
import { base, bsc, hyperEvm, mantle, optimism, robinhood, xLayer } from 'viem/chains';
import { CHAINS } from './chains';

/**
 * EVM chains the xStocks supply reader (apps/indexer xstocks-supply) calls with eth_call only.
 * Kept apart from CHAINS on purpose: CHAINS feeds Lagoon, Euler and log indexing, and adding the
 * five chains below there would pull those providers onto them.
 *
 * Measured 2026-12-08 with eth_blockNumber, eth_getCode on multicall3
 * (0xcA11bde05977b3631167028862bE2a173976CA11, code present on all nine chains) and a multicall3
 * aggregate3 (allowFailure) of N totalSupply() calls on TSLAx, N = 100, 300, 600, 1000:
 *
 *   chain          endpoint                                   300 calls   1000 calls
 *   Ethereum       gateway.tenderly.co/public/mainnet         ok  95 ms   ok  174 ms
 *   Ethereum       rpc.mevblocker.io                          ok 109 ms   ok  199 ms
 *   Ethereum       ethereum-rpc.publicnode.com                ok  85 ms   ok  141 ms
 *   Ethereum       rpc.flashbots.net                          every call failed (left out)
 *   Arbitrum       arb1.arbitrum.io/rpc                       ok 204 ms   ok  240 ms
 *   Arbitrum       arbitrum.gateway.tenderly.co               ok 116 ms   ok  251 ms
 *   Ink            rpc-qnd.inkonchain.com                     ok  98 ms   ok  136 ms
 *   Ink            rpc-gel.inkonchain.com                     ok 153 ms   ok  182 ms
 *   Ink            ink.drpc.org                               ok 122 ms   ok  576 ms
 *   Ink            ink.api.pocket.network                     every call failed at 300 (left out)
 *   Monad          rpc2.monad.xyz, rpc.monad.xyz,
 *                  rpc-mainnet.monadinfra.com                 ok 144-195  ok  214-368 ms
 *   BNB Chain      bsc-dataseed.bnbchain.org                  ok 182 ms   ok  166 ms
 *   BNB Chain      bsc-rpc.publicnode.com                     ok  85 ms   ok  168 ms
 *   Optimism       mainnet.optimism.io                        ok 163 ms   ok  217 ms
 *   Optimism       optimism-rpc.publicnode.com                ok  82 ms   ok  195 ms
 *   Optimism       optimism.gateway.tenderly.co               ok 147 ms   ok  196 ms
 *   Mantle         rpc.mantle.xyz                             ok 642 ms   ok  657 ms
 *   Mantle         mantle-rpc.publicnode.com                  ok 132 ms   ok  166 ms
 *   Mantle         mantle.api.pocket.network                  ok 193 ms   ok  414 ms
 *   Mantle         mantle.drpc.org                            every call failed at 300 (left out)
 *   HyperEVM       rpc.hyperliquid.xyz/evm                    ok 1168 ms  ok 1865 ms
 *   HyperEVM       hyperliquid.drpc.org                       ok 340 ms   ok  443 ms
 *   HyperEVM       rpc.hyperlend.finance                      every call failed at 300 (left out)
 *   X Layer        rpc.xlayer.tech                            ok 702 ms   ok 1114 ms
 *   X Layer        xlayerrpc.okx.com                          ok 353 ms   ok  519 ms
 *   X Layer        xlayer.drpc.org                            ok 111 ms   ok  190 ms
 *
 * Base (Coinbase tokens) and Robinhood Chain (Robinhood and some Ondo tokens) were measured
 * 2026-12-08 with 300 totalSupply() calls: Base
 * mainnet.base.org 265 ms, base-rpc.publicnode.com 252 ms; Robinhood Chain
 * robinhood-rpc.publicnode.com 166 ms, robinhood.drpc.org 227 ms, Robinhood's own
 * rpc.mainnet.chain.robinhood.com 260 ms (last: its terms say it is not for production use).
 *
 * Every endpoint kept here answered all 1000 calls, so batch size is capped by us, not by them.
 * `maxBatch` = 300 calls per aggregate3, the largest size we use. A real batch spreads over
 * hundreds of different token contracts, which costs more gas than 1000 reads of one token, so we
 * stay well below what the endpoints accepted.
 */
export interface XstockChainConfig {
  id: number;
  name: string;
  viem: Chain;
  /** Public endpoints for eth_call, best first. Tried in order by a fallback transport. */
  rpc: string[];
  /**
   * Endpoints that answer eth_call at blocks 90 days back (checked 2026-12-09 with a multicall3
   * read at the block 30 and 90 days before the head). Used to backfill daily supply history.
   */
  archiveRpc: string[];
  /** Calls per multicall3 aggregate3 request (see the measurements above). */
  maxBatch: number;
}

const MAX_BATCH = 300;

/** Endpoints measured above to answer eth_call but return failures inside multicall batches. */
const UNUSABLE_FOR_MULTICALL = new Set([
  'https://rpc.flashbots.net',
  'https://ink.api.pocket.network',
]);

const existing = (id: 1 | 42161 | 57073 | 143): string[] =>
  CHAINS[id].rpc.map((r) => r.url as string).filter((url) => !UNUSABLE_FOR_MULTICALL.has(url));
const existingArchive = (id: 1 | 42161 | 57073 | 143): string[] =>
  CHAINS[id].rpc
    .filter((r) => r.archive)
    .map((r) => r.url as string)
    .filter((url) => !UNUSABLE_FOR_MULTICALL.has(url));

export const XSTOCK_CHAINS: Record<number, XstockChainConfig> = {
  1: {
    id: 1,
    name: 'Ethereum',
    viem: CHAINS[1].viem,
    rpc: existing(1),
    archiveRpc: existingArchive(1),
    maxBatch: MAX_BATCH,
  },
  42161: {
    id: 42161,
    name: 'Arbitrum',
    viem: CHAINS[42161].viem,
    rpc: existing(42161),
    archiveRpc: existingArchive(42161),
    maxBatch: MAX_BATCH,
  },
  57073: {
    id: 57073,
    name: 'Ink',
    viem: CHAINS[57073].viem,
    rpc: existing(57073),
    archiveRpc: existingArchive(57073),
    maxBatch: MAX_BATCH,
  },
  143: {
    id: 143,
    name: 'Monad',
    viem: CHAINS[143].viem,
    rpc: existing(143),
    archiveRpc: existingArchive(143),
    maxBatch: MAX_BATCH,
  },
  56: {
    id: 56,
    name: 'BNB Chain',
    viem: bsc,
    rpc: ['https://bsc-dataseed.bnbchain.org', 'https://bsc-rpc.publicnode.com'],
    // The two above and bsc.drpc.org prune state; this one serves 90-day-old blocks.
    archiveRpc: ['https://bsc-mainnet.public.blastapi.io'],
    maxBatch: MAX_BATCH,
  },
  10: {
    id: 10,
    name: 'Optimism',
    viem: optimism,
    rpc: [
      'https://mainnet.optimism.io',
      'https://optimism-rpc.publicnode.com',
      'https://optimism.gateway.tenderly.co',
    ],
    archiveRpc: ['https://mainnet.optimism.io', 'https://optimism.gateway.tenderly.co'],
    maxBatch: MAX_BATCH,
  },
  5000: {
    id: 5000,
    name: 'Mantle',
    viem: mantle,
    rpc: [
      'https://rpc.mantle.xyz',
      'https://mantle-rpc.publicnode.com',
      'https://mantle.api.pocket.network',
    ],
    archiveRpc: ['https://rpc.mantle.xyz'],
    maxBatch: MAX_BATCH,
  },
  999: {
    id: 999,
    name: 'HyperEVM',
    viem: hyperEvm,
    rpc: ['https://rpc.hyperliquid.xyz/evm', 'https://hyperliquid.drpc.org'],
    archiveRpc: ['https://hyperliquid.drpc.org', 'https://rpc.hyperliquid.xyz/evm'],
    maxBatch: MAX_BATCH,
  },
  196: {
    id: 196,
    name: 'X Layer',
    viem: xLayer,
    rpc: ['https://rpc.xlayer.tech', 'https://xlayerrpc.okx.com', 'https://xlayer.drpc.org'],
    archiveRpc: ['https://xlayer.drpc.org', 'https://xlayerrpc.okx.com', 'https://rpc.xlayer.tech'],
    maxBatch: MAX_BATCH,
  },
  8453: {
    id: 8453,
    name: 'Base',
    viem: base,
    rpc: ['https://base-rpc.publicnode.com', 'https://mainnet.base.org'],
    // publicnode keeps about 30 days of state on Base.
    archiveRpc: [
      'https://mainnet.base.org',
      'https://base.gateway.tenderly.co',
      'https://base.drpc.org',
    ],
    maxBatch: MAX_BATCH,
  },
  4663: {
    id: 4663,
    name: 'Robinhood Chain',
    viem: robinhood,
    rpc: [
      'https://robinhood-rpc.publicnode.com',
      'https://robinhood.drpc.org',
      'https://rpc.mainnet.chain.robinhood.com',
    ],
    archiveRpc: ['https://robinhood.drpc.org'],
    maxBatch: MAX_BATCH,
  },
};

export function xstockChain(id: number): XstockChainConfig {
  const c = XSTOCK_CHAINS[id];
  if (!c) throw new Error(`No xStocks chain config for ${id}`);
  return c;
}
