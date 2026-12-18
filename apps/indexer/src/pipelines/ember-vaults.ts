import {
  EMBER_API,
  EMBER_VAULTS_SOURCE,
  SUI_CHAIN_ID,
  emberInScope,
  emberPocSchema,
  emberPriceHistorySchema,
  emberSeries,
  emberSnapshotSchema,
  emberTokenIndex,
  emberTvl,
  emberTvlHistorySchema,
  emberVaultRawSchema,
  nestClosedDays,
  readEmberPoc,
  toEmberVault,
  type EmberSnapshot,
  type EmberVault,
  type FallbackPrice,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq } from 'drizzle-orm';
import { JSON_HEADERS } from '../http';
import type { RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';
import { readEmberOnchain } from './ember-onchain';
import { readEmberSui } from './ember-sui';
import { loadFallbackPrices } from './morpho-prices';
import type { ImplementationCache } from './upshift-onchain';
import { UpshiftHttpError, upshiftWaitMs, type Counter } from './upshift-vaults';

/**
 * Ember vaults from Ember's public Vaults API (no key). Curators set a share price at most once a
 * day, so one run every 6 hours is enough. A run makes 1 list call, then three calls for each vault
 * over the TVL floor (share price and TVL history, 120 days, and the capital report): about 55
 * requests, paced 1.5 s apart.
 *
 * Ember documents no rate limit and sent no rate-limit headers when probed. A failed or limited
 * request is never retried inside the run: the pipeline stays quiet for at least 30 minutes
 * (doubling to 6 hours on repeated failures, or the longer Retry-After the server gives).
 *
 * Then each vault's contract on every EVM chain we have an RPC pool for (Ethereum, Monad, Base today) is
 * read (ember-onchain.ts): rate and share price, total assets, cap, pauses, the withdrawal
 * allow-list and the platform fee, and a daily share-price history from the vault's rate,
 * backfilled through archive RPCs on its largest chain we read and kept in the snapshot, and the
 * redemption fee and deposit allow-list from the vault's validator. Sui vault objects are read
 * through Sui's public GraphQL service (ember-sui.ts): rate, supply, cap, pause, platform and
 * redemption fees. Pharos has no RPC of ours and stays on the API, as do the vault list, names,
 * managers, the performance fee, withdrawal period, target APY, depositor count, the capital report
 * and the daily share price of a vault with no EVM chain we read, which have no getter we can use
 * (the Sui price history would need every rate update event replayed: not done).
 */
const HOUR = 3_600_000;
const MIN_AGE_MS = 6 * HOUR - 10 * 60_000;
const FLOOR_USD = 100_000;
const HISTORY_DAYS = 120;
const PACE_MS = 1_500;
const MIN_BACKOFF_MS = 30 * 60_000;
const MAX_BACKOFF_MS = 6 * HOUR;

export class EmberVaultsPipeline extends Pipeline {
  readonly name = 'ember-vaults';
  readonly intervalMs = 15 * 60_000;
  private blockedUntil = 0;
  private failures = 0;
  private readonly implementations: ImplementationCache = new Map();

  constructor(
    deps: PipelineDeps,
    private readonly pools: ReadonlyMap<number, Pick<RpcPool, 'call'>> = new Map(),
    /** Read the Sui vault objects through Sui's public GraphQL service. */
    private readonly readSui = true,
  ) {
    super(deps);
  }

  async poll(): Promise<void> {
    if (Date.now() < this.blockedUntil) return;
    if ((await this.snapshotAgeMs(EMBER_VAULTS_SOURCE)) < MIN_AGE_MS) return;
    const counter: Counter = { http: 0 };
    let api: EmberSnapshot;
    try {
      api = await collectEmberSnapshot(counter, (msg) =>
        this.logger.warn({ pipeline: this.name }, msg),
      );
    } catch (err) {
      this.failures += 1;
      const wait = err instanceof UpshiftHttpError ? err.waitMs : 0;
      const backoff = Math.min(MAX_BACKOFF_MS, MIN_BACKOFF_MS * 2 ** (this.failures - 1));
      this.blockedUntil = Date.now() + Math.max(backoff, wait);
      throw err;
    }
    this.failures = 0;
    const [prevRow] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, EMBER_VAULTS_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const prev = emberSnapshotSchema.safeParse(prevRow?.payload);
    const snapshot = await this.collect(
      api,
      prev.success ? prev.data : null,
      await loadFallbackPrices(this.db),
    );
    await this.db
      .insert(apiSnapshots)
      .values({ source: EMBER_VAULTS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      {
        pipeline: this.name,
        vaults: snapshot.vaults.length,
        onchain: snapshot.vaults.filter((v) => v.onchain).length,
        pendingDays: snapshot.onchain?.pendingDays,
        onchainErrors: snapshot.onchain?.errors.length,
        listed: snapshot.listed,
        httpRequests: counter.http,
      },
      'snapshot stored',
    );
  }

  /** The API snapshot with each vault's contract reads on chains we read added. Writes nothing. */
  async collect(
    api: EmberSnapshot,
    prev: EmberSnapshot | null,
    fallback: ReadonlyMap<string, FallbackPrice>,
    opts: { now?: number; backfillDaysPerRun?: number } = {},
  ): Promise<EmberSnapshot> {
    const { chains, series, run } = await readEmberOnchain({
      pools: this.pools,
      vaults: api.vaults,
      prev,
      fallback,
      log: (m) => this.logger.warn({ pipeline: this.name }, m),
      implementations: this.implementations,
      now: opts.now,
      backfillDaysPerRun: opts.backfillDaysPerRun,
    });
    // Sui vault objects, three GraphQL requests. On failure the previous Sui readings stay.
    if (this.readSui) {
      try {
        const sui = await readEmberSui({ vaults: api.vaults, fallback });
        for (const [k, c] of sui.chains) chains.set(k, c);
        run.blocks[String(SUI_CHAIN_ID)] = sui.checkpoint;
        run.sui = { created: sui.created, read: sui.chains.size };
        run.errors.push(...sui.errors);
      } catch (err) {
        run.errors.push(`sui: read failed: ${String(err).slice(0, 200)}`);
        for (const v of prev?.vaults ?? [])
          for (const c of v.chains)
            if (c.chainId === SUI_CHAIN_ID && c.onchain)
              chains.set(`${c.chainId}:${c.address.toLowerCase()}`, c.onchain);
      }
    }
    if (run.errors.length)
      this.logger.warn({ pipeline: this.name, errors: run.errors.slice(0, 10) }, 'on-chain errors');
    return emberSnapshotSchema.parse({
      ...api,
      vaults: api.vaults.map((v) => ({
        ...v,
        chains: v.chains.map((c) => {
          const o = chains.get(`${c.chainId}:${c.address.toLowerCase()}`);
          return o ? { ...c, onchain: o } : c;
        }),
        ...(series.has(v.symbol) ? { onchain: series.get(v.symbol)! } : {}),
      })),
      onchain: run,
    } satisfies EmberSnapshot);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** `missing`: a 404 is an answer (no capital report for this vault), returned as null. */
async function getJson(
  path: string,
  counter: Counter,
  warn: (m: string) => void,
  missing = false,
): Promise<unknown> {
  if (counter.http > 0) await sleep(PACE_MS);
  counter.http += 1;
  const url = `${EMBER_API}${path}`;
  const res = await fetch(url, { headers: JSON_HEADERS, signal: AbortSignal.timeout(60_000) });
  const wait = upshiftWaitMs(res.headers);
  if (missing && res.status === 404) return null;
  if (!res.ok) throw new UpshiftHttpError(`ember: ${url} -> ${res.status}`, wait);
  if (wait > 0) warn(`ember: server asks for ${Math.round(wait / 1000)} s before the next call`);
  return (await res.json()) as unknown;
}

/** One full run: the list, then history and the capital report of each vault over the floor. */
export async function collectEmberSnapshot(
  counter: Counter,
  warn: (m: string) => void,
  now = Date.now(),
): Promise<EmberSnapshot> {
  const list = (await getJson('', counter, warn)) as unknown;
  if (!Array.isArray(list) || list.length === 0) throw new Error('ember: empty vault list');
  const rows = list.flatMap((r) => {
    const p = emberVaultRawSchema.safeParse(r);
    if (!p.success) warn(`ember: vault row skipped: ${JSON.stringify(p.error.issues.slice(0, 2))}`);
    return p.success ? [p.data] : [];
  });
  const listed = rows.filter(emberInScope);
  const index = emberTokenIndex(rows);
  const at = new Date(now).toISOString();

  const vaults: EmberVault[] = [];
  let below = { vaults: 0, tvlUsd: 0 };
  for (const raw of listed) {
    const usd = emberTvl(raw);
    if (usd === null || usd < FLOOR_USD) {
      below = { vaults: below.vaults + 1, tvlUsd: below.tvlUsd + (usd ?? 0) };
      continue;
    }
    const id = encodeURIComponent(raw.id);
    const prices = emberPriceHistorySchema.parse(
      await getJson(`/share-price-history/${id}?limit=${HISTORY_DAYS}`, counter, warn),
    );
    const tvls = emberTvlHistorySchema.parse(
      await getJson(`/tvl-history/${id}?limit=${HISTORY_DAYS}`, counter, warn),
    );
    const base = toEmberVault(raw, {
      // Today's row is the live value and still moves: closed days only.
      history: nestClosedDays(
        emberSeries(prices.map((p) => ({ timestamp: p.timestamp, value: p.sharePriceE9 }))),
        at,
      ),
      tvlHistory: nestClosedDays(
        emberSeries(tvls.map((p) => ({ timestamp: p.timestamp, value: p.tvlUsdE9 }))),
        at,
      ),
      capital: null,
      heldInEmber: [],
    });
    const poc = emberPocSchema
      .nullable()
      .safeParse(await getJson(`/poc/${id}`, counter, warn, true));
    if (!poc.success) warn(`ember: ${base.symbol}: capital report not readable`);
    vaults.push(
      poc.success && poc.data ? { ...base, ...readEmberPoc(poc.data, base.symbol, index) } : base,
    );
  }
  const parsed = emberSnapshotSchema.safeParse({
    fetchedAt: at,
    listed: listed.length,
    floorUsd: FLOOR_USD,
    vaults,
    belowFloor: below,
  } satisfies EmberSnapshot);
  if (!parsed.success)
    throw new Error(
      `ember: snapshot failed validation: ${JSON.stringify(parsed.error.issues.slice(0, 3))}`,
    );
  if (parsed.data.vaults.length === 0) throw new Error('ember: no vault in scope');
  return parsed.data;
}

if (import.meta.main) {
  const counter: Counter = { http: 0 };
  const snap = await collectEmberSnapshot(counter, (m) => console.error('warn:', m));
  process.stdout.write(JSON.stringify(snap, null, 2) + '\n');
  console.error(`requests: http=${counter.http}`);
}
