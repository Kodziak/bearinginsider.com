import {
  UPSHIFT_VAULTS_SOURCE,
  buildUpshiftSnapshot,
  type FallbackPrice,
  upshiftListSchema,
  upshiftListUrl,
  upshiftSnapshotSchema,
  type UpshiftSnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq } from 'drizzle-orm';
import { JSON_HEADERS } from '../http';
import type { RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';
import { loadFallbackPrices } from './morpho-prices';
import { readUpshiftOnchain, type ImplementationCache } from './upshift-onchain';

/**
 * Hourly snapshot of Upshift vaults from its public REST API (api.upshift.finance/v1, no key).
 * One request per run: the list carries every field we show, and the single-vault route returns
 * the same row, so there are no per-vault calls. `load_snapshots=false` keeps it to about 0.6 MB.
 * We do not call the keyed institutional /api/v1 routes.
 *
 * Then every EVM vault on a chain we have an RPC pool for (Ethereum, Monad, Base today) is read from its
 * contract (upshift-onchain.ts): share price, total assets, caps, pauses, lag and fees, and a daily
 * share-price history backfilled through archive RPCs and kept in the snapshot. Its TVL is total
 * assets times the asset's USD price from the fallback map (loadFallbackPrices). The API keeps the
 * vault list, names, strategists, descriptions, rewards and every vault on Solana, Sui, Stellar and
 * EVM chains we do not read.
 *
 * Upshift documents no numeric limit ("rate-limit state is reported in the response headers"), and
 * the list answered with none, so the run reads x-ratelimit-* and Retry-After when they appear. A
 * failed or limited request is never retried inside the run: the pipeline stays quiet for at least
 * 30 minutes (doubling to 4 hours on repeated failures, or the longer Retry-After or reset the
 * server gives), because another provider's API once blocked us for a week for polling too often.
 */
const HOUR = 3_600_000;
const FLOOR_USD = 100_000;
const MIN_BACKOFF_MS = 30 * 60_000;
const MAX_BACKOFF_MS = 4 * HOUR;

export interface Counter {
  http: number;
}

/** Milliseconds the server asks us to wait, from Retry-After or a drained x-ratelimit-* window. */
export function upshiftWaitMs(headers: Headers, now = Date.now()): number {
  const retryAfter = headers.get('retry-after');
  if (retryAfter) {
    const secs = Number(retryAfter);
    if (Number.isFinite(secs)) return secs * 1_000;
    const at = Date.parse(retryAfter);
    if (Number.isFinite(at)) return Math.max(0, at - now);
  }
  const remaining = headers.get('x-ratelimit-remaining') ?? headers.get('ratelimit-remaining');
  const reset = headers.get('x-ratelimit-reset') ?? headers.get('ratelimit-reset');
  if (remaining !== null && Number(remaining) <= 0 && reset !== null) {
    const r = Number(reset);
    if (!Number.isFinite(r)) return 0;
    // Either seconds from now or an epoch in seconds.
    return r > 1e9 ? Math.max(0, r * 1_000 - now) : r * 1_000;
  }
  return 0;
}

export class UpshiftVaultsPipeline extends Pipeline {
  readonly name = 'upshift-vaults';
  readonly intervalMs = 5 * 60_000;
  private blockedUntil = 0;
  private failures = 0;
  private readonly implementations: ImplementationCache = new Map();

  constructor(
    deps: PipelineDeps,
    private readonly pools: ReadonlyMap<number, Pick<RpcPool, 'call'>> = new Map(),
  ) {
    super(deps);
  }

  async poll(): Promise<void> {
    if (Date.now() < this.blockedUntil) return;
    if ((await this.snapshotAgeMs(UPSHIFT_VAULTS_SOURCE)) < HOUR - 5 * 60_000) return;
    const counter: Counter = { http: 0 };
    let api: UpshiftSnapshot;
    try {
      api = await collectUpshiftSnapshot(counter, (msg) =>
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
      .where(eq(apiSnapshots.source, UPSHIFT_VAULTS_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const prev = upshiftSnapshotSchema.safeParse(prevRow?.payload);
    const snapshot = await this.collect(
      api,
      prev.success ? prev.data : null,
      await loadFallbackPrices(this.db),
    );
    await this.db
      .insert(apiSnapshots)
      .values({ source: UPSHIFT_VAULTS_SOURCE, status: 200, payload: snapshot });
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

  /** The API snapshot with each readable EVM vault's contract reads added. Writes nothing. */
  async collect(
    api: UpshiftSnapshot,
    prev: UpshiftSnapshot | null,
    fallback: ReadonlyMap<string, FallbackPrice>,
    opts: { now?: number; backfillDaysPerRun?: number } = {},
  ): Promise<UpshiftSnapshot> {
    const { byKey, run } = await readUpshiftOnchain({
      pools: this.pools,
      vaults: api.vaults,
      prev,
      fallback,
      log: (m) => this.logger.warn({ pipeline: this.name }, m),
      implementations: this.implementations,
      now: opts.now,
      backfillDaysPerRun: opts.backfillDaysPerRun,
    });
    if (run.errors.length)
      this.logger.warn({ pipeline: this.name, errors: run.errors.slice(0, 10) }, 'on-chain errors');
    return upshiftSnapshotSchema.parse({
      ...api,
      vaults: api.vaults.map((v) => {
        const o = byKey.get(`${v.chainId}:${v.address.toLowerCase()}`);
        return o ? { ...v, onchain: o } : v;
      }),
      onchain: run,
    });
  }
}

export class UpshiftHttpError extends Error {
  constructor(
    message: string,
    readonly waitMs: number,
  ) {
    super(message);
  }
}

/** One GET of the vault list, parsed and filtered. Throws on a non-200 or an empty list. */
export async function collectUpshiftSnapshot(
  counter: Counter,
  warn: (m: string) => void,
): Promise<UpshiftSnapshot> {
  counter.http += 1;
  const res = await fetch(upshiftListUrl, {
    headers: JSON_HEADERS,
    signal: AbortSignal.timeout(60_000),
  });
  const wait = upshiftWaitMs(res.headers);
  if (!res.ok) throw new UpshiftHttpError(`upshift: ${upshiftListUrl} -> ${res.status}`, wait);
  if (wait > 0) warn(`upshift: server asks for ${Math.round(wait / 1000)} s before the next call`);
  const list = upshiftListSchema.safeParse(await res.json());
  if (!list.success || list.data.length === 0) throw new Error('upshift: empty vault list');
  const snapshot = buildUpshiftSnapshot(list.data, FLOOR_USD, warn);
  const parsed = upshiftSnapshotSchema.safeParse(snapshot);
  if (!parsed.success)
    throw new Error(
      `upshift: snapshot failed validation: ${JSON.stringify(parsed.error.issues.slice(0, 3))}`,
    );
  if (parsed.data.vaults.length === 0) throw new Error('upshift: no vault in scope');
  return parsed.data;
}

if (import.meta.main) {
  const counter: Counter = { http: 0 };
  const snap = await collectUpshiftSnapshot(counter, (m) => console.error('warn:', m));
  process.stdout.write(JSON.stringify(snap, null, 2) + '\n');
  console.error(`requests: http=${counter.http}`);
}
