import { chainConfig, erc20Abi, rpcEndpoints, vault4626Abi } from '@bearing/chains';
import { DAY_MS, blockAtOrBefore, missingDays, utcDayCeil, utcDayStart } from '@bearing/core';
import { sources, stateSamples } from '@bearing/db';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { PublicClient } from 'viem';
import type { Logger } from '../logger';
import { RpcPool } from '../rpc/pool';
import { Pipeline } from './base';

/** Samples (two eth_calls each) written per run; the rest of a backfill waits for the next run. */
const MAX_SAMPLES_PER_RUN = 200;
/** Persist this often so a crash or timeout loses at most a few samples. */
const WRITE_CHUNK = 25;
/** While a backfill is pending, come back soon instead of waiting the full interval. */
const BACKLOG_DELAY_MS = 2 * 60_000;
/** Sample the 00:00 UTC block only once it is this old, so a reorg cannot rewrite it. */
const SETTLE_MS = 15 * 60_000;
const RPC_ATTEMPTS = 6;

const abi = [...erc20Abi, ...vault4626Abi];

export interface Sample {
  dayMs: number;
  block: number;
  totalSupply: bigint;
  /** convertToAssets(10^decimals); null when the vault reverts it (empty vault). */
  sharePrice: bigint | null;
}

const isNoData = (err: unknown) =>
  /returned no data|ZeroData|execution reverted|reverted/i.test(
    err instanceof Error ? `${err.name} ${err.message}` : String(err),
  );

/**
 * Archive reads for one chain: block timestamps, the block closest to 00:00 UTC of a day, and the
 * share-token state at a block. Contract-level reverts come back as null (the contract was not
 * deployed yet), never as an endpoint failure, so the pool does not cool endpoints down for them.
 */
export class ChainSampler {
  /** One single-endpoint pool per archive endpoint; failover is ours (see call()). */
  private readonly members: { pool: RpcPool; url: string; coolUntil: number; fails: number }[];
  /** eth_* requests sent, for cost reporting. */
  requests = 0;

  private readonly blockTs = new Map<number, number>();
  /** 00:00 UTC (ms) -> block closest at or before it. */
  readonly dayBlocks = new Map<number, number>();
  private head: { number: number; timestamp: number } | null = null;
  private readonly decimalsCache = new Map<string, number>();

  constructor(
    readonly chainId: number,
    logger: Logger,
    private readonly blockTimeSec: number,
    endpoints = rpcEndpoints(chainId).filter((e) => e.archive),
  ) {
    this.members = endpoints.map((e) => ({
      pool: new RpcPool(chainId, logger, [e]),
      url: e.url,
      coolUntil: 0,
      fails: 0,
    }));
  }

  get hasArchive(): boolean {
    return this.members.length > 0;
  }

  /**
   * Run `fn` on the healthiest archive endpoint. The shared pool treats "Request exceeds defined
   * limit" (a 429 on Tenderly) as a block-range error and rethrows it without a cooldown, so
   * rate limits are handled here: bench the endpoint and move on to the next one.
   */
  private async call<T>(fn: (c: PublicClient) => Promise<T>): Promise<T> {
    if (this.members.length === 0) throw new Error(`chain ${this.chainId}: no archive endpoint`);
    let last: unknown;
    for (let attempt = 0; attempt < RPC_ATTEMPTS; attempt++) {
      const now = Date.now();
      const member = this.members.reduce((a, b) => {
        const aReady = a.coolUntil <= now;
        const bReady = b.coolUntil <= now;
        if (aReady !== bReady) return aReady ? a : b;
        return a.coolUntil <= b.coolUntil ? a : b;
      });
      const wait = member.coolUntil - Date.now();
      if (wait > 0) await Bun.sleep(wait);
      try {
        this.requests++;
        // A revert is an answer, not an endpoint failure: keep it from tripping the pool's cooldown.
        const result = await member.pool.call(
          'archive',
          async (c) => {
            try {
              return { value: await fn(c) };
            } catch (err) {
              if (isNoData(err)) return { noData: err };
              throw err;
            }
          },
          { maxAttempts: 1 },
        );
        if ('noData' in result) throw result.noData;
        member.fails = 0;
        return result.value as T;
      } catch (err) {
        if (isNoData(err)) {
          member.fails = 0;
          throw err;
        }
        last = err;
        member.fails++;
        member.coolUntil = Date.now() + Math.min(60_000, 3_000 * 2 ** Math.min(member.fails, 5));
      }
    }
    throw last;
  }

  async headBlock() {
    const block = await this.call((c) => c.getBlock());
    this.head = { number: Number(block.number), timestamp: Number(block.timestamp) };
    return this.head;
  }

  async timestampOf(blockNumber: number): Promise<number> {
    const cached = this.blockTs.get(blockNumber);
    if (cached !== undefined) return cached;
    const block = await this.call((c) => c.getBlock({ blockNumber: BigInt(blockNumber) }));
    const ts = Number(block.timestamp);
    this.blockTs.set(blockNumber, ts);
    return ts;
  }

  /** Block closest to (at or before) 00:00 UTC of `dayMs`; shared by every contract on the chain. */
  async blockForDay(dayMs: number, floorBlock: number): Promise<number> {
    const known = this.dayBlocks.get(dayMs);
    if (known !== undefined) return known;
    const head = this.head ?? (await this.headBlock());
    const targetSec = dayMs / 1000;
    const floorTs = await this.timestampOf(floorBlock);
    // A floor after the target (stale start_block) falls back to genesis: slower, still correct.
    let lo =
      floorTs <= targetSec
        ? { number: floorBlock, timestamp: floorTs }
        : { number: 0, timestamp: 0 };
    let hi = head;
    for (const [d, n] of this.dayBlocks) {
      // A cached day's block is at or before its 00:00, so its timestamp is at most that day.
      if (d <= dayMs && n > lo.number) lo = { number: n, timestamp: d / 1000 };
      if (d > dayMs && n + 1 < hi.number) hi = { number: n + 1, timestamp: d / 1000 + 1 };
    }
    const { block } = await blockAtOrBefore(targetSec, {
      timestampOf: (n) => this.timestampOf(n),
      lo,
      hi,
      blockTimeSec: this.blockTimeSec,
    });
    this.dayBlocks.set(dayMs, block);
    return block;
  }

  private async read<T>(fn: (c: PublicClient) => Promise<T>): Promise<T | null> {
    try {
      return await this.call(fn);
    } catch (err) {
      if (isNoData(err)) return null;
      throw err;
    }
  }

  async decimals(address: `0x${string}`): Promise<number> {
    const hit = this.decimalsCache.get(address);
    if (hit !== undefined) return hit;
    const d = await this.read((c) => c.readContract({ address, abi, functionName: 'decimals' }));
    if (d === null) throw new Error(`${address}: decimals() reverted`);
    this.decimalsCache.set(address, Number(d));
    return Number(d);
  }

  /** totalSupply at a block, or null when the contract does not exist there yet. */
  totalSupplyAt(address: `0x${string}`, block: number): Promise<bigint | null> {
    return this.read((c) =>
      c.readContract({ address, abi, functionName: 'totalSupply', blockNumber: BigInt(block) }),
    );
  }

  async sampleAt(address: `0x${string}`, dayMs: number, block: number): Promise<Sample | null> {
    const decimals = await this.decimals(address);
    const [totalSupply, sharePrice] = await Promise.all([
      this.totalSupplyAt(address, block),
      this.read((c) =>
        c.readContract({
          address,
          abi,
          functionName: 'convertToAssets',
          args: [10n ** BigInt(decimals)],
          blockNumber: BigInt(block),
        }),
      ),
    ]);
    if (totalSupply === null) return null;
    return { dayMs, block, totalSupply, sharePrice };
  }

  /**
   * First 00:00 UTC in [fromDay, lastDay] at which the contract answers totalSupply, by bisection
   * over days (about 8 probes for a year, and the day blocks are shared with every other contract
   * on the chain). Assumes it stays deployed once it exists. Null when it is dead even at lastDay.
   */
  async firstLiveDay(
    address: `0x${string}`,
    floorBlock: number,
    fromDay: number,
    lastDay: number,
  ): Promise<number | null> {
    const live = async (day: number) =>
      (await this.totalSupplyAt(address, await this.blockForDay(day, floorBlock))) !== null;
    if (fromDay > lastDay || !(await live(lastDay))) return null;
    if (await live(fromDay)) return fromDay;
    let lo = 0; // dead
    let hi = Math.round((lastDay - fromDay) / DAY_MS); // live
    while (hi - lo > 1) {
      const mid = lo + Math.floor((hi - lo) / 2);
      if (await live(fromDay + mid * DAY_MS)) hi = mid;
      else lo = mid;
    }
    return fromDay + hi * DAY_MS;
  }
}

interface Target {
  chainId: number;
  address: `0x${string}`;
  startBlock: number;
}

/**
 * Daily share-token state for every `accountable.shares` contract: totalSupply and the share
 * price convertToAssets(10^decimals) at the block closest to 00:00 UTC, written to state_samples
 * with hour = that 00:00. TVL = totalSupply x share price (docs/INDEXING.md §3).
 *
 * The work list comes from the data: every UTC day from a contract's first sample (or, for a new
 * contract, its deployment day found by bisection from sources.start_block) to today that has no
 * row yet. That makes it idempotent and resumable, and a fully caught-up run costs one query.
 * Needs archive RPC; at most MAX_SAMPLES_PER_RUN samples per run, oldest days first.
 */
export class EvmStatePipeline extends Pipeline {
  readonly name = 'evm-state';
  readonly intervalMs = 60 * 60_000;
  private backlog = false;
  private readonly samplers = new Map<number, ChainSampler>();

  override nextDelayMs(): number {
    return this.backlog ? BACKLOG_DELAY_MS : this.intervalMs;
  }

  private sampler(chainId: number): ChainSampler {
    let s = this.samplers.get(chainId);
    if (!s) {
      s = new ChainSampler(chainId, this.deps.logger, chainBlockTime(chainId));
      this.samplers.set(chainId, s);
    }
    return s;
  }

  async poll(): Promise<void> {
    const rows = await this.db
      .select({
        chainId: sources.chainId,
        address: sources.address,
        startBlock: sources.startBlock,
      })
      .from(sources)
      .where(and(eq(sources.role, 'accountable.shares'), eq(sources.active, 1)));
    const targets: Target[] = rows.map((r) => ({
      chainId: r.chainId,
      address: r.address as `0x${string}`,
      startBlock: Number(r.startBlock),
    }));
    if (targets.length === 0) return;

    const lastDay = utcDayStart(Date.now() - SETTLE_MS);
    const chains = [...new Set(targets.map((t) => t.chainId))];
    const have = await this.existing(chains);

    // Contracts with samples: the missing days are known from data alone.
    const pending = new Map<number, { target: Target; days: number[] }[]>();
    for (const t of targets) {
      const mine = have.get(`${t.chainId}:${t.address}`);
      const days = mine && mine.size > 0 ? missingDays(mine, Math.min(...mine), lastDay) : null;
      if (days && days.length === 0) continue;
      const list = pending.get(t.chainId) ?? [];
      list.push({ target: t, days: days ?? [] });
      pending.set(t.chainId, list);
    }
    this.backlog = false;
    if (pending.size === 0) return;

    const perChain = Math.ceil(MAX_SAMPLES_PER_RUN / pending.size);
    const errors: string[] = [];
    await Promise.all(
      [...pending].map(async ([chainId, list]) => {
        try {
          const left = await this.runChain(chainId, list, have, lastDay, perChain);
          if (left) this.backlog = true;
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          errors.push(`chain ${chainId}: ${message.slice(0, 300)}`);
        }
      }),
    );
    if (errors.length > 0) throw new Error(errors.join(' | '));
  }

  /** hour (ms) per `${chainId}:${address}`, from state_samples. */
  private async existing(chains: number[]): Promise<Map<string, Set<number>>> {
    const out = new Map<string, Set<number>>();
    const rows = await this.db
      .select({
        chainId: stateSamples.chainId,
        address: stateSamples.address,
        hour: stateSamples.hour,
        block: stateSamples.blockNumber,
      })
      .from(stateSamples)
      .where(inArray(stateSamples.chainId, chains));
    for (const r of rows) {
      const k = `${r.chainId}:${r.address}`;
      const set = out.get(k) ?? new Set<number>();
      set.add(r.hour.getTime());
      out.set(k, set);
      // Day -> block is shared by every contract on the chain, so persisted samples seed the cache.
      this.sampler(r.chainId).dayBlocks.set(r.hour.getTime(), Number(r.block));
    }
    return out;
  }

  /** Returns true when work remains after the budget. */
  private async runChain(
    chainId: number,
    list: { target: Target; days: number[] }[],
    have: Map<string, Set<number>>,
    lastDay: number,
    budget: number,
  ): Promise<boolean> {
    const s = this.sampler(chainId);
    if (!s.hasArchive) {
      this.logger.warn({ pipeline: this.name, chainId }, 'no archive endpoint, skipping');
      return false;
    }
    const requestsBefore = s.requests;
    const startedAt = performance.now();
    const head = await s.headBlock();

    // New contracts: find the first day the contract exists.
    for (const item of list) {
      if (item.days.length > 0) continue;
      const floorTs = await s.timestampOf(item.target.startBlock);
      const first = await s.firstLiveDay(
        item.target.address,
        item.target.startBlock,
        utcDayCeil(floorTs * 1000),
        lastDay,
      );
      if (first === null) {
        this.logger.warn(
          { pipeline: this.name, chainId, address: item.target.address },
          'contract not live yet, skipping',
        );
        continue;
      }
      item.days = missingDays(new Set(), first, lastDay);
    }

    // Oldest day first, so contracts on the same day share one block lookup.
    const work = list
      .flatMap(({ target, days }) => days.map((dayMs) => ({ target, dayMs })))
      .toSorted((a, b) => a.dayMs - b.dayMs);
    const todo = work.slice(0, budget);
    let written = 0;
    let buffer: (typeof stateSamples.$inferInsert)[] = [];
    const flush = async () => {
      if (buffer.length === 0) return;
      await this.db
        .insert(stateSamples)
        .values(buffer)
        .onConflictDoUpdate({
          target: [stateSamples.chainId, stateSamples.address, stateSamples.hour],
          set: {
            blockNumber: sqlExcluded('block_number'),
            totalSupply: sqlExcluded('total_supply'),
            sharePrice: sqlExcluded('share_price'),
          },
        });
      written += buffer.length;
      buffer = [];
    };
    try {
      for (const { target, dayMs } of todo) {
        const block = await s.blockForDay(dayMs, target.startBlock);
        const sample = await s.sampleAt(target.address, dayMs, block);
        if (!sample) {
          // Not deployed at that day's block (start_block was a rough estimate): leave it out.
          continue;
        }
        buffer.push({
          chainId,
          address: target.address,
          hour: new Date(dayMs),
          blockNumber: block,
          totalSupply: sample.totalSupply.toString(),
          sharePrice: sample.sharePrice?.toString() ?? null,
        });
        if (buffer.length >= WRITE_CHUNK) await flush();
      }
    } finally {
      await flush();
    }
    const remaining = work.length - todo.length;
    this.logger.info(
      {
        pipeline: this.name,
        chainId,
        written,
        remaining,
        head: head.number,
        requests: s.requests - requestsBefore,
        seconds: Math.round((performance.now() - startedAt) / 100) / 10,
      },
      'state samples stored',
    );
    return remaining > 0;
  }
}

const sqlExcluded = (column: string) => sql.raw(`excluded.${column}`);
const chainBlockTime = (chainId: number) => chainConfig(chainId).blockTimeSec;
