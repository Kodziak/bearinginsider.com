/**
 * Pure helpers for long-history work: UTC day arithmetic, "block closest to a timestamp" search,
 * and the api_snapshots retention rule. No IO; the indexer pipelines inject the RPC and DB reads.
 */

export const DAY_MS = 86_400_000;

/** 00:00 UTC of the day containing `ms`. */
export const utcDayStart = (ms: number): number => Math.floor(ms / DAY_MS) * DAY_MS;

/** First 00:00 UTC at or after `ms`. */
export const utcDayCeil = (ms: number): number => Math.ceil(ms / DAY_MS) * DAY_MS;

/** Every 00:00 UTC from `fromMs` (already aligned) up to and including `toMs`, oldest first. */
export function utcDays(fromMs: number, toMs: number): number[] {
  const out: number[] = [];
  for (let t = fromMs; t <= toMs; t += DAY_MS) out.push(t);
  return out;
}

/** Days in [from, to] (aligned 00:00 UTC) that are not in `have`, oldest first. */
export function missingDays(have: ReadonlySet<number>, from: number, to: number): number[] {
  return utcDays(from, to).filter((d) => !have.has(d));
}

export interface BlockPoint {
  number: number;
  /** Unix seconds. */
  timestamp: number;
}

export interface BlockSearch {
  /** Block number -> timestamp in unix seconds. Injected so the search stays pure. */
  timestampOf: (blockNumber: number) => Promise<number>;
  /** Known block with timestamp <= target (a cached neighbour day, or the start block). */
  lo: BlockPoint;
  /** Known block with timestamp > target (usually the chain head). */
  hi: BlockPoint;
  /** Seconds per block, for the first estimate. */
  blockTimeSec: number;
  maxProbes?: number;
}

/**
 * Highest block whose timestamp is <= `target` (unix seconds), found with as few timestamp reads
 * as possible: the first probe is a block-time estimate from `lo`, later ones interpolate inside
 * the shrinking bracket, and every third probe bisects so a skewed chain cannot stall it.
 * Throws when the bracket is not valid (`lo` after the target, or `hi` not after it).
 */
export async function blockAtOrBefore(
  target: number,
  search: BlockSearch,
): Promise<{ block: number; probes: number }> {
  let lo = search.lo;
  let hi = search.hi;
  if (lo.timestamp > target) throw new Error('blockAtOrBefore: lo is after the target');
  if (hi.timestamp <= target) throw new Error('blockAtOrBefore: hi is not after the target');
  const maxProbes = search.maxProbes ?? 64;
  let probes = 0;
  while (hi.number - lo.number > 1) {
    if (probes >= maxProbes) throw new Error('blockAtOrBefore: probe budget exhausted');
    const span = hi.number - lo.number;
    let guess: number;
    if (probes === 0) {
      guess = lo.number + Math.floor((target - lo.timestamp) / search.blockTimeSec);
    } else if (probes % 3 === 2) {
      guess = lo.number + Math.floor(span / 2);
    } else {
      const frac = (target - lo.timestamp) / Math.max(1, hi.timestamp - lo.timestamp);
      guess = lo.number + Math.floor(frac * span);
    }
    guess = Math.min(hi.number - 1, Math.max(lo.number + 1, guess));
    const timestamp = await search.timestampOf(guess);
    probes++;
    if (timestamp <= target) lo = { number: guess, timestamp };
    else hi = { number: guess, timestamp };
  }
  return { block: lo.number, probes };
}

/* ------------------------------------------------------------------------------------------ *
 * api_snapshots retention
 * ------------------------------------------------------------------------------------------ */

export interface SnapshotRow {
  id: number;
  source: string;
  fetchedAt: Date;
  status: number;
}

export interface RetentionOptions {
  now: number;
  /** Rows newer than this are always kept. */
  keepRecentMs: number;
  /**
   * Sources that another pipeline reads incrementally, mapped to its watermark (last processed
   * snapshot id, null when it has none yet). Only ids strictly below the watermark may go; a
   * null watermark protects the whole source.
   */
  guarded: Record<string, number | null>;
  /**
   * Sources whose every row is a full restatement of the previous one (a daily history dump):
   * older rows are all dropped, keeping only the source's newest row.
   */
  latestOnly?: string[];
}

/**
 * Ids to delete: for rows older than `keepRecentMs`, keep one row per source per UTC day (the
 * newest successful one, or the newest of any status when the day has no 200) and drop the rest,
 * except rows at or above a guarded source's watermark.
 */
export function selectSnapshotsToDelete(rows: SnapshotRow[], opts: RetentionOptions): number[] {
  const cutoff = opts.now - opts.keepRecentMs;
  const days = new Map<string, SnapshotRow[]>();
  for (const row of rows) {
    if (row.fetchedAt.getTime() >= cutoff) continue;
    const key = `${row.source}|${utcDayStart(row.fetchedAt.getTime())}`;
    const bucket = days.get(key);
    if (bucket) bucket.push(row);
    else days.set(key, [row]);
  }
  const doomed: number[] = [];
  const newest = new Map<string, number>();
  for (const row of rows) newest.set(row.source, Math.max(newest.get(row.source) ?? 0, row.id));
  const latestOnly = new Set(opts.latestOnly ?? []);
  for (const bucket of days.values()) {
    const pool = bucket.some((r) => r.status === 200)
      ? bucket.filter((r) => r.status === 200)
      : bucket;
    const keep = pool.reduce((a, b) =>
      b.fetchedAt.getTime() > a.fetchedAt.getTime() ||
      (b.fetchedAt.getTime() === a.fetchedAt.getTime() && b.id > a.id)
        ? b
        : a,
    );
    for (const row of bucket) {
      if (latestOnly.has(row.source)) {
        if (row.id !== newest.get(row.source)) doomed.push(row.id);
        continue;
      }
      if (row.id === keep.id) continue;
      if (Object.hasOwn(opts.guarded, row.source)) {
        const watermark = opts.guarded[row.source];
        if (watermark === null || watermark === undefined || row.id >= watermark) continue;
      }
      doomed.push(row.id);
    }
  }
  return doomed.toSorted((a, b) => a - b);
}
