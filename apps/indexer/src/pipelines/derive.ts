import { CHAIN_IDS } from '@bearing/chains';
import {
  MORPHO_VAULTS_SOURCE,
  ZERO_ADDRESS,
  accountableLoanSchema,
  APY_DROP_WINDOW,
  applyHoldback,
  detectAccountableChanges,
  detectApyDrop,
  detectConfigChanges,
  detectMorphoChanges,
  detectNavDrops,
  detectPauseEvents,
  detectSharePriceDrops,
  morphoVaultsSnapshotSchema,
  PAUSED_TOPIC0,
  UNPAUSED_TOPIC0,
  type AccountableLoan,
  type ApySample,
  type ConfigUpdate,
  type MidasConfigEventName,
  type MidasEventRole,
  type MorphoVault,
  type MorphoVaultsSnapshot,
  type NavUpdate,
  type PauseLog,
  type ProductEventDraft,
} from '@bearing/core';
import { apiSnapshots, dailySupply, pipelineState, productEvents, sources } from '@bearing/db';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { Pipeline } from './base';

type Source = typeof sources.$inferSelect;
type Counts = Record<string, number>;

const DAY = 86_400_000;
const SUPPLY_ROLES = new Set(['midas.token', 'accountable.shares', 'avant.shares', 'atoma.shares']);
/** Same threshold the web uses to call a product's data complete. */
const COMPLETE_PROGRESS = 0.9999;
const SNAPSHOT_BATCH = 25;
const INSERT_CHUNK = 200;
const ACCOUNTABLE_SOURCE = 'accountable';

const CONFIG_EVENTS: Record<string, MidasConfigEventName> = {
  SetMinAmount: 'SetMinAmount',
  SetInstantFee: 'SetInstantFee',
  SetInstantDailyLimit: 'SetInstantDailyLimit',
};
const CONFIG_VALUE_ARG: Record<MidasConfigEventName, string> = {
  SetMinAmount: 'newAmount',
  SetInstantFee: 'newFee',
  SetInstantDailyLimit: 'newLimit',
};
const PAUSE_ROLES = new Set(['midas.deposit_vault', 'midas.redemption_vault', 'midas.token']);

/** Drizzle's postgres driver returns timestamps as strings; select ISO strings explicitly. */
const TIME = sql.raw(`to_char(block_time at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`);
const startOfDay = (ms: number) => Math.floor(ms / DAY) * DAY;
const key = (chainId: number, address: string) => `${chainId}:${address}`;

interface Watermarks {
  /** `${chainId}:${address}` -> highest block whose logs were already scanned for events. */
  onchain?: Record<string, number>;
  /** Last api_snapshots id diffed, per snapshot source. */
  accountableSnapshotId?: number;
  morphoSnapshotId?: number;
  lastRun?: Record<string, unknown>;
}

/**
 * Pure recomputation over the raw tables (docs/INDEXING.md §3). Four independent stages, each
 * with its own watermark in pipeline_state.metadata (or, for supply, the daily_supply table
 * itself), all idempotent:
 *
 * 1. supply: end-of-UTC-day token supply and mints/burns per day from Transfer logs, for days the
 *    source has fully synced.
 * 2. on-chain events: NAV drops, config changes and pauses from raw_logs, per source block range.
 * 3. Accountable events: diffs of consecutive `accountable` snapshots.
 * 4. Morpho events: diffs of consecutive `morpho:vaults` snapshots plus share price drops from
 *    each vault's 90-day history.
 *
 * A failing stage does not block the others; the cycle still throws at the end so it is recorded.
 */
export class DerivePipeline extends Pipeline {
  readonly name = 'derive';
  readonly intervalMs = 60 * 60_000;

  async poll(): Promise<void> {
    const stages: [string, () => Promise<Counts>][] = [
      ['supply', () => this.deriveSupply()],
      ['onchain', () => this.deriveOnChainEvents()],
      ['accountable', () => this.deriveAccountableEvents()],
      ['morpho', () => this.deriveMorphoEvents()],
    ];
    const errors: string[] = [];
    const summary: Record<string, unknown> = {};
    for (const [name, run] of stages) {
      try {
        summary[name] = await run();
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        errors.push(`${name}: ${message.slice(0, 300)}`);
        this.logger.error(
          { pipeline: this.name, stage: name, err: message.slice(0, 500) },
          'stage failed',
        );
      }
    }
    await this.mergeMetadata({ lastRun: { at: new Date().toISOString(), ...summary } });
    this.logger.info({ pipeline: this.name, ...summary }, 'derive done');
    if (errors.length > 0) throw new Error(errors.join(' | '));
  }

  /* ---------------------------------------------------------------------------------------- *
   * state
   * ---------------------------------------------------------------------------------------- */

  private async watermarks(): Promise<Watermarks> {
    const [row] = await this.db
      .select({ metadata: pipelineState.metadata })
      .from(pipelineState)
      .where(eq(pipelineState.name, this.name));
    return (row?.metadata ?? {}) as Watermarks;
  }

  /** Shallow-merges keys into this pipeline's metadata (creating the row on first use). */
  private async mergeMetadata(patch: Record<string, unknown>): Promise<void> {
    await this.db
      .insert(pipelineState)
      .values({ name: this.name, metadata: patch })
      .onConflictDoUpdate({
        target: pipelineState.name,
        set: { metadata: sql`${pipelineState.metadata} || ${JSON.stringify(patch)}::jsonb` },
      });
  }

  private async insertEvents(drafts: ProductEventDraft[]): Promise<number> {
    let inserted = 0;
    for (let i = 0; i < drafts.length; i += INSERT_CHUNK) {
      const chunk = drafts.slice(i, i + INSERT_CHUNK);
      const res = await this.db
        .insert(productEvents)
        .values(chunk)
        .onConflictDoNothing({ target: productEvents.dedupeKey })
        .returning({ id: productEvents.id });
      inserted += res.length;
    }
    return inserted;
  }

  /* ---------------------------------------------------------------------------------------- *
   * A) daily_supply
   * ---------------------------------------------------------------------------------------- */

  private async chainHeads(): Promise<Map<number, number>> {
    const rows = await this.db.select().from(pipelineState);
    const heads = new Map<number, number>();
    for (const r of rows) {
      const finalized = (r.metadata as { finalized?: number }).finalized;
      if (r.name.startsWith('chain:') && finalized) heads.set(Number(r.name.slice(6)), finalized);
    }
    return heads;
  }

  async deriveSupply(): Promise<Counts> {
    const heads = await this.chainHeads();
    const all = await this.db.select().from(sources).where(eq(sources.active, 1));
    const tokens = all.filter((s) => SUPPLY_ROLES.has(s.role));
    const counts: Counts = { tokens: tokens.length, rows: 0, skipped: 0 };
    for (const source of tokens) {
      const written = await this.deriveSupplyFor(source, heads.get(source.chainId));
      if (written === null) counts.skipped!++;
      else counts.rows! += written;
    }
    return counts;
  }

  /** Returns rows written, or null when the source has nothing complete yet. */
  private async deriveSupplyFor(source: Source, head: number | undefined): Promise<number | null> {
    const progress = head
      ? (source.syncedTo - source.startBlock + 1) / Math.max(1, head - source.startBlock + 1)
      : 0;
    const complete = progress >= COMPLETE_PROGRESS;

    // The last day we may write. A source that has not finished backfilling is only trusted up
    // to the day before its newest indexed log: later days might still be missing logs.
    let endDay: number;
    if (complete) {
      endDay = startOfDay(Date.now());
    } else {
      const last = await this.rawQuery<{ block_time: string }>(sql`
        select ${TIME} as block_time from raw_logs
        where chain_id = ${source.chainId} and address = ${source.address}
          and block_number <= ${source.syncedTo}
        order by block_number desc limit 1`);
      if (!last[0]) return null;
      endDay = startOfDay(Date.parse(last[0].block_time)) - DAY;
    }

    const [latest] = await this.db
      .select({ day: dailySupply.day })
      .from(dailySupply)
      .where(and(eq(dailySupply.chainId, source.chainId), eq(dailySupply.address, source.address)))
      .orderBy(sql`${dailySupply.day} desc`)
      .limit(1);

    // Recompute from the last stored day (it may have been a partial day), seeded with the day
    // before it. Without that seed, recompute from the first log.
    let fromDay: number | null = null;
    let base = 0n;
    if (latest) {
      const recomputeFrom = latest.day.getTime();
      const [seed] = await this.db
        .select({ supply: dailySupply.supply })
        .from(dailySupply)
        .where(
          and(
            eq(dailySupply.chainId, source.chainId),
            eq(dailySupply.address, source.address),
            eq(dailySupply.day, new Date(recomputeFrom - DAY)),
          ),
        );
      if (seed) {
        fromDay = recomputeFrom;
        base = BigInt(seed.supply);
      }
    }

    const fromClause =
      fromDay === null
        ? sql``
        : sql`and block_time >= ${new Date(fromDay).toISOString()}::timestamptz`;
    const perDay = await this.rawQuery<{ day: string; minted: string; burned: string }>(sql`
      select to_char((block_time at time zone 'UTC')::date, 'YYYY-MM-DD') as day,
        coalesce(sum(case when lower(args->>'from') = ${ZERO_ADDRESS} then (args->>'value')::numeric end), 0)::text as minted,
        coalesce(sum(case when lower(args->>'to') = ${ZERO_ADDRESS} then (args->>'value')::numeric end), 0)::text as burned
      from raw_logs
      where chain_id = ${source.chainId} and address = ${source.address}
        and event = 'Transfer' and block_number <= ${source.syncedTo} ${fromClause}
      group by 1 order by 1`);
    if (perDay.length === 0 && fromDay === null) return null;

    const byDay = new Map(
      perDay.map((r) => [
        Date.parse(`${r.day}T00:00:00Z`),
        { minted: BigInt(r.minted), burned: BigInt(r.burned) },
      ]),
    );
    const start = fromDay ?? Math.min(...byDay.keys());
    const rows: (typeof dailySupply.$inferInsert)[] = [];
    let supply = base;
    for (let day = start; day <= endDay; day += DAY) {
      const d = byDay.get(day);
      const minted = d?.minted ?? 0n;
      const burned = d?.burned ?? 0n;
      supply += minted - burned;
      rows.push({
        chainId: source.chainId,
        address: source.address,
        day: new Date(day),
        supply: supply.toString(),
        minted: minted.toString(),
        burned: burned.toString(),
      });
    }
    if (supply < 0n) {
      this.logger.warn(
        {
          pipeline: this.name,
          chainId: source.chainId,
          address: source.address,
          supply: supply.toString(),
        },
        'negative derived supply: indexed logs are inconsistent',
      );
    }
    for (let i = 0; i < rows.length; i += 500) {
      await this.db
        .insert(dailySupply)
        .values(rows.slice(i, i + 500))
        .onConflictDoUpdate({
          target: [dailySupply.chainId, dailySupply.address, dailySupply.day],
          set: {
            supply: sql`excluded.supply`,
            minted: sql`excluded.minted`,
            burned: sql`excluded.burned`,
          },
        });
    }
    return rows.length;
  }

  private async rawQuery<T extends object>(query: ReturnType<typeof sql>): Promise<T[]> {
    return (await this.db.execute(query)) as unknown as T[];
  }

  /* ---------------------------------------------------------------------------------------- *
   * B1) on-chain events (Midas)
   * ---------------------------------------------------------------------------------------- */

  async deriveOnChainEvents(): Promise<Counts> {
    const wm = await this.watermarks();
    const next: Record<string, number> = { ...wm.onchain };
    const all = await this.db
      .select()
      .from(sources)
      .where(eq(sources.active, 1))
      .orderBy(asc(sources.id));
    const counts: Counts = { navDrops: 0, configChanges: 0, pauses: 0, inserted: 0 };

    for (const s of all) {
      const k = key(s.chainId, s.address);
      const from = wm.onchain?.[k] ?? 0;
      if (s.syncedTo <= from) continue;
      let drafts: ProductEventDraft[] = [];
      if (s.role === 'midas.feed') {
        drafts = await this.navDrops(s, from);
        counts.navDrops! += drafts.length;
      } else if (s.role === 'midas.deposit_vault' || s.role === 'midas.redemption_vault') {
        const config = await this.configChanges(s, from);
        counts.configChanges! += config.length;
        drafts = config;
      }
      if (PAUSE_ROLES.has(s.role)) {
        const pauses = await this.pauses(s, from);
        counts.pauses! += pauses.length;
        drafts = [...drafts, ...pauses];
      }
      counts.inserted! += await this.insertEvents(drafts);
      next[k] = s.syncedTo;
    }
    await this.mergeMetadata({ onchain: next });
    return counts;
  }

  private async navDrops(s: Source, from: number): Promise<ProductEventDraft[]> {
    const toUpdate = (r: LogRow): NavUpdate => ({
      chainId: s.chainId,
      address: s.address,
      blockNumber: Number(r.block_number),
      logIndex: r.log_index,
      txHash: r.tx_hash,
      at: new Date(r.block_time),
      answer: BigInt(String(r.args?.data ?? '0')),
      roundId: r.args?.roundId === undefined ? undefined : String(r.args.roundId),
    });
    const updates = await this.rawQuery<LogRow>(sql`
      select block_number, log_index, tx_hash, ${TIME} as block_time, args, topic0, data from raw_logs
      where chain_id = ${s.chainId} and address = ${s.address} and event = 'AnswerUpdated'
        and block_number > ${from} and block_number <= ${s.syncedTo}
      order by block_number, log_index`);
    if (updates.length === 0) return [];
    let prev: NavUpdate | null = null;
    if (from > 0) {
      const [p] = await this.rawQuery<LogRow>(sql`
        select block_number, log_index, tx_hash, ${TIME} as block_time, args, topic0, data from raw_logs
        where chain_id = ${s.chainId} and address = ${s.address} and event = 'AnswerUpdated'
          and block_number <= ${from}
        order by block_number desc, log_index desc limit 1`);
      prev = p ? toUpdate(p) : null;
    }
    return detectNavDrops(updates.map(toUpdate), prev, {
      productSlug: s.productSlug,
      startBlock: s.startBlock,
    });
  }

  private async configChanges(s: Source, from: number): Promise<ProductEventDraft[]> {
    const names = Object.keys(CONFIG_EVENTS);
    const eventsIn = sql.join(
      names.map((n) => sql`${n}`),
      sql`, `,
    );
    const rows = await this.rawQuery<LogRow>(sql`
      select block_number, log_index, tx_hash, ${TIME} as block_time, args, event, topic0, data from raw_logs
      where chain_id = ${s.chainId} and address = ${s.address} and event in (${eventsIn})
        and block_number > ${from} and block_number <= ${s.syncedTo}
      order by block_number, log_index`);
    if (rows.length === 0) return [];
    const prev = new Map<string, string>();
    if (from > 0) {
      const last = await this.rawQuery<LogRow>(sql`
        select distinct on (event) event, args, block_number, log_index, tx_hash, ${TIME} as block_time, topic0, data
        from raw_logs
        where chain_id = ${s.chainId} and address = ${s.address} and event in (${eventsIn})
          and block_number <= ${from}
        order by event, block_number desc, log_index desc`);
      for (const r of last) {
        const name = CONFIG_EVENTS[r.event ?? ''];
        const v = name ? r.args?.[CONFIG_VALUE_ARG[name]] : undefined;
        if (name && v !== undefined) prev.set(`${s.address}:${name}`, String(v));
      }
    }
    const updates: ConfigUpdate[] = rows.flatMap((r) => {
      const name = CONFIG_EVENTS[r.event ?? ''];
      const value = name ? r.args?.[CONFIG_VALUE_ARG[name]] : undefined;
      if (!name || value === undefined) return [];
      return [
        {
          chainId: s.chainId,
          address: s.address,
          blockNumber: Number(r.block_number),
          logIndex: r.log_index,
          txHash: r.tx_hash,
          at: new Date(r.block_time),
          event: name,
          role: s.role as MidasEventRole,
          value: String(value),
          caller: r.args?.caller === undefined ? undefined : String(r.args.caller),
        },
      ];
    });
    return detectConfigChanges(updates, prev, {
      productSlug: s.productSlug,
      startBlock: s.startBlock,
    });
  }

  private async pauses(s: Source, from: number): Promise<ProductEventDraft[]> {
    const rows = await this.rawQuery<LogRow>(sql`
      select block_number, log_index, tx_hash, ${TIME} as block_time, args, topic0, data from raw_logs
      where chain_id = ${s.chainId} and address = ${s.address}
        and topic0 in (${PAUSED_TOPIC0}, ${UNPAUSED_TOPIC0})
        and block_number > ${from} and block_number <= ${s.syncedTo}
      order by block_number, log_index`);
    const logs: PauseLog[] = rows.map((r) => ({
      chainId: s.chainId,
      address: s.address,
      blockNumber: Number(r.block_number),
      logIndex: r.log_index,
      txHash: r.tx_hash,
      at: new Date(r.block_time),
      topic0: r.topic0 ?? '',
      role: s.role as MidasEventRole,
      data: r.data,
    }));
    return detectPauseEvents(logs, { productSlug: s.productSlug, startBlock: s.startBlock });
  }

  /* ---------------------------------------------------------------------------------------- *
   * B2) Accountable API diffs
   * ---------------------------------------------------------------------------------------- */

  async deriveAccountableEvents(): Promise<Counts> {
    const wm = await this.watermarks();
    const counts: Counts = { snapshots: 0, events: 0, inserted: 0 };
    let last = wm.accountableSnapshotId ?? null;
    const chains = new Set<number>(CHAIN_IDS);
    const trackingStart = await this.trackingStart(ACCOUNTABLE_SOURCE);

    // The last APY_DROP_WINDOW snapshots, oldest first: an APY drop is only emitted once it has
    // held for several snapshots in a row, so the loop needs a few before the watermark too.
    const recent: { id: number; at: Date; loans: Map<number, AccountableLoan> }[] =
      last !== null ? await this.loadAccountable(last, chains, APY_DROP_WINDOW) : [];
    let prev = recent.at(-1) ?? null;

    for (;;) {
      const batch = await this.snapshotBatch(ACCOUNTABLE_SOURCE, last);
      if (batch.length === 0) break;
      const drafts: ProductEventDraft[] = [];
      for (const snap of batch) {
        last = snap.id;
        const loans = parseLoans(snap.payload, chains);
        if (!loans) {
          this.logger.warn(
            { pipeline: this.name, snapshotId: snap.id },
            'accountable snapshot skipped: no items array',
          );
          continue;
        }
        if (prev) {
          for (const [id, cur] of loans) {
            const before = prev.loans.get(id);
            if (!before) continue;
            drafts.push(
              ...detectAccountableChanges({
                prev: before,
                cur,
                prevAt: prev.at,
                at: snap.fetchedAt,
                snapshotId: snap.id,
              }),
            );
          }
        }
        prev = { id: snap.id, at: snap.fetchedAt, loans };
        recent.push(prev);
        if (recent.length > APY_DROP_WINDOW) recent.shift();
        if (recent.length === APY_DROP_WINDOW) {
          for (const [id, cur] of loans) {
            const samples: ApySample[] = recent.map((r) => ({
              snapshotId: r.id,
              at: r.at,
              apy: r.loans.get(id)?.net_apy ?? null,
            }));
            const drop = detectApyDrop(samples, {
              id,
              chainId: cur.chain_id,
              address: cur.shares_address ?? cur.loan_address,
            });
            if (drop) drafts.push(drop);
          }
        }
        counts.snapshots!++;
      }
      // Snapshot-observed events of a source's first week are a baseline, not news.
      const kept = applyHoldback(drafts, trackingStart);
      counts.events! += kept.length;
      counts.inserted! += await this.insertEvents(kept);
      await this.mergeMetadata({ accountableSnapshotId: last });
    }
    return counts;
  }

  /** When the first stored snapshot of a source was fetched: the start of its tracking. */
  private async trackingStart(source: string): Promise<Date | null> {
    const [row] = await this.db
      .select({ at: sql<Date | null>`min(${apiSnapshots.fetchedAt})` })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, source));
    return row?.at ? new Date(row.at) : null;
  }

  /** Up to `n` parsed snapshots ending at snapshot `id`, oldest first. */
  private async loadAccountable(id: number, chains: Set<number>, n = 1) {
    const rows = await this.db
      .select()
      .from(apiSnapshots)
      .where(
        and(
          eq(apiSnapshots.source, ACCOUNTABLE_SOURCE),
          eq(apiSnapshots.status, 200),
          sql`${apiSnapshots.id} <= ${id}`,
        ),
      )
      .orderBy(desc(apiSnapshots.id))
      .limit(n);
    const out: { id: number; at: Date; loans: Map<number, AccountableLoan> }[] = [];
    for (const row of rows.toReversed()) {
      const loans = parseLoans(row.payload, chains);
      if (loans) out.push({ id: row.id, at: row.fetchedAt, loans });
    }
    return out;
  }

  /** Snapshots newer than `afterId`, oldest first. */
  private async snapshotBatch(source: string, afterId: number | null) {
    return this.db
      .select()
      .from(apiSnapshots)
      .where(
        and(
          eq(apiSnapshots.source, source),
          eq(apiSnapshots.status, 200),
          afterId === null ? undefined : sql`${apiSnapshots.id} > ${afterId}`,
        ),
      )
      .orderBy(asc(apiSnapshots.id))
      .limit(SNAPSHOT_BATCH);
  }

  /* ---------------------------------------------------------------------------------------- *
   * B3) Morpho vault diffs and share price drops
   * ---------------------------------------------------------------------------------------- */

  async deriveMorphoEvents(): Promise<Counts> {
    const wm = await this.watermarks();
    const counts: Counts = { snapshots: 0, events: 0, inserted: 0 };
    let last = wm.morphoSnapshotId ?? null;
    const morphoStart = await this.trackingStart(MORPHO_VAULTS_SOURCE);

    let prev: { at: Date; metaAt: Date; vaults: Map<string, MorphoVault> } | null = null;
    // A vault entry without on-chain metadata (no roles) carries fees, timelock and curator from
    // the API row of baseFetchedAt; detectMorphoChanges uses this only for such entries.
    const metaAt = (at: Date, s: MorphoVaultsSnapshot) =>
      s.baseFetchedAt ? new Date(s.baseFetchedAt) : at;
    if (last !== null) {
      const [row] = await this.db
        .select()
        .from(apiSnapshots)
        .where(and(eq(apiSnapshots.source, MORPHO_VAULTS_SOURCE), eq(apiSnapshots.id, last)));
      const parsed = row ? morphoVaultsSnapshotSchema.safeParse(row.payload) : null;
      if (row && parsed?.success)
        prev = {
          at: row.fetchedAt,
          metaAt: metaAt(row.fetchedAt, parsed.data),
          vaults: vaultMap(parsed.data.vaults),
        };
    }

    for (;;) {
      const batch = await this.snapshotBatch(MORPHO_VAULTS_SOURCE, last);
      if (batch.length === 0) break;
      const drafts: ProductEventDraft[] = [];
      for (const snap of batch) {
        last = snap.id;
        const parsed = morphoVaultsSnapshotSchema.safeParse(snap.payload);
        if (!parsed.success) {
          this.logger.warn(
            { pipeline: this.name, snapshotId: snap.id },
            'morpho snapshot skipped: schema drift',
          );
          continue;
        }
        const vaults = vaultMap(parsed.data.vaults);
        for (const [k, cur] of vaults) {
          drafts.push(...detectSharePriceDrops(cur));
          const before = prev?.vaults.get(k);
          if (prev && before) {
            drafts.push(
              ...detectMorphoChanges({
                prev: before,
                cur,
                prevAt: prev.at,
                prevMetaAt: prev.metaAt,
                at: snap.fetchedAt,
                snapshotId: snap.id,
              }),
            );
          }
        }
        prev = { at: snap.fetchedAt, metaAt: metaAt(snap.fetchedAt, parsed.data), vaults };
        counts.snapshots!++;
      }
      const kept = applyHoldback(drafts, morphoStart);
      counts.events! += kept.length;
      counts.inserted! += await this.insertEvents(kept);
      await this.mergeMetadata({ morphoSnapshotId: last });
    }
    return counts;
  }
}

/**
 * Loans of one snapshot by id, keeping only the ones that parse (private items sometimes carry
 * nulls the strict list schema rejects) and sit on a tracked chain. Null when there is no list.
 */
function parseLoans(payload: unknown, chains: Set<number>): Map<number, AccountableLoan> | null {
  const p = payload as { items?: unknown; private_items?: unknown } | null;
  if (!p || !Array.isArray(p.items)) return null;
  const loans = new Map<number, AccountableLoan>();
  const raw = [...p.items, ...(Array.isArray(p.private_items) ? p.private_items : [])];
  for (const item of raw) {
    const parsed = accountableLoanSchema.safeParse(item);
    if (parsed.success && chains.has(parsed.data.chain_id)) loans.set(parsed.data.id, parsed.data);
  }
  return loans;
}

function vaultMap(vaults: MorphoVault[]): Map<string, MorphoVault> {
  return new Map(vaults.map((v) => [key(v.chainId, v.address.toLowerCase()), v]));
}

interface LogRow {
  block_number: string | number;
  log_index: number;
  tx_hash: string;
  block_time: string;
  args: Record<string, unknown> | null;
  event?: string | null;
  topic0: string | null;
  data: string;
}
