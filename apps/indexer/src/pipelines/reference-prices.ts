import { apiSnapshots } from '@bearing/db';
import { parseAbi } from 'viem';
import type { RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';

/** Chainlink USD reference feeds on Ethereum, used to express non-USD products in USD. */
const FEEDS = {
  BTC: '0xF4030086522a5bEEa4988F8cA5B36dbC97BeE88c',
  ETH: '0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419',
  XAU: '0x214eD9Da11D2fbe465a6fc601a91E62EbEc1a0D6',
  EUR: '0xb49f677943BC038e9857d61E7d053CaA2C1734C1',
} as const;

const abi = parseAbi([
  'function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
  'function decimals() view returns (uint8)',
]);

const HOUR = 3_600_000;

/** Hourly snapshot of reference prices (stored like an API snapshot: source "chainlink"). */
export class ReferencePricesPipeline extends Pipeline {
  readonly name = 'reference-prices';
  readonly intervalMs = 5 * 60_000;

  constructor(
    deps: PipelineDeps,
    private readonly ethereum: RpcPool,
  ) {
    super(deps);
  }

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs('chainlink')) < HOUR - 60_000) return;

    const prices: Record<string, { usd: number; updatedAt: string }> = {};
    for (const [symbol, address] of Object.entries(FEEDS)) {
      const [round, decimals] = await this.ethereum.call('any', (c) =>
        Promise.all([
          c.readContract({ address, abi, functionName: 'latestRoundData' }),
          c.readContract({ address, abi, functionName: 'decimals' }),
        ]),
      );
      prices[symbol] = {
        usd: Number(round[1]) / 10 ** decimals,
        updatedAt: new Date(Number(round[3]) * 1000).toISOString(),
      };
    }
    await this.db
      .insert(apiSnapshots)
      .values({ source: 'chainlink', status: 200, payload: prices });
    this.logger.info({ pipeline: this.name, prices }, 'reference prices stored');
  }
}
