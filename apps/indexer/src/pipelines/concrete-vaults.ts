import {
  CONCRETE_CHECKED_AT,
  CONCRETE_FLOOR_USD,
  CONCRETE_AAVE_ORACLE,
  CONCRETE_USD_FEEDS,
  CONCRETE_VAULTS,
  CONCRETE_VAULTS_SOURCE,
  DAY_MS,
  STABLE_CHAIN_ID,
  blockAtOrBefore,
  concreteSnapshotSchema,
  hasHookStep,
  toConcreteVault,
  toUnits,
  utcDayStart,
  type ConcreteReads,
  type ConcreteSnapshot,
  type ConcreteVault,
  type ConcreteVaultConfig,
  type FallbackPrice,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { chainConfig } from '@bearing/chains';
import { desc, eq } from 'drizzle-orm';
import {
  createPublicClient,
  defineChain,
  encodeFunctionData,
  http,
  parseAbi,
  type PublicClient,
} from 'viem';
import { logger } from '../logger';
import { rpcPool, type RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';
import { loadFallbackPrices } from './morpho-prices';
import { multicallAt } from './onchain-vaults';

/**
 * Concrete Earn V2 vaults (concrete.xyz), read from the chain only: no Concrete API, app or
 * subgraph. One snapshot an hour. Each chain is read at one pinned (finalized) block in
 * multicalls; a call that reverts leaves that one field null (the v4 and v5 implementations have
 * no hooks or pause getter, and a vault whose strategy accounting expired reverts on
 * `totalAssets()`), and never loses the others.
 *
 * The vault list is config (packages/core/src/concrete.ts). Chains: Ethereum and Arbitrum through
 * the shared RPC pools, and Stable (chain id 988), which is not one of the indexed chains: its
 * own documented public RPC (rpc.stable.xyz) is used through a client of this pipeline. That RPC
 * keeps no old state, so Stable has no archive history: one share-price point per run is kept
 * from the first run on (`historyKind: 'recorded'`).
 *
 * Access: besides the getters, the pipeline calls the deposit hook's `preDeposit` as the vault for
 * an address on no list (a read-only eth_call at the pinned block) and dry-runs a whole deposit
 * from that address, and records the reverts. Nothing is sent.
 *
 * History (Ethereum, Arbitrum): the share price and the vault's total at the last block of each
 * UTC day through archive RPCs, kept in the snapshot itself (no table). Prices of several vaults
 * move in steps, so 120 days are kept. Backfill goes newest day first, a few days per run, and
 * resumes from what the previous snapshot holds; while days are missing the pipeline runs again
 * after 10 minutes. A day on which the contract does not exist yet is a gap, not tried again.
 */
const HOUR = 3_600_000;
const MIN_AGE_MS = HOUR - 5 * 60_000;
export const HISTORY_DAYS = 120;
const KEEP_DAYS = 125;
const BACKFILL_DAYS_PER_RUN = 8;
const ARCHIVE_CHAINS = new Set([1, 42161]);
/** An address on no list and with no balance: used only as the caller of read-only simulations. */
const NOBODY = '0x1111111111111111111111111111111111111111' as const;
const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11' as const;

const vaultAbi = parseAbi([
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function totalAssets() view returns (uint256)',
  'function cachedTotalAssets() view returns (uint256)',
  'function totalSupply() view returns (uint256)',
  'function convertToAssets(uint256) view returns (uint256)',
  'function paused() view returns (bool)',
  'function version() view returns (uint64)',
  'function isQueueActive() view returns (bool)',
  'function latestEpochID() view returns (uint256)',
  'function getEpochState(uint256) view returns (uint8)',
  'function totalRequestedSharesForCurrentEpochs() view returns (uint256, uint256, uint256)',
  'function getFeeConfig() view returns (uint16, address, uint32, uint16, address)',
  'function getHooks() view returns ((address target, uint96 flags))',
  'function getDepositLimits() view returns (uint256, uint256)',
  'function getWithdrawLimits() view returns (uint256, uint256)',
  'function getStrategies() view returns (address[])',
  'function deposit(uint256, address) returns (uint256)',
]);
const strategyAbi = parseAbi([
  'function getLastUpdatedTimestamp() view returns (uint64)',
  'function getAccountingValidityPeriod() view returns (uint64)',
  'function getMaxAccountingChangeThreshold() view returns (uint64)',
  'function getCooldownPeriod() view returns (uint64)',
  'function getNextAccountingNonce() view returns (uint256)',
]);
const allocatedAbi = parseAbi([
  'function getStrategyData(address) view returns ((uint8 status, uint120 allocated))',
]);
const hookAbi = parseAbi([
  'function depositLockDuration() view returns (uint64)',
  'function earlyUnlockEnabled() view returns (bool)',
  'function preDeposit(address sender, uint256 assets, uint256 shares, address receiver, uint256 totalAssets)',
]);
const feedAbi = parseAbi([
  'function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
  'function decimals() view returns (uint8)',
]);

type Hex = `0x${string}`;
type Call = {
  address: Hex;
  abi: readonly unknown[];
  functionName: string;
  args?: readonly unknown[];
};
type Res = { status: 'success'; result: unknown } | { status: 'failure'; error: unknown };

const aaveAbi = parseAbi(['function getAssetPrice(address asset) view returns (uint256)']);
/** Assets priced by the Aave oracle, by address. */
const AAVE_PRICED = [
  ...new Set(
    CONCRETE_VAULTS.filter((c) => c.asset.usd.kind === 'aave').map((c) => c.asset.address),
  ),
];

const FEEDS = Object.entries(CONCRETE_USD_FEEDS) as [
  keyof typeof CONCRETE_USD_FEEDS,
  (typeof CONCRETE_USD_FEEDS)[keyof typeof CONCRETE_USD_FEEDS],
][];

const probe = (c: ConcreteVaultConfig) => 10n ** BigInt(c.asset.decimals + 6);
const v = (c: ConcreteVaultConfig, functionName: string, args?: readonly unknown[]): Call => ({
  address: c.address,
  abi: vaultAbi,
  functionName,
  ...(args ? { args } : {}),
});

/** Phase 1: what every vault answers, by field. */
export function headCalls(c: ConcreteVaultConfig): Record<string, Call> {
  return {
    name: v(c, 'name'),
    symbol: v(c, 'symbol'),
    totalAssets: v(c, 'totalAssets'),
    cachedTotalAssets: v(c, 'cachedTotalAssets'),
    totalSupply: v(c, 'totalSupply'),
    price: v(c, 'convertToAssets', [probe(c)]),
    paused: v(c, 'paused'),
    version: v(c, 'version'),
    isQueueActive: v(c, 'isQueueActive'),
    latestEpochID: v(c, 'latestEpochID'),
    requestedShares: v(c, 'totalRequestedSharesForCurrentEpochs'),
    feeConfig: v(c, 'getFeeConfig'),
    hooks: v(c, 'getHooks'),
    depositLimits: v(c, 'getDepositLimits'),
    withdrawLimits: v(c, 'getWithdrawLimits'),
    strategies: v(c, 'getStrategies'),
  };
}

function historyCalls(c: ConcreteVaultConfig): Record<string, Call> {
  return { price: v(c, 'convertToAssets', [probe(c)]), totalAssets: v(c, 'totalAssets') };
}

const feedCalls = (): Record<string, Call> =>
  Object.fromEntries([
    ...AAVE_PRICED.map((a): [string, Call] => [
      a,
      { address: CONCRETE_AAVE_ORACLE, abi: aaveAbi, functionName: 'getAssetPrice', args: [a] },
    ]),
    ...FEEDS.flatMap(([k, f]) => [
      [`${k}:round`, { address: f.feed, abi: feedAbi, functionName: 'latestRoundData' } as Call],
      [`${k}:dec`, { address: f.feed, abi: feedAbi, functionName: 'decimals' } as Call],
    ]),
  ]);

const ok = (r: Res | undefined) => (r?.status === 'success' ? r.result : undefined);
const str = (x: unknown) => (x === undefined ? null : (x as bigint | number).toString());

function feedPrices(row: Record<string, Res> | undefined) {
  const out: Partial<Record<keyof typeof CONCRETE_USD_FEEDS, { price: number; at: number }>> = {};
  const aave = new Map<string, number>();
  for (const a of AAVE_PRICED) {
    const price = ok(row?.[a]) as bigint | undefined;
    if (price) aave.set(a, toUnits(price, 8));
  }
  for (const [k] of FEEDS) {
    const round = ok(row?.[`${k}:round`]) as
      readonly [bigint, bigint, bigint, bigint, bigint] | undefined;
    const dec = ok(row?.[`${k}:dec`]) as number | undefined;
    if (round && dec !== undefined && round[1] > 0n)
      out[k] = { price: toUnits(round[1], Number(dec)), at: Number(round[3]) * 1000 };
  }
  return { chainlink: out, aave };
}

/** The revert data of a failed eth_call: the hex, '0x' for an empty revert, undefined when the call did not reach the contract. */
export function revertDataOf(err: unknown): string | undefined {
  const e = err as { walk?: (fn: (x: unknown) => boolean) => unknown };
  const hit = e.walk?.((x) => typeof (x as { data?: unknown })?.data === 'string') as
    { data: string } | undefined;
  return hit?.data;
}

/** A read-only simulation: null when it passed, the revert data when it reverted, undefined when it could not be run. */
async function simulate(
  pool: Pick<RpcPool, 'call'>,
  block: bigint,
  tx: { to: Hex; data: Hex; from: Hex },
): Promise<string | null | undefined> {
  try {
    // A revert is an answer, not a failure of the endpoint: return it so the pool does not retry
    // the same call on every endpoint.
    const r = await pool.call('any', async (c: PublicClient) => {
      try {
        await c.call({ account: tx.from, to: tx.to, data: tx.data, blockNumber: block });
        return { reverted: null as string | null };
      } catch (err) {
        const data = revertDataOf(err);
        if (data === undefined) throw err;
        return { reverted: data };
      }
    });
    return r.reverted;
  } catch {
    return undefined;
  }
}

/** Stable is not an indexed chain: a client over its documented public RPC, shaped like the pool. */
export function stablePool(): Pick<RpcPool, 'call'> & { hasArchive: boolean } {
  const chain = defineChain({
    id: STABLE_CHAIN_ID,
    name: 'Stable',
    nativeCurrency: { name: 'USDT0', symbol: 'USDT0', decimals: 18 },
    rpcUrls: { default: { http: ['https://rpc.stable.xyz'] } },
    contracts: { multicall3: { address: MULTICALL3 } },
  });
  const client = createPublicClient({
    chain,
    transport: http('https://rpc.stable.xyz', { retryCount: 2, timeout: 20_000 }),
  });
  return {
    hasArchive: false,
    call: async (_role: unknown, fn: (c: PublicClient) => Promise<unknown>) =>
      fn(client as unknown as PublicClient),
  } as never;
}

const dayOf = (t: number) => utcDayStart(t) + DAY_MS;
const sel4 = (data: string | null | undefined) =>
  data === null || data === undefined ? data : data.slice(0, 10);

export interface CollectOptions {
  pools: Map<number, Pick<RpcPool, 'call'>>;
  prev: ConcreteSnapshot | null;
  fallback: ReadonlyMap<string, FallbackPrice>;
  log: (msg: string) => void;
  now?: number;
  backfillDaysPerRun?: number;
  vaults?: ConcreteVaultConfig[];
}

interface ChainRead {
  pinned: { number: bigint; timestamp: bigint };
  reads: Map<string, ConcreteReads>;
}

async function readChain(
  chainId: number,
  pool: Pick<RpcPool, 'call'>,
  configs: ConcreteVaultConfig[],
  now: number,
  errors: string[],
  withFeeds: boolean,
): Promise<ChainRead & { feeds: ReturnType<typeof feedPrices> }> {
  let pinned = (await pool.call('any', (c: PublicClient) =>
    c.getBlock({ blockTag: 'finalized' }),
  )) as {
    number: bigint;
    timestamp: bigint;
  };
  if (now - Number(pinned.timestamp) * 1000 > HOUR) {
    const latest = (await pool.call('any', (c: PublicClient) => c.getBlockNumber())) as bigint;
    pinned = (await pool.call('any', (c: PublicClient) =>
      c.getBlock({ blockNumber: latest - 64n }),
    )) as typeof pinned;
    errors.push(`chain ${chainId}: finalized block older than an hour; read 64 below the head`);
  }
  const block = pinned.number;
  const calls = new Map<string, Record<string, Call>>(
    configs.map((c) => [c.key, headCalls(c)] as const),
  );
  if (withFeeds) calls.set('__feeds', feedCalls());
  const head = await multicallAt(pool as RpcPool, block, calls);

  // Phase 2: strategies' accounting and the hooks' own getters.
  const stratOf = new Map<string, Hex[]>();
  const calls2 = new Map<string, Record<string, Call>>();
  for (const c of configs) {
    const row = head.get(c.key);
    const strategies = ((ok(row?.strategies) as readonly Hex[] | undefined) ?? []).slice(0, 4);
    stratOf.set(c.key, [...strategies]);
    const f: Record<string, Call> = {};
    strategies.forEach((s, i) => {
      f[`s${i}:data`] = {
        address: c.address,
        abi: allocatedAbi,
        functionName: 'getStrategyData',
        args: [s],
      };
      for (const [k, fn] of [
        ['last', 'getLastUpdatedTimestamp'],
        ['validity', 'getAccountingValidityPeriod'],
        ['max', 'getMaxAccountingChangeThreshold'],
        ['cool', 'getCooldownPeriod'],
        ['nonce', 'getNextAccountingNonce'],
      ] as const)
        f[`s${i}:${k}`] = { address: s, abi: strategyAbi, functionName: fn };
    });
    const hooks = ok(row?.hooks) as { target: Hex; flags: bigint } | undefined;
    if (hooks && hooks.target !== '0x0000000000000000000000000000000000000000') {
      f.lock = { address: hooks.target, abi: hookAbi, functionName: 'depositLockDuration' };
      f.early = { address: hooks.target, abi: hookAbi, functionName: 'earlyUnlockEnabled' };
    }
    calls2.set(c.key, f);
  }
  const second = await multicallAt(pool as RpcPool, block, calls2);

  const reads = new Map<string, ConcreteReads>();
  for (const c of configs) {
    const row = head.get(c.key);
    const r2 = second.get(c.key) ?? {};
    const hooks = ok(row?.hooks) as { target: Hex; flags: bigint } | undefined;
    const dl = ok(row?.depositLimits) as readonly [bigint, bigint] | undefined;
    const wl = ok(row?.withdrawLimits) as readonly [bigint, bigint] | undefined;
    const fee = ok(row?.feeConfig) as readonly [number, string, number, number, string] | undefined;
    const requested = ok(row?.requestedShares) as readonly [bigint, bigint, bigint] | undefined;
    const epoch = ok(row?.latestEpochID) as bigint | undefined;
    const taFail = row?.totalAssets?.status === 'failure' ? row.totalAssets.error : null;

    // The latest epoch's state is one more call, only for vaults with an epoch.
    let epochState: number | null = null;
    if (epoch !== undefined) {
      try {
        epochState = Number(
          (await pool.call('any', (cl: PublicClient) =>
            cl.readContract({
              address: c.address,
              abi: vaultAbi,
              functionName: 'getEpochState',
              args: [epoch],
              blockNumber: block,
            }),
          )) as number,
        );
      } catch {
        epochState = null;
      }
    }

    // Access probes. The hook is called as the vault, for an address on no list.
    const min = dl ? dl[1] : 0n;
    const amount = min > 0n ? min : 10n ** BigInt(Math.max(0, c.asset.decimals - 2));
    let hookRevert: string | null | undefined;
    if (
      hooks &&
      hooks.target !== '0x0000000000000000000000000000000000000000' &&
      hasHookStep(hooks.flags, 'preDeposit')
    )
      hookRevert = await simulate(pool, block, {
        from: c.address,
        to: hooks.target,
        data: encodeFunctionData({
          abi: hookAbi,
          functionName: 'preDeposit',
          args: [NOBODY, amount, amount, NOBODY, (ok(row?.cachedTotalAssets) as bigint) ?? 0n],
        }),
      });
    const depositRevert = await simulate(pool, block, {
      from: NOBODY,
      to: c.address,
      data: encodeFunctionData({ abi: vaultAbi, functionName: 'deposit', args: [amount, NOBODY] }),
    });

    const implSlot = (await pool
      .call('any', (cl: PublicClient) =>
        cl.getStorageAt({
          address: c.address,
          slot: '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc',
          blockNumber: block,
        }),
      )
      .catch(() => undefined)) as string | undefined;
    const implementation =
      implSlot && /^0x0{24}[0-9a-f]{40}$/.test(implSlot) && !/^0x0+$/.test(implSlot)
        ? `0x${implSlot.slice(26)}`
        : null;

    const strategies = (stratOf.get(c.key) ?? []).map((s, i) => {
      const data = ok(r2[`s${i}:data`]) as { allocated: bigint } | undefined;
      return {
        address: s,
        allocated: data ? data.allocated.toString() : null,
        lastUpdate: str(ok(r2[`s${i}:last`])),
        validity: str(ok(r2[`s${i}:validity`])),
        maxChange: str(ok(r2[`s${i}:max`])),
        cooldown: str(ok(r2[`s${i}:cool`])),
        nonce: str(ok(r2[`s${i}:nonce`])),
      };
    });
    reads.set(c.key, {
      name: (ok(row?.name) as string | undefined) ?? null,
      symbol: (ok(row?.symbol) as string | undefined) ?? null,
      totalAssets: str(ok(row?.totalAssets)),
      totalAssetsRevert: taFail ? (revertDataOf(taFail)?.slice(0, 10) ?? null) : null,
      cachedTotalAssets: str(ok(row?.cachedTotalAssets)),
      totalSupply: str(ok(row?.totalSupply)),
      price: str(ok(row?.price)),
      paused: (ok(row?.paused) as boolean | undefined) ?? null,
      version: str(ok(row?.version)),
      isQueueActive: (ok(row?.isQueueActive) as boolean | undefined) ?? null,
      latestEpochID: str(epoch),
      epochState,
      requestedShares: requested ? requested[0].toString() : null,
      feeConfig: fee ? { management: Number(fee[0]), performance: Number(fee[3]) } : null,
      hooks: hooks ? { target: hooks.target, flags: hooks.flags.toString() } : null,
      depositLimits: dl ? { max: dl[0].toString(), min: dl[1].toString() } : null,
      withdrawLimits: wl ? { max: wl[0].toString(), min: wl[1].toString() } : null,
      implementation,
      hookLockSeconds: str(ok(r2.lock)),
      hookEarlyUnlock: (ok(r2.early) as boolean | undefined) ?? null,
      hookRevert: sel4(hookRevert),
      depositRevert: sel4(depositRevert),
      strategies,
    });
  }
  return { pinned, reads, feeds: feedPrices(head.get('__feeds')) };
}

/** One run: the head reads, then a paced slice of the daily backfill. Throws only when no chain reads. */
export async function collectConcreteSnapshot(
  o: CollectOptions,
): Promise<{ snapshot: ConcreteSnapshot; pendingDays: number }> {
  const now = o.now ?? Date.now();
  const configs = o.vaults ?? CONCRETE_VAULTS;
  const errors: string[] = [];
  const chains = [...new Set(configs.map((c) => c.chainId))].toSorted((a, b) =>
    a === 1 ? -1 : b === 1 ? 1 : a - b,
  );
  const prevOf = new Map<string, ConcreteVault>((o.prev?.vaults ?? []).map((x) => [x.key, x]));
  const read = new Map<number, ChainRead>();
  let feeds: ReturnType<typeof feedPrices> = { chainlink: {}, aave: new Map() };
  let feedsAt = 0;
  for (const chainId of chains) {
    const pool = o.pools.get(chainId);
    if (!pool) {
      errors.push(`chain ${chainId}: no RPC pool`);
      continue;
    }
    try {
      const r = await readChain(
        chainId,
        pool,
        configs.filter((c) => c.chainId === chainId),
        now,
        errors,
        chainId === 1,
      );
      read.set(chainId, r);
      if (chainId === 1) {
        feeds = r.feeds;
        feedsAt = Number(r.pinned.timestamp) * 1000;
      }
    } catch (err) {
      errors.push(`chain ${chainId}: head read failed: ${String(err).slice(0, 200)}`);
    }
  }
  if (read.size === 0) throw new Error(`concrete: no chain read (${errors.join('; ')})`);

  // A price that could not be read this run: the last one read, under its own time, for a day.
  const usdOf = (c: ConcreteVaultConfig) => {
    const read = readUsd(c);
    if (read || c.asset.usd.kind === 'none') return read;
    const last = o.prev?.vaults.find((p) => p.key === c.key)?.assetUsd;
    return last && now - Date.parse(last.at) < DAY_MS ? last : null;
  };
  const readUsd = (c: ConcreteVaultConfig) => {
    const u = c.asset.usd;
    if (u.kind === 'none') return null;
    if (u.kind === 'peg') {
      const f = o.fallback.get(`${c.chainId}:${c.asset.address.toLowerCase()}`);
      return f ? { price: f.price, at: f.at, source: f.source } : null;
    }
    if (u.kind === 'aave') {
      const price = feeds.aave.get(c.asset.address);
      if (price === undefined) {
        errors.push(`${c.asset.symbol}: Aave oracle price not read`);
        return null;
      }
      return {
        price,
        at: new Date(feedsAt).toISOString(),
        source: `the Aave v3 oracle on Ethereum (${CONCRETE_AAVE_ORACLE})`,
      };
    }
    const f = feeds.chainlink[u.feed];
    if (!f) {
      errors.push(`${CONCRETE_USD_FEEDS[u.feed].description}: feed not read`);
      return null;
    }
    return {
      price: f.price,
      at: new Date(f.at).toISOString(),
      source:
        `Chainlink ${CONCRETE_USD_FEEDS[u.feed].description} on Ethereum` +
        (c.chainId === 1 ? '' : `, applied to ${c.asset.symbol} on chain ${c.chainId}`) +
        (u.feed === 'BTC' ? ' (the BTC reference price, not WBTC’s own market)' : ''),
    };
  };

  // Daily history on archive chains: newest missing day first.
  const window = Array.from({ length: HISTORY_DAYS + 1 }, (_, i) => utcDayStart(now) - i * DAY_MS);
  const need = new Map<number, Map<number, ConcreteVaultConfig[]>>();
  for (const c of configs) {
    if (!ARCHIVE_CHAINS.has(c.chainId) || !read.has(c.chainId)) continue;
    const prev = prevOf.get(c.key);
    const have = new Set((prev?.history ?? []).map(([t]) => dayOf(t)));
    const gaps = new Set(prev?.historyGaps ?? []);
    const byDay = need.get(c.chainId) ?? new Map<number, ConcreteVaultConfig[]>();
    for (const d of window)
      if (!have.has(d) && !gaps.has(d)) byDay.set(d, [...(byDay.get(d) ?? []), c]);
    need.set(c.chainId, byDay);
  }
  const perRun = o.backfillDaysPerRun ?? BACKFILL_DAYS_PER_RUN;
  let pendingDays = 0;
  const newPrice = new Map<string, [number, number][]>();
  const newTvl = new Map<string, [number, number][]>();
  const newGaps = new Map<string, number[]>();
  for (const [chainId, byDay] of need) {
    const pool = o.pools.get(chainId)!;
    const pinned = read.get(chainId)!.pinned;
    const blockTimeSec = chainConfig(chainId).blockTimeSec;
    const todo = [...byDay.keys()].toSorted((a, b) => b - a);
    pendingDays += Math.max(0, todo.length - perRun);
    const stamps = new Map<number, number>();
    const ts = async (n: number) => {
      const hit = stamps.get(n);
      if (hit !== undefined) return hit;
      const t = Number(
        (
          (await pool.call('archive', (c: PublicClient) =>
            c.getBlock({ blockNumber: BigInt(n) }),
          )) as { timestamp: bigint }
        ).timestamp,
      );
      stamps.set(n, t);
      return t;
    };
    let hi = { number: Number(pinned.number), timestamp: Number(pinned.timestamp) };
    for (const day of todo.slice(0, perRun)) {
      const target = day / 1000;
      try {
        if (hi.timestamp <= target) continue;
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
        const cs = byDay.get(day)!;
        const res = await multicallAt(
          pool as RpcPool,
          BigInt(block),
          new Map(cs.map((c) => [c.key, historyCalls(c)] as const)),
        );
        for (const c of cs) {
          const row = res.get(c.key);
          const price = ok(row?.price) as bigint | undefined;
          if (price === undefined || price === 0n) {
            newGaps.set(c.key, [...(newGaps.get(c.key) ?? []), day]);
            continue;
          }
          newPrice.set(c.key, [
            ...(newPrice.get(c.key) ?? []),
            [at, toUnits(price, c.asset.decimals + 6)],
          ]);
          const ta = ok(row?.totalAssets) as bigint | undefined;
          if (ta !== undefined)
            newTvl.set(c.key, [...(newTvl.get(c.key) ?? []), [at, toUnits(ta, c.asset.decimals)]]);
        }
        hi = { number: block + 1, timestamp: target + 1 };
      } catch (err) {
        o.log(
          `chain ${chainId}: history ${new Date(day).toISOString().slice(0, 10)} failed: ${String(err).slice(0, 160)}`,
        );
        pendingDays += 1;
      }
    }
  }

  const keepFrom = now - (KEEP_DAYS + 1) * DAY_MS;
  const merge = (have: [number, number][], add: [number, number][]) => {
    const byDay = new Map<number, [number, number]>();
    for (const p of [...have, ...add]) if (p[0] >= keepFrom && p[1] > 0) byDay.set(dayOf(p[0]), p);
    return [...byDay.values()].toSorted((a, b) => a[0] - b[0]);
  };

  const vaults: ConcreteVault[] = [];
  for (const c of configs) {
    const chain = read.get(c.chainId);
    const reads = chain?.reads.get(c.key);
    const prev = prevOf.get(c.key);
    if (!chain || !reads) {
      // Chain not read this run: keep the previous reading rather than lose the vault.
      if (prev) vaults.push(prev);
      continue;
    }
    const blockMs = Number(chain.pinned.timestamp) * 1000;
    const archive = ARCHIVE_CHAINS.has(c.chainId);
    const gaps = [...new Set([...(prev?.historyGaps ?? []), ...(newGaps.get(c.key) ?? [])])]
      .filter((d) => d >= keepFrom)
      .toSorted((a, b) => a - b);
    // No archive RPC (Stable): the run's own reading is the history point.
    const own: [number, number][] =
      !archive && reads.price !== null
        ? [[blockMs, toUnits(BigInt(reads.price), c.asset.decimals + 6)]]
        : [];
    const ownTvl: [number, number][] =
      !archive && reads.totalAssets !== null
        ? [[blockMs, toUnits(BigInt(reads.totalAssets), c.asset.decimals)]]
        : [];
    vaults.push(
      toConcreteVault(
        c,
        reads,
        { block: Number(chain.pinned.number), blockAt: new Date(blockMs).toISOString() },
        usdOf(c),
        {
          history: merge(prev?.history ?? [], [...(newPrice.get(c.key) ?? []), ...own]),
          tvlHistory: merge(prev?.tvlHistory ?? [], [...(newTvl.get(c.key) ?? []), ...ownTvl]),
          gaps,
          kind: archive ? 'archive' : 'recorded',
        },
      ),
    );
  }
  for (const x of vaults)
    if (x.totalAssets === null && !x.accountingExpired) errors.push(`${x.key}: totalAssets failed`);
  const snapshot = concreteSnapshotSchema.parse({
    fetchedAt: new Date(now).toISOString(),
    checkedAt: CONCRETE_CHECKED_AT,
    listed: configs.length,
    floorUsd: CONCRETE_FLOOR_USD,
    vaults,
    pendingDays,
    errors,
  } satisfies ConcreteSnapshot);
  return { snapshot, pendingDays };
}

export class ConcreteVaultsPipeline extends Pipeline {
  readonly name = 'concrete-vaults';
  readonly intervalMs = 15 * 60_000;
  private pending = 0;
  private readonly pools: Map<number, Pick<RpcPool, 'call'>>;

  constructor(deps: PipelineDeps) {
    super(deps);
    this.pools = new Map<number, Pick<RpcPool, 'call'>>([
      [1, rpcPool(1, deps.logger)],
      [42161, rpcPool(42161, deps.logger)],
      [STABLE_CHAIN_ID, stablePool()],
    ]);
  }

  override nextDelayMs(): number {
    return this.pending > 0 ? 10 * 60_000 : this.intervalMs;
  }

  async poll(): Promise<void> {
    if (this.pending === 0 && (await this.snapshotAgeMs(CONCRETE_VAULTS_SOURCE)) < MIN_AGE_MS)
      return;
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, CONCRETE_VAULTS_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const parsed = row ? concreteSnapshotSchema.safeParse(row.payload) : null;
    const { snapshot, pendingDays } = await collectConcreteSnapshot({
      pools: this.pools,
      prev: parsed?.success ? parsed.data : null,
      fallback: await loadFallbackPrices(this.db),
      log: (m) => this.logger.warn({ pipeline: this.name }, m),
    });
    this.pending = pendingDays;
    await this.db
      .insert(apiSnapshots)
      .values({ source: CONCRETE_VAULTS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      {
        pipeline: this.name,
        vaults: snapshot.vaults.length,
        pendingDays,
        errors: snapshot.errors.length,
      },
      'snapshot stored',
    );
  }
}

/**
 * Dry run, no database writes: `bun apps/indexer/src/pipelines/concrete-vaults.ts [out.json]`.
 * Resumes from the output file when it exists, so repeated runs complete the backfill
 * (BACKFILL_DAYS sets the days per run). USD1 is priced from CoinGecko (the pegs snapshot) only
 * when PEGS_FIXTURE names a coingecko:pegs payload file; otherwise those vaults have no USD.
 */
if (import.meta.main) {
  const out = process.argv[2] ?? '/tmp/concrete-vaults.json';
  const file = Bun.file(out);
  const prev = (await file.exists())
    ? (concreteSnapshotSchema.safeParse(await file.json()).data ?? null)
    : null;
  const { morphoFallbackPrices } = await import('@bearing/core');
  const pegs = process.env.PEGS_FIXTURE ? await Bun.file(process.env.PEGS_FIXTURE).json() : null;
  const { snapshot, pendingDays } = await collectConcreteSnapshot({
    pools: new Map<number, Pick<RpcPool, 'call'>>([
      [1, rpcPool(1, logger)],
      [42161, rpcPool(42161, logger)],
      [STABLE_CHAIN_ID, stablePool()],
    ]),
    prev,
    fallback: morphoFallbackPrices(pegs, null),
    log: (m) => console.error('warn:', m),
    backfillDaysPerRun: Number(process.env.BACKFILL_DAYS ?? BACKFILL_DAYS_PER_RUN),
  });
  await Bun.write(out, JSON.stringify(snapshot, null, 2) + '\n');
  console.error(
    `wrote ${out}: ${snapshot.vaults.length} vaults, pending days ${pendingDays}, errors ${snapshot.errors.length}`,
  );
}
