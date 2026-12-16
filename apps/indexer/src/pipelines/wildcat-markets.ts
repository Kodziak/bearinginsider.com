import {
  WILDCAT_CHAINS,
  WILDCAT_FLOOR_USD,
  WILDCAT_MARKETS_SOURCE,
  WILDCAT_PRICE_FEEDS,
  WILDCAT_PROBE_ADDRESS,
  mergeWildcatHistory,
  toWildcatMarket,
  wildcatFeedUsd,
  wildcatSnapshotSchema,
  wildcatUsdPerUnit,
  type WildcatMarket,
  type WildcatRaw,
  type WildcatSnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq } from 'drizzle-orm';
import { encodeFunctionData, parseAbi, type PublicClient } from 'viem';
import type { Logger } from '../logger';
import type { RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';

/**
 * Wildcat credit markets, read on chain. One run reads the ArchController's list of registered
 * markets on Ethereum and Plasma at one block per chain and stores one snapshot (api_snapshots,
 * source wildcat:markets). Nothing else is called: no subgraph, no Wildcat app or site (their
 * Terms of Use bar automated access without written consent), only public RPC endpoints and
 * Chainlink price feeds on Ethereum. One run an hour; about 20 multicalls on a quiet run.
 *
 * V1 markets (a controller contract, a different ABI, 7 on Ethereum) are not read; they are counted
 * and their open ones sized. Markets from the V2 hooks factory are read in full.
 *
 * Two facts are not in a view and are found once, then carried from the previous snapshot:
 *  - when a market was deployed: the first block with code, by binary search over eth_getCode;
 *  - since when it has been delinquent: the first block of the current unbroken stretch, by binary
 *    search over `currentState()` (see delinquentSince).
 * Daily scaleFactor readings accumulate in each market's `history` from the previous snapshot.
 */
const HOUR = 3_600_000;
const MIN_AGE_MS = HOUR - 60_000;
const CALL_CHUNK = 10;

const MARKET_ABI = parseAbi([
  'function version() view returns (string)',
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function asset() view returns (address)',
  'function borrower() view returns (address)',
  'function totalSupply() view returns (uint256)',
  'function totalAssets() view returns (uint256)',
  'function withdrawalBatchDuration() view returns (uint32)',
  'function delinquencyGracePeriod() view returns (uint32)',
  'function delinquencyFeeBips() view returns (uint16)',
  'function hooks() view returns (bytes32)',
  'function currentState() view returns ((bool isClosed, uint128 maxTotalSupply, uint128 accruedProtocolFees, uint128 normalizedUnclaimedWithdrawals, uint104 scaledTotalSupply, uint104 scaledPendingWithdrawals, uint32 pendingWithdrawalExpiry, bool isDelinquent, uint32 timeDelinquent, uint16 protocolFeeBips, uint16 annualInterestBips, uint16 reserveRatioBips, uint112 scaleFactor, uint32 lastInterestAccruedTimestamp))',
]);
const ARCH_ABI = parseAbi([
  'function getRegisteredMarketsCount() view returns (uint256)',
  'function getRegisteredMarkets(uint256 start, uint256 end) view returns (address[])',
]);
const ERC20_ABI = parseAbi([
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
]);
const HOOKS_ABI = parseAbi([
  'function name() view returns (string)',
  'function version() view returns (string)',
]);
const FEED_ABI = parseAbi([
  'function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)',
  'function decimals() view returns (uint8)',
]);
/**
 * `getHookedMarket(address)` returns a static tuple whose layout depends on the hooks template
 * (Wildcat SDK 3.1.22, typechain of IOpenTermHooks and IFixedTermHooks; the deployed OpenTermHooks
 * returns 5 words, one fewer than the SDK's type). It is read as raw words by position:
 *   open term:  isHooked, transferRequiresAccess, depositRequiresAccess, minimumDeposit, transfersDisabled
 *   fixed term: isHooked, transferRequiresAccess, depositRequiresAccess, withdrawalRequiresAccess,
 *               minimumDeposit, fixedTermEndTime, transfersDisabled, ...
 * `getPullProviders()` and `getPushProviders()` return packed words: uint32 timeToLive, address,
 * uint24 pullIndex, uint24 pushIndex, 2 bytes of padding.
 */
const HOOKED_ABI = parseAbi(['function getHookedMarket(address market) view returns (bytes)']);
const PROVIDERS_ABI = parseAbi([
  'function getPullProviders() view returns (uint256[])',
  'function getPushProviders() view returns (uint256[])',
]);
const PULL_ABI = parseAbi(['function getCredential(address account) view returns (uint32)']);

type Addr = `0x${string}`;
type ContractCall = NonNullable<Parameters<PublicClient['multicall']>[0]['contracts']>[number];
type CallResult = { status: 'success'; result?: unknown } | { status: 'failure'; error?: unknown };
const ok = <T>(r: CallResult | undefined): T | undefined =>
  r && r.status === 'success' ? (r.result as T) : undefined;

/** A transport failure (rate limit, timeout) must not pass as a reverted call: viem folds an RPC error of the whole batch into every sub-call when allowFailure is set. */
const TRANSPORT =
  /Status: [45]\d\d|HttpRequestError|RpcRequestError|LimitExceeded|TimeoutError|fetch failed/i;
export async function multicallStrict(
  client: PublicClient,
  args: Parameters<PublicClient['multicall']>[0],
): Promise<CallResult[]> {
  const res = (await client.multicall({ ...args, allowFailure: true })) as CallResult[];
  const broke = res.find((r) => r.status === 'failure' && TRANSPORT.test(String(r.error)));
  if (broke) {
    // The original text names a "limit", which the pool would read as a log range error.
    const status = /Status: (\d+)/.exec(String((broke as { error?: unknown }).error))?.[1];
    throw new Error(`multicall transport failure, http ${status ?? 'unknown'}`);
  }
  return res;
}

/**
 * `groups` of calls, `perBatch` groups to a request. A group with a failed call is asked again on
 * its own: under a public endpoint's gas or rate limits single calls of a large batch come back
 * empty, which looks like a revert. What still fails after that is returned as it is.
 */
export async function readGroups(
  pool: Pick<RpcPool, 'call'>,
  groups: ContractCall[][],
  blockNumber: bigint,
  perBatch: number,
  retries = 3,
): Promise<CallResult[][]> {
  const ask = async (part: ContractCall[][]) => {
    const flat = await pool.call('any', (c) =>
      multicallStrict(c, { contracts: part.flat(), blockNumber, batchSize: 100_000 }),
    );
    let at = 0;
    return part.map((g) => flat.slice(at, (at += g.length)));
  };
  const out: CallResult[][] = [];
  for (let i = 0; i < groups.length; i += perBatch)
    out.push(...(await ask(groups.slice(i, i + perBatch))));
  for (const [i, group] of groups.entries()) {
    for (let n = 0; n < retries && out[i]!.some((r) => r.status !== 'success'); n++)
      out[i] = (await ask([group]))[0]!;
  }
  return out;
}

/** Markets the last snapshot lists that this run could not read: storing it would drop them. */
export function lostMarkets(
  previous: Pick<WildcatSnapshot, 'markets'> | null,
  failed: { chainId: number; addresses: string[] }[],
): string[] {
  const gone = new Set(
    failed.flatMap((f) => f.addresses.map((a) => `${f.chainId}:${a.toLowerCase()}`)),
  );
  return (previous?.markets ?? [])
    .map((m) => `${m.chainId}:${m.address}`)
    .filter((key) => gone.has(key));
}

/** The run's reads on one chain, before sizing in USD. */
export interface WildcatChainRead {
  chainId: number;
  block: number;
  blockTime: number;
  registered: number;
  v1: {
    markets: number;
    open: number;
    units: { asset: string; amount: bigint; decimals: number }[];
  };
  /** Registered markets with a read that failed on every attempt. */
  failed: string[];
  raws: WildcatRaw[];
}

const words = (data: string) => (data.slice(2).match(/.{64}/g) ?? []).map((w) => BigInt(`0x${w}`));
/** The provider address inside one packed word. */
const providerOf = (w: bigint) => `0x${w.toString(16).padStart(64, '0').slice(8, 48)}` as Addr;

/** The market's hooks instance: name, template, the hooked-market struct and the role providers. */
async function readHooks(
  client: PublicClient,
  market: Addr,
  packed: string,
  block: bigint,
): Promise<WildcatRaw['hooks']> {
  const address = `0x${packed.slice(2, 42)}` as Addr;
  if (/^0x0{40}$/.test(address)) return null;
  const [name, template, pull, push] = await multicallStrict(client, {
    contracts: [
      { address, abi: HOOKS_ABI, functionName: 'name' },
      { address, abi: HOOKS_ABI, functionName: 'version' },
      { address, abi: PROVIDERS_ABI, functionName: 'getPullProviders' },
      { address, abi: PROVIDERS_ABI, functionName: 'getPushProviders' },
    ],
    blockNumber: block,
  });
  const t = ok<string>(template) ?? null;
  const base = { address, name: ok<string>(name) ?? null, template: t };
  if (t !== 'OpenTermHooks' && t !== 'FixedTermHooks')
    return { ...base, providers: null, hooked: null };
  const data = await client
    .call({
      to: address,
      data: encodeFunctionData({
        abi: HOOKED_ABI,
        functionName: 'getHookedMarket',
        args: [market],
      }),
      blockNumber: block,
    })
    .then((r) => r.data ?? null)
    .catch(() => null);
  const w = data ? words(data) : [];
  const open = t === 'OpenTermHooks';
  if (w.length < (open ? 5 : 7)) return { ...base, providers: null, hooked: null };
  const depositRequiresAccess = w[2] !== 0n;
  const hooked = {
    depositRequiresAccess,
    withdrawalRequiresAccess: open ? null : w[3] !== 0n,
    minimumDeposit: (open ? w[3] : w[4])!.toString(),
    fixedTermEndTime: open ? null : Number(w[5]),
    transfersDisabled: (open ? w[4] : w[6]) !== 0n,
  };
  const pulls = ok<readonly bigint[]>(pull);
  const pushes = ok<readonly bigint[]>(push);
  let anyone: boolean | null = null;
  if (depositRequiresAccess && pulls) {
    anyone = false;
    for (const p of pulls) {
      const credential = await multicallStrict(client, {
        contracts: [
          {
            address: providerOf(p),
            abi: PULL_ABI,
            functionName: 'getCredential',
            args: [WILDCAT_PROBE_ADDRESS],
          },
        ],
        blockNumber: block,
      });
      if (Number(ok<number>(credential[0]) ?? 0) > 0) anyone = true;
    }
  }
  return {
    ...base,
    providers: pulls && pushes ? { pull: pulls.length, push: pushes.length, anyone } : null,
    hooked,
  };
}

/** Every registered market of one chain, at one block. */
export async function readWildcatChain(
  pool: RpcPool,
  chainId: number,
  logger?: Pick<Logger, 'warn'>,
): Promise<WildcatChainRead> {
  const cfg = WILDCAT_CHAINS[chainId as keyof typeof WILDCAT_CHAINS];
  if (!cfg) throw new Error(`wildcat: no deployment for chain ${chainId}`);
  const arch = cfg.archController as Addr;
  // Two blocks behind the newest: an endpoint that lags by a block still has it.
  const latest = await pool.call('any', (c) => c.getBlockNumber());
  const block = latest - 2n;
  const head = await pool.call('any', (c) => c.getBlock({ blockNumber: block }));
  const count = await pool.call('any', (c) =>
    c.readContract({
      address: arch,
      abi: ARCH_ABI,
      functionName: 'getRegisteredMarketsCount',
      blockNumber: block,
    }),
  );
  const markets: Addr[] = [];
  for (let i = 0n; i < count; i += 100n) {
    const end = i + 100n < count ? i + 100n : count;
    markets.push(
      ...(await pool.call('any', (c) =>
        c.readContract({
          address: arch,
          abi: ARCH_ABI,
          functionName: 'getRegisteredMarkets',
          args: [i, end],
          blockNumber: block,
        }),
      )),
    );
  }

  // Which markets are V2: `version()` "2" (V1 reports "1.0" and sits behind a controller).
  const versions = (
    await readGroups(
      pool,
      markets.map((address) => [{ address, abi: MARKET_ABI, functionName: 'version' }]),
      block,
      60,
    )
  ).map(([r]) => ok<string>(r));
  const v2 = markets.filter((_, i) => versions[i]?.startsWith('2'));
  const v1 = markets.filter((_, i) => versions[i] !== undefined && !versions[i]!.startsWith('2'));
  const failed: string[] = markets.filter((_, i) => versions[i] === undefined);

  const raws: WildcatRaw[] = [];
  const assetInfo = new Map<string, { symbol: string; decimals: number }>();
  const readAsset = async (asset: Addr) => {
    const known = assetInfo.get(asset);
    if (known) return known;
    const [res] = await readGroups(
      pool,
      [
        [
          { address: asset, abi: ERC20_ABI, functionName: 'symbol' },
          { address: asset, abi: ERC20_ABI, functionName: 'decimals' },
        ],
      ],
      block,
      1,
    );
    const symbol = ok<string>(res![0]);
    const decimals = ok<number>(res![1]);
    // No default: a guessed symbol has no price, and every market of the asset would drop out.
    if (symbol === undefined || decimals === undefined) return null;
    const info = { symbol, decimals: Number(decimals) };
    assetInfo.set(asset, info);
    return info;
  };

  const FIELDS = [
    'name',
    'symbol',
    'asset',
    'borrower',
    'totalSupply',
    'totalAssets',
    'withdrawalBatchDuration',
    'delinquencyGracePeriod',
    'delinquencyFeeBips',
    'hooks',
    'currentState',
  ] as const;
  const fieldReads = await readGroups(
    pool,
    v2.map((address) => FIELDS.map((functionName) => ({ address, abi: MARKET_ABI, functionName }))),
    block,
    CALL_CHUNK,
  );
  for (const [j, address] of v2.entries()) {
    const r = fieldReads[j]!;
    const [name, symbol, asset, borrower, supply, assets, cycle, grace, fee, hooks, state] = r;
    if (
      ![name, symbol, asset, borrower, supply, assets, cycle, grace, fee, state].every(
        (x) => x?.status === 'success',
      )
    ) {
      logger?.warn(
        { chainId, address, failed: FIELDS.filter((_, k) => r[k]?.status !== 'success') },
        'wildcat: market read failed',
      );
      failed.push(address);
      continue;
    }
    const a = ok<Addr>(asset)!;
    const info = await readAsset(a);
    if (!info) {
      logger?.warn({ chainId, address, asset: a }, 'wildcat: asset read failed');
      failed.push(address);
      continue;
    }
    const st = ok<Record<string, unknown>>(state)!;
    const packed = ok<string>(hooks);
    let hookRead: WildcatRaw['hooks'] = null;
    for (let attempt = 0; packed && attempt < 3 && !hookRead?.hooked; attempt++)
      hookRead = await pool
        .call('any', (c) => readHooks(c, address, packed, block))
        .catch(() => null);
    raws.push({
      chainId,
      address,
      name: ok<string>(name)!,
      symbol: ok<string>(symbol)!,
      version: versions[markets.indexOf(address)]!,
      borrower: ok<string>(borrower)!,
      asset: { address: a, symbol: info.symbol, decimals: info.decimals },
      totalSupply: String(ok<bigint>(supply)),
      totalAssets: String(ok<bigint>(assets)),
      state: {
        isClosed: st.isClosed as boolean,
        maxTotalSupply: String(st.maxTotalSupply),
        accruedProtocolFees: String(st.accruedProtocolFees),
        normalizedUnclaimedWithdrawals: String(st.normalizedUnclaimedWithdrawals),
        scaledTotalSupply: String(st.scaledTotalSupply),
        scaledPendingWithdrawals: String(st.scaledPendingWithdrawals),
        pendingWithdrawalExpiry: Number(st.pendingWithdrawalExpiry),
        isDelinquent: st.isDelinquent as boolean,
        timeDelinquent: Number(st.timeDelinquent),
        protocolFeeBips: Number(st.protocolFeeBips),
        annualInterestBips: Number(st.annualInterestBips),
        reserveRatioBips: Number(st.reserveRatioBips),
        scaleFactor: String(st.scaleFactor),
        lastInterestAccruedTimestamp: Number(st.lastInterestAccruedTimestamp),
      },
      withdrawalBatchDuration: Number(ok<number>(cycle)),
      delinquencyGracePeriod: Number(ok<number>(grace)),
      delinquencyFeeBips: Number(ok<number>(fee)),
      hooks: hookRead,
    });
  }

  // V1: counted; the open ones sized. `currentState()` of V1 starts with isClosed.
  const v1Open: { asset: string; amount: bigint; decimals: number }[] = [];
  let open = 0;
  if (v1.length > 0) {
    const res = await readGroups(
      pool,
      v1.map((address) => [
        { address, abi: MARKET_ABI, functionName: 'asset' },
        { address, abi: MARKET_ABI, functionName: 'totalSupply' },
      ]),
      block,
      60,
    );
    for (const [j, address] of v1.entries()) {
      const a = ok<Addr>(res[j]![0]);
      const supply = ok<bigint>(res[j]![1]);
      if (!a || supply === undefined) {
        failed.push(address);
        continue;
      }
      const info = await readAsset(a);
      if (!info) {
        failed.push(address);
        continue;
      }
      if (supply > 0n) {
        open += 1;
        v1Open.push({ asset: info.symbol, amount: supply, decimals: info.decimals });
      }
    }
  }
  return {
    chainId,
    block: Number(block),
    blockTime: Number(head.timestamp),
    registered: markets.length,
    v1: { markets: v1.length, open, units: v1Open },
    failed,
    raws,
  };
}

/** USD feeds of the run, from Ethereum. */
export async function readWildcatPrices(pool: RpcPool, block: number) {
  const entries = Object.entries(WILDCAT_PRICE_FEEDS) as [string, Addr][];
  const res = await readGroups(
    pool,
    entries.map(([, address]) => [
      { address, abi: FEED_ABI, functionName: 'latestRoundData' },
      { address, abi: FEED_ABI, functionName: 'decimals' },
    ]),
    BigInt(block),
    entries.length,
  );
  return entries.flatMap(([key, address], i) => {
    const round = ok<readonly [bigint, bigint, bigint, bigint, bigint]>(res[i]![0]);
    const decimals = ok<number>(res[i]![1]);
    // Without its price an asset's markets would leave the snapshot as unpriced.
    if (!round || decimals === undefined) throw new Error(`wildcat: ${key}/USD feed not read`);
    if (round[1] <= 0n) return [];
    return [
      {
        key,
        usd: wildcatFeedUsd(round[1], decimals),
        asOf: new Date(Number(round[3]) * 1000).toISOString(),
        source: `Chainlink ${key}/USD feed ${address} on Ethereum`,
      },
    ];
  });
}

// --- facts found once ----------------------------------------------------------------------

/** First block at which `address` has code, searched in [lo, hi]. Null when it has none at hi. */
export async function findCreation(
  pool: RpcPool,
  address: Addr,
  lo: number,
  hi: number,
): Promise<{ at: string; block: number } | null> {
  const hasCode = (b: number) =>
    pool.call(
      'archive',
      async (c) => {
        const code = await c.getCode({ address, blockNumber: BigInt(b) });
        return !!code && code !== '0x';
      },
      { maxAttempts: 20 },
    );
  if (!(await hasCode(hi))) return null;
  let a = lo;
  let b = hi;
  while (b - a > 1) {
    const mid = Math.floor((a + b) / 2);
    if (await hasCode(mid)) b = mid;
    else a = mid;
  }
  const blk = await pool.call('archive', (c) => c.getBlock({ blockNumber: BigInt(b) }));
  return { at: new Date(Number(blk.timestamp) * 1000).toISOString(), block: b };
}

/**
 * First block of the market's current unbroken delinquency. `timeDelinquent` (the grace tracker)
 * rises one second per second while the market is delinquent and falls after a cure, so over an
 * unbroken stretch its change equals the time passed; any cure inside the interval breaks that
 * equality. "Delinquent at b, and tracker(head) - tracker(b) = time(head) - time(b)" therefore holds
 * for every block from the stretch's first one on and for none before: a monotone test, searched
 * by halving. The block is where the market's stored flag first read true.
 * `known`: a result from an earlier run, kept when the same test still holds at it and fails one
 * block earlier.
 */
export async function findDelinquentSince(
  pool: RpcPool,
  market: Addr,
  head: { block: number; time: number; tracker: number },
  floorBlock: number,
  blockTimeSec: number,
  known: { at: string; block: number } | null,
): Promise<{ at: string; block: number } | null> {
  const probe = async (b: number) => {
    // `currentState()` accrues to the block's own time, so its last accrual is the block time.
    const [state] = await pool.call(
      'archive',
      (c) =>
        multicallStrict(c, {
          contracts: [{ address: market, abi: MARKET_ABI, functionName: 'currentState' }],
          blockNumber: BigInt(b),
        }),
      { maxAttempts: 20 },
    );
    const st = ok<{
      isDelinquent: boolean;
      timeDelinquent: number;
      lastInterestAccruedTimestamp: number;
    }>(state);
    const t = st ? Number(st.lastInterestAccruedTimestamp) : 0;
    const unbroken =
      !!st && st.isDelinquent && head.tracker - Number(st.timeDelinquent) === head.time - t;
    return { unbroken, t };
  };
  if (known) {
    const [at, before] = await Promise.all([probe(known.block), probe(known.block - 1)]);
    if (at.unbroken && !before.unbroken) return known;
  }
  // The stretch began at most `tracker` seconds ago; widen if the first guess is not far enough.
  let lo = Math.max(floorBlock, head.block - Math.ceil((head.tracker * 1.3) / blockTimeSec) - 200);
  while (lo > floorBlock && (await probe(lo)).unbroken)
    lo = Math.max(floorBlock, lo - (head.block - lo));
  if ((await probe(lo)).unbroken) return null;
  let hi = head.block;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if ((await probe(mid)).unbroken) hi = mid;
    else lo = mid;
  }
  const first = await probe(hi);
  return { at: new Date(first.t * 1000).toISOString(), block: hi };
}

// --- one run -------------------------------------------------------------------------------

export interface WildcatCollectOptions {
  pools: Map<number, RpcPool>;
  previous: WildcatSnapshot | null;
  logger?: Pick<Logger, 'warn' | 'info'>;
  now?: number;
}

const blockTimeOf = (chainId: number) => (chainId === 1 ? 12 : 1);

export async function collectWildcatSnapshot(
  opts: WildcatCollectOptions,
): Promise<WildcatSnapshot> {
  const now = opts.now ?? Date.now();
  const eth = opts.pools.get(1);
  const reads = await Promise.all(
    [...opts.pools].map(([chainId, pool]) => readWildcatChain(pool, chainId, opts.logger)),
  );
  const lost = lostMarkets(
    opts.previous,
    reads.map((r) => ({ chainId: r.chainId, addresses: r.failed })),
  );
  // The last full snapshot stays, with its own as-of, until a run reads them again.
  if (lost.length > 0) throw new Error(`wildcat: listed markets not read: ${lost.join(', ')}`);
  const ethRead = reads.find((r) => r.chainId === 1);
  const prices = eth && ethRead ? await readWildcatPrices(eth, ethRead.block) : [];
  const prev = new Map(
    (opts.previous?.markets ?? []).map((m) => [`${m.chainId}:${m.address}`, m] as const),
  );
  const markets: WildcatMarket[] = [];
  const chains: WildcatSnapshot['chains'] = [];
  for (const read of reads) {
    const pool = opts.pools.get(read.chainId)!;
    const cfg = WILDCAT_CHAINS[read.chainId as keyof typeof WILDCAT_CHAINS];
    const blockTimeMs = read.blockTime * 1000;
    let listed = 0;
    let closedBelow = 0;
    let unpriced = 0;
    const below = { markets: 0, supplyUsd: 0 };
    for (const raw of read.raws) {
      const usd = wildcatUsdPerUnit(raw.asset.symbol, prices);
      const supplyUnits = Number(BigInt(raw.totalSupply)) / 10 ** raw.asset.decimals;
      const supplyUsd = usd === null ? null : supplyUnits * usd;
      if (supplyUsd === null) {
        unpriced += 1;
        continue;
      }
      if (supplyUsd < WILDCAT_FLOOR_USD) {
        if (raw.state.isClosed) closedBelow += 1;
        else {
          below.markets += 1;
          below.supplyUsd += supplyUsd;
        }
        continue;
      }
      const before = prev.get(`${raw.chainId}:${raw.address.toLowerCase()}`);
      const address = raw.address.toLowerCase() as Addr;
      let created: { at: string | null; block: number | null } = before?.createdAt
        ? { at: before.createdAt, block: before.createdBlock }
        : { at: null, block: null };
      if (created.at === null) {
        const found = await findCreation(pool, address, cfg.archControllerBlock, read.block).catch(
          () => null,
        );
        if (found) created = { at: found.at, block: found.block };
      }
      let since: { at: string | null; block: number | null } = { at: null, block: null };
      if (raw.state.isDelinquent) {
        const known =
          before?.isDelinquent && before.delinquentSince && before.delinquentSinceBlock
            ? { at: before.delinquentSince, block: before.delinquentSinceBlock }
            : null;
        const found = await findDelinquentSince(
          pool,
          address,
          { block: read.block, time: read.blockTime, tracker: raw.state.timeDelinquent },
          created.block ?? cfg.archControllerBlock,
          blockTimeOf(read.chainId),
          known,
        ).catch((err) => {
          opts.logger?.warn(
            { address, err: String(err).slice(0, 200) },
            'wildcat: delinquency start not found',
          );
          return null;
        });
        if (found) since = found;
      }
      const scale = Number(BigInt(raw.state.scaleFactor)) / 1e27;
      markets.push(
        toWildcatMarket(raw, {
          usdPerUnit: usd,
          delinquentSince: since,
          created,
          history: mergeWildcatHistory(before?.history ?? [], blockTimeMs, scale),
        }),
      );
      listed += 1;
    }
    chains.push({
      chainId: read.chainId,
      block: read.block,
      blockTime: new Date(blockTimeMs).toISOString(),
      registered: read.registered,
      listed,
      v1: {
        markets: read.v1.markets,
        open: read.v1.open,
        supplyUsd: read.v1.units.reduce(
          (s, u) =>
            s + (wildcatUsdPerUnit(u.asset, prices) ?? 0) * (Number(u.amount) / 10 ** u.decimals),
          0,
        ),
      },
      belowFloor: below,
      closedBelowFloor: closedBelow,
      unpriced,
      unreadable: read.failed.length,
    });
  }
  const snapshot = wildcatSnapshotSchema.parse({
    fetchedAt: new Date(now).toISOString(),
    floorUsd: WILDCAT_FLOOR_USD,
    chains: chains.toSorted((a, b) => a.chainId - b.chainId),
    prices,
    markets: markets.toSorted((a, b) => (b.supplyUsd ?? 0) - (a.supplyUsd ?? 0)),
  } satisfies WildcatSnapshot);
  if (snapshot.markets.length === 0) throw new Error('wildcat: no market in scope');
  return snapshot;
}

export class WildcatMarketsPipeline extends Pipeline {
  readonly name = 'wildcat-markets';
  readonly intervalMs = 15 * 60_000;

  constructor(
    deps: PipelineDeps,
    private readonly pools: Map<number, RpcPool>,
  ) {
    super(deps);
  }

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs(WILDCAT_MARKETS_SOURCE)) < MIN_AGE_MS) return;
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, WILDCAT_MARKETS_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const previous = wildcatSnapshotSchema.safeParse(row?.payload);
    const snapshot = await collectWildcatSnapshot({
      pools: this.pools,
      previous: previous.success ? previous.data : null,
      logger: this.logger,
    });
    await this.db
      .insert(apiSnapshots)
      .values({ source: WILDCAT_MARKETS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      {
        pipeline: this.name,
        markets: snapshot.markets.length,
        registered: snapshot.chains.reduce((s, c) => s + c.registered, 0),
      },
      'snapshot stored',
    );
  }
}

if (import.meta.main) {
  // Dry run: reads the chain, writes no database. `bun src/pipelines/wildcat-markets.ts <out.json> [previous.json]`
  const { rpcPool } = await import('../rpc/pool');
  const { logger } = await import('../logger');
  const [outPath, prevPath] = process.argv.slice(2);
  const previous = prevPath ? wildcatSnapshotSchema.parse(await Bun.file(prevPath).json()) : null;
  const snapshot = await collectWildcatSnapshot({
    pools: new Map([1, 9745].map((id) => [id, rpcPool(id, logger)])),
    previous,
    logger,
  });
  const text = JSON.stringify(snapshot, null, 2);
  if (outPath) await Bun.write(outPath, text);
  else process.stdout.write(text + '\n');
}
