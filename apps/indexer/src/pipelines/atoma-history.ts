import {
  ATOMA_CHAIN_ID,
  ATOMA_DAILY_SOURCE,
  ATOMA_VAULTS,
  atomaDailySnapshotSchema,
  dailyApy30d,
  unitsToNumber,
  type AtomaDailyPoint,
  type AtomaDailySnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq } from 'drizzle-orm';
import { parseAbi, type Address } from 'viem';
import type { RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';

/**
 * Daily share price and TVL of the Atoma vaults, read on Arbitrum at the last block of each
 * completed UTC day: convertToAssets(1e18 share units) and totalAssets, through an archive
 * endpoint. The first run walks back to the block the contract was deployed at (binary search on
 * eth_getCode) and reads forward from that day, at most MAX_DAYS_PER_RUN days a run; later runs
 * append the days since the last point. The 30-day APY of each day comes from the series itself.
 *
 * Per day: 1 multicall and 1 to 3 block lookups. First run: about 30 getCode calls per vault.
 */
const DAY_S = 86_400;
const DAY_MS = 86_400_000;
const MAX_DAYS_PER_RUN = 45;
const SHARE_DECIMALS = 12;
const USDC_DECIMALS = 6;
const PRICE_PROBE = 10n ** 18n;
/** A block counts as the day's last when it is at most this many seconds before midnight UTC. */
const TOLERANCE_S = 60;

const abi = parseAbi([
  'function totalAssets() view returns (uint256)',
  'function totalSupply() view returns (uint256)',
  'function convertToAssets(uint256) view returns (uint256)',
]);

type Block = { number: bigint; timestamp: bigint };
type Vault = AtomaDailySnapshot['vaults'][number];

/**
 * Last block with timestamp <= target (within TOLERANCE_S where the chain allows), by secant
 * steps from `guess` at `rate` blocks per second. Returns the best block at or before the target.
 */
export async function blockAtOrBefore(
  getBlock: (n: bigint) => Promise<Block>,
  target: number,
  guess: bigint,
  rate: number,
): Promise<Block> {
  let best: Block | null = null;
  let g = guess < 1n ? 1n : guess;
  let prev: Block | null = null;
  for (let i = 0; i < 10; i++) {
    const b = await getBlock(g);
    const diff = Number(b.timestamp) - target;
    if (diff <= 0 && (best === null || b.number > best.number)) best = b;
    if (diff <= 0 && diff > -TOLERANCE_S) return b;
    let r = rate;
    if (prev && prev.timestamp !== b.timestamp && prev.number !== b.number)
      r = Number(prev.number - b.number) / Number(prev.timestamp - b.timestamp);
    // Aim a little before the target so the next block is on the right side of it.
    const next = b.number - BigInt(Math.round((diff + TOLERANCE_S / 2) * r));
    prev = b;
    g = next < 1n ? 1n : next;
    if (g === b.number) break;
  }
  if (best) return best;
  throw new Error(`no block at or before ${target}`);
}

/** First block at which `address` has code, by binary search on eth_getCode up to `head`. */
async function deploymentBlock(pool: RpcPool, address: Address, head: bigint): Promise<bigint> {
  let lo = 1n;
  let hi = head;
  while (lo < hi) {
    const mid = (lo + hi) / 2n;
    const code = await pool.call('archive', (c) => c.getCode({ address, blockNumber: mid }), {
      maxAttempts: 4,
    });
    if (code && code !== '0x') hi = mid;
    else lo = mid + 1n;
  }
  return lo;
}

/** Daily history of Atoma vault share price and TVL (source 'atoma:daily'). */
export class AtomaHistoryPipeline extends Pipeline {
  readonly name = 'atoma-history';
  readonly intervalMs = 30 * 60_000;

  constructor(
    deps: PipelineDeps,
    private readonly pool: RpcPool,
  ) {
    super(deps);
  }

  async poll(): Promise<void> {
    const row = (
      await this.db
        .select({ payload: apiSnapshots.payload })
        .from(apiSnapshots)
        .where(eq(apiSnapshots.source, ATOMA_DAILY_SOURCE))
        .orderBy(desc(apiSnapshots.fetchedAt))
        .limit(1)
    )[0]?.payload;
    const prevParsed = row ? atomaDailySnapshotSchema.safeParse(row) : null;
    const prev = prevParsed?.success ? prevParsed.data : null;
    const next = await this.collect(prev);
    if (!next) return;
    await this.db
      .insert(apiSnapshots)
      .values({ source: ATOMA_DAILY_SOURCE, status: 200, payload: next });
    this.logger.info(
      {
        pipeline: this.name,
        points: next.vaults.map((v) => `${v.slug}:${v.points.length}`),
      },
      'history stored',
    );
  }

  /** Read the missing days and merge them into `prev`. Null when there is nothing new. */
  async collect(
    prev: AtomaDailySnapshot | null,
    nowMs = Date.now(),
  ): Promise<AtomaDailySnapshot | null> {
    const pool = this.pool;
    const getBlock = (n: bigint): Promise<Block> =>
      pool.call('archive', (c) => c.getBlock({ blockNumber: n }), { maxAttempts: 4 });
    const head = await pool.call('any', (c) => c.getBlock(), { maxAttempts: 4 });
    const today = Math.floor(nowMs / DAY_MS) * DAY_MS;
    const lastDay = today - DAY_MS; // the newest completed UTC day

    const vaults: Vault[] = [];
    for (const v of ATOMA_VAULTS) {
      const old = prev?.vaults.find((x) => x.address.toLowerCase() === v.address.toLowerCase());
      let deployedBlock = old?.deployedBlock ?? null;
      if (deployedBlock === null)
        deployedBlock = Number(await deploymentBlock(pool, v.address as Address, head.number));
      vaults.push({
        slug: v.slug,
        address: v.address,
        deployedBlock,
        points: [...(old?.points ?? [])],
      });
    }

    // First day to read per vault: the day after its last point, or its deployment day.
    const startOf = async (v: Vault): Promise<number> => {
      const last = v.points.at(-1);
      if (last) return last.t + DAY_MS;
      const b = await getBlock(BigInt(v.deployedBlock!));
      return Math.floor(Number(b.timestamp) / DAY_S) * DAY_MS;
    };
    const starts = await Promise.all(vaults.map(startOf));
    const from = Math.min(...starts);
    const days: number[] = [];
    for (let t = from; t <= lastDay && days.length < MAX_DAYS_PER_RUN; t += DAY_MS) days.push(t);
    if (days.length === 0) return null;

    // Blocks per second near the head, to place the first guess.
    const sample = await getBlock(head.number - 500_000n);
    let rate = 500_000 / Number(head.timestamp - sample.timestamp);
    let prevBlock: Block | null = null;
    let added = 0;
    for (const t of days) {
      const target = Math.floor(t / 1000) + DAY_S - 1;
      const guess = prevBlock
        ? prevBlock.number + BigInt(Math.round((target - Number(prevBlock.timestamp)) * rate))
        : head.number - BigInt(Math.round((Number(head.timestamp) - target) * rate));
      const block = await blockAtOrBefore(getBlock, target, guess, rate);
      if (prevBlock && block.timestamp > prevBlock.timestamp)
        rate =
          Number(block.number - prevBlock.number) / Number(block.timestamp - prevBlock.timestamp);
      prevBlock = block;
      const wanted = vaults.filter((v, i) => t >= starts[i]! && !v.points.some((p) => p.t === t));
      if (wanted.length === 0) continue;
      const contracts = wanted.flatMap((v) => [
        {
          address: v.address as Address,
          abi,
          functionName: 'convertToAssets',
          args: [PRICE_PROBE],
        },
        { address: v.address as Address, abi, functionName: 'totalAssets' },
        { address: v.address as Address, abi, functionName: 'totalSupply' },
      ]);
      const res = (await pool.call(
        'archive',
        (c) =>
          c.multicall({
            contracts: contracts as never,
            blockNumber: block.number,
            allowFailure: true,
          }),
        { maxAttempts: 4 },
      )) as { status: 'success' | 'failure'; result?: unknown }[];
      wanted.forEach((v, k) => {
        const [price, assets, supply] = res.slice(3 * k, 3 * k + 3);
        // Not deployed yet, or no shares outstanding: no price to state for that day.
        if (
          price?.status !== 'success' ||
          assets?.status !== 'success' ||
          supply?.status !== 'success' ||
          (supply.result as bigint) === 0n
        )
          return;
        const point: AtomaDailyPoint = {
          t,
          block: Number(block.number),
          blockTimestamp: Number(block.timestamp),
          sharePrice: unitsToNumber(price.result as bigint, SHARE_DECIMALS),
          totalAssets: unitsToNumber(assets.result as bigint, USDC_DECIMALS),
          apy30d: null,
        };
        v.points.push(point);
        added++;
      });
    }
    if (added === 0 && prev) return null;
    for (const v of vaults) {
      v.points.sort((a, b) => a.t - b.t);
      v.points.forEach((p, i) => (p.apy30d = dailyApy30d(v.points, i)));
    }
    return atomaDailySnapshotSchema.parse({
      fetchedAt: new Date(nowMs).toISOString(),
      chainId: ATOMA_CHAIN_ID,
      vaults,
    });
  }
}
