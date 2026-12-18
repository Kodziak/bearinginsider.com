import {
  DAY_MS,
  NEST_API,
  NEST_BASE_ASSETS,
  NEST_VAULTS_SOURCE,
  mergeNestHistory,
  nestApyListSchema,
  nestHeldSlugs,
  nestHeldUsd,
  nestHistorySchema,
  nestListSchema,
  nestOnchainTvl,
  nestPositionsSchema,
  nestRateCloses,
  nestScheduleSchema,
  nestSeries,
  nestSnapshotSchema,
  nestTvlListSchema,
  nestVaultRawSchema,
  toNestOnchain,
  toNestVault,
  utcDayStart,
  type FallbackPrice,
  type NestOnchain,
  type NestRateEvent,
  type NestReads,
  type NestSnapshot,
  type NestVault,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq } from 'drizzle-orm';
import { parseAbi, parseAbiItem, type PublicClient } from 'viem';
import { JSON_HEADERS } from '../http';
import { AdaptiveRange } from '../rpc/chunker';
import { isRangeError } from '../rpc/errors';
import type { RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';
import { loadFallbackPrices } from './morpho-prices';
import { UpshiftHttpError, upshiftWaitMs, type Counter } from './upshift-vaults';

/**
 * Nest (Plume) vaults: the catalogue from Nest's public Core API (api.nest.credit/v1, no key), the
 * figures that have a chain path read on Plume (chain 98866) through the read-only RPC pool. One
 * run every 6 hours.
 *
 * API, per run: 4 list calls, then for each vault over the TVL floor one TVL-history call (120
 * days) and, for a vault holding other Nest vaults, one positions call: about 15 requests, paced
 * 1.5 s apart. Nest documents no rate limit; a failed or limited request is never retried inside
 * the run: the pipeline stays quiet for at least 30 minutes (doubling to 6 hours on repeated
 * failures, or the longer Retry-After the server gives).
 *
 * Plume, per run: two multicalls at the finalized block (share token, accountant, teller, then
 * the base assets) and the accountants' ExchangeRateUpdated events over the last ~123 days in
 * eth_getLogs chunks of up to 5M blocks (about 8 calls). The daily share price is rebuilt from
 * those events (nestRateCloses); days before the window are carried from the previous snapshot.
 * A vault whose accountant answers neither ABI, or that is new to the snapshot, gets Nest's API
 * price history (one more call). When Plume cannot be read at all, the run stores an API-only
 * snapshot and says so in the log.
 */
const HOUR = 3_600_000;
const MIN_AGE_MS = 6 * HOUR - 10 * 60_000;
const FLOOR_USD = 100_000;
const HISTORY_DAYS = 120;
const PACE_MS = 1_500;
const MIN_BACKOFF_MS = 30 * 60_000;
const MAX_BACKOFF_MS = 6 * HOUR;
/** Logs are read this far back: 3 days past the window, at a block time faster than Plume's. */
const LOG_LOOKBACK_BLOCKS = BigInt(Math.ceil(((HISTORY_DAYS + 3) * 86_400) / 0.3));
const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11' as const;

const SHARE_ABI = parseAbi([
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function totalSupply() view returns (uint256)',
]);
/** Veda AccountantWithRateProviders as deployed for Nest's boring vaults (fee in basis points). */
const BORING_ABI = parseAbi([
  'function base() view returns (address)',
  'function decimals() view returns (uint8)',
  'function getRate() view returns (uint256)',
  'function accountantState() view returns (address payoutAddress, uint128 feesOwedInBase, uint128 totalSharesLastUpdate, uint96 exchangeRate, uint16 allowedExchangeRateChangeUpper, uint16 allowedExchangeRateChangeLower, uint64 lastUpdateTimestamp, bool isPaused, uint32 minimumUpdateDelayInSeconds, uint16 managementFee)',
]);
/** NestHubAccountant (implementation verified on explorer.plume.org; fees in 1e6). */
const HUB_ABI = parseAbi([
  'function baseDecimals() view returns (uint8)',
  'function getAccountantState() view returns ((address payoutAddress, uint128 feesOwedInBase, uint128 totalSharesLastUpdate, uint96 exchangeRate, uint32 allowedExchangeRateChangeUpper, uint32 allowedExchangeRateChangeLower, uint64 lastUpdateTimestamp, bool isPaused, uint32 minimumUpdateDelayInSeconds, uint32 managementFee, uint96 lastGrossRate))',
  'function getPerformanceFeeConfig() view returns ((uint32 performanceFee, uint32 hurdleRate, uint32 holdbackRate, uint32 crystallizationWindow, uint32 epochsPerWindow))',
]);
const TELLER_ABI = parseAbi(['function isPaused() view returns (bool)']);
const CLOCK_ABI = parseAbi(['function getCurrentBlockTimestamp() view returns (uint256)']);
const RATE_EVENT = parseAbiItem(
  'event ExchangeRateUpdated(uint96 oldRate, uint96 newRate, uint64 currentTime)',
);

type PlumePool = Pick<RpcPool, 'call' | 'finalizedBlock' | 'maxLogRange'>;

export interface NestCollectOptions {
  counter: Counter;
  warn: (m: string) => void;
  /** Plume RPC pool; without one the snapshot is API-only. */
  pool?: PlumePool;
  prev?: NestSnapshot | null;
  /** Fallback USD prices by `chainId:address` (loadFallbackPrices). */
  prices?: Map<string, FallbackPrice>;
  now?: number;
}

export class NestVaultsPipeline extends Pipeline {
  readonly name = 'nest-vaults';
  readonly intervalMs = 15 * 60_000;
  private blockedUntil = 0;
  private failures = 0;

  constructor(
    deps: PipelineDeps,
    private readonly pool: PlumePool,
  ) {
    super(deps);
  }

  async poll(): Promise<void> {
    if (Date.now() < this.blockedUntil) return;
    if ((await this.snapshotAgeMs(NEST_VAULTS_SOURCE)) < MIN_AGE_MS) return;
    const counter: Counter = { http: 0 };
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, NEST_VAULTS_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const prev = row ? (nestSnapshotSchema.safeParse(row.payload).data ?? null) : null;
    let snapshot: NestSnapshot;
    try {
      snapshot = await collectNestSnapshot({
        counter,
        warn: (msg) => this.logger.warn({ pipeline: this.name }, msg),
        pool: this.pool,
        prev,
        prices: await loadFallbackPrices(this.db),
      });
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
      .values({ source: NEST_VAULTS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      {
        pipeline: this.name,
        vaults: snapshot.vaults.length,
        onchain: snapshot.vaults.filter((v) => v.onchain).length,
        listed: snapshot.listed,
        httpRequests: counter.http,
      },
      'snapshot stored',
    );
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson(path: string, counter: Counter, warn: (m: string) => void) {
  if (counter.http > 0) await sleep(PACE_MS);
  counter.http += 1;
  const url = `${NEST_API}${path}`;
  const res = await fetch(url, { headers: JSON_HEADERS, signal: AbortSignal.timeout(60_000) });
  const wait = upshiftWaitMs(res.headers);
  if (!res.ok) throw new UpshiftHttpError(`nest: ${url} -> ${res.status}`, wait);
  if (wait > 0) warn(`nest: server asks for ${Math.round(wait / 1000)} s before the next call`);
  return (await res.json()) as unknown;
}

type Res = { status: 'success'; result: unknown } | { status: 'failure'; error: unknown };
type Call = { address: `0x${string}`; abi: readonly unknown[]; functionName: string };
const ok = (r: Res | undefined): unknown => (r?.status === 'success' ? r.result : undefined);

/** One multicall at `block`, led by a clock read that cannot revert (it dates the read). */
async function multicall(pool: PlumePool, block: bigint, calls: Call[]) {
  const res = (await pool.call('archive', async (c: PublicClient) => {
    const r = (await c.multicall({
      contracts: [
        { address: MULTICALL3, abi: CLOCK_ABI, functionName: 'getCurrentBlockTimestamp' },
        ...calls,
      ] as never,
      allowFailure: true,
      blockNumber: block,
      batchSize: 0,
    })) as Res[];
    if (r[0]?.status !== 'success') throw new Error(`nest: multicall failed at block ${block}`);
    return r;
  })) as Res[];
  return { time: Number(ok(res[0]) as bigint), results: res.slice(1) };
}

/** Contract reads of every vault at one block. A vault whose accountant answers no ABI is left out. */
export async function readNestVaults(
  pool: PlumePool,
  block: bigint,
  vaults: { address: string; accountant: string | null; teller: string | null }[],
  warn: (m: string) => void,
): Promise<Map<string, NestReads>> {
  const per = vaults.map((v) => {
    const share = v.address as `0x${string}`;
    const acc = (v.accountant ?? v.address) as `0x${string}`;
    const calls: Call[] = [
      { address: share, abi: SHARE_ABI, functionName: 'name' },
      { address: share, abi: SHARE_ABI, functionName: 'symbol' },
      { address: share, abi: SHARE_ABI, functionName: 'decimals' },
      { address: share, abi: SHARE_ABI, functionName: 'totalSupply' },
      { address: acc, abi: BORING_ABI, functionName: 'base' },
      { address: acc, abi: BORING_ABI, functionName: 'getRate' },
      { address: acc, abi: BORING_ABI, functionName: 'decimals' },
      { address: acc, abi: BORING_ABI, functionName: 'accountantState' },
      { address: acc, abi: HUB_ABI, functionName: 'baseDecimals' },
      { address: acc, abi: HUB_ABI, functionName: 'getAccountantState' },
      { address: acc, abi: HUB_ABI, functionName: 'getPerformanceFeeConfig' },
    ];
    if (v.teller)
      calls.push({
        address: v.teller as `0x${string}`,
        abi: TELLER_ABI,
        functionName: 'isPaused',
      });
    return calls;
  });
  const first = await multicall(pool, block, per.flat());
  const rows: Res[][] = [];
  let at = 0;
  for (const calls of per) {
    rows.push(first.results.slice(at, at + calls.length));
    at += calls.length;
  }
  const bases = [
    ...new Set(rows.map((r) => (ok(r[4]) as string | undefined)?.toLowerCase()).filter(Boolean)),
  ] as `0x${string}`[];
  const second = await multicall(
    pool,
    block,
    bases.map((b) => ({ address: b, abi: SHARE_ABI, functionName: 'symbol' })),
  );
  const baseSymbol = new Map(bases.map((b, i) => [b, ok(second.results[i]) as string | undefined]));

  const out = new Map<string, NestReads>();
  vaults.forEach((v, i) => {
    const r = rows[i]!;
    const supply = ok(r[3]) as bigint | undefined;
    const decimals = ok(r[2]) as number | undefined;
    const base = (ok(r[4]) as string | undefined)?.toLowerCase();
    const rate = ok(r[5]) as bigint | undefined;
    const hub = ok(r[9]) as
      | {
          totalSharesLastUpdate: bigint;
          lastUpdateTimestamp: bigint;
          isPaused: boolean;
          managementFee: number;
        }
      | undefined;
    const boring = ok(r[7]) as
      | readonly [string, bigint, bigint, bigint, number, number, bigint, boolean, number, number]
      | undefined;
    const rateDecimals = (hub ? ok(r[8]) : ok(r[6])) as number | undefined;
    if (
      supply === undefined ||
      decimals === undefined ||
      !base ||
      rate === undefined ||
      rateDecimals === undefined ||
      (!hub && !boring)
    ) {
      warn(`nest: ${v.address} accountant ${v.accountant} not read on Plume`);
      return;
    }
    const perf = ok(r[10]) as { performanceFee: number; hurdleRate: number } | undefined;
    const teller = v.teller ? (ok(r[11]) as boolean | undefined) : undefined;
    out.set(v.address.toLowerCase(), {
      block: Number(block),
      readAt: new Date(first.time * 1000).toISOString(),
      family: hub ? 'hub' : 'boring',
      shareName: (ok(r[0]) as string | undefined) ?? null,
      shareSymbol: (ok(r[1]) as string | undefined) ?? null,
      decimals,
      totalSupply: supply,
      rate,
      rateDecimals,
      base,
      baseSymbol: baseSymbol.get(base as `0x${string}`) ?? null,
      baseDecimals: rateDecimals,
      sharesLastUpdate: hub ? hub.totalSharesLastUpdate : boring![2],
      lastUpdate: Number(hub ? hub.lastUpdateTimestamp : boring![6]),
      paused: hub ? hub.isPaused : boring![7],
      tellerPaused: teller ?? null,
      managementFee: hub ? hub.managementFee : boring![9],
      performanceFee: hub ? (perf?.performanceFee ?? null) : null,
      hurdleRate: hub ? (perf?.hurdleRate ?? null) : null,
    });
  });
  return out;
}

/** ExchangeRateUpdated events of the accountants from `from` to `to`, by lowercase accountant. */
export async function readRateEvents(
  pool: PlumePool,
  accountants: string[],
  from: bigint,
  to: bigint,
): Promise<Map<string, { time: number; raw: bigint }[]>> {
  const out = new Map<string, { time: number; raw: bigint }[]>();
  if (accountants.length === 0) return out;
  const range = new AdaptiveRange(Math.max(1, pool.maxLogRange), 1_000);
  let start = from;
  while (start <= to) {
    const end = start + BigInt(range.size) - 1n < to ? start + BigInt(range.size) - 1n : to;
    try {
      const logs = await pool.call(
        'logs',
        (c: PublicClient) =>
          c.getLogs({
            address: accountants as `0x${string}`[],
            event: RATE_EVENT,
            fromBlock: start,
            toBlock: end,
          }),
        { minRange: Number(end - start + 1n) },
      );
      for (const l of logs) {
        const k = l.address.toLowerCase();
        const list = out.get(k) ?? [];
        list.push({ time: Number(l.args.currentTime), raw: l.args.newRate ?? 0n });
        out.set(k, list);
      }
      range.grow();
      start = end + 1n;
    } catch (err) {
      if (!isRangeError(err) || range.size <= range.min) throw err;
      range.shrink();
    }
  }
  return out;
}

interface Onchain {
  reads: Map<string, NestReads>;
  events: Map<string, { time: number; raw: bigint }[]>;
}

async function readPlume(
  pool: PlumePool,
  vaults: { address: string; accountant: string | null; teller: string | null }[],
  warn: (m: string) => void,
): Promise<Onchain> {
  const head = BigInt(await pool.finalizedBlock());
  const reads = await readNestVaults(pool, head, vaults, warn);
  const accountants = [
    ...new Set(vaults.flatMap((v) => (v.accountant ? [v.accountant.toLowerCase()] : []))),
  ];
  const from = head > LOG_LOOKBACK_BLOCKS ? head - LOG_LOOKBACK_BLOCKS : 0n;
  const events = await readRateEvents(pool, accountants, from, head);
  return { reads, events };
}

/** The base asset's USD price for TVL, from the fallback map; null when the base is not known. */
function baseUsd(base: string, prices: Map<string, FallbackPrice> | undefined) {
  const known = NEST_BASE_ASSETS[base.toLowerCase()];
  const p = known ? prices?.get(known.key) : undefined;
  return known && p && p.price > 0
    ? { price: p.price, at: p.at, source: `${p.source} (${known.note})` }
    : null;
}

/** One full run: lists, per-vault API extras, then the Plume reads laid over them. */
export async function collectNestSnapshot(o: NestCollectOptions): Promise<NestSnapshot> {
  const { counter, warn } = o;
  const now = o.now ?? Date.now();
  const list = nestListSchema.parse(await getJson('/vaults', counter, warn)).data;
  const rows = list.flatMap((r) => {
    const p = nestVaultRawSchema.safeParse(r);
    if (!p.success) warn(`nest: vault row skipped: ${JSON.stringify(p.error.issues.slice(0, 2))}`);
    return p.success ? [p.data] : [];
  });
  if (rows.length === 0) throw new Error('nest: empty vault list');
  const apy = nestApyListSchema.parse(await getJson('/vaults/apy', counter, warn)).data;
  const tvl = nestTvlListSchema.parse(await getJson('/vaults/tvl', counter, warn)).data;
  const schedule = nestScheduleSchema.parse(
    await getJson('/vaults/liquidity-schedule', counter, warn),
  );
  const byAddr = <T extends { vaultAddress: string }>(xs: T[]) =>
    new Map(xs.map((x) => [x.vaultAddress.toLowerCase(), x]));
  const apyOf = byAddr(apy);
  const tvlOf = byAddr(tvl);
  const listed = new Set(rows.map((r) => r.slug));
  const keepFrom = utcDayStart(now) - HISTORY_DAYS * DAY_MS;
  const start = Math.floor(keepFrom / 1000);

  let below = { vaults: 0, tvlUsd: 0 };
  const inScope = rows.filter((raw) => {
    const usd = tvlOf.get(raw.vaultAddress.toLowerCase())?.tvl ?? raw.tvl ?? null;
    if (usd === null || !Number.isFinite(usd) || usd < FLOOR_USD) {
      below = { vaults: below.vaults + 1, tvlUsd: below.tvlUsd + (usd ?? 0) };
      return false;
    }
    return true;
  });

  let chain: Onchain | null = null;
  if (o.pool) {
    try {
      chain = await readPlume(
        o.pool,
        inScope.map((r) => ({
          address: r.vaultAddress.toLowerCase(),
          accountant: r.accountantAddress?.toLowerCase() ?? null,
          teller: r.tellerContractAddress?.toLowerCase() ?? null,
        })),
        warn,
      );
    } catch (err) {
      warn(`nest: Plume not read, API figures only this run: ${String(err).slice(0, 300)}`);
    }
  }
  const prevOf = new Map((o.prev?.vaults ?? []).map((v) => [v.address, v]));

  const vaults: NestVault[] = [];
  for (const raw of inScope) {
    const addr = raw.vaultAddress.toLowerCase();
    const slug = encodeURIComponent(raw.slug);
    const reads = chain?.reads.get(addr);
    const tvls = nestHistorySchema.parse(
      await getJson(`/vaults/${slug}/tvl-history?startDate=${start}`, counter, warn),
    ).data.history;
    // Price history from the API only when the accountant was not read on chain, or for a vault new
    // to the snapshot (its days before the on-chain window).
    const stored = prevOf.get(addr)?.history;
    const apiPrices =
      reads && stored
        ? null
        : nestSeries(
            nestHistorySchema.parse(
              await getJson(`/vaults/${slug}/price-history?startDate=${start}`, counter, warn),
            ).data.history,
            'price',
          );
    const held = nestHeldSlugs(raw, listed);
    const heldInNest =
      held.length === 0
        ? []
        : nestHeldUsd(
            nestPositionsSchema.parse(await getJson(`/vaults/${slug}/positions`, counter, warn)),
            new Set(held),
          );
    const api = toNestVault(raw, {
      apy: apyOf.get(addr),
      tvl: tvlOf.get(addr),
      history: reads ? [] : (apiPrices ?? []),
      tvlHistory: nestSeries(tvls, 'tvl'),
      heldInNest,
      schedule: schedule[raw.slug],
    });
    if (!reads || !chain) {
      vaults.push({ ...api, historyOnchainFrom: null, onchain: null });
      continue;
    }
    const onchain: NestOnchain = toNestOnchain(reads, baseUsd(reads.base, o.prices));
    const scale = 10 ** reads.rateDecimals;
    const events: NestRateEvent[] = (chain.events.get(raw.accountantAddress!.toLowerCase()) ?? [])
      .map((e) => ({ time: e.time, rate: Number(e.raw) / scale }))
      // The state's own rate and time: the newest update even when it is older than the logs read.
      .concat(reads.lastUpdate > 0 ? [{ time: reads.lastUpdate, rate: onchain.rate }] : []);
    const closes = nestRateCloses(events, { from: keepFrom, now });
    const history = mergeNestHistory(stored ?? apiPrices ?? [], closes, keepFrom);
    const chainTvl = nestOnchainTvl(onchain);
    const updated = onchain.lastRateUpdate ? Date.parse(onchain.lastRateUpdate) : null;
    vaults.push({
      ...api,
      ...(chainTvl !== null
        ? {
            tvlUsd: chainTvl,
            tvlDay: updated === null ? api.tvlDay : utcDayStart(updated),
            tvlSource: 'on-chain' as const,
          }
        : {}),
      history,
      historyOnchainFrom: closes[0]?.[0] ?? null,
      onchain,
    });
  }
  const parsed = nestSnapshotSchema.safeParse({
    fetchedAt: new Date(now).toISOString(),
    listed: rows.length,
    floorUsd: FLOOR_USD,
    vaults,
    belowFloor: below,
  } satisfies NestSnapshot);
  if (!parsed.success)
    throw new Error(
      `nest: snapshot failed validation: ${JSON.stringify(parsed.error.issues.slice(0, 3))}`,
    );
  if (parsed.data.vaults.length === 0) throw new Error('nest: no vault in scope');
  return parsed.data;
}
