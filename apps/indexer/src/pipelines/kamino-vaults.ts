import {
  KAMINO_HISTORY_SOURCE,
  KAMINO_VAULTS_SOURCE,
  KLEND_PROGRAM,
  KVAULT_PROGRAM,
  LENDING_MARKET_NAME_LENGTH,
  LENDING_MARKET_NAME_OFFSET,
  SOLANA_PUBLIC_RPC,
  VAULT_STATE_DISCRIMINATOR,
  VAULT_STATE_SIZE,
  base58,
  decodeKlendReserve,
  decodeKvault,
  decodeMarketName,
  kaminoAppendDaily,
  kaminoDailyPoints,
  kaminoHistoryPointSchema,
  kaminoHistorySnapshotSchema,
  kaminoHistoryStart,
  kaminoHistoryUrl,
  kaminoMergeDaily,
  kaminoMetricsSchema,
  kaminoMetricsUrl,
  kaminoSnapshotSchema,
  kaminoSourceLine,
  kaminoUsdSymbol,
  kvaultHoldings,
  mintPrices,
  toKaminoVault,
  type KaminoDailyPoint,
  type KaminoHistoryPoint,
  type KaminoHistorySnapshot,
  type KaminoMetrics,
  type KaminoSnapshot,
  type KaminoVault,
  type KlendReserve,
  type KvaultHoldings,
  type KvaultState,
  type ReadAt,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq } from 'drizzle-orm';
import { JSON_HEADERS } from '../http';
import { publicRpc, type RpcCtx } from './backpack-securities';
import { Pipeline } from './base';

/**
 * Hourly snapshot of Kamino Earn vaults (Solana), read from the chain, plus the few figures that
 * have no practical chain path from Kamino's public API (api.kamino.finance). See
 * packages/core/src/kamino.ts for which field comes from where and kamino-chain.ts for the layouts.
 *
 * Chain, per run (public Solana RPC, about 5 calls): every VaultState account of the kvault program
 * (one getProgramAccounts, filtered by size and discriminator, zstd-compressed: about 170 kB for
 * ~210 vaults); the Kamino Lend reserves the USD vaults lend into (getMultipleAccounts, 100 a
 * call, zstd); the name field of their markets (getMultipleAccounts with a 32-byte dataSlice); the
 * shares mints of the listed vaults (jsonParsed); the block time of the read slot.
 *
 * Listing rule (unchanged): deposit token is a USD stablecoin we accept (KAMINO_USD_MINTS) and AUM
 * at the reserve-stored oracle price is at least KAMINO_FLOOR_USD.
 *
 * API, per listed vault (about 60 requests, one at a time, 300 ms apart): /metrics for holders,
 * reward APYs and Kamino's APY windows; /metrics/history for the reward APY per reserve at the
 * newest point, and, for a vault with no stored series, its last 90 days (the bootstrap). A failed
 * API call no longer drops a vault: its holders and rewards are carried from the previous snapshot
 * and marked as carried. The run throws when the chain read fails or no vault could be valued.
 *
 * Daily series (KAMINO_HISTORY_SOURCE): the first chain read of each UTC day is appended to the
 * stored series; stored days (Kamino API points from before the move) are never overwritten.
 */
const HOUR = 3_600_000;
const GAP_MS = 300;
const BATCH = 100;
export const KAMINO_FLOOR_USD = 100_000;

export interface Counter {
  http: number;
  rpc: number;
}

export class KaminoVaultsPipeline extends Pipeline {
  readonly name = 'kamino-vaults';
  readonly intervalMs = 5 * 60_000;

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs(KAMINO_VAULTS_SOURCE)) < HOUR - 5 * 60_000) return;
    const counter: Counter = { http: 0, rpc: 0 };
    const latest = async (source: string) =>
      (
        await this.db
          .select({ payload: apiSnapshots.payload, fetchedAt: apiSnapshots.fetchedAt })
          .from(apiSnapshots)
          .where(eq(apiSnapshots.source, source))
          .orderBy(desc(apiSnapshots.fetchedAt))
          .limit(1)
      )[0];
    const [histRow, snapRow] = await Promise.all([
      latest(KAMINO_HISTORY_SOURCE),
      latest(KAMINO_VAULTS_SOURCE),
    ]);
    const prevHistory = kaminoHistorySnapshotSchema.safeParse(histRow?.payload);
    const prevSnap = kaminoSnapshotSchema.safeParse(snapRow?.payload);
    const warn = (msg: string) => this.logger.warn({ pipeline: this.name }, msg);
    const { snapshot, history } = await collectKaminoSnapshot(
      { rpc: publicRpc((ms) => Bun.sleep(ms), warn), counter, warn },
      {
        history: prevHistory.success ? prevHistory.data : undefined,
        snapshot:
          prevSnap.success && snapRow
            ? { snapshot: prevSnap.data, fetchedAt: snapRow.fetchedAt.toISOString() }
            : undefined,
      },
    );
    // History first: if the snapshot insert fails, the next run re-appends the same day.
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
        slot: snapshot.slot,
        excluded: snapshot.excluded,
        rpcCalls: counter.rpc,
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

type Encoded = [string, string];
interface RawAccount {
  owner: string;
  data: Encoded;
}

/** base64 or base64+zstd account data to bytes. */
export function accountBytes(data: Encoded): Uint8Array {
  const raw = Buffer.from(data[0], 'base64');
  if (data[1] === 'base64+zstd') return new Uint8Array(Bun.zstdDecompressSync(raw));
  if (data[1] === 'base64') return new Uint8Array(raw);
  throw new Error(`kamino: unexpected account encoding ${data[1]}`);
}

/** getMultipleAccounts in batches of 100; a missing account is null. */
async function readAccounts(
  ctx: ChainCtx,
  keys: readonly string[],
  opts: Record<string, unknown>,
): Promise<{ slot: number; accounts: Map<string, RawAccount | null> }> {
  const accounts = new Map<string, RawAccount | null>();
  let slot = 0;
  for (let i = 0; i < keys.length; i += BATCH) {
    if (i > 0) await ctx.rpc.sleep(300);
    const part = keys.slice(i, i + BATCH);
    ctx.counter.rpc += 1;
    const res = (await ctx.rpc.call('getMultipleAccounts', [part, opts])) as {
      context: { slot: number };
      value: (RawAccount | null)[];
    };
    slot = Math.max(slot, res.context.slot);
    part.forEach((k, j) => accounts.set(k, res.value[j] ?? null));
  }
  return { slot, accounts };
}

interface ChainCtx {
  rpc: RpcCtx;
  counter: Counter;
  warn: (m: string) => void;
}

export interface KaminoChainState {
  slot: number;
  at: ReadAt;
  vaults: KvaultState[];
  reserves: Map<string, KlendReserve>;
  marketNames: Map<string, string | null>;
  marketsOk: boolean;
}

/** Every vault account, the reserves the USD vaults lend into, and their market names. */
export async function readKaminoChain(ctx: ChainCtx): Promise<KaminoChainState> {
  ctx.counter.rpc += 1;
  const gpa = (await ctx.rpc.call('getProgramAccounts', [
    KVAULT_PROGRAM,
    {
      encoding: 'base64+zstd',
      withContext: true,
      filters: [
        { dataSize: VAULT_STATE_SIZE },
        { memcmp: { offset: 0, bytes: base58(Uint8Array.from(VAULT_STATE_DISCRIMINATOR)) } },
      ],
    },
  ])) as { context: { slot: number }; value: { pubkey: string; account: RawAccount }[] };
  const vaults = gpa.value.flatMap((a) => {
    const v = decodeKvault(a.pubkey, accountBytes(a.account.data));
    if (!v) ctx.warn(`kamino: vault account ${a.pubkey} did not decode`);
    return v ? [v] : [];
  });
  if (vaults.length === 0) throw new Error('kamino: no vault account decoded');
  const slot = gpa.context.slot;

  const reserveKeys = [
    ...new Set(
      vaults
        .filter((v) => kaminoUsdSymbol(v.tokenMint))
        .flatMap((v) => v.allocations.map((a) => a.reserve)),
    ),
  ].toSorted();
  const reserves = new Map<string, KlendReserve>();
  const read = await readAccounts(ctx, reserveKeys, { encoding: 'base64+zstd' });
  for (const [k, acc] of read.accounts) {
    const r =
      acc && acc.owner === KLEND_PROGRAM ? decodeKlendReserve(k, accountBytes(acc.data)) : null;
    if (r) reserves.set(k, r);
    else ctx.warn(`kamino: reserve ${k} missing or did not decode`);
  }

  const marketKeys = [...new Set([...reserves.values()].map((r) => r.lendingMarket))].toSorted();
  const marketNames = new Map<string, string | null>();
  let marketsOk = true;
  try {
    const m = await readAccounts(ctx, marketKeys, {
      encoding: 'base64',
      dataSlice: { offset: LENDING_MARKET_NAME_OFFSET, length: LENDING_MARKET_NAME_LENGTH },
    });
    for (const [k, acc] of m.accounts)
      marketNames.set(
        k,
        acc && acc.owner === KLEND_PROGRAM ? decodeMarketName(accountBytes(acc.data)) : null,
      );
  } catch (err) {
    marketsOk = false;
    ctx.warn(`kamino: market names failed: ${String(err).slice(0, 200)}`);
  }

  ctx.counter.rpc += 1;
  const blockTime = (await ctx.rpc.call('getBlockTime', [slot]).catch(() => null)) as number | null;
  const unix = blockTime ?? Math.floor(Date.now() / 1000);
  return { slot, at: { slot, unix }, vaults, reserves, marketNames, marketsOk };
}

/** Supply of each mint (jsonParsed), null when unread or not a mint. */
async function readMintSupplies(ctx: ChainCtx, mints: string[]) {
  const out = new Map<string, bigint | null>();
  try {
    const r = await readAccounts(ctx, mints, { encoding: 'jsonParsed' });
    for (const [k, acc] of r.accounts) {
      const info = (acc as { data?: { parsed?: { type?: string; info?: { supply?: string } } } })
        ?.data?.parsed;
      out.set(k, info?.type === 'mint' && info.info?.supply ? BigInt(info.info.supply) : null);
    }
  } catch (err) {
    ctx.warn(`kamino: shares mints failed: ${String(err).slice(0, 200)}`);
  }
  return out;
}

export interface KaminoPrev {
  history?: KaminoHistorySnapshot;
  snapshot?: { snapshot: KaminoSnapshot; fetchedAt: string };
}

export interface KaminoCtx extends ChainCtx {
  /** Kamino API GET; defaults to the paced fetch. Tests and dry runs can replace it. */
  api?: (url: string) => Promise<unknown>;
  rpcUrl?: string;
  nowMs?: number;
}

export async function collectKaminoSnapshot(
  ctx: KaminoCtx,
  prev: KaminoPrev = {},
): Promise<{ snapshot: KaminoSnapshot; history: KaminoHistorySnapshot }> {
  const now = ctx.nowMs ?? Date.now();
  const api = ctx.api ?? ((url: string) => paced(url, ctx.counter));
  const chain = await readKaminoChain(ctx);
  const prices = mintPrices(chain.reserves.values(), chain.at.unix);

  const nonUsd: Record<string, number> = {};
  let nonUsdVaults = 0;
  const belowFloor = { vaults: 0, tvlUsd: 0 };
  let unpriced = 0;
  let failed = 0;
  const valued: { state: KvaultState; holdings: KvaultHoldings; tvlUsd: number }[] = [];
  const picked: typeof valued = [];
  for (const state of chain.vaults) {
    if (!kaminoUsdSymbol(state.tokenMint)) {
      nonUsdVaults += 1;
      nonUsd[state.tokenMint] = (nonUsd[state.tokenMint] ?? 0) + 1;
      continue;
    }
    const holdings = kvaultHoldings(state, chain.reserves, chain.at);
    if (!holdings) {
      failed += 1;
      continue;
    }
    const price = prices.get(state.tokenMint);
    if (!price) {
      unpriced += 1;
      continue;
    }
    const row = { state, holdings, tvlUsd: holdings.aum * price.usd };
    valued.push(row);
    if (row.tvlUsd < KAMINO_FLOOR_USD) {
      belowFloor.vaults += 1;
      belowFloor.tvlUsd += row.tvlUsd;
    } else picked.push(row);
  }
  if (picked.length === 0) throw new Error('kamino: no vault valued at or above the floor');

  const supplies = await readMintSupplies(
    ctx,
    picked.map((p) => p.state.sharesMint),
  );

  // API: holders, rewards and Kamino's windows; reserve rewards and a new vault's first 90 days.
  const end = new Date(now).toISOString().slice(0, 10);
  const readAt = new Date(chain.at.unix * 1000).toISOString();
  const day = readAt.slice(0, 10);
  const prevVaults = new Map(
    (prev.snapshot?.snapshot.vaults ?? []).map((v) => [v.address, v] as const),
  );
  const historyDays: Record<string, KaminoDailyPoint[]> = {};
  // Series of vaults not listed this run stay as stored (a dip under the floor keeps its days).
  const stillVaults = new Set(chain.vaults.map((v) => v.address));
  for (const [addr, days] of Object.entries(prev.history?.vaults ?? {}))
    if (stillVaults.has(addr)) historyDays[addr] = days;
  let apiOk = true;
  let historyOk = true;
  const vaults: KaminoVault[] = [];
  for (const { state, holdings, tvlUsd } of picked) {
    const addr = state.address;
    let metrics: KaminoMetrics | null = null;
    try {
      metrics = kaminoMetricsSchema.parse(await api(kaminoMetricsUrl(addr)));
    } catch (err) {
      apiOk = false;
      ctx.warn(`kamino: metrics ${addr} failed: ${String(err).slice(0, 200)}`);
    }
    const stored = historyDays[addr];
    // A series without any API point has not had its 90-day backfill yet (new vault, or the
    // first call failed): ask for the full window until it has.
    const bootstrap = !stored?.some((p) => p.src !== 'chain');
    let reserveRows: KaminoHistoryPoint['reserves'];
    try {
      const raw = (await api(
        kaminoHistoryUrl(addr, kaminoHistoryStart(bootstrap ? undefined : stored, now), end),
      )) as unknown[];
      const points = raw.flatMap((r) => {
        const p = kaminoHistoryPointSchema.safeParse(r);
        return p.success ? [p.data] : [];
      });
      reserveRows = points
        .toSorted((a, b) => a.timestamp.localeCompare(b.timestamp))
        .at(-1)?.reserves;
      // Bootstrap only, under any chain points already stored (they win): a vault with its
      // backfill grows from chain reads alone.
      if (bootstrap) historyDays[addr] = kaminoMergeDaily(kaminoDailyPoints(points), stored ?? []);
    } catch (err) {
      historyOk = false;
      ctx.warn(`kamino: history ${addr} failed: ${String(err).slice(0, 200)}`);
    }
    const days = kaminoAppendDaily(historyDays[addr] ?? [], {
      day,
      at: readAt,
      tokensPerShare: holdings.tokensPerShare ?? 0,
      tvlUsd,
    });
    historyDays[addr] = days;
    const p = prevVaults.get(addr);
    vaults.push(
      toKaminoVault(
        {
          state,
          holdings,
          reserves: chain.reserves,
          marketNames: chain.marketNames,
          price: prices.get(state.tokenMint) ?? null,
          sharesSupply: supplies.get(state.sharesMint) ?? null,
          slot: chain.slot,
          readAt: chain.at.unix,
        },
        { metrics, at: new Date(now).toISOString(), reserveRows },
        days,
        p && prev.snapshot ? { vault: p, fetchedAt: prev.snapshot.fetchedAt } : undefined,
      ),
    );
  }
  // Vaults with a stored series that fell under the floor keep getting their daily chain point.
  for (const { state, holdings, tvlUsd } of valued) {
    const stored = historyDays[state.address];
    if (!stored?.length || vaults.some((v) => v.address === state.address)) continue;
    historyDays[state.address] = kaminoAppendDaily(stored, {
      day,
      at: readAt,
      tokensPerShare: holdings.tokensPerShare ?? 0,
      tvlUsd,
    });
  }

  const snapshot = kaminoSnapshotSchema.safeParse({
    fetchedAt: new Date(now).toISOString(),
    floorUsd: KAMINO_FLOOR_USD,
    vaults: vaults.toSorted((a, b) => (b.tvlUsd ?? -1) - (a.tvlUsd ?? -1)),
    excluded: { nonUsd: { vaults: nonUsdVaults, mints: nonUsd }, belowFloor, unpriced, failed },
    listed: chain.vaults.length,
    marketsOk: chain.marketsOk,
    historyOk,
    apiOk,
    source: kaminoSourceLine(ctx.rpcUrl ?? SOLANA_PUBLIC_RPC),
    slot: chain.slot,
  } satisfies KaminoSnapshot);
  if (!snapshot.success)
    throw new Error(
      `kamino: snapshot failed validation: ${JSON.stringify(snapshot.error.issues.slice(0, 3))}`,
    );
  return {
    snapshot: snapshot.data,
    history: { fetchedAt: new Date(now).toISOString(), vaults: historyDays },
  };
}
