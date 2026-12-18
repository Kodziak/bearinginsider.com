import {
  XSTOCKS_ACTIONS_SOURCE,
  XSTOCKS_API,
  XSTOCKS_CATALOG_SOURCE,
  XSTOCKS_FEEDS_SOURCE,
  XSTOCKS_MARKET_SOURCE,
  XSTOCK_MULTIPLIER_TOPIC,
  xstocksActionsSnapshotSchema,
  xstocksCatalogSnapshotSchema,
  trimXstockAction,
  trimXstockAsset,
  trimXstockBridge,
  trimXstockOracle,
  xstocksActionsPageSchema,
  xstocksAssetsPageSchema,
  xstocksBridgesSchema,
  xstocksNum,
  xstocksOraclesPageSchema,
  xstocksPorPageSchema,
  xstocksQuoteSchema,
  type XstockActionRow,
  type XstockAsset,
  type XstockMarketRow,
  type XstockOracleRow,
  type XstocksActionsSnapshot,
  type XstocksCatalogSnapshot,
  type XstocksFeedsSnapshot,
  type XstocksMarketSnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { and, desc, eq, lt } from 'drizzle-orm';
import { JSON_HEADERS } from '../http';
import { rpcPool } from '../rpc/pool';
import { Pipeline } from './base';
import {
  MULTIPLIER_CHAIN,
  LOG_RANGE,
  collectMultiplierEvents,
  ethereumTokens,
  type EventSource,
} from './xstocks-multiplier-events';

/**
 * Backed's public xStocks API (api.xstocks.fi, no key): catalog, proof of reserves with quotes, and
 * corporate actions. Same safety rules as the Upshift pipeline: no retry inside a run, Retry-After
 * and x-ratelimit-* are honoured, and a failed or limited run keeps the pipeline quiet for 30 minutes
 * (doubling to 4 hours) before the next attempt.
 */
const HOUR = 3_600_000;
const MIN_BACKOFF_MS = 30 * 60_000;
const MAX_BACKOFF_MS = 4 * HOUR;
const DUE_SLACK_MS = 5 * 60_000;
const PAGE_SIZE = 100;
const MAX_PAGES = 100;
const MIN_ASSETS = 1000;
const MIN_ORACLES = 200;
const MIN_BRIDGES = 3;
/** Quotes go out at about 3 per second. */
const QUOTE_GAP_MS = 350;
/** Corporate-action pages: a few per second. */
const ACTIONS_GAP_MS = 400;
/** Catalog and proof-of-reserves pages. */
const PAGE_GAP_MS = 250;

/** The part of a zod schema we use (the indexer does not depend on zod directly). */
export interface Schema<T> {
  safeParse(
    v: unknown,
  ): { success: true; data: T } | { success: false; error: { issues: unknown[] } };
}

export class XstocksHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly waitMs: number,
  ) {
    super(message);
  }
}

/** Milliseconds the server asks us to wait, from Retry-After or a drained x-ratelimit-* window. */
export function xstocksWaitMs(headers: Headers, now = Date.now()): number {
  const retryAfter = headers.get('retry-after');
  if (retryAfter) {
    const secs = Number(retryAfter);
    if (Number.isFinite(secs)) return secs * 1_000;
    const at = Date.parse(retryAfter);
    if (Number.isFinite(at)) return Math.max(0, at - now);
  }
  const remaining = headers.get('x-ratelimit-remaining') ?? headers.get('ratelimit-remaining');
  const reset = headers.get('x-ratelimit-reset') ?? headers.get('ratelimit-reset');
  if (remaining !== null && Number(remaining) <= 0) {
    const r = reset === null ? NaN : Number(reset);
    if (!Number.isFinite(r)) return 60_000;
    return r > 1e9 ? Math.max(0, r * 1_000 - now) : r * 1_000;
  }
  return 0;
}

export interface XstocksCtx {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  sleep: (ms: number) => Promise<void>;
  warn: (msg: string) => void;
  counter: { http: number };
}

export const defaultCtx = (warn: (m: string) => void): XstocksCtx => ({
  fetch: (url, init) => fetch(url, init),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  warn,
  counter: { http: 0 },
});

interface Got<T> {
  data: T;
  /** The server says the window is used up: do not send more requests. */
  drained: boolean;
  waitMs: number;
}

/** One GET, validated. Throws XstocksHttpError on a non-200 (never retried). */
export async function getJson<T>(ctx: XstocksCtx, url: string, schema: Schema<T>): Promise<Got<T>> {
  ctx.counter.http += 1;
  const res = await ctx.fetch(url, { headers: JSON_HEADERS, signal: AbortSignal.timeout(60_000) });
  const waitMs = xstocksWaitMs(res.headers);
  if (!res.ok) throw new XstocksHttpError(`xstocks: ${url} -> ${res.status}`, res.status, waitMs);
  const parsed = schema.safeParse(await res.json());
  if (!parsed.success)
    throw new Error(
      `xstocks: ${url} failed validation: ${JSON.stringify(parsed.error.issues.slice(0, 3))}`,
    );
  return { data: parsed.data, drained: waitMs > 0, waitMs };
}

/** Fetch every page. `first` is the number of the first page (0 or 1). A drained window mid-way is an error. */
async function fetchAllPages<N>(
  ctx: XstocksCtx,
  urlOf: (page: number) => string,
  schema: Schema<{ nodes: N[]; page: { hasNextPage: boolean } }>,
  first: number,
  gapMs: number,
): Promise<N[]> {
  const out: N[] = [];
  for (let page = first; page < first + MAX_PAGES; page++) {
    if (page > first) await ctx.sleep(gapMs);
    const got = await getJson(ctx, urlOf(page), schema);
    out.push(...got.data.nodes);
    if (!got.data.page.hasNextPage) return out;
    if (got.drained)
      throw new XstocksHttpError(`xstocks: rate limit used up after page ${page}`, 429, got.waitMs);
  }
  throw new Error(`xstocks: more than ${MAX_PAGES} pages, giving up`);
}

/** Shared due-check, backoff and snapshot write for the three pipelines. */
export abstract class XstocksPipeline extends Pipeline {
  readonly intervalMs = 10 * 60_000;
  protected abstract readonly source: string;
  protected abstract readonly everyMs: number;
  private blockedUntil = 0;
  private failures = 0;

  protected block(waitMs: number): void {
    this.blockedUntil = Date.now() + Math.max(waitMs, 0);
  }

  /**
   * Older snapshots of this source to delete after each stored run, or null to keep them all.
   * The catalog and actions are full restatements read only for their newest copy; the global
   * retention pipeline runs in dry-run on production, so these prune themselves.
   */
  protected readonly keepMs: number | null = null;

  protected abstract collect(ctx: XstocksCtx): Promise<{ payload: object; summary: object }>;

  /** Called after a stored run so a pipeline can ask for a pause (e.g. rate limited). */
  protected pauseAfterRunMs(): number {
    return 0;
  }

  async poll(): Promise<void> {
    if (Date.now() < this.blockedUntil) return;
    if ((await this.snapshotAgeMs(this.source)) < this.everyMs - DUE_SLACK_MS) return;
    const ctx = defaultCtx((m) => this.logger.warn({ pipeline: this.name }, m));
    let result: { payload: object; summary: object };
    try {
      result = await this.collect(ctx);
    } catch (err) {
      this.failures += 1;
      const wait = err instanceof XstocksHttpError ? err.waitMs : 0;
      const backoff = Math.min(MAX_BACKOFF_MS, MIN_BACKOFF_MS * 2 ** (this.failures - 1));
      this.block(Math.max(backoff, wait));
      throw err;
    }
    this.failures = 0;
    await this.db
      .insert(apiSnapshots)
      .values({ source: this.source, status: 200, payload: result.payload });
    if (this.keepMs !== null) {
      await this.db
        .delete(apiSnapshots)
        .where(
          and(
            eq(apiSnapshots.source, this.source),
            lt(apiSnapshots.fetchedAt, new Date(Date.now() - this.keepMs)),
          ),
        );
    }
    const pause = this.pauseAfterRunMs();
    if (pause > 0) this.block(pause);
    this.logger.info(
      { pipeline: this.name, ...result.summary, httpRequests: ctx.counter.http },
      'snapshot stored',
    );
  }
}

// ---------------------------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------------------------

export async function collectXstocksCatalog(ctx: XstocksCtx): Promise<XstocksCatalogSnapshot> {
  const nodes = await fetchAllPages(
    ctx,
    (p) => `${XSTOCKS_API}/assets?page=${p}&pageSize=${PAGE_SIZE}`,
    xstocksAssetsPageSchema,
    0,
    PAGE_GAP_MS,
  );
  if (nodes.length < MIN_ASSETS)
    throw new Error(`xstocks: catalog has ${nodes.length} assets, expected at least ${MIN_ASSETS}`);
  const assets: XstockAsset[] = nodes.map(trimXstockAsset);
  return { fetchedAt: new Date().toISOString(), assets };
}

export class XstocksCatalogPipeline extends XstocksPipeline {
  readonly name = 'xstocks-catalog';
  protected readonly source = XSTOCKS_CATALOG_SOURCE;
  protected override readonly keepMs = 2 * 86_400_000;
  protected readonly everyMs = 6 * HOUR;

  protected async collect(ctx: XstocksCtx) {
    const payload = await collectXstocksCatalog(ctx);
    return { payload, summary: { assets: payload.assets.length } };
  }
}

// ---------------------------------------------------------------------------------------------
// Market: proof of reserves + quotes
// ---------------------------------------------------------------------------------------------

export interface MarketCollected {
  snapshot: XstocksMarketSnapshot;
  quotesTried: number;
  quotesOk: number;
  quotesFailed: number;
  /** The quote loop stopped early because the server limited us. */
  rateLimited: boolean;
  waitMs: number;
}

export async function collectXstocksMarket(ctx: XstocksCtx): Promise<MarketCollected> {
  const nodes = await fetchAllPages(
    ctx,
    (p) => `${XSTOCKS_API}/proof-of-reserves?page=${p}&pageSize=${PAGE_SIZE}`,
    xstocksPorPageSchema,
    0,
    PAGE_GAP_MS,
  );
  if (nodes.length === 0) throw new Error('xstocks: proof of reserves came back empty');
  const assets: Record<string, XstockMarketRow> = {};
  for (const n of nodes) {
    assets[n.symbol] = {
      circulating: xstocksNum(n.circulatingSupply),
      sharesHeld: xstocksNum(n.sharesHeld),
      holdings: n.holdings.map((h) => ({ provider: h.provider, quantity: xstocksNum(h.quantity) })),
      porAt: n.timestamp,
      quote: null,
    };
  }
  const fetchedAt = new Date().toISOString();

  // The session of each underlying's exchange (market, extended, overnight, closed) right before
  // the quotes, from the asset list: a quote is only comparable with a trading price while the
  // underlying trades. Optional: a failed list leaves the rows without a session.
  try {
    await ctx.sleep(PAGE_GAP_MS);
    const listed = await fetchAllPages(
      ctx,
      (p) => `${XSTOCKS_API}/assets?page=${p}&pageSize=${PAGE_SIZE}`,
      xstocksAssetsPageSchema,
      0,
      PAGE_GAP_MS,
    );
    applySessions(assets, listed, new Date().toISOString());
  } catch (err) {
    // Rate limited: stop the run rather than spend the quotes' budget (the pipeline backs off).
    if (err instanceof XstocksHttpError && err.status === 429) throw err;
    ctx.warn(`xstocks: asset list for sessions failed: ${String(err).slice(0, 200)}`);
  }

  let tried = 0;
  let ok = 0;
  let failed = 0;
  let rateLimited = false;
  let waitMs = 0;
  const symbols = Object.keys(assets).filter((s) => (assets[s]!.circulating ?? 0) > 0);
  for (const symbol of symbols) {
    if (tried > 0) await ctx.sleep(QUOTE_GAP_MS);
    tried += 1;
    try {
      const got = await getJson(
        ctx,
        `${XSTOCKS_API}/assets/${encodeURIComponent(symbol)}/price-data`,
        xstocksQuoteSchema,
      );
      const q = got.data.quote;
      assets[symbol]!.quote = q !== null && Number.isFinite(q) && q > 0 ? q : null;
      assets[symbol]!.quoteAt = new Date().toISOString();
      ok += 1;
      if (got.drained) {
        rateLimited = true;
        waitMs = got.waitMs;
        ctx.warn(`xstocks: rate limit used up after ${tried} quotes, stopping`);
        break;
      }
    } catch (err) {
      failed += 1;
      if (err instanceof XstocksHttpError && err.status === 429) {
        rateLimited = true;
        waitMs = err.waitMs;
        ctx.warn(`xstocks: quote ${symbol} answered 429, stopping the quote loop`);
        break;
      }
      ctx.warn(`xstocks: quote ${symbol} failed: ${err instanceof Error ? err.message : err}`);
    }
  }
  return {
    snapshot: { fetchedAt, quotesAt: new Date().toISOString(), assets },
    quotesTried: tried,
    quotesOk: ok,
    quotesFailed: failed,
    rateLimited,
    waitMs,
  };
}

/** Copy each listed asset's exchange session onto its market row, stamped with when it was read. */
export function applySessions(
  assets: Record<string, XstockMarketRow>,
  listed: readonly {
    symbol: string;
    trading?: { currentPeriod?: string | null; nextChangeAt?: string | null } | null;
  }[],
  at: string,
): void {
  for (const a of listed) {
    const row = assets[a.symbol];
    const period = a.trading?.currentPeriod ?? null;
    if (!row || !period) continue;
    row.period = period;
    row.periodAt = at;
    row.periodEndsAt = a.trading?.nextChangeAt ?? null;
  }
}

export class XstocksMarketPipeline extends XstocksPipeline {
  readonly name = 'xstocks-market';
  protected readonly source = XSTOCKS_MARKET_SOURCE;
  protected readonly everyMs = 2 * HOUR;
  private pause = 0;

  protected async collect(ctx: XstocksCtx) {
    const r = await collectXstocksMarket(ctx);
    this.pause = r.rateLimited ? Math.max(r.waitMs, MIN_BACKOFF_MS) : 0;
    return {
      payload: r.snapshot,
      summary: {
        assets: Object.keys(r.snapshot.assets).length,
        quotesTried: r.quotesTried,
        quotesOk: r.quotesOk,
        quotesFailed: r.quotesFailed,
        rateLimited: r.rateLimited,
      },
    };
  }

  protected override pauseAfterRunMs(): number {
    return this.pause;
  }
}

// ---------------------------------------------------------------------------------------------
// Corporate actions
// ---------------------------------------------------------------------------------------------

export async function collectXstocksActions(ctx: XstocksCtx): Promise<XstocksActionsSnapshot> {
  const upcoming = await fetchAllPages(
    ctx,
    (p) => `${XSTOCKS_API}/corporate-actions/upcoming?page=${p}&pageSize=${PAGE_SIZE}`,
    xstocksActionsPageSchema,
    1,
    ACTIONS_GAP_MS,
  );
  await ctx.sleep(ACTIONS_GAP_MS);
  const history = await fetchAllPages(
    ctx,
    (p) =>
      `${XSTOCKS_API}/corporate-actions/history?page=${p}&pageSize=${PAGE_SIZE}&sortBy=createdTimeUtc&sortOrder=desc`,
    xstocksActionsPageSchema,
    1,
    ACTIONS_GAP_MS,
  );
  const trim = (rows: typeof upcoming): XstockActionRow[] => rows.map(trimXstockAction);
  return { fetchedAt: new Date().toISOString(), upcoming: trim(upcoming), history: trim(history) };
}

export class XstocksActionsPipeline extends XstocksPipeline {
  readonly name = 'xstocks-corporate-actions';
  protected readonly source = XSTOCKS_ACTIONS_SOURCE;
  protected override readonly keepMs = 2 * 86_400_000;
  protected readonly everyMs = 6 * HOUR;

  protected async collect(ctx: XstocksCtx) {
    const payload = await collectXstocksActions(ctx);
    // Multiplier changes from the token contracts; a failed scan leaves the API rows as they are.
    const prev = await this.latest(XSTOCKS_ACTIONS_SOURCE, (v) =>
      xstocksActionsSnapshotSchema.parse(v),
    );
    try {
      payload.onchain = await this.scanMultipliers(prev?.onchain);
    } catch (err) {
      payload.onchain = prev?.onchain;
      ctx.warn(`xstocks: multiplier log scan failed: ${String(err).slice(0, 200)}`);
    }
    return {
      payload,
      summary: {
        upcoming: payload.upcoming.length,
        history: payload.history.length,
        multiplierEvents: payload.onchain?.events.length ?? null,
        scannedTo: payload.onchain?.toBlock ?? null,
      },
    };
  }

  private async latest<T>(source: string, parse: (v: unknown) => T): Promise<T | null> {
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, source))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    if (!row) return null;
    try {
      return parse(row.payload);
    } catch {
      return null;
    }
  }

  private async scanMultipliers(prev: XstocksActionsSnapshot['onchain']) {
    const catalog = await this.latest(XSTOCKS_CATALOG_SOURCE, (v) =>
      xstocksCatalogSnapshotSchema.parse(v),
    );
    if (!catalog) throw new Error('no xStocks catalog snapshot yet');
    const pool = rpcPool(MULTIPLIER_CHAIN, this.logger);
    const src: EventSource = {
      head: () => pool.call('any', (c) => c.getBlockNumber()),
      logs: (from, to) =>
        pool
          .call(
            'logs',
            (c) =>
              c.request({
                method: 'eth_getLogs',
                params: [
                  {
                    topics: [XSTOCK_MULTIPLIER_TOPIC],
                    fromBlock: `0x${from.toString(16)}`,
                    toBlock: `0x${to.toString(16)}`,
                  },
                ],
              }) as Promise<
                { address: string; blockNumber: string; transactionHash: string; data: string }[]
              >,
            { minRange: LOG_RANGE },
          )
          .then((logs) => logs.map((l) => ({ ...l, blockNumber: BigInt(l.blockNumber) }))),
      blockTime: async (block) =>
        new Date(
          Number((await pool.call('any', (c) => c.getBlock({ blockNumber: block }))).timestamp) *
            1000,
        ).toISOString(),
    };
    return collectMultiplierEvents(src, ethereumTokens(catalog.assets), prev);
  }
}

// ---------------------------------------------------------------------------------------------
// Oracle feeds and bridge routes
// ---------------------------------------------------------------------------------------------

export async function collectXstocksFeeds(ctx: XstocksCtx): Promise<XstocksFeedsSnapshot> {
  const nodes = await fetchAllPages(
    ctx,
    (p) => `${XSTOCKS_API}/oracles?page=${p}&pageSize=${PAGE_SIZE}`,
    xstocksOraclesPageSchema,
    0,
    PAGE_GAP_MS,
  );
  const seen = new Map<string, XstockOracleRow>();
  for (const n of nodes) {
    const key = `${n.symbol}|${n.network}|${n.managedBy}`;
    if (!seen.has(key)) seen.set(key, trimXstockOracle(n));
  }
  const oracles = [...seen.values()];
  if (oracles.length < MIN_ORACLES)
    throw new Error(`xstocks: ${oracles.length} oracle feeds, expected at least ${MIN_ORACLES}`);
  await ctx.sleep(PAGE_GAP_MS);
  const bridges = (await getJson(ctx, `${XSTOCKS_API}/bridges`, xstocksBridgesSchema)).data.map(
    trimXstockBridge,
  );
  if (bridges.length < MIN_BRIDGES)
    throw new Error(`xstocks: ${bridges.length} bridges, expected at least ${MIN_BRIDGES}`);
  return { fetchedAt: new Date().toISOString(), oracles, bridges };
}

export class XstocksFeedsPipeline extends XstocksPipeline {
  readonly name = 'xstocks-feeds';
  protected readonly source = XSTOCKS_FEEDS_SOURCE;
  protected override readonly keepMs = 2 * 86_400_000;
  protected readonly everyMs = 24 * HOUR;

  protected async collect(ctx: XstocksCtx) {
    const payload = await collectXstocksFeeds(ctx);
    return {
      payload,
      summary: { oracles: payload.oracles.length, bridges: payload.bridges.length },
    };
  }
}
