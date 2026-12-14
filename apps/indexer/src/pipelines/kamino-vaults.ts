import {
  KAMINO_HISTORY_SOURCE,
  KAMINO_VAULTS_SOURCE,
  kaminoDailyPoints,
  kaminoHistoryPointSchema,
  kaminoHistorySnapshotSchema,
  kaminoHistoryStart,
  kaminoHistoryUrl,
  kaminoListItemSchema,
  kaminoListUrl,
  kaminoMarketSchema,
  kaminoMarketsUrl,
  kaminoMergeDaily,
  kaminoMetricsSchema,
  kaminoMetricsUrl,
  kaminoReserveSchema,
  kaminoReservesUrl,
  kaminoSnapshotSchema,
  kaminoTvlUsd,
  kaminoUsdSymbol,
  toKaminoVault,
  type KaminoDailyPoint,
  type KaminoHistoryPoint,
  type KaminoHistorySnapshot,
  type KaminoListItem,
  type KaminoReserveInfo,
  type KaminoSnapshot,
  type KaminoVault,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq } from 'drizzle-orm';
import { JSON_HEADERS } from '../http';
import { Pipeline } from './base';

/**
 * Hourly snapshot of Kamino Earn vaults (Solana) from Kamino's public API (api.kamino.finance).
 *
 * Per run, about 270 requests: the vault list (1); metrics for every vault whose deposit token is a
 * USD stablecoin we accept (about 110); a short history window for each vault at or above the TVL
 * floor (90 days on the first run for a vault, then the last few days merged into the stored
 * series); and the reserves of every Kamino Lend market (about 52) to name what a vault lends into.
 *
 * No key and no published limit. Requests go one at a time, 300 ms apart; a 429 or 5xx waits for
 * Retry-After (or 5 s, doubling) up to three tries, and a Retry-After over two minutes gives up the
 * run. A vault whose metrics fail is left out of this snapshot (counted as failed); a failed history
 * or market call leaves those fields empty and sets a flag. The run throws only when nothing worked.
 *
 * Two sources: KAMINO_VAULTS_SOURCE (the snapshot, small) and KAMINO_HISTORY_SOURCE (daily points
 * per vault, large; only the newest row matters, snapshot-retention keeps just that).
 */
const HOUR = 3_600_000;
const GAP_MS = 300;
export const KAMINO_FLOOR_USD = 100_000;

export interface Counter {
  http: number;
}

export class KaminoVaultsPipeline extends Pipeline {
  readonly name = 'kamino-vaults';
  readonly intervalMs = 5 * 60_000;

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs(KAMINO_VAULTS_SOURCE)) < HOUR - 5 * 60_000) return;
    const counter: Counter = { http: 0 };
    const [prevRow] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, KAMINO_HISTORY_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const prev = kaminoHistorySnapshotSchema.safeParse(prevRow?.payload);
    const { snapshot, history } = await collectKaminoSnapshot(
      counter,
      (msg) => this.logger.warn({ pipeline: this.name }, msg),
      prev.success ? prev.data : undefined,
    );
    // History first: if the snapshot insert fails, the next run re-merges the same days.
    await this.db
      .insert(apiSnapshots)
      .values({ source: KAMINO_HISTORY_SOURCE, status: 200, payload: history });
    await this.db
      .insert(apiSnapshots)
      .values({ source: KAMINO_VAULTS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      {
        pipeline: this.name,
        listed: snapshot.vaults.length,
        excluded: snapshot.excluded,
        httpRequests: counter.http,
      },
      'snapshot stored',
    );
  }
}

let nextAt = 0;
async function paced(url: string, counter: Counter): Promise<unknown> {
  let backoff = 5_000;
  for (let attempt = 0; ; attempt++) {
    const wait = nextAt - Date.now();
    if (wait > 0) await Bun.sleep(wait);
    nextAt = Date.now() + GAP_MS;
    counter.http += 1;
    const res = await fetch(url, { headers: JSON_HEADERS, signal: AbortSignal.timeout(30_000) });
    if (res.ok) return res.json();
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= 2) throw new Error(`${url} -> ${res.status}`);
    const retryAfter = Number(res.headers.get('retry-after') ?? 0) * 1_000;
    if (retryAfter > 120_000)
      throw new Error(`${url} -> ${res.status}, retry-after ${retryAfter}ms`);
    nextAt = Date.now() + Math.max(retryAfter, backoff);
    backoff *= 2;
  }
}

export async function collectKaminoSnapshot(
  counter: Counter,
  warn: (m: string) => void,
  prevHistory?: KaminoHistorySnapshot,
): Promise<{ snapshot: KaminoSnapshot; history: KaminoHistorySnapshot }> {
  const now = Date.now();
  const list = (await paced(kaminoListUrl, counter)) as unknown[];
  if (!Array.isArray(list)) throw new Error('kamino: vault list is not an array');
  const items: KaminoListItem[] = [];
  for (const raw of list) {
    const r = kaminoListItemSchema.safeParse(raw);
    if (r.success) items.push(r.data);
    else warn(`kamino: vault skipped, schema drift: ${JSON.stringify(raw).slice(0, 120)}`);
  }
  if (items.length === 0) throw new Error('kamino: no vault parsed');

  const nonUsd: Record<string, number> = {};
  let nonUsdVaults = 0;
  const usd: KaminoListItem[] = [];
  for (const i of items) {
    if (kaminoUsdSymbol(i.state.tokenMint)) usd.push(i);
    else {
      nonUsdVaults += 1;
      nonUsd[i.state.tokenMint] = (nonUsd[i.state.tokenMint] ?? 0) + 1;
    }
  }

  const belowFloor = { vaults: 0, tvlUsd: 0 };
  let unpriced = 0;
  let failed = 0;
  const picked: { item: KaminoListItem; metrics: ReturnType<typeof kaminoMetricsSchema.parse> }[] =
    [];
  for (const item of usd) {
    try {
      const metrics = kaminoMetricsSchema.parse(
        await paced(kaminoMetricsUrl(item.address), counter),
      );
      const tvl = kaminoTvlUsd(metrics);
      if (tvl === null) unpriced += 1;
      else if (tvl < KAMINO_FLOOR_USD) {
        belowFloor.vaults += 1;
        belowFloor.tvlUsd += tvl;
      } else picked.push({ item, metrics });
    } catch (err) {
      failed += 1;
      warn(`kamino: metrics ${item.address} failed: ${String(err).slice(0, 200)}`);
    }
  }
  if (picked.length === 0 && failed > 0) throw new Error('kamino: every metrics call failed');

  // Reserves of every market, to name what a vault lends into.
  const reserves = new Map<string, KaminoReserveInfo>();
  let marketsOk = true;
  try {
    const markets = (await paced(kaminoMarketsUrl, counter)) as unknown[];
    for (const raw of markets) {
      const m = kaminoMarketSchema.safeParse(raw);
      if (!m.success) continue;
      try {
        const rows = (await paced(kaminoReservesUrl(m.data.lendingMarket), counter)) as unknown[];
        for (const r of rows) {
          const p = kaminoReserveSchema.safeParse(r);
          if (p.success) reserves.set(p.data.reserve, { market: m.data.name, reserve: p.data });
        }
      } catch (err) {
        marketsOk = false;
        warn(`kamino: reserves of ${m.data.name} failed: ${String(err).slice(0, 200)}`);
      }
    }
  } catch (err) {
    marketsOk = false;
    warn(`kamino: markets failed: ${String(err).slice(0, 200)}`);
  }

  // History of the listed vaults, merged into what is stored.
  const end = new Date(now).toISOString().slice(0, 10);
  const historyDays: Record<string, KaminoDailyPoint[]> = {};
  const latestPoint = new Map<string, KaminoHistoryPoint>();
  let historyOk = true;
  for (const { item } of picked) {
    const stored = prevHistory?.vaults[item.address];
    try {
      const raw = (await paced(
        kaminoHistoryUrl(item.address, kaminoHistoryStart(stored, now), end),
        counter,
      )) as unknown[];
      const points = raw.flatMap((r) => {
        const p = kaminoHistoryPointSchema.safeParse(r);
        return p.success ? [p.data] : [];
      });
      historyDays[item.address] = kaminoMergeDaily(stored ?? [], kaminoDailyPoints(points));
      const newest = points.toSorted((a, b) => a.timestamp.localeCompare(b.timestamp)).at(-1);
      if (newest) latestPoint.set(item.address, newest);
    } catch (err) {
      historyOk = false;
      if (stored) historyDays[item.address] = stored;
      warn(`kamino: history ${item.address} failed: ${String(err).slice(0, 200)}`);
    }
  }

  const vaults: KaminoVault[] = picked.map(({ item, metrics }) => {
    const point = latestPoint.get(item.address);
    return toKaminoVault(item, metrics, {
      reserves,
      days: historyDays[item.address],
      reserveRows: point?.reserves,
      latestPointAt: point?.timestamp ?? null,
    });
  });

  const snapshot = kaminoSnapshotSchema.safeParse({
    fetchedAt: new Date(now).toISOString(),
    floorUsd: KAMINO_FLOOR_USD,
    vaults,
    excluded: { nonUsd: { vaults: nonUsdVaults, mints: nonUsd }, belowFloor, unpriced, failed },
    listed: items.length,
    marketsOk,
    historyOk,
  });
  if (!snapshot.success)
    throw new Error(
      `kamino: snapshot failed validation: ${JSON.stringify(snapshot.error.issues.slice(0, 3))}`,
    );
  return {
    snapshot: snapshot.data,
    history: { fetchedAt: new Date(now).toISOString(), vaults: historyDays },
  };
}

if (import.meta.main) {
  const counter: Counter = { http: 0 };
  const { snapshot } = await collectKaminoSnapshot(counter, (m) => console.error('warn:', m));
  process.stdout.write(JSON.stringify(snapshot, null, 2) + '\n');
  console.error(`requests: http=${counter.http}`);
}
