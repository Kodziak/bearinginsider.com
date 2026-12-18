import { chainConfig } from '@bearing/chains';
import { apiSnapshots } from '@bearing/db';
import {
  AAVE_MARKETS,
  AAVE_MARKETS_SOURCE,
  AVANT_INK,
  AVANT_REPORTED_SOURCE,
  INK_CHAIN_ID,
  aaveMarketSchema,
  aaveRayToNumber,
  aaveSnapshotSchema,
  buildAaveReserve,
  bonusToRatio,
  bpsToRatio,
  sharePriceApy,
  sumUsd,
  unitsToNumber,
  type AaveEMode,
  type AaveMarketDef,
  type AaveEarnProduct,
  type AaveMarket,
  type AaveSnapshot,
  type MerklPoints,
  type RawAaveReserve,
} from '@bearing/core';
import {
  createPublicClient,
  fallback,
  http,
  parseAbi,
  type Address,
  type PublicClient,
} from 'viem';
import { ink } from 'viem/chains';
import { desc, eq } from 'drizzle-orm';
import pino from 'pino';
import { logger as defaultLogger, type Logger } from '../logger';
import { rpcPool } from '../rpc/pool';
import { Pipeline } from './base';

/**
 * Aave v3 style lending pools (AAVE_MARKETS: Tydro on Ink, the Aave v3 pools on Ethereum,
 * SparkLend) plus the Avant Earn products Tydro lists, read on-chain through multicall. Each pool
 * is read at one block of its own. Hourly. Merkl (campaign APR, Tydro only) and Avant's APY
 * endpoint are best-effort extras: a failure there leaves null. Tydro failing on-chain throws; any
 * other pool failing is carried forward from the previous snapshot and listed in `failed`.
 *
 * Ink RPCs come from packages/chains (all archive and multicall3-capable); other chains go through
 * the shared RPC pool (rpc/pool.ts), paced, in chunks of CHUNK calls. State reads need no log range.
 */
export const INK_RPC = chainConfig(INK_CHAIN_ID).rpc.map((e) => e.url);
const HOUR = 3_600_000;
const WINDOW_DAYS = 7;
const INK_BLOCK_SEC = 1;
const MERKL = `https://api.merkl.xyz/v4/opportunities?chainId=${INK_CHAIN_ID}&items=100&status=LIVE&campaigns=true`;

export const providerAbi = parseAbi([
  'function getPoolDataProvider() view returns (address)',
  'function getPriceOracle() view returns (address)',
  'function getPool() view returns (address)',
  'function getMarketId() view returns (string)',
]);
export const dataProviderAbi = parseAbi([
  'function getAllReservesTokens() view returns ((string symbol,address tokenAddress)[])',
  'function getReserveConfigurationData(address) view returns (uint256 decimals,uint256 ltv,uint256 liquidationThreshold,uint256 liquidationBonus,uint256 reserveFactor,bool usageAsCollateralEnabled,bool borrowingEnabled,bool stableBorrowRateEnabled,bool isActive,bool isFrozen)',
  'function getReserveData(address) view returns (uint256 unbacked,uint256 accruedToTreasuryScaled,uint256 totalAToken,uint256 totalStableDebt,uint256 totalVariableDebt,uint256 liquidityRate,uint256 variableBorrowRate,uint256 stableBorrowRate,uint256 averageStableBorrowRate,uint256 liquidityIndex,uint256 variableBorrowIndex,uint40 lastUpdateTimestamp)',
  'function getReserveCaps(address) view returns (uint256 borrowCap,uint256 supplyCap)',
  'function getPaused(address) view returns (bool)',
  'function getReserveTokensAddresses(address) view returns (address aToken,address stableDebt,address variableDebt)',
  'function getInterestRateStrategyAddress(address) view returns (address)',
  'function getDebtCeiling(address) view returns (uint256)',
  'function getReserveEModeCategory(address) view returns (uint256)',
]);
export const poolAbi = parseAbi([
  'function getReservesList() view returns (address[])',
  'function getEModeCategoryCollateralConfig(uint8) view returns ((uint16 ltv,uint16 liquidationThreshold,uint16 liquidationBonus))',
  'function getEModeCategoryLabel(uint8) view returns (string)',
  'function getEModeCategoryCollateralBitmap(uint8) view returns (uint128)',
  'function getEModeCategoryBorrowableBitmap(uint8) view returns (uint128)',
  'function getConfiguration(address) view returns ((uint256 data))',
  'function getEModeCategoryData(uint8) view returns ((uint16 ltv,uint16 liquidationThreshold,uint16 liquidationBonus,address priceSource,string label))',
]);
/** Rate strategy views of pools before v3.2 (one strategy per reserve, values in ray). */
const legacyIrmAbi = parseAbi([
  'function OPTIMAL_USAGE_RATIO() view returns (uint256)',
  'function getBaseVariableBorrowRate() view returns (uint256)',
  'function getVariableRateSlope1() view returns (uint256)',
  'function getVariableRateSlope2() view returns (uint256)',
]);
/**
 * Category ids probed (Aave allows 255; Tydro uses a handful, Aave Core a few dozen). An empty
 * category ends nothing: ids may be sparse. On 2026-12-15 Aave Core's highest was 48; a run warns
 * when the top id probed is in use.
 */
const EMODE_MAX_ID = 64;

/**
 * E-mode categories per reserve id (position in pool.getReservesList), read on the v3.2+ pool.
 * A category exists when its collateral bitmap is non-zero. Pools without these views give {}.
 */
async function readEModes(
  read: Reader,
  pool: Address,
  blockNumber: bigint,
  assets: string[],
): Promise<Map<string, AaveEMode[]>> {
  const out = new Map<string, AaveEMode[]>();
  const list = (await read((c) =>
    c.readContract({ address: pool, abi: poolAbi, functionName: 'getReservesList', blockNumber }),
  )) as Address[];
  const ids = Array.from({ length: EMODE_MAX_ID }, (_, i) => i + 1);
  const res = (await multicallChunked(
    read,
    ids.flatMap((id) => [
      { address: pool, abi: poolAbi, functionName: 'getEModeCategoryCollateralConfig', args: [id] },
      { address: pool, abi: poolAbi, functionName: 'getEModeCategoryLabel', args: [id] },
      { address: pool, abi: poolAbi, functionName: 'getEModeCategoryCollateralBitmap', args: [id] },
      { address: pool, abi: poolAbi, functionName: 'getEModeCategoryBorrowableBitmap', args: [id] },
    ]),
    blockNumber,
    true,
  )) as Array<{ status: string; result?: unknown }>;
  const known = new Set(assets.map((a) => a.toLowerCase()));
  ids.forEach((id, k) => {
    const [cfgR, labelR, collR, borrR] = res.slice(k * 4, k * 4 + 4);
    if (cfgR?.status !== 'success' || collR?.status !== 'success') return;
    const cfg = cfgR.result as {
      ltv: number;
      liquidationThreshold: number;
      liquidationBonus: number;
    };
    const coll = BigInt(collR.result as bigint);
    const borr = borrR?.status === 'success' ? BigInt(borrR.result as bigint) : 0n;
    if (coll === 0n) return;
    list.forEach((asset, bit) => {
      const c = ((coll >> BigInt(bit)) & 1n) === 1n;
      const b = ((borr >> BigInt(bit)) & 1n) === 1n;
      if ((!c && !b) || !known.has(asset.toLowerCase())) return;
      const key = asset.toLowerCase();
      out.set(key, [
        ...(out.get(key) ?? []),
        {
          id,
          label: labelR?.status === 'success' ? (labelR.result as string) : `Category ${id}`,
          ltv: bpsToRatio(cfg.ltv),
          liquidationThreshold: bpsToRatio(cfg.liquidationThreshold),
          liquidationBonus: bonusToRatio(cfg.liquidationBonus),
          collateral: c,
          borrowable: b,
        },
      ]);
    });
  });
  return out;
}

/**
 * E-mode before v3.2 (SparkLend): each reserve sits in at most one category. Counted as collateral
 * in it only when the reserve is collateral on its own too (enabled, base LTV above 0): we do not
 * assume the category LTV revives an asset whose base LTV was set to 0. Borrowable in it when its
 * own borrowing is on.
 */
async function readLegacyEModes(
  read: Reader,
  pool: Address,
  blockNumber: bigint,
  categoryOf: Map<string, number>,
  tokens: readonly { tokenAddress: Address }[],
  baseOf: (i: number) => { ltv: bigint; collateral: boolean; borrowing: boolean },
): Promise<Map<string, AaveEMode[]>> {
  const ids = [...new Set(categoryOf.values())];
  const res = (await multicallChunked(
    read,
    ids.map((id) => ({
      address: pool,
      abi: poolAbi,
      functionName: 'getEModeCategoryData',
      args: [id],
    })),
    blockNumber,
    true,
  )) as Array<{ status: string; result?: unknown }>;
  const cats = new Map<
    number,
    { ltv: number; liquidationThreshold: number; liquidationBonus: number; label: string }
  >();
  ids.forEach((id, k) => {
    if (res[k]?.status === 'success') cats.set(id, res[k]!.result as never);
  });
  const out = new Map<string, AaveEMode[]>();
  tokens.forEach((t, i) => {
    const key = t.tokenAddress.toLowerCase();
    const id = categoryOf.get(key);
    const cat = id === undefined ? undefined : cats.get(id);
    if (id === undefined || !cat) return;
    out.set(key, [
      {
        id,
        label: cat.label || `Category ${id}`,
        ltv: bpsToRatio(cat.ltv),
        liquidationThreshold: bpsToRatio(cat.liquidationThreshold),
        liquidationBonus: bonusToRatio(cat.liquidationBonus),
        collateral: cat.ltv > 0 && baseOf(i).collateral && baseOf(i).ltv > 0n,
        borrowable: baseOf(i).borrowing,
      },
    ]);
  });
  return out;
}

export const oracleAbi = parseAbi([
  'function BASE_CURRENCY_UNIT() view returns (uint256)',
  'function getAssetPrice(address) view returns (uint256)',
  'function getSourceOfAsset(address) view returns (address)',
]);
const irmAbi = parseAbi([
  'function getInterestRateDataBps(address) view returns ((uint16 optimalUsageRatio,uint32 baseVariableBorrowRate,uint32 variableRateSlope1,uint32 variableRateSlope2))',
]);
const erc20Abi = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function totalSupply() view returns (uint256)',
]);
const vaultAbi = parseAbi([
  'function totalAssets() view returns (uint256)',
  'function convertToAssets(uint256) view returns (uint256)',
  'function cooldownDuration() view returns (uint24)',
]);
const priceStorageAbi = parseAbi([
  'function lastPrice() view returns (uint128 price, uint128 timestamp)',
]);

export interface Counter {
  rpc: number;
  http: number;
}

/** Hourly snapshot (source 'aave:markets'). */
export class AaveMarketsPipeline extends Pipeline {
  readonly name = 'aave-markets';
  readonly intervalMs = 5 * 60_000;

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs(AAVE_MARKETS_SOURCE)) < HOUR - 5 * 60_000) return;
    const counter: Counter = { rpc: 0, http: 0 };
    const snapshot = await collectAaveSnapshot(
      counter,
      (msg) => this.logger.warn({ pipeline: this.name }, msg),
      this.logger,
      await this.previousSnapshot(),
    );
    await this.db
      .insert(apiSnapshots)
      .values({ source: AAVE_MARKETS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      {
        pipeline: this.name,
        markets: snapshot.markets.length,
        failed: snapshot.failed?.map((f) => f.key) ?? [],
        reserves: snapshot.markets.reduce((n, m) => n + m.reserves.length, 0),
        earn: snapshot.earn.length,
        rpcRequests: counter.rpc,
        httpRequests: counter.http,
      },
      'snapshot stored',
    );
  }

  /** The latest stored snapshot, parsed; null when there is none or it does not parse. */
  private async previousSnapshot(): Promise<AaveSnapshot | null> {
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, AAVE_MARKETS_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const parsed = aaveSnapshotSchema.safeParse(row?.payload);
    return parsed.success ? parsed.data : null;
  }
}

export function inkClient(counter: Counter): PublicClient {
  return createPublicClient({
    chain: ink,
    transport: fallback(
      INK_RPC.map((url) =>
        http(url, {
          retryCount: 1,
          timeout: 20_000,
          onFetchRequest: () => {
            counter.rpc += 1;
          },
        }),
      ),
      { rank: false },
    ),
    batch: { multicall: { batchSize: 8_192 } },
  }) as PublicClient;
}

async function getJson(url: string, counter: Counter): Promise<unknown> {
  counter.http += 1;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.json();
}

type Incentives = {
  supply: Map<string, number>;
  borrow: Map<string, number>;
  supplyPoints: Map<string, MerklPoints[]>;
  borrowPoints: Map<string, MerklPoints[]>;
  /** Avant holder campaigns, keyed by product token address. */
  hold: Map<string, number>;
  holdPoints: Map<string, MerklPoints[]>;
};

interface MerklRow {
  type?: string;
  identifier?: string;
  apr?: number;
  tvl?: number;
  protocol?: { id?: string } | null;
  tokens?: Array<{ address?: string }>;
  campaigns?: Array<{
    amount?: string;
    startTimestamp?: string | number;
    endTimestamp?: string | number;
    rewardToken?: {
      symbol?: string;
      name?: string;
      decimals?: number;
      type?: string;
      price?: number | null;
    };
  }> | null;
}

const merklUrl = (o: MerklRow) =>
  `https://app.merkl.xyz/opportunities/ink/${o.type}/${o.identifier}`;

/** Points campaigns of one opportunity: reward tokens Merkl prices at nothing (type PRETGE). */
function pointsOf(o: MerklRow): MerklPoints[] {
  const out = new Map<string, MerklPoints>();
  for (const c of o.campaigns ?? []) {
    const t = c.rewardToken;
    if (!t?.symbol || (t.type !== 'PRETGE' && t.type !== 'POINT' && t.price != null)) continue;
    const start = Number(c.startTimestamp);
    const end = Number(c.endTimestamp);
    const days = (end - start) / 86_400;
    const amount = Number(c.amount) / 10 ** (t.decimals ?? 18);
    if (!(days > 0) || !Number.isFinite(amount) || amount <= 0) continue;
    const prev = out.get(t.symbol);
    out.set(t.symbol, {
      symbol: t.symbol,
      name: t.name ?? t.symbol,
      perDay: (prev?.perDay ?? 0) + amount / days,
      endsAt: Math.max(prev?.endsAt ?? 0, end * 1000) || null,
      url: merklUrl(o),
      tvlUsd: Number.isFinite(o.tvl) && o.tvl! > 0 ? o.tvl! : null,
    });
  }
  return [...out.values()];
}

function add<T>(m: Map<string, T[]>, key: string, items: T[]) {
  if (items.length) m.set(key, [...(m.get(key) ?? []), ...items]);
}

/**
 * Live Merkl campaigns on Ink: Tydro reserves keyed by tokens[0] (underlying or aToken for supply,
 * variable debt token for borrow) and Avant holder campaigns keyed by the product token. APRs as
 * ratios; points campaigns kept apart because they have no APR.
 */
async function merklIncentives(counter: Counter, warn: (m: string) => void): Promise<Incentives> {
  const inc: Incentives = {
    supply: new Map(),
    borrow: new Map(),
    supplyPoints: new Map(),
    borrowPoints: new Map(),
    hold: new Map(),
    holdPoints: new Map(),
  };
  try {
    const rows = (await getJson(MERKL, counter)) as MerklRow[];
    for (const o of rows) {
      const protocol = o.protocol?.id;
      const apr = Number.isFinite(o.apr) ? o.apr! / 100 : 0;
      const points = pointsOf(o);
      if (protocol === 'avant' && o.identifier) {
        const key = o.identifier.toLowerCase();
        inc.hold.set(key, (inc.hold.get(key) ?? 0) + apr);
        add(inc.holdPoints, key, points);
        continue;
      }
      if (protocol !== 'tydro' || !o.tokens?.[0]?.address) continue;
      const key = o.tokens[0].address.toLowerCase();
      if (o.type === 'AAVE_NET_LENDING' || o.type === 'AAVE_SUPPLY') {
        if (apr > 0) inc.supply.set(key, (inc.supply.get(key) ?? 0) + apr);
        add(inc.supplyPoints, key, points);
      } else if (o.type === 'AAVE_NET_BORROWING' || o.type === 'AAVE_BORROW') {
        if (apr > 0) inc.borrow.set(key, (inc.borrow.get(key) ?? 0) + apr);
        add(inc.borrowPoints, key, points);
      }
    }
  } catch (err) {
    warn(`merkl incentives unavailable: ${err instanceof Error ? err.message : String(err)}`);
  }
  return inc;
}

/** Runs one read against a chain: Ink on its own fallback client, other chains through the RPC pool. */
export type Reader = <T>(fn: (client: PublicClient) => Promise<T>) => Promise<T>;

/** Calls per multicall request on pooled chains: Aave Core is ~60 reserves x 8 calls. */
const CHUNK = 120;
/** Blocks behind head to pin on pooled chains, so a lagging pool member still has the block. */
const PIN_LAG = 3n;

function readerFor(chainId: number, counter: Counter, log: Logger): Reader {
  if (chainId === INK_CHAIN_ID) {
    const client = inkClient(counter);
    return (fn) => fn(client);
  }
  const pool = rpcPool(chainId, log);
  return (fn) =>
    pool.call('archive', async (client) => {
      counter.rpc += 1;
      try {
        return await fn(client);
      } catch (err) {
        throw asEndpointError(err);
      }
    });
}

/**
 * Tenderly answers a rate limit with "Request exceeds defined limit" (HTTP 429), which the pool's
 * range-error test (rpc/errors.ts) takes for "shrink the range" and rethrows without trying another
 * endpoint. State reads have no range, so restate it as a plain 429: the pool cools the endpoint
 * down and moves on.
 */
export function asEndpointError(err: unknown): unknown {
  const text = err instanceof Error ? err.message : String(err);
  return /\b429\b|rate limit|exceeds defined limit/i.test(text)
    ? new Error('HTTP 429 from endpoint') // no cause: the range test reads it too
    : err;
}

type CallResult = { status: string; result?: unknown };

const multicall3Abi = parseAbi(['function getBlockNumber() view returns (uint256)']);
export const sentinel = (c: PublicClient) => ({
  address: (c.chain?.contracts?.multicall3?.address ??
    '0xcA11bde05977b3631167028862bE2a173976CA11') as Address,
  abi: multicall3Abi,
  functionName: 'getBlockNumber',
});

/** Multicall in sequential chunks through `read`, results in call order. */
async function multicallChunked(
  read: Reader,
  contracts: readonly unknown[],
  blockNumber: bigint,
  allowFailure: boolean,
  size = CHUNK,
): Promise<unknown[]> {
  const out: unknown[] = [];
  for (let i = 0; i < contracts.length; i += size) {
    const chunk = contracts.slice(i, i + size);
    const res = await read(async (c) => {
      if (!allowFailure) {
        return (await c.multicall({
          contracts: chunk as never,
          allowFailure: false,
          blockNumber,
          batchSize: 0,
        })) as unknown[];
      }
      // A sentinel call that cannot fail: an endpoint without eth_call fails every call instead of
      // throwing, and the sentinel failing tells that apart from calls that revert on this pool.
      const r = (await c.multicall({
        contracts: [sentinel(c), ...chunk] as never,
        allowFailure: true,
        blockNumber,
        batchSize: 0,
      })) as CallResult[];
      if (r[0]?.status !== 'success') throw new Error('multicall sentinel failed');
      return r.slice(1);
    });
    out.push(...res);
  }
  return out;
}

/** Reserve configuration bitmap (ReserveConfiguration.sol): bit 61 = borrowable in isolation. */
function isolationFlag(config: bigint, ltvBps: bigint, active: boolean): boolean | undefined {
  // Cross-check the layout on two fields the data provider also returns; on a mismatch say nothing.
  if ((config & 0xffffn) !== ltvBps || (((config >> 56n) & 1n) === 1n) !== active) return undefined;
  return ((config >> 61n) & 1n) === 1n;
}

/**
 * Every reserve of one Aave v3 style pool at one block. Merkl incentives only where `incentives`
 * is given (Tydro); elsewhere the rates exclude any and the market says so (incentivesRead false).
 */
async function readMarket(
  def: AaveMarketDef,
  read: Reader,
  blockNumber: bigint,
  blockTimestamp: bigint,
  incentives: Incentives | null,
  warn: (msg: string) => void,
): Promise<AaveMarket> {
  const provider = def.addressesProvider as Address;
  const pool = def.pool as Address;
  const [dataProvider, oracle, poolNow, marketId] = (await multicallChunked(
    read,
    [
      { address: provider, abi: providerAbi, functionName: 'getPoolDataProvider' },
      { address: provider, abi: providerAbi, functionName: 'getPriceOracle' },
      { address: provider, abi: providerAbi, functionName: 'getPool' },
      { address: provider, abi: providerAbi, functionName: 'getMarketId' },
    ],
    blockNumber,
    false,
  )) as [Address, Address, Address, string];
  if (poolNow.toLowerCase() !== def.pool.toLowerCase()) {
    throw new Error(`${def.key}: provider now points to pool ${poolNow}, not ${def.pool}`);
  }
  if (marketId !== def.marketId) {
    warn(`${def.key}: market id is now "${marketId}", reviewed as "${def.marketId}"`);
  }

  const tokens = (await read((c) =>
    c.readContract({
      address: dataProvider,
      abi: dataProviderAbi,
      functionName: 'getAllReservesTokens',
      blockNumber,
    }),
  )) as readonly { symbol: string; tokenAddress: Address }[];
  if (tokens.length === 0) throw new Error(`${def.key}: data provider returned no reserves`);

  // Round 1: per-asset reads that do not depend on each other.
  const perAsset = tokens.flatMap((t) => {
    const a = t.tokenAddress;
    const dp = { address: dataProvider, abi: dataProviderAbi, args: [a] } as const;
    return [
      { ...dp, functionName: 'getReserveConfigurationData' },
      { ...dp, functionName: 'getReserveData' },
      { ...dp, functionName: 'getReserveCaps' },
      { ...dp, functionName: 'getPaused' },
      { ...dp, functionName: 'getReserveTokensAddresses' },
      { ...dp, functionName: 'getInterestRateStrategyAddress' },
      { address: oracle, abi: oracleAbi, functionName: 'getAssetPrice', args: [a] },
      { address: oracle, abi: oracleAbi, functionName: 'getSourceOfAsset', args: [a] },
    ] as const;
  });
  const STRIDE = 8;
  const round1 = await multicallChunked(read, perAsset, blockNumber, false);
  const baseUnit = (await read((c) =>
    c.readContract({
      address: oracle,
      abi: oracleAbi,
      functionName: 'BASE_CURRENCY_UNIT',
      blockNumber,
    }),
  )) as bigint;

  // Round 2: depends on aToken / strategy addresses. Optional facts, so failures are allowed.
  const r1 = (i: number, k: number) => round1[i * STRIDE + k] as never as unknown as never;
  const R2 = 5;
  const round2 = (await multicallChunked(
    read,
    tokens.flatMap((t, i) => {
      const aToken = r1(i, 4)[0] as Address;
      const strategy = r1(i, 5) as Address;
      return [
        { address: t.tokenAddress, abi: erc20Abi, functionName: 'balanceOf', args: [aToken] },
        {
          address: strategy,
          abi: irmAbi,
          functionName: 'getInterestRateDataBps',
          args: [t.tokenAddress],
        },
        {
          address: dataProvider,
          abi: dataProviderAbi,
          functionName: 'getDebtCeiling',
          args: [t.tokenAddress],
        },
        { address: pool, abi: poolAbi, functionName: 'getConfiguration', args: [t.tokenAddress] },
        {
          address: dataProvider,
          abi: dataProviderAbi,
          functionName: 'getReserveEModeCategory',
          args: [t.tokenAddress],
        },
      ] as const;
    }),
    blockNumber,
    true,
  )) as CallResult[];

  // Pools before v3.2 (SparkLend) keep the rate parameters on the strategy itself, in ray.
  const legacyIrmIdx = tokens
    .map((_, i) => i)
    .filter((i) => round2[i * R2 + 1]?.status !== 'success');
  const legacyIrm = legacyIrmIdx.length
    ? ((await multicallChunked(
        read,
        legacyIrmIdx.flatMap((i) => {
          const strategy = r1(i, 5) as Address;
          return [
            { address: strategy, abi: legacyIrmAbi, functionName: 'OPTIMAL_USAGE_RATIO' },
            { address: strategy, abi: legacyIrmAbi, functionName: 'getBaseVariableBorrowRate' },
            { address: strategy, abi: legacyIrmAbi, functionName: 'getVariableRateSlope1' },
            { address: strategy, abi: legacyIrmAbi, functionName: 'getVariableRateSlope2' },
          ] as const;
        }),
        blockNumber,
        true,
      )) as CallResult[])
    : [];
  const rayToBps = (v: unknown) => aaveRayToNumber(v as bigint) * 10_000;
  const legacyIrmOf = new Map<number, NonNullable<RawAaveReserve['irm']>>();
  legacyIrmIdx.forEach((i, k) => {
    const res = legacyIrm.slice(k * 4, k * 4 + 4);
    if (res.some((x) => x?.status !== 'success')) return;
    legacyIrmOf.set(i, {
      strategy: r1(i, 5) as string,
      optimalUsageRatio: rayToBps(res[0]!.result),
      baseVariableBorrowRate: rayToBps(res[1]!.result),
      variableRateSlope1: rayToBps(res[2]!.result),
      variableRateSlope2: rayToBps(res[3]!.result),
    });
  });

  let eModes = new Map<string, AaveEMode[]>();
  try {
    eModes = await readEModes(
      read,
      pool,
      blockNumber,
      tokens.map((t) => t.tokenAddress),
    );
    const top = Math.max(0, ...[...eModes.values()].flat().map((e) => e.id));
    if (top >= EMODE_MAX_ID) {
      warn(`${def.key}: e-mode category ${top} in use, probe past ${EMODE_MAX_ID}`);
    }
    if (eModes.size === 0) {
      const legacyCategory = new Map<string, number>();
      tokens.forEach((t, i) => {
        const res = round2[i * R2 + 4];
        const id = res?.status === 'success' ? Number(res.result) : 0;
        if (id > 0) legacyCategory.set(t.tokenAddress.toLowerCase(), id);
      });
      if (legacyCategory.size) {
        eModes = await readLegacyEModes(read, pool, blockNumber, legacyCategory, tokens, (i) => {
          const cfg = r1(i, 0) as readonly unknown[];
          return {
            ltv: cfg[1] as bigint,
            collateral: cfg[5] as boolean,
            borrowing: cfg[6] as boolean,
          };
        });
      }
    }
  } catch (err) {
    warn(
      `${def.key}: e-mode categories unavailable: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const reserves = tokens.map((t, i) => {
    const cfg = r1(i, 0) as readonly [
      bigint,
      bigint,
      bigint,
      bigint,
      bigint,
      boolean,
      boolean,
      boolean,
      boolean,
      boolean,
    ];
    const data = r1(i, 1) as readonly bigint[];
    const caps = r1(i, 2) as readonly [bigint, bigint];
    const addrs = r1(i, 4) as readonly [string, string, string];
    const irmRes = round2[i * R2 + 1];
    const irmData =
      irmRes?.status === 'success'
        ? (irmRes.result as {
            optimalUsageRatio: number;
            baseVariableBorrowRate: number;
            variableRateSlope1: number;
            variableRateSlope2: number;
          })
        : null;
    const ceilingRes = round2[i * R2 + 2];
    const configRes = round2[i * R2 + 3];
    const key = t.tokenAddress.toLowerCase();
    const raw: RawAaveReserve = {
      asset: t.tokenAddress,
      symbol: t.symbol,
      decimals: Number(cfg[0]),
      priceRaw: r1(i, 6) as bigint,
      baseCurrencyUnit: baseUnit,
      oracleSource: r1(i, 7) as string,
      aToken: addrs[0],
      variableDebtToken: addrs[2],
      totalAToken: data[2]!,
      totalVariableDebt: data[4]!,
      availableLiquidity:
        round2[i * R2]?.status === 'success' ? (round2[i * R2]!.result as bigint) : 0n,
      liquidityRate: data[5]!,
      variableBorrowRate: data[6]!,
      ltv: cfg[1],
      liquidationThreshold: cfg[2],
      liquidationBonus: cfg[3],
      reserveFactor: cfg[4],
      supplyCap: caps[1],
      borrowCap: caps[0],
      usageAsCollateralEnabled: cfg[5],
      borrowingEnabled: cfg[6],
      isActive: cfg[8],
      isFrozen: cfg[9],
      isPaused: r1(i, 3) as boolean,
      irm: irmData ? { strategy: r1(i, 5) as string, ...irmData } : (legacyIrmOf.get(i) ?? null),
      incentivesApr: incentives
        ? (incentives.supply.get(key) ?? incentives.supply.get(addrs[0].toLowerCase()) ?? null)
        : null,
      incentivesBorrowApr: incentives?.borrow.get(addrs[2].toLowerCase()) ?? null,
      supplyPoints: incentives
        ? (incentives.supplyPoints.get(key) ?? incentives.supplyPoints.get(addrs[0].toLowerCase()))
        : undefined,
      borrowPoints: incentives?.borrowPoints.get(addrs[2].toLowerCase()),
      eModes: eModes.get(key),
      ...(ceilingRes?.status === 'success' ? { debtCeiling: ceilingRes.result as bigint } : {}),
      ...(configRes?.status === 'success'
        ? (() => {
            const flag = isolationFlag(
              BigInt((configRes.result as { data: bigint }).data),
              cfg[1],
              cfg[8],
            );
            return flag === undefined ? {} : { borrowableInIsolation: flag };
          })()
        : {}),
    };
    return buildAaveReserve(raw);
  });

  return {
    key: def.key,
    protocol: def.protocol,
    name: def.name,
    ...(def.sourceUrl ? { sourceUrl: def.sourceUrl } : {}),
    checkedAt: def.checkedAt,
    incentivesRead: incentives !== null,
    chainId: def.chainId,
    pool: def.pool,
    addressesProvider: def.addressesProvider,
    dataProvider,
    oracle,
    blockNumber: Number(blockNumber),
    blockTimestamp: Number(blockTimestamp),
    totalSuppliedUsd: sumUsd(reserves, 'totalSuppliedUsd'),
    totalBorrowedUsd: sumUsd(reserves, 'totalBorrowedUsd'),
    reserves,
  };
}

/**
 * Tydro's main pool (with the Avant products) and every other pool in AAVE_MARKETS, each at its own pinned
 * block. Tydro failing throws (Avant is priced from it). Another pool failing is logged, recorded
 * in `failed` and carried forward from `previous` when that snapshot has it.
 */
export async function collectAaveSnapshot(
  counter: Counter = { rpc: 0, http: 0 },
  warn: (msg: string) => void = () => {},
  log: Logger = defaultLogger,
  previous: AaveSnapshot | null = null,
  markets: readonly AaveMarketDef[] = AAVE_MARKETS,
): Promise<AaveSnapshot> {
  const tydroDef = markets.find((m) => m.protocol === 'tydro');
  if (!tydroDef) throw new Error('aave: Tydro missing from the market list');
  const client = inkClient(counter);
  const block = await client.getBlock();
  const blockNumber = block.number;
  const oldBlock = blockNumber - BigInt((WINDOW_DAYS * 86_400) / INK_BLOCK_SEC);

  const incentives = await merklIncentives(counter, warn);
  const tydro = await readMarket(
    tydroDef,
    (fn) => fn(client),
    blockNumber,
    block.timestamp,
    incentives,
    warn,
  );
  const reserves = tydro.reserves;

  // Every other pool on its own, one at a time (they share the mainnet pool's pacing).
  const out: AaveMarket[] = [tydro];
  const failed: { key: string; error: string }[] = [];
  for (const def of markets) {
    if (def === tydroDef) continue;
    try {
      const read = readerFor(def.chainId, counter, log);
      const head = await read((c) => c.getBlockNumber());
      const pinned = await read((c) => c.getBlock({ blockNumber: head - PIN_LAG }));
      // The Merkl campaigns read above are Tydro's on Ink, matched by token; its pools share none.
      const inc = def.protocol === 'tydro' ? incentives : null;
      const m = await readMarket(def, read, pinned.number, pinned.timestamp, inc, warn);
      const parsed = aaveMarketSchema.safeParse(m);
      if (!parsed.success) {
        throw new Error(`failed validation: ${JSON.stringify(parsed.error.issues.slice(0, 2))}`);
      }
      out.push(parsed.data);
    } catch (err) {
      const error = err instanceof Error ? err.message.slice(0, 300) : String(err);
      warn(`aave: ${def.key} failed: ${error}`);
      failed.push({ key: def.key, error });
      const prev = previous?.markets.find((m) => m.key === def.key);
      if (prev) out.push(prev);
    }
  }

  const kbtc = reserves.find((r) => r.asset.toLowerCase() === AVANT_INK.kbtc.toLowerCase());
  if (!kbtc) throw new Error('aave: kBTC reserve missing, cannot price Avant products');
  const products = await collectAvant(
    client,
    blockNumber,
    oldBlock,
    block.timestamp,
    kbtc.priceUsd,
  );
  const earn: AaveEarnProduct[] = products.map((p) => {
    const key = p.address.toLowerCase();
    const apr = incentives.hold.get(key);
    return {
      ...p,
      incentivesApr: apr ? apr : null,
      points: incentives.holdPoints.get(key) ?? [],
    };
  });

  const snapshot: AaveSnapshot = {
    fetchedAt: new Date().toISOString(),
    markets: out,
    earn,
    ...(failed.length ? { failed } : {}),
  };
  const parsed = aaveSnapshotSchema.safeParse(snapshot);
  if (!parsed.success) {
    throw new Error(
      `aave: snapshot failed validation: ${JSON.stringify(parsed.error.issues.slice(0, 3))}`,
    );
  }
  return parsed.data;
}

/**
 * Avant Bitcoin Yield on Ink. avkBTC is minted 1:1 against kBTC (8 -> 18 decimals), so both
 * tranches are priced with the Tydro oracle price of kBTC (documented assumption).
 */
async function collectAvant(
  client: PublicClient,
  head: bigint,
  old: bigint,
  headTs: bigint,
  kbtcUsd: number,
): Promise<Omit<AaveEarnProduct, 'incentivesApr' | 'points'>[]> {
  const one = 10n ** 18n;
  const sav = AVANT_INK.savkbtc as Address;
  const jr = AVANT_INK.avkbtcx as Address;
  const ps = AVANT_INK.priceStorage as Address;
  const calls = (blockNumber: bigint, withTotals: boolean) =>
    client.multicall({
      contracts: [
        { address: sav, abi: vaultAbi, functionName: 'convertToAssets', args: [one] },
        { address: ps, abi: priceStorageAbi, functionName: 'lastPrice' },
        ...(withTotals
          ? ([
              { address: sav, abi: vaultAbi, functionName: 'totalAssets' },
              { address: sav, abi: erc20Abi, functionName: 'totalSupply' },
              { address: jr, abi: erc20Abi, functionName: 'totalSupply' },
              { address: sav, abi: vaultAbi, functionName: 'cooldownDuration' },
            ] as const)
          : []),
      ] as never,
      allowFailure: false,
      blockNumber,
    }) as Promise<unknown[]>;
  const [now, then] = await Promise.all([calls(head, true), calls(old, false)]);

  const oldBlock = await client.getBlock({ blockNumber: old });
  const seniorElapsed = Number(headTs - oldBlock.timestamp);
  const seniorNow = unitsToNumber(now[0] as bigint, 18);
  const seniorThen = unitsToNumber(then[0] as bigint, 18);
  const [jPriceNow, jTsNow] = now[1] as readonly [bigint, bigint];
  const [jPriceThen, jTsThen] = then[1] as readonly [bigint, bigint];
  const juniorNow = unitsToNumber(jPriceNow, 18);
  const juniorThen = unitsToNumber(jPriceThen, 18);

  // Avant's app shows the senior APY as the 24-hour change of the share price, compounded to a
  // year (it matched the app's own figure to 0.01 pp on 2026-12-18), and the junior APY as the
  // 7-day change of PriceStorage.lastPrice. Both are reproduced here from the chain.
  const blocksPerSec = Number(head - old) / Number(headTs - oldBlock.timestamp);
  const dayBlock = head - BigInt(Math.round(86_400 * blocksPerSec));
  const [dayTs, dayRate] = await Promise.all([
    client.getBlock({ blockNumber: dayBlock }).then((b) => b.timestamp),
    client.readContract({
      address: sav,
      abi: vaultAbi,
      functionName: 'convertToAssets',
      args: [one],
      blockNumber: dayBlock,
    }) as Promise<bigint>,
  ]);
  const dayElapsed = Number(headTs - dayTs);
  const seniorReported = sharePriceApy(seniorNow, unitsToNumber(dayRate, 18), dayElapsed);
  const juniorReported = sharePriceApy(juniorNow, juniorThen, Number(jTsNow - jTsThen));

  const asset = { address: AVANT_INK.avkbtc, symbol: 'avkBTC', decimals: 18, priceUsd: kbtcUsd };
  const seniorAssets = unitsToNumber(now[2] as bigint, 18);
  const juniorSupply = unitsToNumber(now[4] as bigint, 18);
  const juniorAssets = juniorSupply * juniorNow;

  return [
    {
      protocol: 'avant',
      via: 'tydro',
      chainId: INK_CHAIN_ID,
      address: AVANT_INK.savkbtc,
      name: 'Staked avkBTC',
      symbol: 'savkBTC',
      tranche: 'senior',
      decimals: 18,
      asset,
      totalAssets: seniorAssets,
      totalSupply: unitsToNumber(now[3] as bigint, 18),
      tvlUsd: seniorAssets * kbtcUsd,
      sharePrice: seniorNow,
      sharePrice7dAgo: seniorThen,
      apy: sharePriceApy(seniorNow, seniorThen, seniorElapsed),
      apyWindowDays: seniorElapsed / 86_400,
      apyDerivation: 'ERC-4626 convertToAssets(1e18) now vs 7d ago, compounded to a year',
      apyReported: seniorReported,
      apyReportedWindowDays: dayElapsed / 86_400,
      apyReportedSource: AVANT_REPORTED_SOURCE.senior,
      cooldownSeconds: Number(now[5]),
    },
    {
      protocol: 'avant',
      via: 'tydro',
      chainId: INK_CHAIN_ID,
      address: AVANT_INK.avkbtcx,
      name: 'avkBTC MAX',
      symbol: 'avkBTCx',
      tranche: 'junior',
      decimals: 18,
      asset,
      totalAssets: juniorAssets,
      totalSupply: juniorSupply,
      tvlUsd: juniorAssets * kbtcUsd,
      sharePrice: juniorNow,
      sharePrice7dAgo: juniorThen,
      apy: sharePriceApy(juniorNow, juniorThen, Number(jTsNow - jTsThen)),
      apyWindowDays: Number(jTsNow - jTsThen) / 86_400,
      apyDerivation:
        'PriceStorage.lastPrice() now vs 7d ago (price timestamps), compounded to a year',
      apyReported: juniorReported,
      apyReportedWindowDays: Number(jTsNow - jTsThen) / 86_400,
      apyReportedSource: AVANT_REPORTED_SOURCE.junior,
      cooldownSeconds: null,
    },
  ];
}

/** Dry run: prints the snapshot, writes nothing. `bun src/pipelines/aave-markets.ts > out.json` */
if (import.meta.main) {
  const counter: Counter = { rpc: 0, http: 0 };
  const snap = await collectAaveSnapshot(
    counter,
    (m) => console.error('warn:', m),
    pino({ level: 'warn' }, pino.destination(2)),
  );
  process.stdout.write(JSON.stringify(snap, null, 2) + '\n');
  console.error(`requests: rpc=${counter.rpc} http=${counter.http}`);
}
