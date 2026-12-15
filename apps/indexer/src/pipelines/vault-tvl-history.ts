import { CHAIN_IDS, chainConfig } from '@bearing/chains';
import {
  EULER_VAULTS_SOURCE,
  eulerSnapshotSchema,
  LAGOON_VAULTS_SOURCE,
  UPSHIFT_VAULTS_SOURCE,
  floorToDay,
  lagoonSnapshotSchema,
  lastBlockAtOrBefore,
  upshiftSnapshotSchema,
} from '@bearing/core';
import { apiSnapshots, pipelineState, vaultTvlDaily } from '@bearing/db';
import { desc, eq, sql } from 'drizzle-orm';
import { parseAbi, type Address, type PublicClient } from 'viem';
import type { Logger } from '../logger';
import { rpcPool, type RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';

/**
 * Daily on-chain total assets of ERC-4626 / ERC-7540 vaults (table vault_tvl_daily), for the
 * Overview's "Tracked TVL over time" chart. Provider-neutral: a provider adds one entry to
 * VAULT_SOURCES (its vault list) and its vaults are read the same way.
 *
 * Per chain and UTC day, all vaults are read with totalAssets() in ONE Multicall3 aggregate3
 * call (allowFailure) at the last block at or before 00:00 UTC of that day, the same convention as
 * aave-reserve-history. A vault that is not deployed yet fails its sub-call and gets no row. For
 * Lagoon, totalAssets() is the vault's own accounting: it only moves when the curator settles.
 *
 * The same call also reads convertToAssets(10^decimals), the assets behind one whole share, and
 * stores it as share_price (null when the vault has no such function). Rows written before that
 * column existed are filled afterwards by `fillChain`: newest day first, one multicall per day at
 * the block already stored in the row, cursor in pipeline_state.metadata (fillBefore).
 *
 * Forward: the sample for the current UTC day, once. Backfill: newest first from yesterday, up to
 * BACKFILL_DAYS or the day the chain's oldest vault was created, CHUNK_DAYS per run, cursor in
 * pipeline_state.metadata. Each chain is paced at one call every PACE_MS. If an RPC cannot serve
 * historical state the chain's backfill stops (logged) and is retried after ARCHIVE_RETRY_MS;
 * forward sampling is unaffected.
 */
const CHUNK_DAYS = 30;
const BACKFILL_DAYS = 365;
const RUN_BUDGET_MS = 4 * 60_000;
const PACE_MS = 500;
const ARCHIVE_RETRY_MS = 24 * 3_600_000;
const DAY_S = 86_400;
const ARCHIVE_ERROR =
  /missing trie node|historical state|state.*(pruned|unavailable|not available)|header not found|archive|block .*not found|too old|exceeds/i;

const vaultAbi = parseAbi([
  'function totalAssets() view returns (uint256)',
  'function convertToAssets(uint256 shares) view returns (uint256)',
  'function decimals() view returns (uint8)',
]);
/** Backfill of share_price for rows stored before the column existed: days per run. */
const FILL_DAYS = 30;

export interface TrackedVault {
  provider: string;
  chainId: number;
  /** Lowercase. */
  address: string;
  /** Lowercase underlying asset. */
  asset: string;
  assetDecimals: number;
  /** Unix seconds of creation when the provider says, to bound the backfill. */
  inceptionAt: number | null;
}

/** Vault lists per provider. Only chains the indexer covers are kept. */
export const VAULT_SOURCES: {
  provider: string;
  load: (db: PipelineDeps['db'], logger: Logger) => Promise<TrackedVault[]>;
}[] = [
  { provider: 'lagoon', load: loadLagoonVaults },
  { provider: 'euler', load: loadEulerVaults },
  { provider: 'upshift', load: loadUpshiftVaults },
];

const upshiftAbi = parseAbi([
  'function asset() view returns (address)',
  'function totalAssets() view returns (uint256)',
  'function decimals() view returns (uint8)',
]);
/** Upshift vault -> its asset, once resolved (asset() never changes); failures retried daily. */
const upshiftAssets = new Map<string, { asset: string; decimals: number } | { failedAt: number }>();

/**
 * Upshift EVM vaults on chains we index. The snapshot names no asset, so each vault is asked once
 * at the chain head for asset() and totalAssets(), and the asset for decimals(). Only vaults that
 * answer both are kept: on 2026-12-15 that was 5 of 21 on Ethereum (Kelp Gain, High Growth ETH,
 * Upshift USDC, Upshift Core USDC, Upshift Gamma USDC). The others (Sentora, NEMO, earnAUSD on
 * Monad, …) answer asset() but not totalAssets() or decimals(): their shares are a separate token
 * and they are not ERC-4626, so no daily row exists for them.
 */
async function loadUpshiftVaults(db: PipelineDeps['db'], logger: Logger): Promise<TrackedVault[]> {
  const [row] = await db
    .select({ payload: apiSnapshots.payload })
    .from(apiSnapshots)
    .where(eq(apiSnapshots.source, UPSHIFT_VAULTS_SOURCE))
    .orderBy(desc(apiSnapshots.fetchedAt))
    .limit(1);
  const parsed = upshiftSnapshotSchema.safeParse(row?.payload);
  if (!parsed.success) return [];
  const supported = new Set<number>(CHAIN_IDS);
  const listed = parsed.data.vaults.filter((v) => v.kind === 'evm' && supported.has(v.chainId));
  const out: TrackedVault[] = [];
  for (const [chainId, group] of Map.groupBy(listed, (v) => v.chainId)) {
    const key = (a: string) => `${chainId}:${a.toLowerCase()}`;
    const todo = group.filter((v) => {
      const hit = upshiftAssets.get(key(v.address));
      return !hit || ('failedAt' in hit && Date.now() - hit.failedAt > ARCHIVE_RETRY_MS);
    });
    if (todo.length) {
      try {
        await resolveUpshiftAssets(
          pacedCall(rpcPool(chainId, logger)),
          todo.map((v) => v.address),
          (a, r) => upshiftAssets.set(key(a), r),
        );
      } catch (err) {
        logger.warn({ chainId, err: String(err).slice(0, 200) }, 'upshift asset read failed');
      }
    }
    for (const v of group) {
      const hit = upshiftAssets.get(key(v.address));
      if (!hit || 'failedAt' in hit) continue;
      const start = v.startDate ? Date.parse(`${v.startDate}T00:00:00Z`) : NaN;
      out.push({
        provider: 'upshift',
        chainId,
        address: v.address.toLowerCase(),
        asset: hit.asset,
        assetDecimals: hit.decimals,
        inceptionAt: Number.isFinite(start) ? Math.floor(start / 1000) : null,
      });
    }
  }
  return out;
}

/**
 * asset() and totalAssets() of each vault, then decimals() of each asset, at the head. A vault
 * resolves when all three answer, else it is recorded as failed (now).
 */
export async function resolveUpshiftAssets(
  call: Call,
  vaults: string[],
  set: (vault: string, r: { asset: string; decimals: number } | { failedAt: number }) => void,
): Promise<void> {
  const res = await call((c) =>
    c.multicall({
      contracts: vaults.flatMap((v) => [
        { address: v as Address, abi: upshiftAbi, functionName: 'asset' as const },
        { address: v as Address, abi: upshiftAbi, functionName: 'totalAssets' as const },
      ]),
      allowFailure: true,
      batchSize: 1_000_000,
    }),
  );
  const assets = vaults.map((_, i) => {
    const [a, ta] = [res[2 * i]!, res[2 * i + 1]!];
    return a.status === 'success' && ta.status === 'success'
      ? String(a.result).toLowerCase()
      : null;
  });
  const unique = [...new Set(assets.filter((a): a is string => a !== null))];
  const dec = unique.length
    ? await call((c) =>
        c.multicall({
          contracts: unique.map((a) => ({
            address: a as Address,
            abi: upshiftAbi,
            functionName: 'decimals' as const,
          })),
          allowFailure: true,
          batchSize: 1_000_000,
        }),
      )
    : [];
  const decOf = new Map(
    unique.flatMap((a, i) => {
      const r = dec[i];
      return r?.status === 'success' ? [[a, Number(r.result)] as const] : [];
    }),
  );
  vaults.forEach((v, i) => {
    const a = assets[i];
    const d = a ? decOf.get(a) : undefined;
    set(v, a && d !== undefined ? { asset: a, decimals: d } : { failedAt: Date.now() });
  });
}

/** Euler EVK vaults are ERC-4626: totalAssets() is cash plus total borrows, in asset units. */
async function loadEulerVaults(db: PipelineDeps['db']): Promise<TrackedVault[]> {
  const [row] = await db
    .select({ payload: apiSnapshots.payload })
    .from(apiSnapshots)
    .where(eq(apiSnapshots.source, EULER_VAULTS_SOURCE))
    .orderBy(desc(apiSnapshots.fetchedAt))
    .limit(1);
  const parsed = eulerSnapshotSchema.safeParse(row?.payload);
  if (!parsed.success) return [];
  const supported = new Set<number>(CHAIN_IDS);
  return parsed.data.vaults
    .filter((v) => supported.has(v.chainId))
    .map((v) => ({
      provider: 'euler',
      chainId: v.chainId,
      address: v.address,
      asset: v.asset.address,
      assetDecimals: v.asset.decimals,
      inceptionAt: v.createdAt ? Math.floor(Date.parse(v.createdAt) / 1000) : null,
    }));
}

async function loadLagoonVaults(db: PipelineDeps['db']): Promise<TrackedVault[]> {
  const [row] = await db
    .select({ payload: apiSnapshots.payload })
    .from(apiSnapshots)
    .where(eq(apiSnapshots.source, LAGOON_VAULTS_SOURCE))
    .orderBy(desc(apiSnapshots.fetchedAt))
    .limit(1);
  const parsed = lagoonSnapshotSchema.safeParse(row?.payload);
  return parsed.success ? lagoonTrackedVaults(parsed.data.vaults) : [];
}

export function lagoonTrackedVaults(
  vaults: {
    chainId: number;
    address: string;
    asset: { address: string; decimals: number };
    inceptionAt: number | null;
  }[],
): TrackedVault[] {
  const supported = new Set<number>(CHAIN_IDS);
  return vaults
    .filter((v) => supported.has(v.chainId))
    .map((v) => ({
      provider: 'lagoon',
      chainId: v.chainId,
      address: v.address.toLowerCase(),
      asset: v.asset.address.toLowerCase(),
      assetDecimals: v.asset.decimals,
      inceptionAt: v.inceptionAt,
    }));
}

interface ChainMeta {
  /** Unix seconds (UTC midnight) of the next backfill day, going backwards. */
  next?: number;
  done?: boolean;
  /** Epoch ms until which the backfill is paused because the RPC lacks historical state. */
  archiveBlockedUntil?: number;
  archiveError?: string;
  /** share_price fill: days strictly before this (YYYY-MM-DD) are still to do. */
  fillBefore?: string;
  fillDone?: boolean;
  fillBlockedUntil?: number;
}
type Meta = Record<string, ChainMeta>;

interface Row {
  provider: string;
  chainId: number;
  vault: string;
  day: string;
  blockNumber: number;
  totalAssets: string;
  asset: string;
  assetDecimals: number;
  sharePrice: string | null;
}

type Call = <T>(fn: (client: PublicClient) => Promise<T>) => Promise<T>;

/** Runs RPC work on the chain's archive-capable endpoints, one call per `gapMs` at most. */
export function pacedCall(pool: RpcPool, gapMs = PACE_MS): Call {
  let next = 0;
  return async (fn) => {
    const wait = next - Date.now();
    if (wait > 0) await Bun.sleep(wait);
    next = Date.now() + gapMs;
    return pool.call('archive', (c) => fn(c));
  };
}

const dayString = (ts: number) => new Date(ts * 1000).toISOString().slice(0, 10);

export interface VaultRead {
  totalAssets: bigint;
  /** convertToAssets(one share) in asset units, null when the call failed. */
  sharePrice: bigint | null;
}

/**
 * totalAssets() and convertToAssets(one whole share) of every vault at `block`, one aggregate3
 * call. A vault whose totalAssets() failed is absent; one whose convertToAssets() failed has a
 * null sharePrice. `shareUnit` is 10^share decimals per vault address.
 */
export async function readVaults(
  call: Call,
  vaults: TrackedVault[],
  block: bigint,
  shareUnit: ReadonlyMap<string, bigint>,
): Promise<Map<string, VaultRead>> {
  const res = await call((c) =>
    c.multicall({
      contracts: vaults.flatMap((v) => [
        { address: v.address as Address, abi: vaultAbi, functionName: 'totalAssets' as const },
        {
          address: v.address as Address,
          abi: vaultAbi,
          functionName: 'convertToAssets' as const,
          args: [shareUnit.get(v.address) ?? 10n ** BigInt(v.assetDecimals)] as const,
        },
      ]),
      allowFailure: true,
      blockNumber: block,
      batchSize: 1_000_000,
    }),
  );
  const out = new Map<string, VaultRead>();
  vaults.forEach((v, i) => {
    const total = res[i * 2]!;
    const price = res[i * 2 + 1]!;
    if (total.status === 'success')
      out.set(v.address, {
        totalAssets: total.result as bigint,
        sharePrice: price.status === 'success' ? (price.result as bigint) : null,
      });
  });
  return out;
}

/** Only the vaults' share price at `block` (the fill reads nothing else). */
export async function readSharePrices(
  call: Call,
  vaults: TrackedVault[],
  block: bigint,
  shareUnit: ReadonlyMap<string, bigint>,
): Promise<Map<string, bigint>> {
  const res = await call((c) =>
    c.multicall({
      contracts: vaults.map((v) => ({
        address: v.address as Address,
        abi: vaultAbi,
        functionName: 'convertToAssets' as const,
        args: [shareUnit.get(v.address) ?? 10n ** BigInt(v.assetDecimals)] as const,
      })),
      allowFailure: true,
      blockNumber: block,
      batchSize: 1_000_000,
    }),
  );
  const out = new Map<string, bigint>();
  res.forEach((r, i) => {
    if (r.status === 'success') out.set(vaults[i]!.address, r.result as bigint);
  });
  return out;
}

/**
 * 10^decimals() of each vault's share token, read once at the chain head. Lagoon and Euler shares
 * mirror the asset's decimals, but the vault says so itself; a failed read falls back to the
 * asset's decimals.
 */
export async function readShareUnits(
  call: Call,
  vaults: TrackedVault[],
): Promise<Map<string, bigint>> {
  const res = await call((c) =>
    c.multicall({
      contracts: vaults.map((v) => ({
        address: v.address as Address,
        abi: vaultAbi,
        functionName: 'decimals' as const,
      })),
      allowFailure: true,
      batchSize: 1_000_000,
    }),
  );
  return new Map(
    vaults.map((v, i) => {
      const r = res[i]!;
      const d = r.status === 'success' ? Number(r.result) : v.assetDecimals;
      return [v.address, 10n ** BigInt(d)];
    }),
  );
}

/** Block at 00:00 UTC of `day` (last block at or before it). */
export async function blockForDay(
  call: Call,
  chainId: number,
  day: number,
  headBlock: bigint,
  headTs: number,
  guess?: bigint,
): Promise<bigint> {
  const blockTime = chainConfig(chainId).blockTimeSec;
  return lastBlockAtOrBefore(
    day,
    async (n) => Number((await call((c) => c.getBlock({ blockNumber: n }))).timestamp),
    0n,
    headBlock,
    guess ?? headBlock - BigInt(Math.ceil((headTs - day) / blockTime)),
  );
}

export class VaultTvlHistoryPipeline extends Pipeline {
  readonly name = 'vault-tvl-history';
  readonly intervalMs = 15 * 60_000;
  private backfillPending = false;

  override nextDelayMs(): number {
    return this.backfillPending ? 30_000 : this.intervalMs;
  }

  async poll(): Promise<void> {
    const meta = await this.loadMeta();
    const errors: string[] = [];
    let pending = false;
    for (const source of VAULT_SOURCES) {
      const all = await source.load(this.db, this.logger);
      const chains = [...new Set(all.map((v) => v.chainId))];
      // Chains run side by side; each has its own pacer, so each stays under its own limit.
      const results = await Promise.allSettled(
        chains.map(async (chainId) => {
          const group = all.filter((v) => v.chainId === chainId);
          const backfill = await this.runChain(source.provider, chainId, group, meta);
          const fill = await this.fillChain(source.provider, chainId, group, meta);
          return backfill || fill;
        }),
      );
      results.forEach((r, i) => {
        if (r.status === 'fulfilled') pending ||= r.value;
        else errors.push(`${source.provider}:${chains[i]}: ${String(r.reason).slice(0, 300)}`);
      });
    }
    this.backfillPending = pending;
    if (errors.length) throw new Error(errors.join(' | '));
  }

  /** Returns true while backfill days remain. */
  private async runChain(
    provider: string,
    chainId: number,
    vaults: TrackedVault[],
    meta: Meta,
  ): Promise<boolean> {
    const key = `${provider}:${chainId}`;
    const cm: ChainMeta = (meta[key] ??= {});
    const call = pacedCall(rpcPool(chainId, this.logger));
    const units = await readShareUnits(call, vaults);
    const head = await call((c) => c.getBlock());
    const headTs = Number(head.timestamp);
    const today = floorToDay(headTs);

    const [latest] = await this.db
      .select({ day: sql<string | null>`max(${vaultTvlDaily.day})::text` })
      .from(vaultTvlDaily)
      .where(
        sql`${vaultTvlDaily.provider} = ${provider} and ${vaultTvlDaily.chainId} = ${chainId}`,
      );
    let guess: bigint | undefined;
    if (!latest?.day || latest.day < dayString(today)) {
      const block = await blockForDay(call, chainId, today, head.number, headTs);
      guess = block - BigInt(Math.round(DAY_S / chainConfig(chainId).blockTimeSec));
      const stored = await this.sample(call, vaults, block, today, units);
      this.logger.info(
        { pipeline: this.name, key, day: dayString(today), vaults: stored },
        'forward sample stored',
      );
    }

    if (cm.done) return false;
    if (cm.archiveBlockedUntil && cm.archiveBlockedUntil > Date.now()) return false;
    cm.archiveBlockedUntil = undefined;
    cm.archiveError = undefined;
    cm.next ??= today - DAY_S;

    const known = vaults.map((v) => v.inceptionAt);
    const earliest = known.every((x): x is number => x !== null)
      ? floorToDay(Math.min(...(known as number[])))
      : 0;
    const lowest = Math.max(today - BACKFILL_DAYS * DAY_S, earliest);
    const started = Date.now();
    let days = 0;
    let rows = 0;
    while (cm.next >= lowest && days < CHUNK_DAYS && Date.now() - started < RUN_BUDGET_MS) {
      const day: number = cm.next;
      try {
        const block = await blockForDay(call, chainId, day, head.number, headTs, guess);
        guess = block - BigInt(Math.round(DAY_S / chainConfig(chainId).blockTimeSec));
        const stored = await this.sample(call, vaults, block, day, units);
        rows += stored;
        // Nothing deployed yet (or Multicall3 absent): older days cannot have anything either.
        if (stored === 0) {
          cm.done = true;
          break;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!ARCHIVE_ERROR.test(msg)) throw err;
        cm.archiveBlockedUntil = Date.now() + ARCHIVE_RETRY_MS;
        cm.archiveError = msg.slice(0, 200);
        this.logger.warn(
          { pipeline: this.name, key, day: dayString(day), err: cm.archiveError },
          'historical state unavailable: backfill for this chain paused, forward sampling continues',
        );
        await this.saveMeta(key, cm);
        return false;
      }
      cm.next = day - DAY_S;
      days += 1;
      await this.saveMeta(key, cm);
    }
    if (cm.next < lowest) cm.done = true;
    await this.saveMeta(key, cm);
    this.logger.info(
      { pipeline: this.name, key, days, rows, next: dayString(cm.next), done: !!cm.done },
      'backfill chunk',
    );
    return !cm.done;
  }

  /** Read and store one day for one chain; returns how many vaults had a value. */
  private async sample(
    call: Call,
    vaults: TrackedVault[],
    block: bigint,
    day: number,
    units: ReadonlyMap<string, bigint>,
  ): Promise<number> {
    const values = await readVaults(call, vaults, block, units);
    const rows: Row[] = vaults.flatMap((v) => {
      const read = values.get(v.address);
      return read === undefined
        ? []
        : [
            {
              provider: v.provider,
              chainId: v.chainId,
              vault: v.address,
              day: dayString(day),
              blockNumber: Number(block),
              totalAssets: read.totalAssets.toString(),
              asset: v.asset,
              assetDecimals: v.assetDecimals,
              sharePrice: read.sharePrice === null ? null : read.sharePrice.toString(),
            },
          ];
    });
    if (rows.length > 0) await this.db.insert(vaultTvlDaily).values(rows).onConflictDoNothing();
    return rows.length;
  }

  /**
   * Fills share_price of rows stored before the column existed: FILL_DAYS days per run, newest
   * first, one multicall per day at the stored block. A vault that cannot answer stays null (the
   * cursor moves on, it is not retried). Returns true while days remain.
   */
  private async fillChain(
    provider: string,
    chainId: number,
    vaults: TrackedVault[],
    meta: Meta,
  ): Promise<boolean> {
    const key = `${provider}:${chainId}`;
    const cm: ChainMeta = (meta[key] ??= {});
    if (cm.fillDone) return false;
    if (cm.fillBlockedUntil && cm.fillBlockedUntil > Date.now()) return false;
    cm.fillBlockedUntil = undefined;
    const call = pacedCall(rpcPool(chainId, this.logger));
    const units = await readShareUnits(call, vaults);
    const byAddress = new Map(vaults.map((v) => [v.address, v]));
    const before = cm.fillBefore ?? '9999-12-31';
    const days = await this.db.execute<{ day: string; block: string }>(sql`
      select day::text as day, max(block_number)::text as block
      from ${vaultTvlDaily}
      where provider = ${provider} and chain_id = ${chainId}
        and share_price is null and day < ${before}::date
      group by day order by day desc limit ${FILL_DAYS}`);
    const started = Date.now();
    let done = 0;
    let filled = 0;
    for (const { day, block } of days) {
      if (Date.now() - started > RUN_BUDGET_MS) break;
      const missing = await this.db.execute<{ vault: string }>(sql`
        select vault from ${vaultTvlDaily}
        where provider = ${provider} and chain_id = ${chainId}
          and day = ${day}::date and share_price is null`);
      const targets = missing.flatMap((m) => byAddress.get(m.vault) ?? []);
      try {
        const prices = targets.length
          ? await readSharePrices(call, targets, BigInt(block), units)
          : new Map<string, bigint>();
        if (prices.size > 0) {
          const payload = JSON.stringify(
            [...prices].map(([vault, price]) => ({ vault, price: price.toString() })),
          );
          await this.db.execute(sql`
            update ${vaultTvlDaily} t set share_price = v.price::numeric
            from jsonb_to_recordset(${payload}::jsonb) as v(vault text, price text)
            where t.provider = ${provider} and t.chain_id = ${chainId}
              and t.day = ${day}::date and t.vault = v.vault and t.share_price is null`);
          filled += prices.size;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!ARCHIVE_ERROR.test(msg)) throw err;
        cm.fillBlockedUntil = Date.now() + ARCHIVE_RETRY_MS;
        this.logger.warn(
          { pipeline: this.name, key, day, err: msg.slice(0, 200) },
          'historical state unavailable: share price fill paused for this chain',
        );
        await this.saveMeta(key, cm);
        return false;
      }
      cm.fillBefore = day;
      done += 1;
      await this.saveMeta(key, cm);
    }
    if (days.length === 0) cm.fillDone = true;
    await this.saveMeta(key, cm);
    if (done > 0)
      this.logger.info(
        {
          pipeline: this.name,
          key,
          days: done,
          filled,
          before: cm.fillBefore,
          done: !!cm.fillDone,
        },
        'share price fill chunk',
      );
    return !cm.fillDone;
  }

  private async loadMeta(): Promise<Meta> {
    const [row] = await this.db
      .select({ metadata: pipelineState.metadata })
      .from(pipelineState)
      .where(eq(pipelineState.name, this.name));
    return (row?.metadata ?? {}) as Meta;
  }

  /** Merge one chain's cursor into pipeline_state.metadata (creating the row if need be). */
  private async saveMeta(key: string, value: ChainMeta): Promise<void> {
    const patch = { [key]: value };
    await this.db
      .insert(pipelineState)
      .values({ name: this.name, metadata: patch as Record<string, unknown> })
      .onConflictDoUpdate({
        target: pipelineState.name,
        set: { metadata: sql`${pipelineState.metadata} || ${JSON.stringify(patch)}::jsonb` },
      });
  }
}
