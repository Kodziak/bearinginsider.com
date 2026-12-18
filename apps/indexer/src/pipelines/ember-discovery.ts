import { rpcEndpoints } from '@bearing/chains';
import {
  EMBER_DISCOVERY_CHAINS,
  EMBER_DISCOVERY_SEED,
  EMBER_DISCOVERY_SOURCE,
  EMBER_VAULT_CREATED,
  emberDiscoverySnapshotSchema,
  emberVaultCheck,
  type EmberDiscoveryChain,
  type EmberDiscoverySnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq } from 'drizzle-orm';
import { parseAbiItem, type Hex, type Log, type PublicClient } from 'viem';
import { isRangeError } from '../rpc/errors';
import type { RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';

/**
 * Ember's EVM vaults from their VaultCreated logs (source ember:discovery, newest row only; see
 * packages/core/src/ember-discovery.ts for the checks). Each run continues every chain from its
 * cursor, the first from EMBER_DISCOVERY_SEED. The filter is the topic alone, from any address:
 * there is no factory to filter on. Per chain and run at most LOG_CALLS_PER_RUN eth_getLogs calls,
 * one every LOG_CALL_GAP_MS, and the chain stops at the first 429. Each new emitter costs one
 * eth_getTransaction and, when its sender is not an Ember deployer, one eth_getStorageAt.
 */
export const LOG_CALLS_PER_RUN = 300;
const LOG_CALL_GAP_MS = 500;
const HEAD_MARGIN = 20;

const EVENT = parseAbiItem(EMBER_VAULT_CREATED);
const isTimeout = (err: unknown) => /took too long|timed? ?out/i.test(String(err));

/** keccak256('eip1967.proxy.implementation') - 1. */
const IMPLEMENTATION_SLOT =
  '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc' as const;

type CreatedLog = Log & {
  args?: { vault?: string; name?: string; symbol?: string; collateralToken?: string };
};

export interface DiscoveryPool {
  chainId: number;
  call: RpcPool['call'];
}

export class EmberDiscoveryPipeline extends Pipeline {
  readonly name = 'ember-discovery';
  readonly intervalMs = 60 * 60_000;

  constructor(
    deps: PipelineDeps,
    private readonly pools: ReadonlyMap<number, DiscoveryPool>,
    private readonly opts: { callsPerRun?: number; gapMs?: number } = {},
  ) {
    super(deps);
  }

  async poll(): Promise<void> {
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, EMBER_DISCOVERY_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const prev = row ? emberDiscoverySnapshotSchema.parse(row.payload) : null;
    const next = await this.collect(prev);
    await this.db
      .insert(apiSnapshots)
      .values({ source: EMBER_DISCOVERY_SOURCE, status: 200, payload: next });
    this.logger.info(
      {
        pipeline: this.name,
        chains: Object.fromEntries(
          Object.entries(next.chains).map(([id, c]) => [
            id,
            {
              scannedTo: c.scannedTo,
              head: c.head,
              vaults: Object.keys(c.vaults).length,
              rejected: Object.keys(c.rejected).length,
            },
          ]),
        ),
      },
      'discovery stored',
    );
  }

  /** Continue every chain's scan. A chain that fails keeps what it had. Touches no database. */
  async collect(prev: EmberDiscoverySnapshot | null): Promise<EmberDiscoverySnapshot> {
    const chains: EmberDiscoverySnapshot['chains'] = { ...prev?.chains };
    let failed = false;
    for (const [id, conf] of Object.entries(EMBER_DISCOVERY_CHAINS)) {
      const chainId = Number(id);
      const pool = this.pools.get(chainId);
      if (!pool) continue;
      const start: EmberDiscoveryChain = chains[id] ??
        EMBER_DISCOVERY_SEED.chains[id] ?? {
          scannedTo: conf.from - 1,
          head: conf.from,
          vaults: {},
          rejected: {},
        };
      try {
        // A few blocks short of the head: a node a little behind the others could miss a log there.
        const head =
          Number(await pool.call('any', (c) => c.getBlockNumber(), { maxAttempts: 4 })) -
          HEAD_MARGIN;
        const { logs, scannedTo } = await this.scanLogs(pool, start.scannedTo + 1, head);
        chains[id] = { ...(await this.fold(pool, start, logs)), scannedTo, head };
      } catch (err) {
        this.logger.warn({ chainId, err: String(err).slice(0, 200) }, 'ember discovery failed');
        // A chain that never scanned keeps no state (see emberDiscoveryComplete); one that did keeps
        // its last state, and the snapshot keeps the previous time (below).
        failed = true;
        if (start.head !== start.scannedTo + 1) chains[id] = start;
        else delete chains[id];
      }
    }
    // `fetchedAt` is when every complete chain was last scanned up to its head: when one failed
    // this run, the previous time stands (ember-vaults keeps API vaults created after it).
    const fetchedAt =
      failed && prev
        ? prev.fetchedAt
        : failed
          ? EMBER_DISCOVERY_SEED.fetchedAt
          : new Date().toISOString();
    return emberDiscoverySnapshotSchema.parse({ fetchedAt, chains });
  }

  /** Check each new emitter and add it to the accepted or rejected list. */
  private async fold(
    pool: DiscoveryPool,
    prev: EmberDiscoveryChain,
    logs: CreatedLog[],
  ): Promise<EmberDiscoveryChain> {
    const out: EmberDiscoveryChain = {
      ...prev,
      vaults: { ...prev.vaults },
      rejected: { ...prev.rejected },
    };
    for (const l of logs) {
      const emitter = l.address.toLowerCase();
      const a = l.args ?? {};
      if (out.vaults[emitter] || !a.vault) continue;
      const tx = await pool.call('any', (c: PublicClient) =>
        c.getTransaction({ hash: l.transactionHash! }),
      );
      const base = { emitter, vault: a.vault, txFrom: tx.from };
      let why = emberVaultCheck(pool.chainId, base);
      if (why && why !== 'emitter is not the vault it names') {
        const raw = await pool.call('archive', (c: PublicClient) =>
          c.getStorageAt({ address: emitter as Hex, slot: IMPLEMENTATION_SLOT }),
        );
        const implementation = raw && BigInt(raw) !== 0n ? `0x${raw.slice(-40)}` : null;
        why = emberVaultCheck(pool.chainId, { ...base, implementation });
      }
      if (why) {
        out.rejected[emitter] = why;
        continue;
      }
      delete out.rejected[emitter];
      out.vaults[emitter] = [
        Number(l.blockNumber),
        tx.from.toLowerCase(),
        (a.collateralToken ?? '').toLowerCase(),
        a.symbol ?? '',
        a.name ?? '',
      ];
    }
    return out;
  }

  /**
   * VaultCreated logs over [from, to] within the per-run budget. An endpoint that refuses a range
   * is remembered with half of it as its cap (Monad's rpc2 takes 2,000 blocks for this filter,
   * not the 5,000 configured), as in morpho-discovery.
   */
  private async scanLogs(
    pool: DiscoveryPool,
    from: number,
    to: number,
  ): Promise<{ logs: CreatedLog[]; scannedTo: number }> {
    const budget = this.opts.callsPerRun ?? LOG_CALLS_PER_RUN;
    const gap = this.opts.gapMs ?? LOG_CALL_GAP_MS;
    const found: CreatedLog[] = [];
    const cap = new Map<string, number>();
    const widest = () =>
      Math.max(
        100,
        ...rpcEndpoints(pool.chainId).map((e) =>
          Math.min(e.maxLogRange, cap.get(e.url) ?? Infinity),
        ),
      );
    let size = widest();
    let cursor = from;
    let calls = 0;
    let throttled = 0;
    while (cursor <= to && calls < budget) {
      if (calls > 0) await Bun.sleep(gap);
      const end = Math.min(to, cursor + size - 1);
      const span = end - cursor + 1;
      calls++;
      try {
        const logs = await pool.call(
          'logs',
          async (c, endpoint) => {
            if ((cap.get(endpoint.url) ?? Infinity) < span)
              throw new Error(
                `skip: ${endpoint.url} refused ranges above ${cap.get(endpoint.url)}`,
              );
            try {
              return await c.getLogs({
                event: EVENT,
                fromBlock: BigInt(cursor),
                toBlock: BigInt(end),
                strict: true,
              });
            } catch (err) {
              // A topic-only filter over many blocks can also just time out (mevblocker).
              if (isRangeError(err) || isTimeout(err)) {
                const max = /maximum (\d+)/i.exec(String(err))?.[1];
                cap.set(endpoint.url, max ? Math.min(Number(max), span - 1) : Math.floor(span / 2));
              }
              throw err;
            }
          },
          { minRange: span, maxAttempts: 3 },
        );
        found.push(...(logs as CreatedLog[]));
        cursor = end + 1;
        throttled = 0;
        size = Math.min(widest(), size * 2);
        if (calls % 200 === 0)
          this.logger.info({ chainId: pool.chainId, cursor, to, calls }, 'ember discovery');
      } catch (err) {
        // Rate limited: stop this chain for the run and keep what was scanned.
        if (/\b429\b|rate limit|too many requests|request limit/i.test(String(err))) {
          if (cursor > from) break;
          throw err;
        }
        // Timed out, or every endpoint left has already refused or timed out at this span.
        if ((isTimeout(err) || /\bskip: /.test(String(err))) && size > 100 && ++throttled <= 20) {
          const next = widest();
          size = next < size ? next : Math.max(100, Math.floor(size / 2));
          continue;
        }
        if (!isRangeError(err) || size <= 100) {
          if (cursor > from) break;
          throw err;
        }
        const next = widest();
        size = next < size ? next : Math.max(100, Math.floor(size / 2));
      }
    }
    return { logs: found, scannedTo: cursor - 1 };
  }
}
