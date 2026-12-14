import { xstockChain } from '@bearing/chains';
import {
  XSTOCKS_CATALOG_SOURCE,
  XSTOCKS_SUPPLY_SOURCE,
  XSTOCK_TRACKED_CHAIN_IDS,
  xstocksCatalogSnapshotSchema,
} from '@bearing/core';
import { apiSnapshots, equitySupplyDaily, xstockSupplyDaily } from '@bearing/db';
import { desc, eq, sql } from 'drizzle-orm';
import { createPublicClient, fallback, http, type Address, type PublicClient } from 'viem';
import { Pipeline, type PipelineDeps } from './base';
import { EquitySupplyPipeline, equityDailyRows } from './equity-issuers';
import { XstocksSupplyPipeline, dailyRows, type PinnedRead } from './xstocks-supply';

const DAY_MS = 86_400_000;
/** The charts show 90 days; read one more so the first point is never a partial window. */
const DAYS = 91;
/** Days read per run, newest first: a run stays a few minutes and the archive RPCs see a trickle. */
const DAYS_PER_RUN = 4;
const BUSY_MS = 3 * 60_000;
const IDLE_MS = 6 * 60 * 60_000;

/** UTC days (YYYY-MM-DD) from yesterday back to `days` ago, newest first. Today is the live read's. */
export function pastDays(nowMs: number, days = DAYS): string[] {
  const today = Math.floor(nowMs / DAY_MS) * DAY_MS;
  return Array.from({ length: days }, (_, i) =>
    new Date(today - (i + 1) * DAY_MS).toISOString().slice(0, 10),
  );
}

interface BlockRef {
  number: bigint;
  timestamp: bigint;
}

/**
 * The last block at or before `ts` (seconds), by interpolation search between a known older block
 * and the head. `getBlock` is injected so the search can be tested without a chain. Null when the
 * chain's first block is already after `ts`.
 */
export async function blockAtOrBefore(
  getBlock: (n: bigint | 'latest') => Promise<BlockRef>,
  ts: bigint,
): Promise<BlockRef | null> {
  let hi = await getBlock('latest');
  if (hi.timestamp <= ts) return hi;
  // Walk back from the head in growing steps until a block at or before ts is found.
  let step = 10_000n;
  let lo: BlockRef = hi;
  for (;;) {
    const n = hi.number > step ? hi.number - step : 0n;
    lo = await getBlock(n);
    if (lo.timestamp <= ts) break;
    if (n === 0n) return null;
    hi = lo;
    step *= 4n;
  }
  // lo.timestamp <= ts < hi.timestamp from here on.
  for (let i = 0; i < 60 && hi.number - lo.number > 1n; i++) {
    const span = hi.number - lo.number;
    const frac = Number(ts - lo.timestamp) / Number(hi.timestamp - lo.timestamp);
    let guess = lo.number + BigInt(Math.floor(Number(span) * frac));
    // Alternate with bisection so a chain with uneven block times still converges.
    if (i % 2 === 1) guess = lo.number + span / 2n;
    if (guess <= lo.number) guess = lo.number + 1n;
    if (guess >= hi.number) guess = hi.number - 1n;
    const mid = await getBlock(guess);
    if (mid.timestamp <= ts) lo = mid;
    else hi = mid;
  }
  return lo;
}

/**
 * Fills the daily supply tables (xstock_supply_daily, equity_supply_daily) back 90 days from chain
 * state: for each missing UTC day and chain, the live pipelines' own reads at the last block of that
 * day, through archive RPCs. Existing rows are never overwritten. Tokens not deployed yet at that
 * block simply have no row. A chain-day that yields nothing (no token yet, or before the chain
 * existed) is remembered for the life of the process so it is not read again every run.
 */
export class SupplyBackfillPipeline extends Pipeline {
  readonly name = 'supply-backfill';
  readonly intervalMs = BUSY_MS;
  private busy = true;
  private readonly empty = new Set<string>();
  private readonly clients = new Map<number, PublicClient>();
  private readonly xstocks: XstocksSupplyPipeline;
  private readonly equity: EquitySupplyPipeline;

  constructor(deps: PipelineDeps) {
    super(deps);
    this.xstocks = new XstocksSupplyPipeline(deps);
    this.equity = new EquitySupplyPipeline(deps);
  }

  override nextDelayMs(): number {
    return this.busy ? BUSY_MS : IDLE_MS;
  }

  private client(chainId: number): PublicClient {
    let c = this.clients.get(chainId);
    if (!c) {
      const cfg = xstockChain(chainId);
      c = createPublicClient({
        chain: cfg.viem,
        transport: fallback(
          cfg.archiveRpc.map((url) => http(url, { timeout: 30_000, retryCount: 1 })),
          { retryCount: 0 },
        ),
      }) as PublicClient;
      this.clients.set(chainId, c);
    }
    return c;
  }

  /** Days in the window with no row for a chain, per chain, for one daily table. */
  private async missing(
    table: 'xstock_supply_daily' | 'equity_supply_daily',
    chainIds: number[],
    days: string[],
  ): Promise<Map<string, number[]>> {
    const rows = (await this.db.execute(sql`
      select distinct chain_id, day::text as day from ${sql.identifier(table)}
      where day >= ${days.at(-1)!}::date`)) as unknown as { chain_id: number; day: string }[];
    const have = new Set(rows.map((r) => `${r.chain_id}|${r.day}`));
    const out = new Map<string, number[]>();
    for (const day of days) {
      const ids = chainIds.filter(
        (id) => !have.has(`${id}|${day}`) && !this.empty.has(`${table}|${id}|${day}`),
      );
      if (ids.length) out.set(day, ids);
    }
    return out;
  }

  async poll(): Promise<void> {
    const days = pastDays(Date.now());
    const [catalogRow] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, XSTOCKS_CATALOG_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const [supplyRow] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, XSTOCKS_SUPPLY_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const catalog = catalogRow ? xstocksCatalogSnapshotSchema.parse(catalogRow.payload) : null;
    const wallets = (supplyRow?.payload as { systemWallets?: string[] } | undefined)
      ?.systemWallets as Address[] | undefined;

    // Equity chains: the ones the live pipeline has written to recently.
    const eqChains = (
      (await this.db.execute(sql`
        select distinct chain_id from equity_supply_daily
        where day >= (now() - interval '3 days')::date`)) as unknown as { chain_id: number }[]
    ).map((r) => Number(r.chain_id));

    const xMissing =
      catalog && wallets?.length
        ? await this.missing('xstock_supply_daily', [...XSTOCK_TRACKED_CHAIN_IDS], days)
        : new Map<string, number[]>();
    const eMissing = await this.missing('equity_supply_daily', eqChains, days);
    const todo = [...new Set([...xMissing.keys(), ...eMissing.keys()])]
      .toSorted()
      .toReversed()
      .slice(0, DAYS_PER_RUN);
    this.busy = todo.length > 0;
    if (!todo.length) return;

    for (const day of todo) {
      const endOfDay = BigInt(Math.floor(Date.parse(`${day}T23:59:59Z`) / 1000));
      const chains = [...new Set([...(xMissing.get(day) ?? []), ...(eMissing.get(day) ?? [])])];
      const at = new Map<number, PinnedRead>();
      for (const id of chains) {
        const client = this.client(id);
        try {
          const b = await blockAtOrBefore(async (n) => {
            const blk =
              n === 'latest' ? await client.getBlock() : await client.getBlock({ blockNumber: n });
            return { number: blk.number, timestamp: blk.timestamp };
          }, endOfDay);
          if (!b || new Date(Number(b.timestamp) * 1000).toISOString().slice(0, 10) !== day) {
            // The chain has no block on that day: nothing to read, now or later.
            this.empty.add(`xstock_supply_daily|${id}|${day}`);
            this.empty.add(`equity_supply_daily|${id}|${day}`);
            continue;
          }
          at.set(id, { client, blockNumber: b.number });
        } catch (err) {
          this.logger.warn(
            { chainId: id, day, err: String(err).slice(0, 200) },
            'block search failed',
          );
        }
      }

      let xRows = 0;
      let eRows = 0;
      const xIds = (xMissing.get(day) ?? []).filter((id) => at.has(id));
      if (xIds.length && catalog && wallets) {
        const payload = await this.xstocks.collect(catalog, xIds, { wallets, at });
        const rows = dailyRows(payload).filter((r) => r.day === day);
        for (let i = 0; i < rows.length; i += 2_000)
          await this.db
            .insert(xstockSupplyDaily)
            .values(rows.slice(i, i + 2_000))
            .onConflictDoNothing();
        xRows = rows.length;
        for (const id of xIds)
          if (!payload.failed.includes(id) && !rows.some((r) => r.chainId === id))
            this.empty.add(`xstock_supply_daily|${id}|${day}`);
      }
      const eIds = (eMissing.get(day) ?? []).filter((id) => at.has(id));
      if (eIds.length) {
        const payload = await this.equity.collect(eIds, at);
        const rows = equityDailyRows(payload).filter((r) => r.day === day);
        for (let i = 0; i < rows.length; i += 2_000)
          await this.db
            .insert(equitySupplyDaily)
            .values(rows.slice(i, i + 2_000))
            .onConflictDoNothing();
        eRows = rows.length;
        for (const id of eIds)
          if (!payload.failed.includes(id) && !rows.some((r) => r.chainId === id))
            this.empty.add(`equity_supply_daily|${id}|${day}`);
      }
      this.logger.info(
        { pipeline: this.name, day, chains: at.size, xstockRows: xRows, equityRows: eRows },
        'supply day backfilled',
      );
    }
  }
}
