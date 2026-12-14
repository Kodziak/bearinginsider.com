import {
  DERIVED_ATOMA_HISTORY_SOURCE,
  DERIVED_MIDAS_DEPOSITS_SOURCE,
  DERIVED_MIDAS_REDEMPTIONS_SOURCE,
  DERIVED_NAV_CADENCE_SOURCE,
  DERIVED_WINDOW_DAYS,
  atomaHistorySnapshotSchema,
  buildAtomaVaultHistory,
  buildDepositWindow,
  midasDepositsSnapshotSchema,
  midasRedemptionsSnapshotSchema,
  navCadenceSnapshotSchema,
  observedCadence,
  pairRedemptions,
  summarizeRedemptions,
  type AtomaLog,
  type DepositGroupRow,
  type MidasRedemptionsSnapshot,
  type PairedRedemption,
  type RedemptionDecision,
  type RedemptionRequest,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq, sql } from 'drizzle-orm';
import { parseAbi } from 'viem';
import type { RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';

const DAY_MS = 86_400_000;
const FRESH_MS = 55 * 60_000;
const COMPLETE_AT = 0.9999;
/** Token symbols looked up over RPC per run; the rest wait for the next hour. */
const MAX_SYMBOL_CALLS = 60;

/** Ethereum mainnet tokens everyone knows; seeds the symbol map so the common ones never need RPC. */
const WELL_KNOWN: Record<string, string> = {
  '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': 'USDC',
  '0xdac17f958d2ee523a2206206994597c13d831ec7': 'USDT',
  '0x6b175474e89094c44da98b954eedeac495271d0f': 'DAI',
  '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2': 'WETH',
  '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599': 'WBTC',
};

const symbolAbi = parseAbi(['function symbol() view returns (string)']);

interface SourceRow {
  chainId: number;
  address: string;
  role: string;
  slug: string;
  progress: number;
}

const key = (chainId: number, address: string) => `${chainId}:${address.toLowerCase()}`;
const rowsOf = <T>(r: unknown): T[] => r as T[];

/**
 * Hourly facts derived from raw_logs (read-only on raw_logs): Midas redemption timing, Midas
 * deposits, NAV feed cadence and Atoma history. SQL does the grouping, @bearing/core
 * derived-facts does the maths, and one snapshot per kind goes to api_snapshots
 * (`derived:*` sources). Pairing rules are documented in core and checked against
 * midas-apps/contracts RedemptionVault.sol.
 */
export class DerivedFactsPipeline extends Pipeline {
  readonly name = 'derived-facts';
  readonly intervalMs = 10 * 60_000;

  constructor(
    deps: PipelineDeps,
    private readonly pools: Map<number, RpcPool> = new Map(),
  ) {
    super(deps);
  }

  async poll(): Promise<void> {
    const ages = await Promise.all(
      [
        DERIVED_MIDAS_REDEMPTIONS_SOURCE,
        DERIVED_MIDAS_DEPOSITS_SOURCE,
        DERIVED_NAV_CADENCE_SOURCE,
        DERIVED_ATOMA_HISTORY_SOURCE,
      ].map((s) => this.snapshotAgeMs(s)),
    );
    if (Math.min(...ages) < FRESH_MS) return;

    const now = Date.now();
    const sources = await this.loadSources();
    const out: [string, unknown][] = [
      [DERIVED_MIDAS_REDEMPTIONS_SOURCE, await this.redemptions(sources, now)],
      [DERIVED_MIDAS_DEPOSITS_SOURCE, await this.deposits(sources, now)],
      [DERIVED_NAV_CADENCE_SOURCE, await this.cadence(sources, now)],
      [DERIVED_ATOMA_HISTORY_SOURCE, await this.atoma(sources, now)],
    ];
    for (const [source, payload] of out) {
      await this.db.insert(apiSnapshots).values({ source, status: 200, payload });
    }
    this.logger.info({ pipeline: this.name }, 'snapshots stored');
  }

  /** Every tracked contract with its backfill progress (same rule as the web coverage gate). */
  async loadSources(): Promise<SourceRow[]> {
    const state = rowsOf<{ name: string; metadata: { finalized?: number } | null }>(
      await this.db.execute(
        sql`select name, metadata from pipeline_state where name like 'chain:%'`,
      ),
    );
    const heads = new Map<number, number>();
    for (const s of state) {
      if (s.metadata?.finalized) heads.set(Number(s.name.slice(6)), s.metadata.finalized);
    }
    const rows = rowsOf<{
      chain_id: number;
      address: string;
      role: string;
      product_slug: string;
      start_block: string;
      synced_to: string;
    }>(
      await this.db.execute(
        sql`select chain_id, address, role, product_slug, start_block, synced_to from sources where active = 1`,
      ),
    );
    return rows.map((r) => {
      const head = heads.get(r.chain_id);
      const start = Number(r.start_block);
      const p = head ? (Number(r.synced_to) - start + 1) / Math.max(1, head - start + 1) : 0;
      return {
        chainId: r.chain_id,
        address: r.address.toLowerCase(),
        role: r.role,
        slug: r.product_slug,
        progress: Math.max(0, Math.min(1, p)),
      };
    });
  }

  private byProduct(sources: SourceRow[], role: string) {
    const m = new Map<string, SourceRow[]>();
    for (const s of sources.filter((x) => x.role === role)) {
      m.set(s.slug, [...(m.get(s.slug) ?? []), s]);
    }
    return m;
  }

  async redemptions(sources: SourceRow[], now: number) {
    const vaults = this.byProduct(sources, 'midas.redemption_vault');
    const slugOf = new Map<string, string>();
    for (const [slug, list] of vaults)
      for (const v of list) slugOf.set(key(v.chainId, v.address), slug);

    const logs = rowsOf<{
      chain_id: number;
      address: string;
      event: string;
      request_id: string | null;
      token_out: string | null;
      t: number;
    }>(
      await this.db.execute(sql`
        select l.chain_id, l.address, l.event, l.args->>'requestId' as request_id,
               l.args->>'tokenOut' as token_out, extract(epoch from l.block_time)::float8 * 1000 as t
        from raw_logs l join sources s on s.chain_id = l.chain_id and s.address = l.address
        where s.role = 'midas.redemption_vault' and l.event in
          ('RedeemRequest','RedeemRequestWithCustomRecipient','ApproveRequest','SafeApproveRequest','RejectRequest')`),
    );
    const requests: RedemptionRequest[] = [];
    const decisions: RedemptionDecision[] = [];
    for (const l of logs) {
      if (l.request_id === null) continue;
      const vault = key(l.chain_id, l.address);
      if (l.event.startsWith('RedeemRequest')) {
        requests.push({ vault, requestId: l.request_id, at: l.t, tokenOut: l.token_out });
      } else {
        decisions.push({
          vault,
          requestId: l.request_id,
          at: l.t,
          kind: l.event === 'RejectRequest' ? 'reject' : 'approve',
        });
      }
    }
    const { paired, decisionsWithoutRequest, decisionsBeforeRequest } = pairRedemptions(
      requests,
      decisions,
    );

    const cutoff = now - DERIVED_WINDOW_DAYS * DAY_MS;
    const instantRows = rowsOf<{ slug: string; recent: number; n: number }>(
      await this.db.execute(sql`
        select s.product_slug as slug, (l.block_time >= to_timestamp(${cutoff / 1000}))::int as recent, count(*)::int as n
        from raw_logs l join sources s on s.chain_id = l.chain_id and s.address = l.address
        where s.role = 'midas.redemption_vault' and l.event in ('RedeemInstant','RedeemInstantWithCustomRecipient')
        group by 1, 2`),
    );
    const instant = (slug: string | null, recentOnly: boolean) =>
      instantRows
        .filter((r) => (slug === null || r.slug === slug) && (!recentOnly || r.recent === 1))
        .reduce((s, r) => s + r.n, 0);

    const bySlug = new Map<string, PairedRedemption[]>();
    for (const p of paired) {
      const slug = slugOf.get(p.vault);
      if (slug) bySlug.set(slug, [...(bySlug.get(slug) ?? []), p]);
    }
    const complete = (slug: string) => vaults.get(slug)!.every((v) => v.progress >= COMPLETE_AT);
    const products = [...vaults.keys()]
      .filter((slug) => (bySlug.get(slug)?.length ?? 0) > 0 || instant(slug, false) > 0)
      .toSorted()
      .map((slug) => {
        const ok = complete(slug);
        const list = bySlug.get(slug) ?? [];
        return {
          slug,
          vaults: vaults.get(slug)!.map((v) => ({ chainId: v.chainId, address: v.address })),
          complete: ok,
          last90d: ok ? summarizeRedemptions(list, now, cutoff, instant(slug, true)) : null,
          allTime: ok ? summarizeRedemptions(list, now, null, instant(slug, false)) : null,
        };
      });
    const completeSlugs = new Set(products.filter((p) => p.complete).map((p) => p.slug));
    const completePairs = paired.filter((p) => completeSlugs.has(slugOf.get(p.vault) ?? ''));
    const completeInstant = (recentOnly: boolean) =>
      [...completeSlugs].reduce((s, slug) => s + instant(slug, recentOnly), 0);
    const snapshot: MidasRedemptionsSnapshot = {
      computedAt: new Date(now).toISOString(),
      windowDays: DERIVED_WINDOW_DAYS,
      products,
      overall: {
        products: completeSlugs.size,
        last90d: summarizeRedemptions(completePairs, now, cutoff, completeInstant(true)),
        allTime: summarizeRedemptions(completePairs, now, null, completeInstant(false)),
      },
      decisionsWithoutRequest,
      decisionsBeforeRequest,
    };
    return midasRedemptionsSnapshotSchema.parse(snapshot);
  }

  async deposits(sources: SourceRow[], now: number) {
    const vaults = this.byProduct(sources, 'midas.deposit_vault');
    const cutoff = now - DERIVED_WINDOW_DAYS * DAY_MS;
    const groups = rowsOf<{
      slug: string;
      chain_id: number;
      token_in: string;
      kind: 'instant' | 'request';
      recent: number;
      deposits: number;
      amount: number;
      fee: number;
      fee_deposits: number;
    }>(
      await this.db.execute(sql`
        select s.product_slug as slug, l.chain_id, lower(l.args->>'tokenIn') as token_in,
               case when l.event like 'DepositInstant%' then 'instant' else 'request' end as kind,
               (l.block_time >= to_timestamp(${cutoff / 1000}))::int as recent,
               count(*)::int as deposits,
               (sum((l.args->>'amountToken')::numeric) / 1e18)::float8 as amount,
               (sum((l.args->>'fee')::numeric) / 1e18)::float8 as fee,
               count(*) filter (where (l.args->>'fee')::numeric > 0)::int as fee_deposits
        from raw_logs l join sources s on s.chain_id = l.chain_id and s.address = l.address
        where s.role = 'midas.deposit_vault' and l.event in
          ('DepositInstant','DepositInstantWithCustomRecipient','DepositRequest','DepositRequestWithCustomRecipient')
          and l.args->>'tokenIn' is not null
        group by 1, 2, 3, 4, 5`),
    );
    const users = rowsOf<{ slug: string; all_time: number; recent: number }>(
      await this.db.execute(sql`
        select s.product_slug as slug, count(distinct lower(l.args->>'user'))::int as all_time,
               count(distinct lower(l.args->>'user')) filter (where l.block_time >= to_timestamp(${cutoff / 1000}))::int as recent
        from raw_logs l join sources s on s.chain_id = l.chain_id and s.address = l.address
        where s.role = 'midas.deposit_vault' and l.event in
          ('DepositInstant','DepositInstantWithCustomRecipient','DepositRequest','DepositRequestWithCustomRecipient')
        group by 1`),
    );
    const symbols = await this.symbols(
      groups.map((g) => ({ chainId: g.chain_id, address: g.token_in })),
    );
    const rows: DepositGroupRow[] = groups.map((g) => ({
      slug: g.slug,
      chainId: g.chain_id,
      tokenIn: g.token_in,
      kind: g.kind,
      recent: g.recent === 1,
      deposits: g.deposits,
      amount: g.amount,
      fee: g.fee,
      feeDeposits: g.fee_deposits,
    }));
    const products = [...new Set(rows.map((r) => r.slug))].toSorted().map((slug) => {
      const ok = (vaults.get(slug) ?? []).every((v) => v.progress >= COMPLETE_AT);
      const mine = rows.filter((r) => r.slug === slug);
      const u = users.find((x) => x.slug === slug);
      return {
        slug,
        complete: ok,
        last90d: ok
          ? buildDepositWindow(
              mine.filter((r) => r.recent),
              u?.recent ?? 0,
              symbols,
            )
          : null,
        allTime: ok ? buildDepositWindow(mine, u?.all_time ?? 0, symbols) : null,
      };
    });
    return midasDepositsSnapshotSchema.parse({
      computedAt: new Date(now).toISOString(),
      windowDays: DERIVED_WINDOW_DAYS,
      products,
    });
  }

  /** Symbol per "chainId:address": contract_facts, then the last snapshot, then symbol() over RPC. */
  private async symbols(tokens: { chainId: number; address: string }[]) {
    const out = new Map<string, string>(Object.entries(WELL_KNOWN).map(([a, s]) => [key(1, a), s]));
    const facts = rowsOf<{ chain_id: number; address: string; symbol: string | null }>(
      await this.db.execute(
        sql`select chain_id, address, facts->>'symbol' as symbol from contract_facts where kind = 'token'`,
      ),
    );
    for (const f of facts) if (f.symbol) out.set(key(f.chain_id, f.address), f.symbol);

    const [prev] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, DERIVED_MIDAS_DEPOSITS_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const parsed = midasDepositsSnapshotSchema.safeParse(prev?.payload);
    if (parsed.success) {
      for (const p of parsed.data.products) {
        for (const t of p.allTime?.tokens ?? []) {
          if (t.symbol) out.set(key(t.chainId, t.address), t.symbol);
        }
      }
    }
    let calls = 0;
    for (const t of tokens) {
      const k = key(t.chainId, t.address);
      const pool = this.pools.get(t.chainId);
      if (out.has(k) || !pool || calls >= MAX_SYMBOL_CALLS) continue;
      calls++;
      try {
        const s = await pool.call('any', (c) =>
          c.readContract({
            address: t.address as `0x${string}`,
            abi: symbolAbi,
            functionName: 'symbol',
          }),
        );
        if (typeof s === 'string' && s) out.set(k, s);
      } catch {
        // No symbol() (or an RPC error): the page shows the address. Tried again next run.
      }
    }
    return out;
  }

  async cadence(sources: SourceRow[], now: number) {
    const feeds = sources.filter((s) => s.role === 'midas.feed');
    const logs = rowsOf<{ chain_id: number; address: string; t: number }>(
      await this.db.execute(sql`
        select l.chain_id, l.address, extract(epoch from l.block_time)::float8 * 1000 as t
        from raw_logs l join sources s on s.chain_id = l.chain_id and s.address = l.address
        where s.role = 'midas.feed' and l.event = 'AnswerUpdated'`),
    );
    const times = new Map<string, number[]>();
    for (const l of logs) {
      const k = key(l.chain_id, l.address);
      const arr = times.get(k) ?? [];
      arr.push(l.t);
      times.set(k, arr);
    }
    const cutoff = now - DERIVED_WINDOW_DAYS * DAY_MS;
    const out = feeds
      .filter((f) => times.has(key(f.chainId, f.address)))
      .map((f) => {
        const t = times.get(key(f.chainId, f.address))!;
        const ok = f.progress >= COMPLETE_AT;
        return {
          slug: f.slug,
          chainId: f.chainId,
          address: f.address,
          complete: ok,
          lastUpdateAt: new Date(Math.max(...t)).toISOString(),
          last90d: ok ? observedCadence(t, cutoff) : null,
          allTime: ok ? observedCadence(t, null) : null,
        };
      })
      .toSorted((a, b) => a.slug.localeCompare(b.slug) || a.chainId - b.chainId);
    return navCadenceSnapshotSchema.parse({
      computedAt: new Date(now).toISOString(),
      windowDays: DERIVED_WINDOW_DAYS,
      feeds: out,
    });
  }

  async atoma(sources: SourceRow[], now: number) {
    const vaults = sources.filter((s) => s.role === 'atoma.shares');
    const logs = rowsOf<{
      chain_id: number;
      address: string;
      event: string;
      tx_hash: string;
      log_index: number;
      args: Record<string, unknown>;
      t: number;
    }>(
      await this.db.execute(sql`
        select l.chain_id, l.address, l.event, l.tx_hash, l.log_index, l.args,
               extract(epoch from l.block_time)::float8 * 1000 as t
        from raw_logs l join sources s on s.chain_id = l.chain_id and s.address = l.address
        where s.role = 'atoma.shares' and l.event in
          ('PerformanceFeeCharged','MaxTotalAssetsUpdated','Upgraded','WithdrawalRequested','EpochSettled')`),
    );
    const result = vaults.map((v) => {
      const mine = logs.filter((l) => key(l.chain_id, l.address) === key(v.chainId, v.address));
      const pick = (event: string): AtomaLog[] =>
        mine
          .filter((l) => l.event === event)
          .map((l) => ({
            slug: v.slug,
            at: l.t,
            txHash: l.tx_hash,
            logIndex: l.log_index,
            args: l.args ?? {},
          }));
      const h = buildAtomaVaultHistory({
        fees: pick('PerformanceFeeCharged'),
        caps: pick('MaxTotalAssetsUpdated'),
        upgrades: pick('Upgraded'),
        withdrawals: pick('WithdrawalRequested'),
        settled: pick('EpochSettled'),
      });
      return {
        slug: v.slug,
        chainId: v.chainId,
        address: v.address,
        complete: v.progress >= COMPLETE_AT,
        ...h,
      };
    });
    return atomaHistorySnapshotSchema.parse({
      computedAt: new Date(now).toISOString(),
      vaults: result,
    });
  }
}
