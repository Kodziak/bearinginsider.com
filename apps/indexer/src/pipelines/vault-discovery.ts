import { rpcEndpoints } from '@bearing/chains';
import {
  discoverySnapshotSchema,
  planRange,
  type DiscoveryChain,
  type DiscoveryChainState,
  type DiscoveryConfig,
  type DiscoverySnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq } from 'drizzle-orm';
import { parseAbiItem, type AbiEvent, type Log } from 'viem';
import { isRangeError } from '../rpc/errors';
import type { RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';

/**
 * RPC calls one run may spend per chain (nonce reads and eth_getLogs), one every CALL_GAP_MS. The
 * pool is shared with every other pipeline of the chain, so a run takes a small part of it; a
 * chain that has not reached its head stays incomplete and the vault pipeline keeps that chain's
 * previous list until it has. At the head a run needs two or three calls per chain.
 */
const CALLS_PER_RUN = 300;
const CALL_GAP_MS = 400;

const lower = (s: string) => s.toLowerCase();

/** Fold decoded factory logs into a chain's state. Pure; the first sighting of a vault wins. */
export function foldDiscoveryLogs(
  prev: DiscoveryChainState,
  logs: readonly Log[],
  config: DiscoveryConfig,
): DiscoveryChainState {
  const vaults = { ...prev.vaults };
  for (const l of logs as (Log & { eventName?: string; args?: Record<string, unknown> })[]) {
    const ev = config.events.find((e) => e.signature.includes(`event ${l.eventName}(`));
    const vault = ev ? l.args?.[ev.vaultArg] : undefined;
    if (typeof vault !== 'string') continue;
    const key = lower(vault);
    if (!vaults[key]) vaults[key] = [lower(l.address), Number(l.blockNumber)];
  }
  return { ...prev, vaults };
}

export interface DiscoveryPipelineOptions {
  name: string;
  source: string;
  config: DiscoveryConfig;
}

/**
 * Vaults of one provider from its factories' creation events (source `options.source`, newest row
 * only). Each run continues every chain from its cursor, guided by the factories' nonces (see
 * packages/core/src/vault-discovery.ts).
 */
export class VaultDiscoveryPipeline extends Pipeline {
  readonly name: string;
  readonly intervalMs = 30 * 60_000;
  private readonly events: AbiEvent[];

  constructor(
    deps: PipelineDeps,
    private readonly pools: Map<number, RpcPool>,
    private readonly options: DiscoveryPipelineOptions,
  ) {
    super(deps);
    this.name = options.name;
    this.events = options.config.events.map((e) => parseAbiItem(e.signature) as AbiEvent);
  }

  async poll(): Promise<void> {
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, this.options.source))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const prev = row ? discoverySnapshotSchema.parse(row.payload) : null;
    const next = await this.collect(prev);
    await this.db
      .insert(apiSnapshots)
      .values({ source: this.options.source, status: 200, payload: next });
    this.logger.info(
      {
        pipeline: this.name,
        chains: Object.fromEntries(
          Object.entries(next.chains).map(([id, c]) => [
            id,
            { scannedTo: c.scannedTo, head: c.head, vaults: Object.keys(c.vaults).length },
          ]),
        ),
      },
      'discovery stored',
    );
  }

  /** Continue every chain's scan. A chain that fails keeps its previous state. Touches no database. */
  async collect(
    prev: DiscoverySnapshot | null,
    budget = CALLS_PER_RUN,
  ): Promise<DiscoverySnapshot> {
    const chains: DiscoverySnapshot['chains'] = { ...prev?.chains };
    await Promise.all(
      Object.entries(this.options.config.chains).map(async ([id, chain]) => {
        const pool = this.pools.get(Number(id));
        if (!pool) return;
        const start: DiscoveryChainState = chains[id] ?? {
          scannedTo: chain.from - 1,
          head: chain.from,
          vaults: {},
        };
        try {
          chains[id] = await this.scanChain(pool, chain, start, budget);
        } catch (err) {
          this.logger.warn(
            { pipeline: this.name, chainId: Number(id), err: String(err).slice(0, 200) },
            'discovery failed',
          );
          // A chain that never scanned keeps no state: a stored start block would read as a
          // finished scan with no vaults (discoveryDone allows a slack of blocks below the head).
          if (start.head !== start.scannedTo + 1) chains[id] = start;
          else delete chains[id];
        }
      }),
    );
    return discoverySnapshotSchema.parse({ fetchedAt: new Date().toISOString(), chains });
  }

  /**
   * From the cursor to the head: a range whose factories' summed nonce did not move is skipped, one
   * that fits a log window is read, any other is halved. Ranges are taken left to right, so the
   * cursor only ever covers ranges that are done.
   */
  private async scanChain(
    pool: RpcPool,
    chain: DiscoveryChain,
    start: DiscoveryChainState,
    budget: number,
  ): Promise<DiscoveryChainState> {
    let calls = 0;
    const call = async <T>(fn: () => Promise<T>): Promise<T> => {
      if (calls > 0) await Bun.sleep(CALL_GAP_MS);
      calls++;
      return fn();
    };
    const head = Number(await call(() => pool.call('any', (c) => c.getBlockNumber())));
    let state: DiscoveryChainState = { ...start, head };
    if (start.scannedTo >= head) return state;

    const nonces = new Map<number, number>();
    const nonceAt = async (block: number): Promise<number> => {
      if (block < chain.from - 1) return 0;
      const hit = nonces.get(block);
      if (hit !== undefined) return hit;
      let sum = 0;
      for (const f of chain.factories)
        sum += await call(() =>
          pool.call('archive', (c) =>
            c.getTransactionCount({ address: f as `0x${string}`, blockNumber: BigInt(block) }),
          ),
        );
      nonces.set(block, sum);
      return sum;
    };

    let window = Math.max(100, ...rpcEndpoints(pool.chainId).map((e) => e.maxLogRange));
    const stack: [number, number][] = [[start.scannedTo + 1, head]];
    let cursor = start.scannedTo;
    while (stack.length > 0 && calls < budget) {
      const range = stack.pop()!;
      const [a, b] = range;
      try {
        const created = (await nonceAt(b)) - (await nonceAt(a - 1));
        const plan = planRange(range, created, window);
        if (plan.kind === 'split') {
          stack.push(plan.parts[1], plan.parts[0]);
          continue;
        }
        if (plan.kind === 'logs') {
          const span = b - a + 1;
          try {
            const logs = await call(() =>
              pool.call(
                'logs',
                (c) =>
                  c.getLogs({
                    address: chain.factories as `0x${string}`[],
                    events: this.events,
                    fromBlock: BigInt(a),
                    toBlock: BigInt(b),
                    strict: true,
                  }),
                { minRange: span, maxAttempts: 3 },
              ),
            );
            state = foldDiscoveryLogs(state, logs as Log[], this.options.config);
          } catch (err) {
            if (!isRangeError(err) || span <= 100) throw err;
            window = Math.max(100, Math.floor(span / 2));
            stack.push(range);
            continue;
          }
        }
        cursor = b;
      } catch (err) {
        // Rate limited or failing: keep what is done, so the endpoint recovers for the pipelines
        // that share it. Nothing done yet: the chain keeps its previous state.
        if (cursor > start.scannedTo) break;
        throw err;
      }
    }
    this.logger.info(
      { pipeline: this.name, chainId: pool.chainId, calls, scannedTo: cursor, head },
      'discovery scan',
    );
    return { ...state, scannedTo: cursor };
  }
}
