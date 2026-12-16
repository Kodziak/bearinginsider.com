import {
  DAY_MS,
  PARETO_READ_FIELDS,
  PARETO_USD_FEEDS,
  PARETO_VAULTS,
  PARETO_VAULTS_SOURCE,
  blockAtOrBefore,
  paretoSnapshotSchema,
  toParetoVault,
  toUnits,
  utcDayStart,
  type ParetoReads,
  type ParetoSnapshot,
  type ParetoVault,
  type ParetoVaultConfig,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { chainConfig } from '@bearing/chains';
import { desc, eq } from 'drizzle-orm';
import { parseAbi } from 'viem';
import { logger } from '../logger';
import { rpcPool, type RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';
import { multicallAt } from './onchain-vaults';

/**
 * Pareto credit vaults (pareto.credit), read from the chain only: no Pareto API, site or subgraph.
 * One snapshot an hour. Every vault is read at one pinned (finalized) Ethereum block in a single
 * multicall, together with the Chainlink USDC/USD and BTC/USD feeds that price the deposit asset;
 * a call that reverts leaves that one field null (the Bastion vault runs an older implementation
 * with no managementFee or isBBDepositEnabled) and never loses the others.
 *
 * The vault list is config (packages/core/src/pareto.ts): Pareto publishes its addresses in its
 * docs and no on-chain factory lists them. Vaults under the floor are counted, not listed.
 *
 * History: the share price (tranchePrice of the AA token) and the vault value at the last block of
 * each UTC day, through archive RPCs, kept in the snapshot itself (no table). The price moves at
 * epoch stops, 6 to 31 days apart, so 120 days are kept. Backfill goes newest day first, a few
 * days per run, and resumes from what the previous snapshot holds; while days are missing the
 * pipeline runs again after 10 minutes. A day on which the contract does not exist yet is a gap
 * and is not tried again.
 */
const HOUR = 3_600_000;
const MIN_AGE_MS = HOUR - 5 * 60_000;
export const HISTORY_DAYS = 120;
const KEEP_DAYS = 125;
const BACKFILL_DAYS_PER_RUN = 10;
const FLOOR_USD = 100_000;
const CHAIN_ID = 1;

const vaultAbi = parseAbi([
  'function getContractValue() view returns (uint256)',
  'function tranchePrice(address) view returns (uint256)',
  'function getApr(address) view returns (uint256)',
  'function isEpochRunning() view returns (bool)',
  'function epochEndDate() view returns (uint256)',
  'function epochDuration() view returns (uint256)',
  'function bufferPeriod() view returns (uint256)',
  'function paused() view returns (bool)',
  'function defaulted() view returns (bool)',
  'function fee() view returns (uint256)',
  'function managementFee() view returns (uint256)',
  'function limit() view returns (uint256)',
  'function keyring() view returns (address)',
  'function keyringPolicyId() view returns (uint256)',
  'function allowAAWithdrawRequest() view returns (bool)',
  'function isDepositDuringEpochDisabled() view returns (bool)',
  'function allowInstantWithdraw() view returns (bool)',
  'function disableInstantWithdraw() view returns (bool)',
  'function instantWithdrawAprDelta() view returns (uint256)',
  'function isBBDepositEnabled() view returns (bool)',
  'function lastEpochApr() view returns (uint256)',
  'function lastEpochInterest() view returns (uint256)',
  'function expectedEpochInterest() view returns (uint256)',
]);
const strategyAbi = parseAbi([
  'function unscaledApr() view returns (uint256)',
  'function borrower() view returns (address)',
]);
const erc20Abi = parseAbi(['function totalSupply() view returns (uint256)']);
const feedAbi = parseAbi([
  'function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
  'function decimals() view returns (uint8)',
  'function description() view returns (string)',
]);

type Hex = `0x${string}`;
type Call = {
  address: Hex;
  abi: readonly unknown[];
  functionName: string;
  args?: readonly unknown[];
};
type Res = { status: 'success'; result: unknown } | { status: 'failure'; error: unknown };

const FEEDS = Object.entries(PARETO_USD_FEEDS) as [
  keyof typeof PARETO_USD_FEEDS,
  (typeof PARETO_USD_FEEDS)[keyof typeof PARETO_USD_FEEDS],
][];

/** The calls of one vault at the head, by the ParetoReads field they fill. */
export function headCalls(c: ParetoVaultConfig): Record<(typeof PARETO_READ_FIELDS)[number], Call> {
  const v = (functionName: string, args?: readonly unknown[]): Call => ({
    address: c.vault,
    abi: vaultAbi,
    functionName,
    ...(args ? { args } : {}),
  });
  return {
    contractValue: v('getContractValue'),
    tranchePrice: v('tranchePrice', [c.aa]),
    aaSupply: { address: c.aa, abi: erc20Abi, functionName: 'totalSupply' },
    bbSupply: { address: c.bb, abi: erc20Abi, functionName: 'totalSupply' },
    bbDepositEnabled: v('isBBDepositEnabled'),
    apr: v('getApr', [c.aa]),
    unscaledApr: { address: c.strategy, abi: strategyAbi, functionName: 'unscaledApr' },
    lastEpochApr: v('lastEpochApr'),
    lastEpochInterest: v('lastEpochInterest'),
    expectedEpochInterest: v('expectedEpochInterest'),
    isEpochRunning: v('isEpochRunning'),
    epochEndDate: v('epochEndDate'),
    epochDuration: v('epochDuration'),
    bufferPeriod: v('bufferPeriod'),
    paused: v('paused'),
    defaulted: v('defaulted'),
    fee: v('fee'),
    managementFee: v('managementFee'),
    limit: v('limit'),
    keyring: v('keyring'),
    keyringPolicyId: v('keyringPolicyId'),
    allowAAWithdrawRequest: v('allowAAWithdrawRequest'),
    isDepositDuringEpochDisabled: v('isDepositDuringEpochDisabled'),
    allowInstantWithdraw: v('allowInstantWithdraw'),
    disableInstantWithdraw: v('disableInstantWithdraw'),
    instantWithdrawAprDelta: v('instantWithdrawAprDelta'),
    borrower: { address: c.strategy, abi: strategyAbi, functionName: 'borrower' },
  };
}

/** What a day's history needs: the value of the vault and the AA price. */
function historyCalls(c: ParetoVaultConfig): Record<string, Call> {
  return {
    contractValue: { address: c.vault, abi: vaultAbi, functionName: 'getContractValue' },
    tranchePrice: { address: c.vault, abi: vaultAbi, functionName: 'tranchePrice', args: [c.aa] },
  };
}

export const feedCalls = (): Record<string, Call> =>
  Object.fromEntries(
    FEEDS.flatMap(([k, f]) => [
      [`${k}:round`, { address: f.feed, abi: feedAbi, functionName: 'latestRoundData' } as Call],
      [`${k}:dec`, { address: f.feed, abi: feedAbi, functionName: 'decimals' } as Call],
    ]),
  );

const ok = (r: Res | undefined) => (r?.status === 'success' ? r.result : undefined);

/** Feed answers of one multicall: USD per unit and the time the feed set it. */
function feedPrices(
  row: Record<string, Res> | undefined,
): Partial<Record<keyof typeof PARETO_USD_FEEDS, { price: number; at: number }>> {
  const out: Partial<Record<keyof typeof PARETO_USD_FEEDS, { price: number; at: number }>> = {};
  for (const [k] of FEEDS) {
    const round = ok(row?.[`${k}:round`]) as
      readonly [bigint, bigint, bigint, bigint, bigint] | undefined;
    const dec = ok(row?.[`${k}:dec`]) as number | undefined;
    if (round && dec !== undefined && round[1] > 0n)
      out[k] = { price: toUnits(round[1], Number(dec)), at: Number(round[3]) * 1000 };
  }
  return out;
}

/** Decode one vault's head answers to ParetoReads: bigints as decimal strings, null where a call failed. */
export function readsFrom(row: Record<string, Res> | undefined): ParetoReads {
  const out: Record<string, string | boolean | null> = {};
  for (const f of PARETO_READ_FIELDS) {
    const v = ok(row?.[f]);
    out[f] =
      v === undefined ? null : typeof v === 'bigint' ? v.toString() : (v as string | boolean);
  }
  return out as unknown as ParetoReads;
}

const dayOf = (t: number) => utcDayStart(t) + DAY_MS;

export interface CollectOptions {
  pool: RpcPool;
  prev: ParetoSnapshot | null;
  log: (msg: string) => void;
  now?: number;
  backfillDaysPerRun?: number;
  vaults?: ParetoVaultConfig[];
}

/** One run: the head read, then a paced slice of the daily backfill. Throws only when the head fails. */
export async function collectParetoSnapshot(
  o: CollectOptions,
): Promise<{ snapshot: ParetoSnapshot; pendingDays: number }> {
  const now = o.now ?? Date.now();
  const configs = o.vaults ?? PARETO_VAULTS;
  const errors: string[] = [];
  const { pool } = o;

  let pinned = await pool.call('any', (c) => c.getBlock({ blockTag: 'finalized' }));
  // A finalized block over an hour old means finality is stalled: read 64 below the head instead.
  if (now - Number(pinned.timestamp) * 1000 > HOUR) {
    const latest = await pool.call('any', (c) => c.getBlockNumber());
    pinned = await pool.call('archive', (c) => c.getBlock({ blockNumber: latest - 64n }));
    errors.push('finalized block older than an hour; read 64 below the head');
  }
  const blockMs = Number(pinned.timestamp) * 1000;
  const head = await multicallAt(
    pool,
    pinned.number,
    new Map<string, Record<string, Call>>([
      ...configs.map((c) => [c.key, headCalls(c)] as const),
      ['__feeds', feedCalls()],
    ]),
  );
  const feeds = feedPrices(head.get('__feeds'));
  const usdOf = (c: ParetoVaultConfig) => {
    const f = feeds[c.asset.feed];
    if (!f) {
      errors.push(`${PARETO_USD_FEEDS[c.asset.feed].description}: feed not read`);
      return null;
    }
    return {
      price: f.price,
      at: new Date(f.at).toISOString(),
      source: `Chainlink ${PARETO_USD_FEEDS[c.asset.feed].description} on Ethereum${
        c.asset.symbol === 'WBTC' ? ' (the BTC reference price, not WBTC’s own market)' : ''
      }`,
    };
  };

  // Which vaults are over the floor, from the head read.
  const heads = configs.map((c) => {
    const reads = readsFrom(head.get(c.key));
    return { c, reads, usd: usdOf(c) };
  });
  const sizeUsd = (h: (typeof heads)[number]) =>
    h.reads.contractValue === null || !h.usd
      ? null
      : toUnits(BigInt(h.reads.contractValue), h.c.asset.decimals) * h.usd.price;
  const listed = heads.filter((h) => (sizeUsd(h) ?? Infinity) >= FLOOR_USD);
  const below = heads.filter((h) => !listed.includes(h));

  // Daily history of the listed vaults, newest missing day first.
  const prevOf = new Map<string, ParetoVault>((o.prev?.vaults ?? []).map((v) => [v.key, v]));
  const window = Array.from({ length: HISTORY_DAYS + 1 }, (_, i) => utcDayStart(now) - i * DAY_MS);
  const need = new Map<number, ParetoVaultConfig[]>();
  for (const { c } of listed) {
    const prev = prevOf.get(c.key);
    const have = new Set((prev?.history ?? []).map(([t]) => dayOf(t)));
    const gaps = new Set(prev?.historyGaps ?? []);
    for (const d of window)
      if (!have.has(d) && !gaps.has(d)) need.set(d, [...(need.get(d) ?? []), c]);
  }
  const todo = [...need.keys()].toSorted((a, b) => b - a);
  const perRun = o.backfillDaysPerRun ?? BACKFILL_DAYS_PER_RUN;
  let pendingDays = Math.max(0, todo.length - perRun);
  const newPrice = new Map<string, [number, number][]>();
  const newTvl = new Map<string, [number, number][]>();
  const newGaps = new Map<string, number[]>();
  const blockTimeSec = chainConfig(CHAIN_ID).blockTimeSec;
  const stamps = new Map<number, number>();
  const ts = async (n: number) => {
    const hit = stamps.get(n);
    if (hit !== undefined) return hit;
    const t = Number(
      (await pool.call('archive', (c) => c.getBlock({ blockNumber: BigInt(n) }))).timestamp,
    );
    stamps.set(n, t);
    return t;
  };
  let hi = { number: Number(pinned.number), timestamp: Number(pinned.timestamp) };
  for (const day of todo.slice(0, perRun)) {
    const target = day / 1000;
    try {
      if (hi.timestamp <= target) continue; // that midnight is not finalized yet
      let back = Math.ceil(((hi.timestamp - target) / blockTimeSec) * 1.2) + 10;
      let lo = { number: Math.max(1, hi.number - back), timestamp: 0 };
      lo.timestamp = await ts(lo.number);
      while (lo.timestamp > target && lo.number > 1) {
        back *= 2;
        lo = { number: Math.max(1, hi.number - back), timestamp: 0 };
        lo.timestamp = await ts(lo.number);
      }
      const { block } = await blockAtOrBefore(target, { timestampOf: ts, lo, hi, blockTimeSec });
      const at = (await ts(block)) * 1000;
      const cs = need.get(day)!;
      const res = await multicallAt(
        pool,
        BigInt(block),
        new Map<string, Record<string, Call>>([
          ...cs.map((c) => [c.key, historyCalls(c)] as const),
          ['__feeds', feedCalls()],
        ]),
      );
      const dayFeeds = feedPrices(res.get('__feeds'));
      for (const c of cs) {
        const row = res.get(c.key);
        const price = ok(row?.tranchePrice) as bigint | undefined;
        const value = ok(row?.contractValue) as bigint | undefined;
        if (price === undefined || value === undefined || price === 0n) {
          // No contract at that block: the vault did not exist on that day.
          newGaps.set(c.key, [...(newGaps.get(c.key) ?? []), day]);
          continue;
        }
        newPrice.set(c.key, [
          ...(newPrice.get(c.key) ?? []),
          [at, toUnits(price, c.asset.decimals)],
        ]);
        const f = dayFeeds[c.asset.feed];
        if (f)
          newTvl.set(c.key, [
            ...(newTvl.get(c.key) ?? []),
            [at, toUnits(value, c.asset.decimals) * f.price],
          ]);
      }
      hi = { number: block + 1, timestamp: target + 1 };
    } catch (err) {
      o.log(
        `history ${new Date(day).toISOString().slice(0, 10)} failed: ${String(err).slice(0, 160)}`,
      );
      pendingDays += 1;
    }
  }

  const keepFrom = now - (KEEP_DAYS + 1) * DAY_MS;
  const merge = (have: [number, number][], add: [number, number][]) => {
    const byDay = new Map<number, [number, number]>();
    for (const p of [...have, ...add]) if (p[0] >= keepFrom && p[1] > 0) byDay.set(dayOf(p[0]), p);
    return [...byDay.values()].toSorted((a, b) => a[0] - b[0]);
  };

  const vaults = listed.map(({ c, reads, usd }) => {
    const prev = prevOf.get(c.key);
    const gaps = [...new Set([...(prev?.historyGaps ?? []), ...(newGaps.get(c.key) ?? [])])]
      .filter((d) => d >= keepFrom)
      .toSorted((a, b) => a - b);
    return toParetoVault(
      c,
      reads,
      { block: Number(pinned.number), blockAt: new Date(blockMs).toISOString() },
      usd,
      {
        history: merge(prev?.history ?? [], newPrice.get(c.key) ?? []),
        tvlHistory: merge(prev?.tvlHistory ?? [], newTvl.get(c.key) ?? []),
        gaps,
      },
    );
  });
  for (const v of vaults) if (v.tvlAsset === null) errors.push(`${v.key}: getContractValue failed`);
  const snapshot = paretoSnapshotSchema.parse({
    fetchedAt: new Date(now).toISOString(),
    listed: configs.length,
    floorUsd: FLOOR_USD,
    vaults,
    belowFloor: {
      vaults: below.length,
      tvlUsd: below.reduce((s, h) => s + (sizeUsd(h) ?? 0), 0),
    },
    pendingDays,
    errors,
  } satisfies ParetoSnapshot);
  return { snapshot, pendingDays };
}

export class ParetoVaultsPipeline extends Pipeline {
  readonly name = 'pareto-vaults';
  readonly intervalMs = 15 * 60_000;
  private pending = 0;

  constructor(
    deps: PipelineDeps,
    private readonly pool: RpcPool,
  ) {
    super(deps);
  }

  override nextDelayMs(): number {
    return this.pending > 0 ? 10 * 60_000 : this.intervalMs;
  }

  async poll(): Promise<void> {
    if (this.pending === 0 && (await this.snapshotAgeMs(PARETO_VAULTS_SOURCE)) < MIN_AGE_MS) return;
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, PARETO_VAULTS_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const parsed = row ? paretoSnapshotSchema.safeParse(row.payload) : null;
    const { snapshot, pendingDays } = await collectParetoSnapshot({
      pool: this.pool,
      prev: parsed?.success ? parsed.data : null,
      log: (m) => this.logger.warn({ pipeline: this.name }, m),
    });
    this.pending = pendingDays;
    await this.db
      .insert(apiSnapshots)
      .values({ source: PARETO_VAULTS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      {
        pipeline: this.name,
        vaults: snapshot.vaults.length,
        belowFloor: snapshot.belowFloor.vaults,
        pendingDays,
        errors: snapshot.errors.length,
      },
      'snapshot stored',
    );
  }
}

/**
 * Dry run, no database: `bun apps/indexer/src/pipelines/pareto-vaults.ts [out.json]`. Resumes from
 * the output file when it exists, so repeated runs complete the backfill (BACKFILL_DAYS sets the
 * days per run).
 */
if (import.meta.main) {
  const out = process.argv[2] ?? '/tmp/pareto-vaults.json';
  const file = Bun.file(out);
  const prev = (await file.exists())
    ? (paretoSnapshotSchema.safeParse(await file.json()).data ?? null)
    : null;
  const { snapshot, pendingDays } = await collectParetoSnapshot({
    pool: rpcPool(CHAIN_ID, logger),
    prev,
    log: (m) => console.error('warn:', m),
    backfillDaysPerRun: Number(process.env.BACKFILL_DAYS ?? BACKFILL_DAYS_PER_RUN),
  });
  await Bun.write(out, JSON.stringify(snapshot, null, 2) + '\n');
  console.error(
    `wrote ${out}: ${snapshot.vaults.length} vaults, below floor ${snapshot.belowFloor.vaults}, pending days ${pendingDays}, errors ${snapshot.errors.length}`,
  );
}
