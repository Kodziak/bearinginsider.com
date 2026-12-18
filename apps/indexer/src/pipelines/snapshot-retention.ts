import {
  ACCOUNTABLE_VAULTS_SOURCE,
  ATOMA_DAILY_SOURCE,
  CHAINLINK_TOKENS_SOURCE,
  DAY_MS,
  MORPHO_API_HISTORY_SOURCE,
  EMBER_DISCOVERY_SOURCE,
  MORPHO_DISCOVERY_SOURCE,
  LAGOON_DISCOVERY_SOURCE,
  ACCOUNTABLE_DISCOVERY_SOURCE,
  MORPHO_MARKET_PARAMS_SOURCE,
  MORPHO_VAULTS_SOURCE,
  KAMINO_HISTORY_SOURCE,
  MORPHO_VAULT_HISTORY_SOURCE,
  PEG_SOURCE,
  SPOT_SOURCE,
  TOKEN_DEX_SOURCE,
  selectSnapshotsToDelete,
  BACKPACK_SOURCE,
  COINBASE_CATALOG_SOURCE,
  EQUITY_SUPPLY_SOURCE,
  ROBINHOOD_CATALOG_SOURCE,
  UPSHIFT_HISTORY_SOURCE,
  XSTOCKS_ACTIONS_SOURCE,
  XSTOCKS_FEEDS_SOURCE,
  XSTOCKS_CATALOG_SOURCE,
  XSTOCKS_SUPPLY_SOURCE,
} from '@bearing/core';
import { apiSnapshots, pipelineState } from '@bearing/db';
import { eq, inArray, lt, sql } from 'drizzle-orm';
import { Pipeline } from './base';

/** Everything newer than this is kept untouched. */
const KEEP_RECENT_MS = 7 * DAY_MS;
const RUN_EVERY_MS = 23 * 3_600_000;
const DELETE_CHUNK = 2_000;

/**
 * Sources `derive` reads incrementally, with the pipeline_state.metadata key (name = 'derive')
 * holding the last snapshot id it processed. Keys must match DerivePipeline's Watermarks.
 */
const DERIVE_WATERMARKS: Record<string, string> = {
  accountable: 'accountableSnapshotId',
  [MORPHO_VAULTS_SOURCE]: 'morphoSnapshotId',
};

/** Every row of these is a full restatement of the last one; only the newest is worth keeping. */
// Derived facts are recomputed from raw logs every hour; only the newest copy is ever read.
const LATEST_ONLY = [
  // Each row restates the whole 7-day window.
  'morpho:history',
  MORPHO_API_HISTORY_SOURCE,
  // The scan cursor and everything found so far live in the newest row.
  MORPHO_DISCOVERY_SOURCE,
  LAGOON_DISCOVERY_SOURCE,
  ACCOUNTABLE_DISCOVERY_SOURCE,
  EMBER_DISCOVERY_SOURCE,
  MORPHO_VAULT_HISTORY_SOURCE,
  MORPHO_MARKET_PARAMS_SOURCE,
  PEG_SOURCE,
  SPOT_SOURCE,
  CHAINLINK_TOKENS_SOURCE,
  TOKEN_DEX_SOURCE,
  KAMINO_HISTORY_SOURCE,
  'derived:midas-redemptions',
  'derived:midas-deposits',
  'derived:nav-cadence',
  'derived:atoma-history',
  // The whole daily series is restated in every row.
  ATOMA_DAILY_SOURCE,
  'derived:accountable-loans',
  // History lives in state_samples; only the newest reads are shown.
  ACCOUNTABLE_VAULTS_SOURCE,
  XSTOCKS_CATALOG_SOURCE,
  XSTOCKS_ACTIONS_SOURCE,
  XSTOCKS_FEEDS_SOURCE,
  UPSHIFT_HISTORY_SOURCE,
  // History lives in xstock_supply_daily; the snapshot is only read for the latest values.
  XSTOCKS_SUPPLY_SOURCE,
  ROBINHOOD_CATALOG_SOURCE,
  COINBASE_CATALOG_SOURCE,
  EQUITY_SUPPLY_SOURCE,
  // Self-pruning (two days kept); its scan cursor lives in the newest snapshot.
  BACKPACK_SOURCE,
];

/**
 * api_snapshots grows about 1 MB an hour (morpho:vaults). Keep the last 7 days whole; older than
 * that keep one row per source per UTC day (the last one). Rows `derive` has not processed yet
 * (id at or above its watermark) are never deleted. Runs about once a day.
 *
 * Dry run: `RETENTION_DRY_RUN=1 bun run src/cli.ts run-once snapshot-retention` logs what would
 * go and deletes nothing (and does not count as the day's run).
 */
export class SnapshotRetentionPipeline extends Pipeline {
  readonly name = 'snapshot-retention';
  readonly intervalMs = 60 * 60_000;

  async poll(): Promise<void> {
    const dryRun = process.env.RETENTION_DRY_RUN === '1';
    if (!dryRun) {
      const [state] = await this.db
        .select({ metadata: pipelineState.metadata })
        .from(pipelineState)
        .where(eq(pipelineState.name, this.name));
      const last = (state?.metadata as { lastRetentionAt?: string } | null)?.lastRetentionAt;
      if (last && Date.now() - Date.parse(last) < RUN_EVERY_MS) return;
    }
    const result = await this.run(dryRun);
    if (!dryRun) {
      const patch = { lastRetentionAt: new Date().toISOString(), lastResult: result };
      await this.db
        .insert(pipelineState)
        .values({ name: this.name, metadata: patch })
        .onConflictDoUpdate({
          target: pipelineState.name,
          set: { metadata: sql`${pipelineState.metadata} || ${JSON.stringify(patch)}::jsonb` },
        });
    }
  }

  /** Select and (unless dryRun) delete. Returns per-source counts. */
  async run(dryRun: boolean, now = Date.now()) {
    const [derive] = await this.db
      .select({ metadata: pipelineState.metadata })
      .from(pipelineState)
      .where(eq(pipelineState.name, 'derive'));
    const meta = (derive?.metadata ?? {}) as Record<string, unknown>;
    const guarded: Record<string, number | null> = {};
    for (const [source, key] of Object.entries(DERIVE_WATERMARKS)) {
      const v = meta[key];
      guarded[source] = typeof v === 'number' ? v : null;
    }

    const rows = await this.db
      .select({
        id: apiSnapshots.id,
        source: apiSnapshots.source,
        fetchedAt: apiSnapshots.fetchedAt,
        status: apiSnapshots.status,
      })
      .from(apiSnapshots)
      .where(lt(apiSnapshots.fetchedAt, new Date(now - KEEP_RECENT_MS)));
    // latestOnly needs the true newest id per source, which can be a recent row not selected above.
    const newestRows = await this.db
      .select({
        id: sql<number>`max(${apiSnapshots.id})`,
        source: apiSnapshots.source,
      })
      .from(apiSnapshots)
      .where(inArray(apiSnapshots.source, LATEST_ONLY))
      .groupBy(apiSnapshots.source);
    const bySource = new Map(newestRows.map((r) => [r.source, r.id]));
    const withNewest = rows.concat(
      [...bySource].map(([source, id]) => ({
        id,
        source,
        fetchedAt: new Date(now),
        status: 200,
      })),
    );

    const ids = selectSnapshotsToDelete(withNewest, {
      now,
      keepRecentMs: KEEP_RECENT_MS,
      guarded,
      latestOnly: LATEST_ONLY,
    });
    const sourceOf = new Map(rows.map((r) => [r.id, r.source]));
    const perSource: Record<string, number> = {};
    for (const id of ids) {
      const s = sourceOf.get(id) ?? '?';
      perSource[s] = (perSource[s] ?? 0) + 1;
    }

    let deleted = 0;
    if (!dryRun) {
      for (let i = 0; i < ids.length; i += DELETE_CHUNK) {
        const chunk = ids.slice(i, i + DELETE_CHUNK);
        await this.db.delete(apiSnapshots).where(inArray(apiSnapshots.id, chunk));
        deleted += chunk.length;
      }
    }
    const result = {
      dryRun,
      scanned: rows.length,
      toDelete: ids.length,
      deleted,
      perSource,
      guarded,
    };
    this.logger.info(
      { pipeline: this.name, ...result },
      dryRun ? 'retention dry run' : 'retention done',
    );
    return result;
  }
}
