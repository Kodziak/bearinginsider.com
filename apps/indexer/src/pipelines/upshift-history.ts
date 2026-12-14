import {
  UPSHIFT_HISTORY_SOURCE,
  buildUpshiftHistory,
  upshiftHistorySnapshotSchema,
  upshiftHistoryUrl,
  type UpshiftHistorySnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { JSON_HEADERS } from '../http';
import { Pipeline } from './base';
import { UpshiftHttpError, upshiftWaitMs, type Counter } from './upshift-vaults';

/**
 * Daily TVL history of the Upshift vaults, for the Overview chart. One request a day: the same
 * public list as `upshift-vaults`, but with `load_snapshots=true`, which carries each vault's own
 * daily readings (about 14.5 MB, the reason the hourly pipeline leaves them out). Only the daily
 * points of in-scope vaults are stored.
 *
 * Same discipline as `upshift-vaults`, with a longer floor because the response is 24 times
 * larger: at most one run in 23 hours, no retry inside a run, and after a failure the pipeline
 * stays quiet for 1 hour, doubling to 12 hours on repeated failures, or the longer Retry-After or
 * reset the server gives.
 */
const HOUR = 3_600_000;
const MIN_AGE_MS = 23 * HOUR;
const MIN_BACKOFF_MS = HOUR;
const MAX_BACKOFF_MS = 12 * HOUR;

export class UpshiftHistoryPipeline extends Pipeline {
  readonly name = 'upshift-history';
  readonly intervalMs = 30 * 60_000;
  private blockedUntil = 0;
  private failures = 0;

  async poll(): Promise<void> {
    if (Date.now() < this.blockedUntil) return;
    if ((await this.snapshotAgeMs(UPSHIFT_HISTORY_SOURCE)) < MIN_AGE_MS) return;
    const counter: Counter = { http: 0 };
    let history: UpshiftHistorySnapshot;
    try {
      history = await collectUpshiftHistory(counter);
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
      .values({ source: UPSHIFT_HISTORY_SOURCE, status: 200, payload: history });
    this.logger.info(
      {
        pipeline: this.name,
        vaults: Object.keys(history.vaults).length,
        httpRequests: counter.http,
      },
      'history stored',
    );
  }
}

/** One GET of the vault list with snapshots, reduced to daily points. Throws on a non-200. */
export async function collectUpshiftHistory(counter: Counter): Promise<UpshiftHistorySnapshot> {
  counter.http += 1;
  const res = await fetch(upshiftHistoryUrl, {
    headers: JSON_HEADERS,
    signal: AbortSignal.timeout(120_000),
  });
  const wait = upshiftWaitMs(res.headers);
  if (!res.ok) throw new UpshiftHttpError(`upshift: ${upshiftHistoryUrl} -> ${res.status}`, wait);
  const list = await res.json();
  if (!Array.isArray(list) || list.length === 0) throw new Error('upshift: empty vault list');
  const history = buildUpshiftHistory(list);
  const parsed = upshiftHistorySnapshotSchema.safeParse(history);
  if (!parsed.success) throw new Error('upshift: history failed validation');
  if (Object.keys(parsed.data.vaults).length === 0) throw new Error('upshift: no history in scope');
  return parsed.data;
}

if (import.meta.main) {
  const counter: Counter = { http: 0 };
  const h = await collectUpshiftHistory(counter);
  process.stdout.write(JSON.stringify(h) + '\n');
  console.error(`requests: http=${counter.http}`);
}
