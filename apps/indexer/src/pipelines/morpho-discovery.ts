import { rpcEndpoints } from '@bearing/chains';
import {
  MORPHO_CONTRACTS,
  MORPHO_DISCOVERY_SEED,
  MORPHO_DISCOVERY_SOURCE,
  MORPHO_EVENTS,
  morphoDiscoverySnapshotSchema,
  type MorphoDiscoveryChain,
  type MorphoDiscoverySnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq } from 'drizzle-orm';
import { parseAbiItem, type Hex, type Log } from 'viem';
import { isRangeError } from '../rpc/errors';
import type { RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';

/**
 * eth_getLogs calls one run may spend per chain, one every LOG_CALL_GAP_MS. The pool is shared with
 * logs-forward and every other pipeline of the chain (rpcPool is one per chain, paced at about 8
 * calls a second per endpoint), so a run takes at most a quarter of the widest endpoint for about
 * 2.5 minutes of every 30. At the head a run needs a few calls per chain. A chain that has not
 * reached its head stays incomplete and the market and vault pipelines keep that chain's previous
 * lists until it has.
 */
const LOG_CALLS_PER_RUN = 300;
const LOG_CALL_GAP_MS = 500;

const EVENTS = {
  createMarket: parseAbiItem(MORPHO_EVENTS.createMarket),
  createMetaMorpho: parseAbiItem(MORPHO_EVENTS.createMetaMorpho),
  createVaultV2: parseAbiItem(MORPHO_EVENTS.createVaultV2),
};

const lower = (s: string) => s.toLowerCase();

/**
 * Where a chain's scan continues: the stored state or the seed, whichever reached further (a row
 * written before the seed shipped starts lower and is a subset of it, both scanning from the
 * deploy block), else the block before the deploy block.
 */
export function scanStart(
  stored: MorphoDiscoveryChain | undefined,
  seed: MorphoDiscoveryChain | undefined,
  from: number,
): MorphoDiscoveryChain {
  if (seed && (!stored || seed.scannedTo > stored.scannedTo))
    return stored
      ? {
          ...seed,
          markets: { ...stored.markets, ...seed.markets },
          vaults: { ...stored.vaults, ...seed.vaults },
        }
      : seed;
  return stored ?? { scannedTo: from - 1, head: from, markets: {}, vaults: {} };
}

/** Fold decoded logs into a chain's discovery state. Pure; later logs win. */
export function foldLogs(prev: MorphoDiscoveryChain, logs: Log[]): MorphoDiscoveryChain {
  const out: MorphoDiscoveryChain = {
    ...prev,
    markets: { ...prev.markets },
    vaults: { ...prev.vaults },
  };
  for (const l of logs as (Log & { eventName?: string; args?: Record<string, unknown> })[]) {
    const block = Number(l.blockNumber);
    const a = l.args ?? {};
    if (l.eventName === 'CreateMarket') {
      const p = a.marketParams as {
        loanToken: string;
        collateralToken: string;
        oracle: string;
        irm: string;
        lltv: bigint;
      };
      out.markets[lower(a.id as string)] = [
        lower(p.loanToken),
        lower(p.collateralToken),
        lower(p.oracle),
        lower(p.irm),
        p.lltv.toString(),
        block,
      ];
    } else if (l.eventName === 'CreateMetaMorpho') {
      out.vaults[lower(a.metaMorpho as string)] = [
        'v1',
        lower(l.address),
        lower(a.asset as string),
        block,
      ];
    } else if (l.eventName === 'CreateVaultV2') {
      out.vaults[lower(a.newVaultV2 as string)] = [
        'v2',
        lower(l.address),
        lower(a.asset as string),
        block,
      ];
    }
  }
  return out;
}

/**
 * Morpho Blue markets and MetaMorpho / Vault V2 vaults from chain logs (source morpho:discovery, newest row only). Each run continues every chain from its
 * cursor; the first run starts from MORPHO_DISCOVERY_SEED. Topic-filtered eth_getLogs over the
 * Morpho contracts only: the evm-logs lanes would pull every Supply and Borrow on Morpho Blue.
 */
export class MorphoDiscoveryPipeline extends Pipeline {
  readonly name = 'morpho-discovery';
  readonly intervalMs = 30 * 60_000;

  constructor(
    deps: PipelineDeps,
    private readonly pools: Map<number, RpcPool>,
    private readonly seeds: Readonly<Record<number, MorphoDiscoveryChain>> = MORPHO_DISCOVERY_SEED,
  ) {
    super(deps);
  }

  async poll(): Promise<void> {
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, MORPHO_DISCOVERY_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const prev = row ? morphoDiscoverySnapshotSchema.parse(row.payload) : null;
    const next = await this.collect(prev);
    await this.db
      .insert(apiSnapshots)
      .values({ source: MORPHO_DISCOVERY_SOURCE, status: 200, payload: next });
    this.logger.info(
      {
        pipeline: this.name,
        chains: Object.fromEntries(
          Object.entries(next.chains).map(([id, c]) => [
            id,
            {
              scannedTo: c.scannedTo,
              head: c.head,
              markets: Object.keys(c.markets).length,
              vaults: Object.keys(c.vaults).length,
            },
          ]),
        ),
      },
      'discovery stored',
    );
  }

  /** Continue every chain's scan. A chain that fails keeps its previous state. Touches no database. */
  async collect(prev: MorphoDiscoverySnapshot | null): Promise<MorphoDiscoverySnapshot> {
    const chains: MorphoDiscoverySnapshot['chains'] = { ...prev?.chains };
    for (const [id, contracts] of Object.entries(MORPHO_CONTRACTS)) {
      const chainId = Number(id);
      const pool = this.pools.get(chainId);
      if (!pool) continue;
      const start = scanStart(chains[id], this.seeds[chainId], contracts.from);
      try {
        const head = Number(await pool.call('any', (c) => c.getBlockNumber(), { maxAttempts: 4 }));
        const addresses = [
          contracts.blue,
          ...contracts.metaMorphoFactories,
          ...contracts.vaultV2Factories,
        ];
        const { logs, scannedTo } = await this.scanLogs(pool, addresses, start.scannedTo + 1, head);
        chains[id] = { ...foldLogs(start, logs), scannedTo, head };
      } catch (err) {
        this.logger.warn({ chainId, err: String(err).slice(0, 200) }, 'morpho discovery failed');
        // A chain that never scanned keeps no state (see discoveryComplete).
        if (start.head !== start.scannedTo + 1) chains[id] = start;
        else delete chains[id];
      }
    }
    return morphoDiscoverySnapshotSchema.parse({
      fetchedAt: new Date().toISOString(),
      chains,
    });
  }

  /**
   * The three Morpho events from `addresses` over [from, to], within the per-run call budget. An
   * endpoint that refuses a range is remembered with half of it as its cap and skipped for wider
   * windows (same scheme as the Pendle discovery: Tenderly's keyless gateway caps at 1,500 blocks
   * while the chain config says 100,000).
   */
  private async scanLogs(
    pool: RpcPool,
    addresses: Hex[],
    from: number,
    to: number,
  ): Promise<{ logs: Log[]; scannedTo: number }> {
    const found: Log[] = [];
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
    while (cursor <= to && calls < LOG_CALLS_PER_RUN) {
      if (calls > 0) await Bun.sleep(LOG_CALL_GAP_MS);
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
                address: addresses,
                events: Object.values(EVENTS),
                fromBlock: BigInt(cursor),
                toBlock: BigInt(end),
                strict: true,
              });
            } catch (err) {
              if (isRangeError(err)) cap.set(endpoint.url, Math.floor(span / 2));
              throw err;
            }
          },
          { minRange: span, maxAttempts: 3 },
        );
        found.push(...(logs as Log[]));
        cursor = end + 1;
        throttled = 0;
        // Windows shrunk after a timeout grow back while they answer.
        size = Math.min(widest(), size * 2);
        if (calls % 100 === 0)
          this.logger.info({ chainId: pool.chainId, cursor, to, calls }, 'morpho discovery');
      } catch (err) {
        // Rate limited: stop this chain for the run and keep what was scanned, so the endpoint
        // recovers for the pipelines that share it.
        if (/\b429\b|rate limit|too many requests/i.test(String(err))) {
          if (cursor > from) break;
          throw err;
        }
        // A busy endpoint times out on a wide window: halve it (mevblocker does at 10,000 blocks).
        if (/took too long|timed? ?out/i.test(String(err)) && size > 100 && ++throttled <= 20) {
          size = Math.max(100, Math.floor(size / 2));
          continue;
        }
        if (!isRangeError(err) || size <= 100) {
          // Keep what was scanned: the cursor only covers ranges that answered.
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
