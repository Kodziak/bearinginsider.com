import { xstockChain } from '@bearing/chains';
import {
  XSTOCKS_API,
  XSTOCKS_CATALOG_SOURCE,
  XSTOCKS_SUPPLY_SOURCE,
  XSTOCK_NETWORKS,
  XSTOCK_TRACKED_CHAIN_IDS,
  xstocksCatalogSnapshotSchema,
  xstocksSupplySnapshotSchema,
  xstocksWalletsSchema,
  type XstocksCatalogSnapshot,
  type XstocksSupplySnapshot,
} from '@bearing/core';
import { apiSnapshots, xstockSupplyDaily } from '@bearing/db';
import { and, desc, eq, lt, sql } from 'drizzle-orm';
import {
  createPublicClient,
  fallback,
  formatUnits,
  http,
  parseAbi,
  type Address,
  type PublicClient,
} from 'viem';
import { JSON_HEADERS } from '../http';
import { Pipeline } from './base';

/**
 * On-chain supply of every xStock on the nine tracked EVM chains. Per chain: one pinned block, then
 * multicall3 reads of totalSupply() and the balance of
 * each Backed EVM system wallet for every token deployed there, plus multiplier() on Ethereum.
 * totalSupply and balanceOf already include the rebasing multiplier. The multiplier is stored for
 * display only and never applied here. isPaused() is read from every token at the same block. The
 * list of Backed's system wallets is the one input that has no chain source (Backed's API).
 */

/** Due again once the newest snapshot is older than this (the pipeline ticks hourly). */
const REFRESH_MS = 55 * 60_000;
/** Pause between multicall chunks of one chain, so a chain's endpoints see a trickle, not a burst. */
const CHUNK_PAUSE_MS = 250;
const CHUNK_ATTEMPTS = 3;
const STARTUP_DELAY_S = 15 * 60;
const DECIMALS = 18;
const ETHEREUM = 1;

const ERC20 = parseAbi([
  'function totalSupply() view returns (uint256)',
  'function balanceOf(address) view returns (uint256)',
  'function multiplier() view returns (uint256)',
]);
const PAUSE = parseAbi(['function isPaused() view returns (bool)']);

export interface SupplyToken {
  symbol: string;
  address: Address;
}

/** One multicall entry; `kind` tells the parser how to read the result. */
export interface SupplyCall {
  address: Address;
  abi: typeof ERC20;
  functionName: 'totalSupply' | 'balanceOf' | 'multiplier';
  args?: [Address];
}

/** Outcome of one call inside a multicall (what viem returns with allowFailure). */
export type CallResult =
  { status: 'success'; result: unknown } | { status: 'failure'; error?: unknown };

export interface TokenRead {
  symbol: string;
  total: bigint;
  held: bigint;
  /** Only read on Ethereum; null when not asked for or when that call failed. */
  multiplier: bigint | null;
}

const networkName = (chainId: number) =>
  XSTOCK_NETWORKS.find((n) => n.chainId === chainId)?.network;

/** Tokens deployed on each chain, by the Backed network name in the catalog's `evm[].networks`. */
export function assetsByChain(
  catalog: XstocksCatalogSnapshot,
  chainIds: readonly number[],
): Map<number, SupplyToken[]> {
  const out = new Map<number, SupplyToken[]>();
  for (const chainId of chainIds) {
    const network = networkName(chainId);
    const tokens: SupplyToken[] = [];
    const seen = new Set<string>();
    if (network) {
      for (const asset of catalog.assets) {
        const dep = asset.evm.find((e) => e.networks.includes(network));
        if (!dep) continue;
        const address = dep.address.toLowerCase();
        if (seen.has(address)) continue;
        seen.add(address);
        tokens.push({ symbol: asset.symbol, address: address as Address });
      }
    }
    out.set(chainId, tokens);
  }
  return out;
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  if (size < 1) throw new Error('chunk size must be at least 1');
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Calls per token: totalSupply, balanceOf(wallet) for each wallet, then multiplier if asked. */
export const callsPerToken = (wallets: number, withMultiplier: boolean) =>
  1 + wallets + (withMultiplier ? 1 : 0);

export function buildCalls(
  tokens: readonly SupplyToken[],
  wallets: readonly Address[],
  withMultiplier: boolean,
): SupplyCall[] {
  const calls: SupplyCall[] = [];
  for (const t of tokens) {
    calls.push({ address: t.address, abi: ERC20, functionName: 'totalSupply' });
    for (const w of wallets) {
      calls.push({ address: t.address, abi: ERC20, functionName: 'balanceOf', args: [w] });
    }
    if (withMultiplier) calls.push({ address: t.address, abi: ERC20, functionName: 'multiplier' });
  }
  return calls;
}

/**
 * Turn flat multicall results (same order as buildCalls) into one read per token. A token whose
 * totalSupply or any wallet balance failed is left out; a failed multiplier only blanks the
 * multiplier. Returns the reads and the symbols that were left out.
 */
export function parseResults(
  tokens: readonly SupplyToken[],
  walletCount: number,
  withMultiplier: boolean,
  results: readonly CallResult[],
): { reads: TokenRead[]; failed: string[] } {
  const stride = callsPerToken(walletCount, withMultiplier);
  if (results.length !== tokens.length * stride) {
    throw new Error(`expected ${tokens.length * stride} results, got ${results.length}`);
  }
  const reads: TokenRead[] = [];
  const failed: string[] = [];
  tokens.forEach((token, i) => {
    const base = i * stride;
    const total = results[base];
    let held = 0n;
    let ok = total?.status === 'success' && typeof total.result === 'bigint';
    for (let w = 1; ok && w <= walletCount; w++) {
      const r = results[base + w];
      if (r?.status === 'success' && typeof r.result === 'bigint') held += r.result;
      else ok = false;
    }
    if (!ok || total?.status !== 'success') {
      failed.push(token.symbol);
      return;
    }
    let multiplier: bigint | null = null;
    if (withMultiplier) {
      const m = results[base + stride - 1];
      if (m?.status === 'success' && typeof m.result === 'bigint') multiplier = m.result;
    }
    reads.push({ symbol: token.symbol, total: total.result as bigint, held, multiplier });
  });
  return { reads, failed };
}

export interface ChainRead {
  block: number;
  blockTime: string;
  reads: TokenRead[];
  /** Tokens whose calls failed on this chain (left out). */
  failedTokens: string[];
  /** Symbols read as paused (isPaused() true) and symbols whose isPaused() answered at all. */
  paused?: { read: boolean; symbols: string[] };
}

/** Symbols whose token answered isPaused() with true; null when no answer was usable. */
export function parsePaused(
  tokens: readonly SupplyToken[],
  results: readonly CallResult[],
): { read: boolean; symbols: string[] } {
  if (results.length !== tokens.length) {
    throw new Error(`expected ${tokens.length} pause results, got ${results.length}`);
  }
  const symbols: string[] = [];
  let answered = 0;
  tokens.forEach((t, i) => {
    const r = results[i];
    if (r?.status !== 'success' || typeof r.result !== 'boolean') return;
    answered += 1;
    if (r.result) symbols.push(t.symbol);
  });
  return { read: answered > 0, symbols };
}

const toTokens = (v: bigint) => Number(formatUnits(v, DECIMALS));

/** Assemble the stored payload. Chains not in `reads` are listed as failed. */
export function buildPayload(
  fetchedAt: Date,
  wallets: readonly string[],
  chainReads: ReadonlyMap<number, ChainRead>,
  failedChains: readonly number[],
): XstocksSupplySnapshot {
  const chains: XstocksSupplySnapshot['chains'] = {};
  const assets: XstocksSupplySnapshot['assets'] = {};
  const pauseRead: number[] = [];
  for (const [chainId, read] of chainReads) {
    chains[String(chainId)] = { block: read.block, blockTime: read.blockTime };
    if (read.paused?.read) pauseRead.push(chainId);
    for (const t of read.reads) {
      const mult = chainId === ETHEREUM && t.multiplier !== null ? toTokens(t.multiplier) : null;
      if (t.total > 0n) {
        const asset = (assets[t.symbol] ??= { multiplier: null, chains: {} });
        asset.chains[String(chainId)] = [toTokens(t.total), toTokens(t.held)];
      }
      if (mult !== null && assets[t.symbol]) assets[t.symbol]!.multiplier = mult;
    }
    for (const symbol of read.paused?.symbols ?? []) {
      const asset = assets[symbol];
      if (asset) asset.pausedOn = [...(asset.pausedOn ?? []), String(chainId)];
    }
  }
  return xstocksSupplySnapshotSchema.parse({
    fetchedAt: fetchedAt.toISOString(),
    chains,
    failed: [...failedChains],
    ...(pauseRead.length > 0 ? { pauseRead } : {}),
    systemWallets: [...wallets],
    assets,
  });
}

/** Backed's EVM system wallets, lower-cased, deduplicated, in API order. */
export function evmWallets(nodes: { address: string; networkType: string }[]): Address[] {
  const out: Address[] = [];
  for (const n of nodes) {
    if (n.networkType !== 'Evm') continue;
    const a = n.address.toLowerCase() as Address;
    if (!out.includes(a)) out.push(a);
  }
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A past block to read at and the (archive) client to read it with; omitted = the head. */
export interface PinnedRead {
  client: PublicClient;
  blockNumber: bigint;
}

export class XstocksSupplyPipeline extends Pipeline {
  readonly name = 'xstocks-supply';
  // Short tick: the due check below gates the work, and the first run waits for the catalog.
  readonly intervalMs = 5 * 60_000;

  async poll(): Promise<void> {
    // Hold off for the first minutes after a restart, when every pipeline starts at once and the
    // shared public RPCs (Ethereum, Arbitrum, Ink, Monad) are busiest. `run-once` is not delayed.
    if (process.uptime() < STARTUP_DELAY_S && !process.argv.includes('run-once')) return;
    if ((await this.snapshotAgeMs(XSTOCKS_SUPPLY_SOURCE)) < REFRESH_MS) return;

    const catalog = await this.loadCatalog();
    if (!catalog) {
      this.logger.info({ pipeline: this.name }, 'no xStocks catalog snapshot yet, skipping');
      return;
    }
    const payload = await this.collect(catalog);
    await this.db.transaction(async (tx) => {
      await tx.insert(apiSnapshots).values({ source: XSTOCKS_SUPPLY_SOURCE, status: 200, payload });
      // History lives in xstock_supply_daily, so older snapshots (about 0.85 MB each) only cost disk.
      // Production retention runs in dry-run, hence the pipeline prunes its own source.
      await tx
        .delete(apiSnapshots)
        .where(
          and(
            eq(apiSnapshots.source, XSTOCKS_SUPPLY_SOURCE),
            lt(apiSnapshots.fetchedAt, new Date(Date.now() - 86_400_000)),
          ),
        );
      const rows = dailyRows(payload);
      for (let i = 0; i < rows.length; i += 2_000) {
        await tx
          .insert(xstockSupplyDaily)
          .values(rows.slice(i, i + 2_000))
          .onConflictDoUpdate({
            target: [xstockSupplyDaily.symbol, xstockSupplyDaily.day, xstockSupplyDaily.chainId],
            set: {
              blockNumber: sql`excluded.block_number`,
              readAt: sql`excluded.read_at`,
              totalSupply: sql`excluded.total_supply`,
              systemHeld: sql`excluded.system_held`,
              multiplier: sql`excluded.multiplier`,
            },
          });
      }
    });
  }

  private async loadCatalog(): Promise<XstocksCatalogSnapshot | null> {
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, XSTOCKS_CATALOG_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    return row ? xstocksCatalogSnapshotSchema.parse(row.payload) : null;
  }

  async fetchWallets(): Promise<Address[]> {
    const res = await fetch(`${XSTOCKS_API}/system/wallets`, {
      headers: JSON_HEADERS,
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`xstocks system wallets ${res.status}`);
    const wallets = evmWallets(xstocksWalletsSchema.parse(await res.json()).nodes);
    if (wallets.length === 0) throw new Error('xstocks system wallets: no EVM addresses');
    return wallets;
  }

  /** Read every tracked chain and build the (schema-checked) payload. Writes nothing. */
  async collect(
    catalog: XstocksCatalogSnapshot,
    chainIds: readonly number[] = XSTOCK_TRACKED_CHAIN_IDS,
    opts: { wallets?: Address[]; at?: ReadonlyMap<number, PinnedRead> } = {},
  ): Promise<XstocksSupplySnapshot> {
    const wallets = opts.wallets ?? (await this.fetchWallets());
    const byChain = assetsByChain(catalog, chainIds);
    const settled = await Promise.allSettled(
      chainIds.map((id) => this.readChain(id, byChain.get(id) ?? [], wallets, opts.at?.get(id))),
    );
    const chainReads = new Map<number, ChainRead>();
    const failedChains: number[] = [];
    settled.forEach((s, i) => {
      const id = chainIds[i]!;
      if (s.status === 'fulfilled') chainReads.set(id, s.value);
      else {
        failedChains.push(id);
        this.logger.warn(
          { pipeline: this.name, chain: id, err: String(s.reason).slice(0, 300) },
          'chain failed',
        );
      }
    });
    if (chainReads.size === 0) throw new Error('xstocks supply: every chain failed');
    return buildPayload(new Date(), wallets, chainReads, failedChains);
  }

  private async readChain(
    chainId: number,
    tokens: SupplyToken[],
    wallets: Address[],
    at?: PinnedRead,
  ): Promise<ChainRead> {
    const startedAt = performance.now();
    const cfg = xstockChain(chainId);
    const client =
      at?.client ??
      (createPublicClient({
        chain: cfg.viem,
        transport: fallback(
          cfg.rpc.map((url) => http(url, { timeout: 20_000, retryCount: 1 })),
          { retryCount: 0 },
        ),
      }) as PublicClient);

    const blockNumber = at?.blockNumber ?? (await client.getBlockNumber());
    const block = await client.getBlock({ blockNumber });
    const out: ChainRead = {
      block: Number(blockNumber),
      blockTime: new Date(Number(block.timestamp) * 1000).toISOString(),
      reads: [],
      failedTokens: [],
    };
    if (tokens.length === 0) return out;

    const withMultiplier = chainId === ETHEREUM;
    const calls = buildCalls(tokens, wallets, withMultiplier);
    const results: CallResult[] = [];
    const chunks = chunk(calls, cfg.maxBatch);
    for (let i = 0; i < chunks.length; i++) {
      if (i > 0) await sleep(CHUNK_PAUSE_MS);
      results.push(...(await this.readChunk(client, chunks[i]!, blockNumber)));
    }
    const parsed = parseResults(tokens, wallets.length, withMultiplier, results);
    // Before any token existed on the chain (a backfilled day) nothing is readable, and that is fine.
    if (parsed.reads.length === 0 && !at) {
      throw new Error(`no token readable on chain ${chainId} (${tokens.length} tried)`);
    }
    out.reads = parsed.reads;
    out.failedTokens = parsed.failed;
    // Pause state, from the token contracts at the same block. A failed read leaves it unknown.
    try {
      const live = tokens.filter((t) => parsed.reads.some((r) => r.symbol === t.symbol));
      const pauseCalls = live.map((t) => ({
        address: t.address,
        abi: PAUSE,
        functionName: 'isPaused' as const,
      }));
      const pauseResults: CallResult[] = [];
      const pauseChunks = chunk(pauseCalls, cfg.maxBatch);
      for (let i = 0; i < pauseChunks.length; i++) {
        await sleep(CHUNK_PAUSE_MS);
        pauseResults.push(
          ...((await client.multicall({
            contracts: pauseChunks[i]!,
            allowFailure: true,
            batchSize: 0,
            blockNumber,
          })) as CallResult[]),
        );
      }
      out.paused = parsePaused(live, pauseResults);
    } catch (err) {
      this.logger.warn(
        { pipeline: this.name, chain: chainId, err: String(err) },
        'pause read failed',
      );
    }
    this.logger.info(
      {
        pipeline: this.name,
        chain: chainId,
        block: out.block,
        tokens: tokens.length,
        read: parsed.reads.length,
        failedTokens: parsed.failed.length,
        chunks: chunks.length,
        ms: Math.round(performance.now() - startedAt),
      },
      'xstocks chain read',
    );
    return out;
  }

  /** One aggregate3 request; retried a few times (a lagging node may not have the pinned block yet). */
  private async readChunk(
    client: PublicClient,
    calls: SupplyCall[],
    blockNumber: bigint,
  ): Promise<CallResult[]> {
    let lastErr: unknown;
    for (let attempt = 1; attempt <= CHUNK_ATTEMPTS; attempt++) {
      try {
        return (await client.multicall({
          contracts: calls,
          allowFailure: true,
          batchSize: 0,
          blockNumber,
        })) as CallResult[];
      } catch (err) {
        lastErr = err;
        await sleep(500 * attempt);
      }
    }
    throw lastErr;
  }
}

/** One xstock_supply_daily row per asset and chain read in this snapshot, keyed by the read's UTC day. */
export function dailyRows(
  payload: XstocksSupplySnapshot,
): (typeof xstockSupplyDaily.$inferInsert)[] {
  const rows: (typeof xstockSupplyDaily.$inferInsert)[] = [];
  for (const [symbol, asset] of Object.entries(payload.assets)) {
    for (const [chainKey, [total, held]] of Object.entries(asset.chains)) {
      const chain = payload.chains[chainKey];
      if (!chain) continue;
      const readAt = new Date(chain.blockTime);
      rows.push({
        symbol,
        chainId: Number(chainKey),
        day: readAt.toISOString().slice(0, 10),
        blockNumber: chain.block,
        readAt,
        totalSupply: total,
        systemHeld: held,
        multiplier: asset.multiplier,
      });
    }
  }
  return rows;
}
