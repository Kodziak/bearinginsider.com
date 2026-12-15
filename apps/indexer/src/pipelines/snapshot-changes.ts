import {
  SNAPSHOT_DIFF_SOURCES,
  applyHoldback,
  diffSnapshots,
  type ProductEventDraft,
  type SnapshotDiffSource,
  type StoredSnapshot,
} from '@bearing/core';
import { apiSnapshots, pipelineState, productEvents } from '@bearing/db';
import { and, asc, eq, sql } from 'drizzle-orm';
import { Pipeline } from './base';

const BATCH = 20;
const INSERT_CHUNK = 200;

type Watermarks = Partial<Record<SnapshotDiffSource, number>>;

/**
 * Change events for providers whose APIs state no history: every source in SNAPSHOT_DIFF_SOURCES
 * (packages/core snapshot-diff.ts holds the list and the rules). Each source keeps a watermark, the id of the
 * last api_snapshots row diffed, in pipeline_state.metadata.snapshotIds. A new row is compared with
 * the row before it; events go into product_events with a dedupe key that carries the newer
 * snapshot id, so re-running (or losing the watermark) never duplicates.
 *
 * Backfill is the same code: with no watermark the pipeline walks every stored snapshot from the
 * oldest, so the first run turns the existing history into events. Snapshots only start on
 * 2026-12-04 (Atoma and Lagoon on 2026-12-05), so there is little to find.
 *
 * Runs every 15 minutes; a cycle without a new snapshot is one indexed query per source.
 */
export class SnapshotChangesPipeline extends Pipeline {
  readonly name = 'snapshot-changes';
  readonly intervalMs = 15 * 60_000;

  async poll(): Promise<void> {
    const wm = await this.watermarks();
    const summary: Record<string, unknown> = {};
    const errors: string[] = [];
    for (const source of SNAPSHOT_DIFF_SOURCES) {
      try {
        summary[source] = await this.runSource(source, wm[source] ?? null);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        errors.push(`${source}: ${message.slice(0, 300)}`);
        this.logger.error(
          { pipeline: this.name, source, err: message.slice(0, 500) },
          'source failed',
        );
      }
    }
    this.logger.debug({ pipeline: this.name, ...summary }, 'snapshot changes done');
    if (errors.length > 0) throw new Error(errors.join(' | '));
  }

  private async runSource(
    source: SnapshotDiffSource,
    after: number | null,
  ): Promise<{ snapshots: number; events: number; inserted: number }> {
    const counts = { snapshots: 0, events: 0, inserted: 0 };
    let last = after;
    const [first] = await this.db
      .select({ at: sql<Date | null>`min(${apiSnapshots.fetchedAt})` })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, source));
    const trackingStart = first?.at ? new Date(first.at) : null;
    let prev: StoredSnapshot | null = null;
    if (last !== null) {
      const [row] = await this.db
        .select()
        .from(apiSnapshots)
        .where(and(eq(apiSnapshots.source, source), eq(apiSnapshots.id, last)));
      if (row) prev = { payload: row.payload, at: row.fetchedAt, id: row.id };
    }

    for (;;) {
      const batch = await this.db
        .select()
        .from(apiSnapshots)
        .where(
          and(
            eq(apiSnapshots.source, source),
            eq(apiSnapshots.status, 200),
            last === null ? undefined : sql`${apiSnapshots.id} > ${last}`,
          ),
        )
        .orderBy(asc(apiSnapshots.id))
        .limit(BATCH);
      if (batch.length === 0) break;
      const drafts: ProductEventDraft[] = [];
      for (const row of batch) {
        last = row.id;
        const cur: StoredSnapshot = { payload: row.payload, at: row.fetchedAt, id: row.id };
        if (prev) {
          const events = diffSnapshots(source, prev, cur);
          if (events === null) {
            this.logger.warn(
              { pipeline: this.name, source, snapshotId: row.id },
              'snapshot pair skipped: payload did not parse',
            );
          } else {
            drafts.push(...events);
          }
        }
        prev = cur;
        counts.snapshots++;
      }
      // The first week of a source is a baseline; its snapshot-observed events are held back.
      const kept = applyHoldback(drafts, trackingStart);
      counts.events += kept.length;
      counts.inserted += await this.insertEvents(kept);
      await this.saveWatermark(source, last!);
    }
    return counts;
  }

  private async insertEvents(drafts: ProductEventDraft[]): Promise<number> {
    let inserted = 0;
    for (let i = 0; i < drafts.length; i += INSERT_CHUNK) {
      const res = await this.db
        .insert(productEvents)
        .values(drafts.slice(i, i + INSERT_CHUNK))
        .onConflictDoNothing({ target: productEvents.dedupeKey })
        .returning({ id: productEvents.id });
      inserted += res.length;
    }
    return inserted;
  }

  private async watermarks(): Promise<Watermarks> {
    const [row] = await this.db
      .select({ metadata: pipelineState.metadata })
      .from(pipelineState)
      .where(eq(pipelineState.name, this.name));
    return ((row?.metadata ?? {}) as { snapshotIds?: Watermarks }).snapshotIds ?? {};
  }

  private async saveWatermark(source: SnapshotDiffSource, id: number): Promise<void> {
    const patch = { snapshotIds: { [source]: id } };
    // jsonb || is shallow: merge the nested object by hand so the other sources keep their marks.
    await this.db
      .insert(pipelineState)
      .values({ name: this.name, metadata: patch })
      .onConflictDoUpdate({
        target: pipelineState.name,
        set: {
          metadata: sql`jsonb_set(coalesce(${pipelineState.metadata}, '{}'::jsonb), '{snapshotIds}', coalesce(${pipelineState.metadata}->'snapshotIds', '{}'::jsonb) || ${JSON.stringify(patch.snapshotIds)}::jsonb)`,
        },
      });
  }
}
