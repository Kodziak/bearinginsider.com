import { ROLE_ABI, type ContractRole } from '@bearing/chains';
import { pipelineState, rawLogs, sources } from '@bearing/db';
import { and, eq, gte, inArray, sql } from 'drizzle-orm';
import { decodeEventLog, type Log } from 'viem';
import { AdaptiveRange } from '../rpc/chunker';
import { isRangeError } from '../rpc/errors';
import { RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';

type Source = typeof sources.$inferSelect;
type Lane = 'forward' | 'backfill';

/** Max chunks one backfill cycle may spend before yielding (keeps cycles short and restartable). */
const BACKFILL_CHUNKS_PER_CYCLE = 50;
/** Addresses per eth_getLogs call. Public endpoints accept far more; this keeps responses small. */
const MAX_ADDRESSES_PER_CALL = 100;

/**
 * Logs for every registered contract on one chain, up to the finalized block.
 *
 * Two lanes share this class (docs/INDEXING.md §4):
 * - forward: sources within one log range of head, fetched together in one call per chunk.
 * - backfill: sources further behind (new vaults), walked from their cursor in adaptive
 *   chunks, on their own timer so they never delay the forward lane.
 *
 * Each chunk writes its logs and advances its sources' cursors in one transaction.
 */
export class EvmLogsPipeline extends Pipeline {
  readonly name: string;
  readonly intervalMs: number;
  private readonly range: AdaptiveRange;
  private pending = false;
  private readonly blockTimes = new Map<number, Date>();

  constructor(
    deps: PipelineDeps,
    private readonly pool: RpcPool,
    private readonly lane: Lane,
  ) {
    super(deps);
    this.name = `logs-${lane}:${pool.chainId}`;
    this.intervalMs = lane === 'forward' ? 60_000 : 30_000;
    this.range = new AdaptiveRange(pool.maxLogRange);
  }

  override nextDelayMs(): number {
    return this.lane === 'backfill' && this.pending ? 1_000 : this.intervalMs;
  }

  async poll(): Promise<void> {
    const head = await this.pool.finalizedBlock();
    if (this.lane === 'forward') await this.recordHead(head);
    const all = await this.db
      .select()
      .from(sources)
      .where(and(eq(sources.chainId, this.pool.chainId), eq(sources.active, 1)));

    const window = this.pool.maxLogRange;
    const isForward = (s: Source) => head - s.syncedTo <= window;

    if (this.lane === 'forward') {
      const group = all.filter(isForward).filter((s) => s.syncedTo < head);
      if (group.length === 0) return;
      const from = Math.min(...group.map((s) => s.syncedTo)) + 1;
      await this.sync(group, from, head, Number.POSITIVE_INFINITY);
      return;
    }

    // Lagging sources that share (roughly) the same cursor walk together in one
    // multi-address call, so 200 contracts registered at a chain floor cost the
    // same number of calls as one. Re-fetching a few blocks a source already has is
    // harmless (idempotent upserts, cursors only move forward).
    let lagging = all.filter((s) => !isForward(s)).toSorted((a, b) => a.syncedTo - b.syncedTo);
    this.pending = lagging.length > 0;
    let budget = BACKFILL_CHUNKS_PER_CYCLE;
    while (budget > 0 && lagging.length > 0) {
      const min = lagging[0]!.syncedTo;
      const group = lagging
        .filter((s) => s.syncedTo - min <= this.range.max)
        .slice(0, MAX_ADDRESSES_PER_CALL);
      budget -= await this.sync(group, min + 1, head, budget);
      const done = new Set(group.map((s) => s.id));
      lagging = lagging.filter((s) => !done.has(s.id));
    }
  }

  /** Finalized head per chain, so readers can show lag and backfill progress without RPC. */
  private async recordHead(head: number): Promise<void> {
    const name = `chain:${this.pool.chainId}`;
    const metadata = { finalized: head, at: new Date().toISOString() };
    await this.db
      .insert(pipelineState)
      .values({ name, lastRunAt: new Date(), lastOkAt: new Date(), metadata })
      .onConflictDoUpdate({
        target: pipelineState.name,
        set: { lastRunAt: new Date(), lastOkAt: new Date(), metadata },
      });
  }

  /** Walks [from, to] in chunks for the given sources. Returns the number of chunks used. */
  private async sync(group: Source[], from: number, to: number, budget: number): Promise<number> {
    const roles = new Map(group.map((s) => [s.address, s.role as ContractRole]));
    const addresses = group.map((s) => s.address as `0x${string}`);
    const ids = group.map((s) => s.id);
    let cursor = from;
    let used = 0;

    while (cursor <= to && used < budget) {
      const end = Math.min(to, cursor + this.range.size - 1);
      let logs: Log[];
      try {
        logs = await this.pool.call(
          'logs',
          (c) => c.getLogs({ address: addresses, fromBlock: BigInt(cursor), toBlock: BigInt(end) }),
          { minRange: end - cursor + 1 },
        );
      } catch (err) {
        if (isRangeError(err) && this.range.size > this.range.min) {
          this.range.shrink();
          continue;
        }
        throw err;
      }
      this.range.grow();
      used += 1;

      const rows = await this.toRows(logs, roles);
      await this.db.transaction(async (tx) => {
        for (let i = 0; i < rows.length; i += 1000) {
          await tx
            .insert(rawLogs)
            .values(rows.slice(i, i + 1000))
            .onConflictDoNothing();
        }
        // Contiguity guard: only advance sources whose cursor reaches this chunk's start.
        await tx
          .update(sources)
          .set({ syncedTo: sql`greatest(${sources.syncedTo}, ${end})`, updatedAt: new Date() })
          .where(and(inArray(sources.id, ids), gte(sources.syncedTo, cursor - 1)));
      });

      if (rows.length > 0 || this.lane === 'backfill') {
        this.logger.info(
          { pipeline: this.name, from: cursor, to: end, logs: rows.length, sources: ids.length },
          'chunk stored',
        );
      }
      cursor = end + 1;
    }
    return used;
  }

  private async toRows(logs: Log[], roles: Map<string, ContractRole>) {
    const missing = [
      ...new Set(
        logs
          .filter((l) => !('blockTimestamp' in l && l.blockTimestamp))
          .map((l) => Number(l.blockNumber)),
      ),
    ].filter((n) => !this.blockTimes.has(n));
    for (const n of missing) {
      const block = await this.pool.call('any', (c) => c.getBlock({ blockNumber: BigInt(n) }));
      this.blockTimes.set(n, new Date(Number(block.timestamp) * 1000));
    }
    if (this.blockTimes.size > 50_000) this.blockTimes.clear();

    return logs.map((log) => {
      const address = log.address.toLowerCase();
      const ts =
        'blockTimestamp' in log && log.blockTimestamp
          ? new Date(Number(log.blockTimestamp) * 1000)
          : this.blockTimes.get(Number(log.blockNumber))!;
      const decoded = decode(roles.get(address), log);
      return {
        chainId: this.pool.chainId,
        blockNumber: Number(log.blockNumber),
        blockTime: ts,
        txHash: log.transactionHash!,
        logIndex: Number(log.logIndex),
        address,
        topic0: log.topics[0] ?? null,
        topics: log.topics as string[],
        data: log.data,
        event: decoded?.event ?? null,
        args: decoded?.args ?? null,
      };
    });
  }
}

function decode(role: ContractRole | undefined, log: Log) {
  const abi = role ? ROLE_ABI[role] : undefined;
  if (!abi || abi.length === 0) return null;
  try {
    const { eventName, args } = decodeEventLog({
      abi,
      data: log.data,
      topics: log.topics as [`0x${string}`, ...`0x${string}`[]],
      strict: false,
    });
    return { event: eventName ?? null, args: stringifyBigints(args) };
  } catch {
    return null;
  }
}

function stringifyBigints(value: unknown): Record<string, unknown> {
  return JSON.parse(
    JSON.stringify(value ?? {}, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)),
  ) as Record<string, unknown>;
}
