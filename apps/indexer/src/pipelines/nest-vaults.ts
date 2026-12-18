import {
  DAY_MS,
  NEST_API,
  NEST_BASE_ASSETS,
  NEST_CREATEX,
  NEST_CREATEX_FROM,
  NEST_NO_API_FIELDS,
  NEST_READ_CHAINS,
  NEST_VAULTS_SOURCE,
  PLUME_CHAIN_ID,
  mergeNestHistory,
  nestApiFields,
  nestApyListSchema,
  nestClassify,
  nestTrusted,
  nestHeldOnchain,
  nestHistorySchema,
  nestListSchema,
  nestOnchainTvl,
  nestPickAccountants,
  nestRateCloses,
  nestScheduleSchema,
  nestSeries,
  nestSnapshotSchema,
  nestTvlListSchema,
  nestVaultRawSchema,
  toNestOnchain,
  utcDayStart,
  type FallbackPrice,
  type NestAccountantState,
  type NestApiFields,
  type NestOnchain,
  type NestPick,
  type NestProbe,
  type NestRateEvent,
  type NestReads,
  type NestSnapshot,
  type NestVault,
  type NestVaultRaw,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { NEST_VAULT_LISTING, type NestListing } from '@bearing/registry';
import { desc, eq } from 'drizzle-orm';
import { parseAbi, parseAbiItem, type AbiEvent, type PublicClient } from 'viem';
import { JSON_HEADERS } from '../http';
import { AdaptiveRange } from '../rpc/chunker';
import { isRangeError } from '../rpc/errors';
import type { RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';
import { loadFallbackPrices } from './morpho-prices';
import { UpshiftHttpError, upshiftWaitMs, type Counter } from './upshift-vaults';

/**
 * Nest (Plume) vaults, read on chain, with Nest's public Core API (api.nest.credit/v1, no key) for
 * the fields that have no chain path. One run every 6 hours.
 *
 * Plume (chain 98866), per run, at the finalized block:
 * - Catalogue: the ContractCreation logs of Nest's CreateX deployer since block 7,901 (about 23
 *   eth_getLogs calls in 5M-block chunks), then multicalls asking each created contract (737 on
 *   2026-12-18, 4 calls each) whether it is an accountant or a teller. The sender of each
 *   candidate's creation transaction (about 200 eth_getTransactionByHash calls on the first run,
 *   then only for new contracts: the pipeline keeps them) must be one of NEST_DEPLOYERS; then the
 *   authority and last update of every candidate accountant (nestPickAccountants).
 * - Every vault found: share token, accountant, teller and the hub accountant posting the share
 *   count, in multicalls of up to 300 calls; then the base assets' symbols.
 * - Listed vaults: their accountants' ExchangeRateUpdated events over the last ~123 days (about 8
 *   eth_getLogs calls); the daily share price is rebuilt from them (nestRateCloses), days before
 *   the window are carried from the previous snapshot.
 * Plume, Ethereum and Monad: one multicall each for the listed vaults' share supply and their
 * balances of each other's shares (about 380 calls per chain, batched into one or two requests).
 * Monad rate-limits: a chain that fails is left out of the supply, and holdings are then carried
 * from the previous snapshot.
 *
 * API, per run: 4 list calls, then for each listed vault over the TVL floor one TVL-history call
 * (120 days) and, for a vault new to the snapshot, one price-history call: about 15 requests, paced
 * 1.5 s apart. The API is optional: on the first failed, limited or malformed answer the run stops
 * calling it; unless all four lists were read, the API-only fields are carried from the previous
 * snapshot and `apiFetchedAt` keeps the time they were read. A listed vault we cannot read on
 * Plume (nRE and nUSDai have a NestSpokeAccountant we do not decode) is shown from the API when
 * over the floor. When Plume cannot be read the run fails and the pipeline waits 30 minutes, doubling to 6
 * hours on repeated failures.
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
/** Calls per multicall request. */
const CHUNK = 300;

const SHARE_ABI = parseAbi([
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function totalSupply() view returns (uint256)',
  'function balanceOf(address) view returns (uint256)',
  'function authority() view returns (address)',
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
/** What a contract the deployer created can answer: accountants, tellers, hub accountants. */
const PROBE_ABI = parseAbi([
  'function getRate() view returns (uint256)',
  'function vault() view returns (address)',
  'function share() view returns (address)',
  'function accountant() view returns (address)',
]);
const TELLER_ABI = parseAbi(['function isPaused() view returns (bool)']);
const CLOCK_ABI = parseAbi(['function getCurrentBlockTimestamp() view returns (uint256)']);
const RATE_EVENT = parseAbiItem(
  'event ExchangeRateUpdated(uint96 oldRate, uint96 newRate, uint64 currentTime)',
);
const CREATED_EVENT = parseAbiItem('event ContractCreation(address indexed newContract)');

type ChainPool = Pick<RpcPool, 'call' | 'finalizedBlock' | 'maxLogRange'>;

export interface NestCollectOptions {
  counter: Counter;
  warn: (m: string) => void;
  /** RPC pools by chain id: Plume (98866) is required; Ethereum (1) and Monad (143) are read when given. */
  pools: ReadonlyMap<number, ChainPool>;
  prev?: NestSnapshot | null;
  /** Fallback USD prices by `chainId:address` (loadFallbackPrices). */
  prices?: Map<string, FallbackPrice>;
  /** Creation-transaction senders by contract address, kept across runs. */
  senders?: Map<string, string>;
  /** Our listing, by lowercase share address (default NEST_VAULT_LISTING). */
  listing?: Readonly<Record<string, NestListing>>;
  now?: number;
}

export class NestVaultsPipeline extends Pipeline {
  readonly name = 'nest-vaults';
  readonly intervalMs = 15 * 60_000;
  private blockedUntil = 0;
  private failures = 0;
  private readonly senders = new Map<string, string>();

  constructor(
    deps: PipelineDeps,
    private readonly pools: ReadonlyMap<number, ChainPool>,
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
        pools: this.pools,
        senders: this.senders,
        prev,
        prices: await loadFallbackPrices(this.db),
      });
    } catch (err) {
      this.failures += 1;
      const backoff = Math.min(MAX_BACKOFF_MS, MIN_BACKOFF_MS * 2 ** (this.failures - 1));
      this.blockedUntil = Date.now() + backoff;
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
        listed: snapshot.listed,
        found: snapshot.discovery?.vaults,
        unlisted: snapshot.discovery?.unlisted.vaults,
        api: snapshot.apiFetchedAt === snapshot.fetchedAt,
        httpRequests: counter.http,
      },
      'snapshot stored',
    );
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A zod schema, as far as NestApi uses it. */
type Parser<T> = {
  safeParse(
    x: unknown,
  ): { success: true; data: T } | { success: false; error: { message: string } };
};

/** Nest's API, optional: after the first failure every later call returns null for the run. */
class NestApi {
  ok = true;
  constructor(
    private readonly counter: Counter,
    private readonly warn: (m: string) => void,
  ) {}

  /** The parsed response, or null when the API failed, limited or answered another shape. */
  async get<T>(path: string, schema: Parser<T>): Promise<T | null> {
    if (!this.ok) return null;
    try {
      if (this.counter.http > 0) await sleep(PACE_MS);
      this.counter.http += 1;
      const url = `${NEST_API}${path}`;
      const res = await fetch(url, { headers: JSON_HEADERS, signal: AbortSignal.timeout(60_000) });
      const wait = upshiftWaitMs(res.headers);
      if (!res.ok) throw new UpshiftHttpError(`nest: ${url} -> ${res.status}`, wait);
      const parsed = schema.safeParse(await res.json());
      if (!parsed.success)
        throw new Error(
          `nest: ${url} answered another shape: ${parsed.error.message.slice(0, 200)}`,
        );
      return parsed.data;
    } catch (err) {
      this.ok = false;
      this.warn(`nest: API not read, its fields carried this run: ${String(err).slice(0, 300)}`);
      return null;
    }
  }
}

type Res = { status: 'success'; result: unknown } | { status: 'failure'; error: unknown };
type Call = {
  address: `0x${string}`;
  abi: readonly unknown[];
  functionName: string;
  args?: readonly unknown[];
};
const ok = (r: Res | undefined): unknown => (r?.status === 'success' ? r.result : undefined);
const byAddr = <T extends { vaultAddress: string }>(xs: T[]) =>
  new Map(xs.map((x) => [x.vaultAddress.toLowerCase(), x]));
const lower = (a: unknown) => (typeof a === 'string' ? a.toLowerCase() : null);

/**
 * Multicalls at `block` (latest when undefined), CHUNK calls per request, each led by a clock read
 * that cannot revert (it dates the read). Results in the order of `calls`.
 */
async function multicall(pool: ChainPool, block: bigint | undefined, calls: Call[]) {
  const results: Res[] = [];
  let time = 0;
  for (let i = 0; i === 0 || i < calls.length; i += CHUNK) {
    const part = calls.slice(i, i + CHUNK);
    const res = (await pool.call(
      block === undefined ? 'any' : 'archive',
      async (c: PublicClient) => {
        const r = (await c.multicall({
          contracts: [
            { address: MULTICALL3, abi: CLOCK_ABI, functionName: 'getCurrentBlockTimestamp' },
            ...part,
          ] as never,
          allowFailure: true,
          ...(block === undefined ? {} : { blockNumber: block }),
          batchSize: 0,
        })) as Res[];
        if (r[0]?.status !== 'success') throw new Error(`nest: multicall failed at block ${block}`);
        return r;
      },
    )) as Res[];
    time = Number(ok(res[0]) as bigint);
    results.push(...res.slice(1));
  }
  return { time, results };
}

/** Logs of `event` from `addresses` over [from, to], in chunks that shrink on range errors. */
async function readLogs<E extends AbiEvent>(
  pool: ChainPool,
  addresses: string[],
  event: E,
  from: bigint,
  to: bigint,
) {
  type Log = Awaited<ReturnType<PublicClient['getLogs']>>[number] & {
    args: Record<string, unknown>;
  };
  const out: Log[] = [];
  if (addresses.length === 0) return out;
  const range = new AdaptiveRange(Math.max(1, pool.maxLogRange), 1_000);
  let start = from;
  while (start <= to) {
    const end = start + BigInt(range.size) - 1n < to ? start + BigInt(range.size) - 1n : to;
    try {
      const logs = await pool.call(
        'logs',
        (c: PublicClient) =>
          c.getLogs({
            address: addresses as `0x${string}`[],
            event,
            fromBlock: start,
            toBlock: end,
          }),
        { minRange: Number(end - start + 1n) },
      );
      out.push(...(logs as unknown as Log[]));
      range.grow();
      start = end + 1n;
    } catch (err) {
      if (!isRangeError(err) || range.size <= range.min) throw err;
      range.shrink();
    }
  }
  return out;
}

/**
 * The on-chain catalogue: every vault an accountant created by Nest's deployer points at, with the
 * accountant, teller and share-count accountant nestPickAccountants chose.
 */
export async function discoverNestVaults(
  pool: ChainPool,
  block: bigint,
  senders: Map<string, string> = new Map(),
): Promise<{ contracts: number; picks: Map<string, NestPick> }> {
  const txOf = new Map<string, `0x${string}`>();
  for (const l of await readLogs(
    pool,
    [NEST_CREATEX],
    CREATED_EVENT,
    BigInt(NEST_CREATEX_FROM),
    block,
  ))
    txOf.set(lower(l.args.newContract)!, l.transactionHash!);
  const created = [...txOf.keys()];
  const fns = ['getRate', 'vault', 'share', 'accountant'] as const;
  const probed = await multicall(
    pool,
    block,
    created.flatMap((a) =>
      fns.map((f) => ({ address: a as `0x${string}`, abi: PROBE_ABI, functionName: f })),
    ),
  );
  const probes: NestProbe[] = created.map((address, i) => {
    const r = probed.results.slice(i * fns.length, (i + 1) * fns.length);
    return {
      address,
      rate: r[0]?.status === 'success',
      vault: lower(ok(r[1])),
      share: lower(ok(r[2])),
      accountant: lower(ok(r[3])),
    };
  });
  // Who sent each candidate's creation transaction (cached across runs: it never changes).
  const classified = nestClassify(probes);
  const candidates = [...classified.values()].flatMap((f) => [
    f.vault,
    ...f.veda,
    ...f.hub,
    ...f.tellers.map((t) => t.address),
  ]);
  for (const a of candidates) {
    const hash = txOf.get(a);
    if (senders.has(a) || !hash) continue;
    const tx = await pool.call('any', (c: PublicClient) => c.getTransaction({ hash }));
    senders.set(a, tx.from.toLowerCase());
  }
  const found = nestTrusted(classified, senders);
  const vaults = [...found.values()];
  const accountants = vaults.flatMap((f) => [
    ...f.veda.map((a) => ({ a, hub: false })),
    ...f.hub.map((a) => ({ a, hub: true })),
  ]);
  const read = await multicall(pool, block, [
    ...vaults.map((f) => ({
      address: f.vault as `0x${string}`,
      abi: SHARE_ABI,
      functionName: 'authority',
    })),
    ...accountants.flatMap(({ a, hub }) => [
      { address: a as `0x${string}`, abi: SHARE_ABI, functionName: 'authority' },
      hub
        ? { address: a as `0x${string}`, abi: HUB_ABI, functionName: 'getAccountantState' }
        : { address: a as `0x${string}`, abi: BORING_ABI, functionName: 'accountantState' },
    ]),
  ]);
  const states = new Map<string, NestAccountantState>();
  accountants.forEach(({ a, hub }, i) => {
    const authority = lower(ok(read.results[vaults.length + 2 * i]));
    const st = ok(read.results[vaults.length + 2 * i + 1]) as
      { lastUpdateTimestamp: bigint } | readonly unknown[] | undefined;
    if (!authority || !st) return;
    const last = hub
      ? (st as { lastUpdateTimestamp: bigint }).lastUpdateTimestamp
      : ((st as readonly unknown[])[6] as bigint);
    states.set(a, { authority, lastUpdate: Number(last) });
  });
  const picks = new Map<string, NestPick>();
  vaults.forEach((f, i) => {
    const p = nestPickAccountants(f, lower(ok(read.results[i])), states);
    if (p) picks.set(f.vault, p);
  });
  return { contracts: created.length, picks };
}

interface VaultTarget {
  address: string;
  accountant: string;
  teller: string | null;
  counter: string | null;
}

/** Contract reads of every vault at one block. A vault whose accountant answers no ABI is left out. */
export async function readNestVaults(
  pool: ChainPool,
  block: bigint,
  vaults: VaultTarget[],
  warn: (m: string) => void,
): Promise<Map<string, NestReads>> {
  const per = vaults.map((v) => {
    const share = v.address as `0x${string}`;
    const acc = v.accountant as `0x${string}`;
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
      {
        address: (v.counter ?? v.accountant) as `0x${string}`,
        abi: HUB_ABI,
        functionName: 'getAccountantState',
      },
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

  type HubState = {
    totalSharesLastUpdate: bigint;
    lastUpdateTimestamp: bigint;
    isPaused: boolean;
    managementFee: number;
  };
  const out = new Map<string, NestReads>();
  vaults.forEach((v, i) => {
    const r = rows[i]!;
    const supply = ok(r[3]) as bigint | undefined;
    const decimals = ok(r[2]) as number | undefined;
    const base = (ok(r[4]) as string | undefined)?.toLowerCase();
    const rate = ok(r[5]) as bigint | undefined;
    const hub = ok(r[9]) as HubState | undefined;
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
    const counted = v.counter ? (ok(r[11]) as HubState | undefined) : undefined;
    const teller = v.teller ? (ok(r[12]) as boolean | undefined) : undefined;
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
      counter:
        v.counter && counted
          ? {
              address: v.counter,
              shares: counted.totalSharesLastUpdate,
              lastUpdate: Number(counted.lastUpdateTimestamp),
            }
          : null,
      supply: { [PLUME_CHAIN_ID]: supply },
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

/**
 * On one chain: each share's totalSupply and each vault's balance of every other share, as raw
 * units. Shares with no contract on the chain come back without a supply.
 */
async function readSupplyAndHoldings(pool: ChainPool, block: bigint | undefined, shares: string[]) {
  const pairs = shares.flatMap((holder) =>
    shares.filter((s) => s !== holder).map((share) => ({ holder, share })),
  );
  const res = await multicall(pool, block, [
    ...shares.map((s) => ({
      address: s as `0x${string}`,
      abi: SHARE_ABI,
      functionName: 'totalSupply',
    })),
    ...pairs.map((p) => ({
      address: p.share as `0x${string}`,
      abi: SHARE_ABI,
      functionName: 'balanceOf',
      args: [p.holder],
    })),
  ]);
  const supply = new Map<string, bigint>();
  shares.forEach((s, i) => {
    const v = ok(res.results[i]) as bigint | undefined;
    if (v !== undefined) supply.set(s, v);
  });
  const balances = pairs.flatMap((p, i) => {
    const v = ok(res.results[shares.length + i]) as bigint | undefined;
    return v ? [{ ...p, raw: v }] : [];
  });
  return { supply, balances };
}

/** The base asset's USD price for TVL, from the fallback map; null when the base is not known. */
function baseUsd(base: string, prices: Map<string, FallbackPrice> | undefined) {
  const known = NEST_BASE_ASSETS[base.toLowerCase()];
  const p = known ? prices?.get(known.key) : undefined;
  return known && p && p.price > 0
    ? { price: p.price, at: p.at, source: `${p.source} (${known.note})` }
    : null;
}

const apiPart = (v: NestVault): NestApiFields => ({
  chains: v.chains,
  depositAssets: v.depositAssets,
  holders: v.holders,
  targetApy: v.targetApy,
  tvlUsd: v.tvlSource === 'on-chain' ? null : v.tvlUsd,
  tvlDay: v.tvlSource === 'on-chain' ? null : v.tvlDay,
  navApy: v.navApy,
  compositionApy: v.compositionApy,
  tvlHistory: v.tvlHistory,
  composition: v.composition,
  liquiditySchedule: v.liquiditySchedule,
});

/** One full run: the catalogue and figures on Plume, holdings on three chains, API fields laid in. */
export async function collectNestSnapshot(o: NestCollectOptions): Promise<NestSnapshot> {
  const { counter, warn } = o;
  const now = o.now ?? Date.now();
  const listing = o.listing ?? NEST_VAULT_LISTING;
  const plume = o.pools.get(PLUME_CHAIN_ID);
  if (!plume) throw new Error('nest: no Plume RPC pool');
  const keepFrom = utcDayStart(now) - HISTORY_DAYS * DAY_MS;
  const start = Math.floor(keepFrom / 1000);

  // Catalogue and figures on Plume.
  const head = BigInt(await plume.finalizedBlock());
  const found = await discoverNestVaults(plume, head, o.senders);
  const reads = await readNestVaults(
    plume,
    head,
    [...found.picks].map(([address, p]) => ({ address, ...p })),
    warn,
  );
  if (reads.size === 0) throw new Error('nest: no vault read on Plume');

  // Nest's API: listing cross-check and the fields with no chain path.
  const api = new NestApi(counter, warn);
  const list = await api.get('/vaults', nestListSchema);
  const rows: NestVaultRaw[] = (list?.data ?? []).flatMap((r) => {
    const p = nestVaultRawSchema.safeParse(r);
    if (!p.success) warn(`nest: vault row skipped: ${JSON.stringify(p.error.issues.slice(0, 2))}`);
    return p.success ? [p.data] : [];
  });
  const apy = await api.get('/vaults/apy', nestApyListSchema);
  const tvls = await api.get('/vaults/tvl', nestTvlListSchema);
  const schedule = (await api.get('/vaults/liquidity-schedule', nestScheduleSchema)) ?? {};
  // Every list read: the API's fields are fresh this run; else they are carried from `prev`.
  const apiOk = api.ok && rows.length > 0;
  const rowOf = byAddr(rows);
  const apyOf = byAddr(apy?.data ?? []);
  const tvlOf = byAddr(tvls?.data ?? []);
  for (const r of rows) {
    const addr = r.vaultAddress.toLowerCase();
    if (reads.has(addr) && !listing[addr])
      warn(`nest: ${r.slug} (${addr}) is listed by Nest's API only, not in our registry`);
  }

  // Listed: found on Plume and named by our registry or Nest's list.
  const listed = [...reads.keys()].filter((a) => listing[a] || rowOf.has(a));
  // Listed but not read on Plume (no accountant found, or one we cannot decode, such as the
  // NestSpokeAccountant of nRE and nUSDai): shown from Nest's API over the floor, as before.
  const unread = [
    ...new Set([
      ...Object.keys(listing),
      ...rows
        .filter((r) => Object.keys(r.chain ?? {}).includes('plume'))
        .map((r) => r.vaultAddress.toLowerCase()),
    ]),
  ].filter((a) => !reads.has(a));
  const shares = listed;
  const prevOf = new Map((o.prev?.vaults ?? []).map((v) => [v.address, v]));
  /** TVL history (fresh from the API when it lists the vault) and, for a vault new to the snapshot, the API's daily prices. */
  const apiSeries = async (
    slug: string,
    fields: NestApiFields,
    listedByApi: boolean,
    prev: NestVault | undefined,
  ) => {
    let tvlHistory = fields.tvlHistory;
    let apiPrices: [number, number][] | null = null;
    if (!listedByApi) return { tvlHistory, apiPrices };
    const t = await api.get(`/vaults/${slug}/tvl-history?startDate=${start}`, nestHistorySchema);
    if (t) tvlHistory = nestSeries(t.data.history, 'tvl');
    if (!prev?.history.length) {
      const p = await api.get(
        `/vaults/${slug}/price-history?startDate=${start}`,
        nestHistorySchema,
      );
      if (p) apiPrices = nestSeries(p.data.history, 'price');
    }
    return { tvlHistory, apiPrices };
  };

  // Supply and cross-holdings on Plume, Ethereum and Monad.
  const supplyBy = new Map<string, Record<number, bigint>>();
  const balances = new Map<string, Map<string, bigint>>();
  let holdingsComplete = true;
  for (const chainId of NEST_READ_CHAINS) {
    const pool = o.pools.get(chainId);
    if (!pool) {
      holdingsComplete = false;
      continue;
    }
    try {
      const r = await readSupplyAndHoldings(
        pool,
        chainId === PLUME_CHAIN_ID ? head : undefined,
        shares,
      );
      for (const [s, v] of r.supply) supplyBy.set(s, { ...supplyBy.get(s), [chainId]: v });
      for (const b of r.balances) {
        const m = balances.get(b.holder) ?? new Map<string, bigint>();
        m.set(b.share, (m.get(b.share) ?? 0n) + b.raw);
        balances.set(b.holder, m);
      }
    } catch (err) {
      holdingsComplete = false;
      warn(`nest: chain ${chainId} not read, its supply left out: ${String(err).slice(0, 300)}`);
    }
  }

  const onchainOf = new Map<string, NestOnchain>();
  for (const [addr, r] of reads)
    onchainOf.set(
      addr,
      toNestOnchain({ ...r, supply: supplyBy.get(addr) ?? r.supply }, baseUsd(r.base, o.prices)),
    );
  const slugOf = (addr: string) => listing[addr]?.slug ?? rowOf.get(addr)?.slug ?? addr;
  const held = new Map(
    listed.map((a) => {
      const c = onchainOf.get(a)!;
      return [a, { slug: slugOf(a), rate: c.rate, usd: c.baseUsd?.price ?? null }] as const;
    }),
  );

  // TVL: on chain when a fresh count was posted, else Nest's API (or the last API figure).
  const fieldsOf = (addr: string): NestApiFields => {
    const raw = rowOf.get(addr);
    const prev = prevOf.get(addr);
    const fresh = (r: NestVaultRaw) =>
      nestApiFields(r, {
        apy: apyOf.get(addr),
        tvl: tvlOf.get(addr),
        tvlHistory: prev?.tvlHistory ?? [],
        schedule: schedule[r.slug],
      });
    if (apiOk && raw) return fresh(raw);
    if (apiOk) return NEST_NO_API_FIELDS;
    if (prev) return apiPart(prev);
    return raw ? fresh(raw) : NEST_NO_API_FIELDS;
  };
  let below = { vaults: 0, tvlUsd: 0 };
  const apiOnly: { addr: string; fields: NestApiFields }[] = [];
  for (const addr of unread) {
    const fields = fieldsOf(addr);
    const usd = fields.tvlUsd ?? 0;
    warn(`nest: ${slugOf(addr)} (${addr}) is listed but not read on Plume ($${Math.round(usd)})`);
    if (Number.isFinite(usd) && usd >= FLOOR_USD && (rowOf.has(addr) || prevOf.has(addr)))
      apiOnly.push({ addr, fields });
    else
      below = { vaults: below.vaults + 1, tvlUsd: below.tvlUsd + (Number.isFinite(usd) ? usd : 0) };
  }
  const inScope: {
    addr: string;
    fields: NestApiFields;
    tvl: Pick<NestVault, 'tvlUsd' | 'tvlDay' | 'tvlSource'>;
  }[] = [];
  for (const addr of listed) {
    const c = onchainOf.get(addr)!;
    const fields = fieldsOf(addr);
    const chainTvl = nestOnchainTvl(c);
    const posted = Date.parse(c.sharesPostedAt ?? '');
    const tvl =
      chainTvl !== null
        ? {
            tvlUsd: chainTvl,
            tvlDay: Number.isFinite(posted) ? utcDayStart(posted) : fields.tvlDay,
            tvlSource: 'on-chain' as const,
          }
        : { tvlUsd: fields.tvlUsd, tvlDay: fields.tvlDay, tvlSource: 'nest-api' as const };
    if (tvl.tvlUsd === null || !Number.isFinite(tvl.tvlUsd) || tvl.tvlUsd < FLOOR_USD) {
      below = { vaults: below.vaults + 1, tvlUsd: below.tvlUsd + (tvl.tvlUsd ?? 0) };
      continue;
    }
    inScope.push({ addr, fields, tvl });
  }
  let unlisted = { vaults: 0, tvlUsd: 0 };
  for (const [addr, c] of onchainOf) {
    if (listed.includes(addr)) continue;
    const tvl = nestOnchainTvl(c);
    if (tvl !== null && tvl >= 1)
      unlisted = { vaults: unlisted.vaults + 1, tvlUsd: unlisted.tvlUsd + tvl };
  }

  // Rate updates of the listed vaults in scope, for the daily share price.
  const accountants = [...new Set(inScope.map((v) => found.picks.get(v.addr)!.accountant))];
  const from = head > LOG_LOOKBACK_BLOCKS ? head - LOG_LOOKBACK_BLOCKS : 0n;
  const events = new Map<string, { time: number; raw: bigint }[]>();
  for (const l of await readLogs(plume, accountants, RATE_EVENT, from, head)) {
    const k = l.address.toLowerCase();
    const list = events.get(k) ?? [];
    list.push({ time: Number(l.args.currentTime), raw: (l.args.newRate as bigint) ?? 0n });
    events.set(k, list);
  }

  const vaults: NestVault[] = [];
  for (const { addr, fields, tvl } of inScope) {
    const r = reads.get(addr)!;
    const onchain = onchainOf.get(addr)!;
    const pick = found.picks.get(addr)!;
    const raw = rowOf.get(addr);
    const own = listing[addr];
    const prev = prevOf.get(addr);
    const slug = encodeURIComponent(slugOf(addr));
    const { tvlHistory, apiPrices } = await apiSeries(slug, fields, !!(apiOk && raw), prev);
    const scale = 10 ** r.rateDecimals;
    const rateEvents: NestRateEvent[] = (events.get(pick.accountant) ?? [])
      .map((e) => ({ time: e.time, rate: Number(e.raw) / scale }))
      // The state's own rate and time: the newest update even when it is older than the logs read.
      .concat(r.lastUpdate > 0 ? [{ time: r.lastUpdate, rate: onchain.rate }] : []);
    const closes = nestRateCloses(rateEvents, { from: keepFrom, now });
    const holdings = balances.get(addr) ?? new Map<string, bigint>();
    const heldInNest = holdingsComplete
      ? nestHeldOnchain(
          new Map(
            [...holdings].map(([share, raw]) => [
              share,
              Number(raw) / 10 ** onchainOf.get(share)!.decimals,
            ]),
          ),
          held,
        )
      : (prev?.heldInNest ?? []);
    const apiListed = apiOk ? !!raw : (prev?.apiListed ?? own?.nestList !== false);
    vaults.push({
      slug: slugOf(addr),
      name: own?.name ?? onchain.shareName ?? raw?.name?.trim() ?? slugOf(addr),
      symbol: own?.symbol ?? onchain.shareSymbol ?? raw?.symbol?.trim() ?? null,
      address: addr,
      accountant: pick.accountant,
      teller: pick.teller,
      vaultType: pick.family === 'boring' ? 'boringNest' : 'nest',
      ...fields,
      ...tvl,
      apiListed,
      // Not in Nest's list: the chains we read where the token has a contract.
      ...(apiListed
        ? {}
        : {
            chains: NEST_READ_CHAINS.filter(
              (id) => id === PLUME_CHAIN_ID || onchain.supply?.[String(id)] !== undefined,
            ),
          }),
      tvlHistory,
      heldInNest,
      heldSource: holdingsComplete ? 'on-chain' : (prev?.heldSource ?? 'nest-api'),
      history: mergeNestHistory(prev?.history ?? apiPrices ?? [], closes, keepFrom),
      historyOnchainFrom: closes[0]?.[0] ?? null,
      onchain,
    });
  }
  // Listed vaults we could not read on Plume, over the floor: Nest's API figures, as before.
  for (const { addr, fields } of apiOnly) {
    const raw = rowOf.get(addr);
    const prev = prevOf.get(addr);
    const { tvlHistory, apiPrices } = await apiSeries(
      encodeURIComponent(slugOf(addr)),
      fields,
      !!(apiOk && raw),
      prev,
    );
    vaults.push({
      slug: slugOf(addr),
      name: listing[addr]?.name ?? raw?.name?.trim() ?? prev?.name ?? slugOf(addr),
      symbol: listing[addr]?.symbol ?? raw?.symbol?.trim() ?? prev?.symbol ?? null,
      address: addr,
      accountant: raw?.accountantAddress?.toLowerCase() ?? prev?.accountant ?? null,
      teller: raw?.tellerContractAddress?.toLowerCase() ?? prev?.teller ?? null,
      vaultType: raw?.vaultType?.trim() || prev?.vaultType || null,
      ...fields,
      tvlSource: 'nest-api',
      tvlHistory,
      heldInNest: [],
      history: prev?.history.length ? prev.history : (apiPrices ?? []),
      historyOnchainFrom: null,
      onchain: null,
    });
  }
  vaults.sort((a, b) => (b.tvlUsd ?? 0) - (a.tvlUsd ?? 0));
  const fetchedAt = new Date(now).toISOString();
  const parsed = nestSnapshotSchema.safeParse({
    fetchedAt,
    listed: listed.length + unread.length,
    floorUsd: FLOOR_USD,
    vaults,
    belowFloor: below,
    discovery: {
      block: Number(head),
      contracts: found.contracts,
      vaults: found.picks.size,
      unlisted,
    },
    apiFetchedAt: apiOk ? fetchedAt : (o.prev?.apiFetchedAt ?? o.prev?.fetchedAt ?? null),
  } satisfies NestSnapshot);
  if (!parsed.success)
    throw new Error(
      `nest: snapshot failed validation: ${JSON.stringify(parsed.error.issues.slice(0, 3))}`,
    );
  if (parsed.data.vaults.length === 0) throw new Error('nest: no vault in scope');
  return parsed.data;
}
