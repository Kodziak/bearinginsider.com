import {
  NEST_API,
  NEST_VAULTS_SOURCE,
  nestApyListSchema,
  nestHeldSlugs,
  nestHeldUsd,
  nestHistorySchema,
  nestListSchema,
  nestPositionsSchema,
  nestScheduleSchema,
  nestSeries,
  nestSnapshotSchema,
  nestTvlListSchema,
  nestVaultRawSchema,
  toNestVault,
  type NestSnapshot,
  type NestVault,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { JSON_HEADERS } from '../http';
import { Pipeline } from './base';
import { UpshiftHttpError, upshiftWaitMs, type Counter } from './upshift-vaults';

/**
 * Nest (Plume) vaults from Nest's public Core API (api.nest.credit/v1, no key). Share price and TVL
 * move once a day, so one run every 6 hours is enough. A run makes 4 list calls, then for each vault
 * over the TVL floor two history calls (price, TVL; 120 days) and, for a vault holding other Nest
 * vaults, one positions call: about 25 requests, paced 1.5 s apart.
 *
 * Nest documents no rate limit and sent no rate-limit headers when probed. A failed or limited
 * request is never retried inside the run: the pipeline stays quiet for at least 30 minutes
 * (doubling to 6 hours on repeated failures, or the longer Retry-After the server gives).
 */
const HOUR = 3_600_000;
const MIN_AGE_MS = 6 * HOUR - 10 * 60_000;
const FLOOR_USD = 100_000;
const HISTORY_DAYS = 120;
const PACE_MS = 1_500;
const MIN_BACKOFF_MS = 30 * 60_000;
const MAX_BACKOFF_MS = 6 * HOUR;

export class NestVaultsPipeline extends Pipeline {
  readonly name = 'nest-vaults';
  readonly intervalMs = 15 * 60_000;
  private blockedUntil = 0;
  private failures = 0;

  async poll(): Promise<void> {
    if (Date.now() < this.blockedUntil) return;
    if ((await this.snapshotAgeMs(NEST_VAULTS_SOURCE)) < MIN_AGE_MS) return;
    const counter: Counter = { http: 0 };
    let snapshot: NestSnapshot;
    try {
      snapshot = await collectNestSnapshot(counter, (msg) =>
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
    await this.db
      .insert(apiSnapshots)
      .values({ source: NEST_VAULTS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      {
        pipeline: this.name,
        vaults: snapshot.vaults.length,
        listed: snapshot.listed,
        httpRequests: counter.http,
      },
      'snapshot stored',
    );
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson(path: string, counter: Counter, warn: (m: string) => void) {
  if (counter.http > 0) await sleep(PACE_MS);
  counter.http += 1;
  const url = `${NEST_API}${path}`;
  const res = await fetch(url, { headers: JSON_HEADERS, signal: AbortSignal.timeout(60_000) });
  const wait = upshiftWaitMs(res.headers);
  if (!res.ok) throw new UpshiftHttpError(`nest: ${url} -> ${res.status}`, wait);
  if (wait > 0) warn(`nest: server asks for ${Math.round(wait / 1000)} s before the next call`);
  return (await res.json()) as unknown;
}

/** One full run: lists, then per-vault history and (for holders of Nest vaults) positions. */
export async function collectNestSnapshot(
  counter: Counter,
  warn: (m: string) => void,
  now = Date.now(),
): Promise<NestSnapshot> {
  const list = nestListSchema.parse(await getJson('/vaults', counter, warn)).data;
  const rows = list.flatMap((r) => {
    const p = nestVaultRawSchema.safeParse(r);
    if (!p.success) warn(`nest: vault row skipped: ${JSON.stringify(p.error.issues.slice(0, 2))}`);
    return p.success ? [p.data] : [];
  });
  if (rows.length === 0) throw new Error('nest: empty vault list');
  const apy = nestApyListSchema.parse(await getJson('/vaults/apy', counter, warn)).data;
  const tvl = nestTvlListSchema.parse(await getJson('/vaults/tvl', counter, warn)).data;
  const schedule = nestScheduleSchema.parse(
    await getJson('/vaults/liquidity-schedule', counter, warn),
  );
  const byAddr = <T extends { vaultAddress: string }>(xs: T[]) =>
    new Map(xs.map((x) => [x.vaultAddress.toLowerCase(), x]));
  const apyOf = byAddr(apy);
  const tvlOf = byAddr(tvl);
  const listed = new Set(rows.map((r) => r.slug));
  const start = Math.floor((now - HISTORY_DAYS * 86_400_000) / 1000);

  const vaults: NestVault[] = [];
  let below = { vaults: 0, tvlUsd: 0 };
  for (const raw of rows) {
    const addr = raw.vaultAddress.toLowerCase();
    const usd = tvlOf.get(addr)?.tvl ?? raw.tvl ?? null;
    if (usd === null || !Number.isFinite(usd) || usd < FLOOR_USD) {
      below = { vaults: below.vaults + 1, tvlUsd: below.tvlUsd + (usd ?? 0) };
      continue;
    }
    const slug = encodeURIComponent(raw.slug);
    const prices = nestHistorySchema.parse(
      await getJson(`/vaults/${slug}/price-history?startDate=${start}`, counter, warn),
    ).data.history;
    const tvls = nestHistorySchema.parse(
      await getJson(`/vaults/${slug}/tvl-history?startDate=${start}`, counter, warn),
    ).data.history;
    const held = nestHeldSlugs(raw, listed);
    const heldInNest =
      held.length === 0
        ? []
        : nestHeldUsd(
            nestPositionsSchema.parse(await getJson(`/vaults/${slug}/positions`, counter, warn)),
            new Set(held),
          );
    vaults.push(
      toNestVault(raw, {
        apy: apyOf.get(addr),
        tvl: tvlOf.get(addr),
        history: nestSeries(prices, 'price'),
        tvlHistory: nestSeries(tvls, 'tvl'),
        heldInNest,
        schedule: schedule[raw.slug],
      }),
    );
  }
  const parsed = nestSnapshotSchema.safeParse({
    fetchedAt: new Date(now).toISOString(),
    listed: rows.length,
    floorUsd: FLOOR_USD,
    vaults,
    belowFloor: below,
  } satisfies NestSnapshot);
  if (!parsed.success)
    throw new Error(
      `nest: snapshot failed validation: ${JSON.stringify(parsed.error.issues.slice(0, 3))}`,
    );
  if (parsed.data.vaults.length === 0) throw new Error('nest: no vault in scope');
  return parsed.data;
}

if (import.meta.main) {
  const counter: Counter = { http: 0 };
  const snap = await collectNestSnapshot(counter, (m) => console.error('warn:', m));
  process.stdout.write(JSON.stringify(snap, null, 2) + '\n');
  console.error(`requests: http=${counter.http}`);
}
