import { xstockChain } from '@bearing/chains';
import {
  COINBASE_CATALOG_SOURCE,
  COINBASE_TOKENS_URL,
  EQUITY_SUPPLY_SOURCE,
  ROBINHOOD_ASSETS_URL,
  ROBINHOOD_CATALOG_SOURCE,
  ROBINHOOD_PRICES_URL,
  coinbasePageSchema,
  coinbaseTokens,
  deploymentKey,
  equitySupplySnapshotSchema,
  issuerCatalogSnapshotSchema,
  ondoTokens,
  robinhoodAssetsSchema,
  robinhoodPricesSchema,
  robinhoodTokens,
  type EquitySupplySnapshot,
  type IssuerCatalogSnapshot,
  type IssuerToken,
} from '@bearing/core';
import { apiSnapshots, equitySupplyDaily } from '@bearing/db';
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
import { XstocksPipeline, getJson, type XstocksCtx } from './xstocks-api';
import type { PinnedRead } from './xstocks-supply';
import { Pipeline } from './base';
import { chunk } from './xstocks-supply';

/**
 * Tokenized equities from Robinhood, Coinbase and Ondo.
 * - RobinhoodCatalogPipeline: /rhj/assets and /rhj/prices, keyless, two requests an hour (the
 *   documented limit is 60 per second).
 * - CoinbaseCatalogPipeline: /v1/tokenized-stocks with page_size=500, one request an hour.
 * - EquitySupplyPipeline: our own totalSupply() and uiMultiplier() reads on Robinhood Chain, Base,
 *   Ethereum, BNB Chain and HyperEVM, one pinned block per chain, hourly. Ondo's token list is the
 *   committed one; nothing at Ondo is fetched.
 */
const HOUR = 3_600_000;
const MIN_ROBINHOOD = 100;
const MIN_COINBASE = 100;
const COINBASE_PAGE = 500;
const COINBASE_MAX_PAGES = 5;

export async function collectRobinhoodCatalog(ctx: XstocksCtx): Promise<IssuerCatalogSnapshot> {
  const assets = await getJson(ctx, ROBINHOOD_ASSETS_URL, robinhoodAssetsSchema);
  if (assets.data.assets.length < MIN_ROBINHOOD)
    throw new Error(`robinhood: ${assets.data.assets.length} assets, expected ${MIN_ROBINHOOD}+`);
  await ctx.sleep(1_000);
  // Prices are optional: a failed price call still stores the catalog, with no prices.
  let prices = null;
  try {
    prices = (await getJson(ctx, ROBINHOOD_PRICES_URL, robinhoodPricesSchema)).data;
  } catch (err) {
    ctx.warn(`robinhood prices failed: ${String(err).slice(0, 200)}`);
  }
  return issuerCatalogSnapshotSchema.parse({
    fetchedAt: new Date().toISOString(),
    issuer: 'robinhood',
    tokens: robinhoodTokens(assets.data, prices),
  });
}

export async function collectCoinbaseCatalog(ctx: XstocksCtx): Promise<IssuerCatalogSnapshot> {
  const all = [];
  let pageToken: string | null | undefined = null;
  for (let page = 0; page < COINBASE_MAX_PAGES; page++) {
    if (page > 0) await ctx.sleep(1_000);
    const url: string = `${COINBASE_TOKENS_URL}?page_size=${COINBASE_PAGE}${
      pageToken ? `&page_token=${encodeURIComponent(pageToken)}` : ''
    }`;
    const got = await getJson(ctx, url, coinbasePageSchema);
    all.push(...got.data.tokens);
    pageToken = got.data.next_page_token;
    if (!pageToken) break;
  }
  if (all.length < MIN_COINBASE)
    throw new Error(`coinbase: ${all.length} tokens, expected ${MIN_COINBASE}+`);
  return issuerCatalogSnapshotSchema.parse({
    fetchedAt: new Date().toISOString(),
    issuer: 'coinbase',
    tokens: coinbaseTokens(all),
  });
}

export class RobinhoodCatalogPipeline extends XstocksPipeline {
  readonly name = 'robinhood-catalog';
  protected readonly source = ROBINHOOD_CATALOG_SOURCE;
  protected override readonly keepMs = 2 * 86_400_000;
  protected readonly everyMs = HOUR;

  protected async collect(ctx: XstocksCtx) {
    const payload = await collectRobinhoodCatalog(ctx);
    return {
      payload,
      summary: {
        tokens: payload.tokens.length,
        priced: payload.tokens.filter((t) => t.price).length,
      },
    };
  }
}

export class CoinbaseCatalogPipeline extends XstocksPipeline {
  readonly name = 'coinbase-catalog';
  protected readonly source = COINBASE_CATALOG_SOURCE;
  protected override readonly keepMs = 2 * 86_400_000;
  protected readonly everyMs = HOUR;

  protected async collect(ctx: XstocksCtx) {
    const payload = await collectCoinbaseCatalog(ctx);
    return {
      payload,
      summary: {
        tokens: payload.tokens.length,
        withSupply: payload.tokens.filter((t) => (t.issuerSupply ?? 0) > 0).length,
      },
    };
  }
}

// ---------------------------------------------------------------------------------------------
// Supply
// ---------------------------------------------------------------------------------------------

const ABI = parseAbi([
  'function totalSupply() view returns (uint256)',
  'function uiMultiplier() view returns (uint256)',
]);

/** Due again once the newest snapshot is older than this. */
const REFRESH_MS = 55 * 60_000;
/** After a restart, wait longer than xstocks-supply (15 min) so the two never share a burst. */
const STARTUP_DELAY_S = 35 * 60;
const CHUNK_PAUSE_MS = 250;
const CHUNK_ATTEMPTS = 3;
const WAD_DECIMALS = 18;

export interface SupplyTarget {
  issuer: string;
  chainId: number;
  address: Address;
  decimals: number;
  /** Ask for uiMultiplier() too (Robinhood and Coinbase tokens have it; Ondo's revert). */
  multiplier: boolean;
}

/** Every deployment to read, grouped by chain, deduplicated by issuer, chain and address. */
export function supplyTargets(
  catalogs: { issuer: string; tokens: IssuerToken[]; multiplier: boolean }[],
): Map<number, SupplyTarget[]> {
  const out = new Map<number, SupplyTarget[]>();
  const seen = new Set<string>();
  for (const c of catalogs) {
    for (const t of c.tokens) {
      for (const d of t.deployments) {
        const key = `${c.issuer}|${deploymentKey(d.chainId, d.address)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const list = out.get(d.chainId) ?? [];
        list.push({
          issuer: c.issuer,
          chainId: d.chainId,
          address: d.address.toLowerCase() as Address,
          decimals: d.decimals,
          multiplier: c.multiplier,
        });
        out.set(d.chainId, list);
      }
    }
  }
  return out;
}

type CallResult = { status: 'success'; result: unknown } | { status: 'failure'; error?: unknown };

interface ChainRead {
  block: number;
  blockTime: string;
  /** issuer → deploymentKey → [supply, multiplier]. */
  reads: Map<string, Map<string, [number, number | null]>>;
  failedTokens: number;
}

export function parseSupplyResults(
  targets: readonly SupplyTarget[],
  results: readonly CallResult[],
): { reads: ChainRead['reads']; failed: number } {
  const reads: ChainRead['reads'] = new Map();
  let i = 0;
  let failed = 0;
  for (const t of targets) {
    const total = results[i++];
    const mult = t.multiplier ? results[i++] : undefined;
    if (total?.status !== 'success' || typeof total.result !== 'bigint') {
      failed += 1;
      continue;
    }
    const m =
      mult?.status === 'success' && typeof mult.result === 'bigint'
        ? Number(formatUnits(mult.result, WAD_DECIMALS))
        : null;
    const byIssuer = reads.get(t.issuer) ?? new Map();
    byIssuer.set(deploymentKey(t.chainId, t.address), [
      Number(formatUnits(total.result, t.decimals)),
      m,
    ]);
    reads.set(t.issuer, byIssuer);
  }
  if (i !== results.length) throw new Error(`expected ${i} results, got ${results.length}`);
  return { reads, failed };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class EquitySupplyPipeline extends Pipeline {
  readonly name = 'equity-supply';
  readonly intervalMs = 5 * 60_000;

  async poll(): Promise<void> {
    if (process.uptime() < STARTUP_DELAY_S && !process.argv.includes('run-once')) return;
    if ((await this.snapshotAgeMs(EQUITY_SUPPLY_SOURCE)) < REFRESH_MS) return;
    const payload = await this.collect();
    await this.db.transaction(async (tx) => {
      await tx.insert(apiSnapshots).values({ source: EQUITY_SUPPLY_SOURCE, status: 200, payload });
      // History lives in equity_supply_daily; production retention runs in dry-run.
      await tx
        .delete(apiSnapshots)
        .where(
          and(
            eq(apiSnapshots.source, EQUITY_SUPPLY_SOURCE),
            lt(apiSnapshots.fetchedAt, new Date(Date.now() - 86_400_000)),
          ),
        );
      const rows = equityDailyRows(payload);
      for (let i = 0; i < rows.length; i += 2_000) {
        await tx
          .insert(equitySupplyDaily)
          .values(rows.slice(i, i + 2_000))
          .onConflictDoUpdate({
            target: [
              equitySupplyDaily.issuer,
              equitySupplyDaily.chainId,
              equitySupplyDaily.address,
              equitySupplyDaily.day,
            ],
            set: {
              blockNumber: sql`excluded.block_number`,
              readAt: sql`excluded.read_at`,
              totalSupply: sql`excluded.total_supply`,
              multiplier: sql`excluded.multiplier`,
            },
          });
      }
    });
  }

  private async latestCatalog(source: string): Promise<IssuerCatalogSnapshot | null> {
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, source))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    return row ? issuerCatalogSnapshotSchema.parse(row.payload) : null;
  }

  /** Read every chain and build the schema-checked payload. Writes nothing. */
  async collect(
    only?: readonly number[],
    at?: ReadonlyMap<number, PinnedRead>,
  ): Promise<EquitySupplySnapshot> {
    const [rh, cb] = await Promise.all([
      this.latestCatalog(ROBINHOOD_CATALOG_SOURCE),
      this.latestCatalog(COINBASE_CATALOG_SOURCE),
    ]);
    const catalogs = [{ issuer: 'ondo', tokens: ondoTokens(), multiplier: false }];
    if (rh) catalogs.push({ issuer: 'robinhood', tokens: rh.tokens, multiplier: true });
    if (cb) catalogs.push({ issuer: 'coinbase', tokens: cb.tokens, multiplier: true });
    const byChain = supplyTargets(catalogs);
    const chainIds = [...byChain.keys()].filter((id) => !only || only.includes(id));

    const settled = await Promise.allSettled(
      chainIds.map((id) => this.readChain(id, byChain.get(id) ?? [], at?.get(id))),
    );
    const payload: EquitySupplySnapshot = {
      fetchedAt: new Date().toISOString(),
      chains: {},
      failed: [],
      issuers: {},
    };
    settled.forEach((s, i) => {
      const id = chainIds[i]!;
      if (s.status === 'rejected') {
        payload.failed.push(id);
        this.logger.warn(
          { pipeline: this.name, chain: id, err: String(s.reason).slice(0, 300) },
          'chain failed',
        );
        return;
      }
      payload.chains[String(id)] = { block: s.value.block, blockTime: s.value.blockTime };
      for (const [issuer, reads] of s.value.reads) {
        const into = (payload.issuers[issuer] ??= {});
        for (const [key, v] of reads) into[key] = v;
      }
    });
    if (Object.keys(payload.chains).length === 0)
      throw new Error('equity supply: every chain failed');
    return equitySupplySnapshotSchema.parse(payload);
  }

  private async readChain(
    chainId: number,
    targets: SupplyTarget[],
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

    const calls = targets.flatMap((t) => [
      { address: t.address, abi: ABI, functionName: 'totalSupply' as const },
      ...(t.multiplier
        ? [{ address: t.address, abi: ABI, functionName: 'uiMultiplier' as const }]
        : []),
    ]);
    const results: CallResult[] = [];
    const chunks = chunk(calls, cfg.maxBatch);
    for (let i = 0; i < chunks.length; i++) {
      if (i > 0) await sleep(CHUNK_PAUSE_MS);
      results.push(...(await this.readChunk(client, chunks[i]!, blockNumber)));
    }
    const parsed = parseSupplyResults(targets, results);
    const read = [...parsed.reads.values()].reduce((n, m) => n + m.size, 0);
    if (targets.length > 0 && read === 0 && !at)
      throw new Error(`no token readable on chain ${chainId} (${targets.length} tried)`);
    this.logger.info(
      {
        pipeline: this.name,
        chain: chainId,
        block: Number(blockNumber),
        tokens: targets.length,
        read,
        failedTokens: parsed.failed,
        ms: Math.round(performance.now() - startedAt),
      },
      'equity chain read',
    );
    return {
      block: Number(blockNumber),
      blockTime: new Date(Number(block.timestamp) * 1000).toISOString(),
      reads: parsed.reads,
      failedTokens: parsed.failed,
    };
  }

  private async readChunk(
    client: PublicClient,
    calls: unknown[],
    blockNumber: bigint,
  ): Promise<CallResult[]> {
    let lastErr: unknown;
    for (let attempt = 1; attempt <= CHUNK_ATTEMPTS; attempt++) {
      try {
        return (await client.multicall({
          contracts: calls as never,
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

/** One equity_supply_daily row per deployment read, keyed by the chain read's UTC day. */
export function equityDailyRows(
  payload: EquitySupplySnapshot,
): (typeof equitySupplyDaily.$inferInsert)[] {
  const rows: (typeof equitySupplyDaily.$inferInsert)[] = [];
  for (const [issuer, reads] of Object.entries(payload.issuers)) {
    for (const [key, [supply, multiplier]] of Object.entries(reads)) {
      const [chainKey, address] = key.split(':') as [string, string];
      const chain = payload.chains[chainKey];
      if (!chain) continue;
      const readAt = new Date(chain.blockTime);
      rows.push({
        issuer,
        chainId: Number(chainKey),
        address,
        day: readAt.toISOString().slice(0, 10),
        blockNumber: chain.block,
        readAt,
        totalSupply: supply,
        multiplier,
      });
    }
  }
  return rows;
}
