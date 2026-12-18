import { apiSnapshots, pipelineState, type Database } from '@bearing/db';
import { desc, eq, sql } from 'drizzle-orm';
import type { Logger } from '../logger';

export interface PipelineDeps {
  db: Database;
  logger: Logger;
}

/**
 * A unit of scheduled work. poll() throws on failure: runOnce records the error
 * and every cursor stays where it was (nothing is advanced before its write commits).
 */
export abstract class Pipeline {
  abstract readonly name: string;
  /** Delay between the end of one cycle and the start of the next. */
  abstract readonly intervalMs: number;
  /** Stubs ship disabled so the scheduler skips them until implemented. */
  readonly enabled: boolean = true;
  protected readonly logger: Logger;

  constructor(protected readonly deps: PipelineDeps) {
    this.logger = deps.logger.child({});
  }

  protected get db(): Database {
    return this.deps.db;
  }

  abstract poll(): Promise<void>;

  /**
   * Milliseconds since the newest api_snapshots row of `source` (Infinity when there is none).
   * Use this, not pipeline_state.last_ok_at, to decide whether a fetch is due: runOnce stamps
   * last_ok_at after every cycle, including cycles that skipped, so a "last_ok_at younger than an
   * hour" check never fires again after the first run (Accountable stalled for hours that way).
   */
  protected async snapshotAgeMs(source: string): Promise<number> {
    const [last] = await this.db
      .select({ fetchedAt: apiSnapshots.fetchedAt })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, source))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    return last ? Date.now() - last.fetchedAt.getTime() : Infinity;
  }

  /** Set by notDue: when the skipped cycle's snapshot becomes due. */
  private wakeInMs: number | undefined;

  /**
   * True when `source`'s newest snapshot is younger than `minAgeMs`: the cycle skips, and the next
   * one is scheduled for when it becomes due instead of a whole interval later (a restart shortly
   * before a six-hourly run would otherwise push it back six more hours).
   */
  protected async notDue(source: string, minAgeMs: number): Promise<boolean> {
    const age = await this.snapshotAgeMs(source);
    if (age < minAgeMs) {
      this.wakeInMs = minAgeMs - age + 30_000;
      return true;
    }
    this.wakeInMs = undefined;
    return false;
  }

  /** Return a shorter delay than intervalMs when work is pending (e.g. backfill). */
  nextDelayMs(): number {
    const wake = this.wakeInMs;
    this.wakeInMs = undefined;
    return wake === undefined ? this.intervalMs : Math.min(this.intervalMs, wake);
  }

  async runOnce(): Promise<void> {
    const log = this.logger.child({ pipeline: this.name });
    const startedAt = performance.now();
    try {
      await this.poll();
      await this.record(null);
      log.debug({ ms: Math.round(performance.now() - startedAt) }, 'cycle ok');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await this.record(message).catch(() => {});
      log.error({ err: message.slice(0, 500) }, 'cycle failed');
    }
  }

  private async record(error: string | null): Promise<void> {
    const now = new Date();
    await this.db
      .insert(pipelineState)
      .values({ name: this.name, lastRunAt: now, lastOkAt: error ? null : now, lastError: error })
      .onConflictDoUpdate({
        target: pipelineState.name,
        set: {
          lastRunAt: now,
          lastError: error,
          lastOkAt: error ? sql`${pipelineState.lastOkAt}` : now,
        },
      });
  }
}
