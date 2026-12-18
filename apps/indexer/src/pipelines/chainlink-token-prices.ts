import {
  CHAINLINK_DENOM,
  CHAINLINK_DIRECT_FEEDS,
  CHAINLINK_FEED_REGISTRY,
  CHAINLINK_TOKENS_SOURCE,
  PENDLE_MARKETS_SOURCE,
  chainlinkCandidateKeys,
  type ChainlinkTokenPrice,
  type ChainlinkTokenSnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { sql } from 'drizzle-orm';
import { parseAbi, type Abi, type ContractFunctionParameters, type Hex } from 'viem';
import type { RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';
import { MORPHO_MARKETS_SOURCE } from './morpho-markets-onchain';

/** A little under 30 minutes, so the hourly Morpho overlay always finds a read under 30 minutes old. */
const REFRESH_MS = 29 * 60_000;
const BATCH = 200;

// Reads go through the registry: the aggregators behind it refuse calls from Multicall3
// ("No access"), while the registry is on their access list.
const REGISTRY_ABI = parseAbi([
  'function getFeed(address base, address quote) view returns (address)',
  'function latestRoundData(address base, address quote) view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
  'function decimals(address base, address quote) view returns (uint8)',
  'function description(address base, address quote) view returns (string)',
]);

/** The registry's revert when it lists no feed for the pair. */
const NOT_FOUND = /Feed not found/;
const USDC = '1:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';

const FEED_ABI = parseAbi([
  'function description() view returns (string)',
  'function decimals() view returns (uint8)',
  'function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
]);

type Res = { status: 'success'; result: unknown } | { status: 'failure'; error: unknown };
type Quote = keyof typeof CHAINLINK_DENOM;

interface Round {
  feed: string;
  answer: number;
  updatedMs: number;
  pair: string;
}

/**
 * USD prices per token from Chainlink on Ethereum, through the Feed Registry: one getFeed per
 * candidate token (USD first, then ETH and BTC quotes), then each found feed's latest round. The
 * candidates are the stablecoins we price by address and every Ethereum token in the newest Morpho
 * market snapshot. Feeds the registry does not list are not guessed.
 */
export class ChainlinkTokenPricesPipeline extends Pipeline {
  readonly name = 'chainlink-token-prices';
  readonly intervalMs = 5 * 60_000;

  constructor(
    deps: PipelineDeps,
    private readonly ethereum: RpcPool,
    /** Pools of the other chains with direct feeds (Monad). A chain without one is skipped. */
    private readonly others: ReadonlyMap<number, RpcPool> = new Map(),
  ) {
    super(deps);
  }

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs(CHAINLINK_TOKENS_SOURCE)) < REFRESH_MS) return;
    const morphoKeys = (await this.db.execute(sql`
      select jsonb_object_keys(payload->'tokens') as k from (
        select payload from ${apiSnapshots} where source = ${MORPHO_MARKETS_SOURCE}
        order by fetched_at desc limit 1
      ) s`)) as unknown as { k: string }[];
    // Accounting assets of Pendle's Ethereum markets: wrapped ones by the token behind the wrapper.
    const pendleKeys = (await this.db.execute(sql`
      select distinct '1:' || lower(coalesce(m->'asset'->'wraps'->>'address', m->'asset'->>'address')) as k
      from (
        select payload from ${apiSnapshots} where source = ${PENDLE_MARKETS_SOURCE}
        order by fetched_at desc limit 1
      ) s, jsonb_array_elements(s.payload->'markets') m
      where (m->>'chainId')::int = 1 and m->'asset'->>'address' <> '0x0000000000000000000000000000000000000000'
    `)) as unknown as { k: string }[];
    const snapshot = await this.collect(
      chainlinkCandidateKeys([...morphoKeys, ...pendleKeys].map((r) => r.k)),
    );
    await this.db
      .insert(apiSnapshots)
      .values({ source: CHAINLINK_TOKENS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      { pipeline: this.name, tokens: Object.keys(snapshot.tokens).length, block: snapshot.block },
      'chainlink token prices stored',
    );
  }

  /** Read the feeds for `keys` (`1:${address}`). Touches no database. */
  async collect(keys: readonly string[]): Promise<ChainlinkTokenSnapshot> {
    const block = await this.ethereum.call('any', (c) => c.getBlockNumber(), { maxAttempts: 4 });
    const readAt = new Date().toISOString();
    const addr = (k: string) => k.slice(2) as Hex;

    // Find a feed per token: USD, else ETH, else BTC. Only the registry's own "Feed not found"
    // revert means there is no feed; any other failure is the node's, so the call is tried again
    // and the run stops rather than store a partial answer.
    const feedOf = new Map<string, { feed: string; quote: Quote }>();
    let pending = [...keys];
    for (const quote of ['USD', 'ETH', 'BTC'] as const) {
      if (!pending.length) break;
      let ask = pending;
      const none: string[] = [];
      for (let attempt = 0; attempt < 3 && ask.length; attempt++) {
        const res = await this.multicall(
          ask.map((k) => this.registry('getFeed', [addr(k), CHAINLINK_DENOM[quote]])),
          block,
        );
        ask = ask.filter((k, i) => {
          const r = res[i]!;
          if (r.status === 'success' && typeof r.result === 'string' && !/^0x0+$/.test(r.result)) {
            feedOf.set(k, { feed: r.result, quote });
            return false;
          }
          if (r.status === 'failure' && NOT_FOUND.test(String(r.error))) {
            none.push(k);
            return false;
          }
          return true;
        });
      }
      if (ask.length)
        throw new Error(`chainlink registry: ${ask.length} getFeed calls failed for ${quote}`);
      pending = none;
    }
    if (!feedOf.has(USDC)) throw new Error('chainlink registry: no USDC/USD feed found');
    // Every (base, quote) pair to read: each token's own, plus ETH/USD and BTC/USD to convert.
    const pairs = new Map<string, { base: Hex; quote: Quote; feed: string }>();
    for (const [k, f] of feedOf)
      pairs.set(`${addr(k)}|${f.quote}`, { base: addr(k), quote: f.quote, feed: f.feed });
    for (const q of ['ETH', 'BTC'] as const)
      pairs.set(`${CHAINLINK_DENOM[q]}|USD`, { base: CHAINLINK_DENOM[q], quote: 'USD', feed: '' });
    const list = [...pairs.entries()];
    const reads = await this.multicall(
      list.flatMap(([, p]) =>
        (['latestRoundData', 'decimals', 'description'] as const).map((fn) =>
          this.registry(fn, [p.base, CHAINLINK_DENOM[p.quote]]),
        ),
      ),
      block,
    );
    const rounds = new Map<string, Round>();
    list.forEach(([id, p], i) => {
      const [rd, dec, desc] = [reads[3 * i], reads[3 * i + 1], reads[3 * i + 2]];
      if (rd?.status !== 'success' || dec?.status !== 'success') return;
      const r = rd.result as readonly [bigint, bigint, bigint, bigint, bigint];
      const answer = Number(r[1]) / 10 ** Number(dec.result);
      const updatedMs = Number(r[3]) * 1000;
      if (!(answer > 0) || !(updatedMs > 0)) return;
      const pair = desc?.status === 'success' && typeof desc.result === 'string' ? desc.result : id;
      rounds.set(id, { feed: p.feed, answer, updatedMs, pair });
    });

    const tokens: Record<string, ChainlinkTokenPrice> = {};
    for (const [key, { quote }] of feedOf) {
      const own = rounds.get(`${addr(key)}|${quote}`);
      if (!own) continue;
      if (quote === 'USD') {
        tokens[key] = {
          usd: own.answer,
          updatedAt: new Date(own.updatedMs).toISOString(),
          pair: own.pair,
          feed: own.feed,
        };
        continue;
      }
      const c = rounds.get(`${CHAINLINK_DENOM[quote]}|USD`);
      if (!c) continue;
      tokens[key] = {
        usd: own.answer * c.answer,
        updatedAt: new Date(Math.min(own.updatedMs, c.updatedMs)).toISOString(),
        pair: `${own.pair} × ${c.pair}`,
        feed: own.feed,
      };
    }
    await this.readDirect(tokens);
    return { readAt, block: block.toString(), tokens };
  }

  /**
   * Feeds the registry does not list (CHAINLINK_DIRECT_FEEDS), read one eth_call at a time with no
   * Multicall3. A feed that answers a different description() is skipped; a failed read leaves the
   * token to the registry price or the next source.
   */
  private async readDirect(tokens: Record<string, ChainlinkTokenPrice>): Promise<void> {
    for (const [key, f] of Object.entries(CHAINLINK_DIRECT_FEEDS)) {
      const pool = f.chainId === 1 ? this.ethereum : this.others.get(f.chainId);
      if (!pool) continue;
      const address = f.feed as Hex;
      await Bun.sleep(400);
      // The public endpoints answer 429 in bursts: a failed feed is tried again after a pause.
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const read = <T>(functionName: 'description' | 'decimals' | 'latestRoundData') =>
            pool.call(
              'any',
              (c) => c.readContract({ address, abi: FEED_ABI, functionName }) as Promise<T>,
              { maxAttempts: 4 },
            );
          const description = await read<string>('description');
          if (description.replace(/\s+/g, ' ').trim() !== f.pair) {
            this.logger.warn(
              { key, feed: f.feed, description },
              'chainlink direct feed: description mismatch',
            );
            break;
          }
          const decimals = await read<number>('decimals');
          const round =
            await read<readonly [bigint, bigint, bigint, bigint, bigint]>('latestRoundData');
          const answer = Number(round[1]) / 10 ** Number(decimals);
          const updatedMs = Number(round[3]) * 1000;
          if (answer > 0 && updatedMs > 0)
            tokens[key] = {
              ...(f.chainId === 1 ? {} : { chainId: f.chainId }),
              usd: answer,
              updatedAt: new Date(updatedMs).toISOString(),
              pair: f.note ? `${f.pair} (${f.note})` : f.pair,
              feed: f.feed,
            };
          break;
        } catch (err) {
          if (attempt === 3)
            this.logger.warn(
              { key, feed: f.feed, err: String(err).slice(0, 160) },
              'chainlink direct feed read failed',
            );
          else await Bun.sleep(2_000 * attempt);
        }
      }
    }
  }

  private registry(
    functionName: 'getFeed' | 'latestRoundData' | 'decimals' | 'description',
    args: readonly [Hex, string],
  ) {
    return {
      address: CHAINLINK_FEED_REGISTRY as Hex,
      abi: REGISTRY_ABI as Abi,
      functionName,
      args,
    } as ContractFunctionParameters;
  }

  private async multicall(contracts: ContractFunctionParameters[], block: bigint): Promise<Res[]> {
    const out: Res[] = [];
    for (let i = 0; i < contracts.length; i += BATCH) {
      const res = await this.ethereum.call(
        'any',
        (c) =>
          c.multicall({
            contracts: contracts.slice(i, i + BATCH),
            allowFailure: true,
            blockNumber: block,
            batchSize: 1_000_000,
          }),
        { maxAttempts: 4 },
      );
      out.push(...(res as Res[]));
    }
    return out;
  }
}
