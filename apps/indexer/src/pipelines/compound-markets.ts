import { apiSnapshots } from '@bearing/db';
import {
  COMET_MARKETS,
  COMPOUND_MARKETS_SOURCE,
  buildCometMarket,
  cometMarketSchema,
  compoundSnapshotSchema,
  type CometDef,
  type CometMarket,
  type CompoundSnapshot,
  type RawCometCollateral,
} from '@bearing/core';
import { desc, eq } from 'drizzle-orm';
import { parseAbi, type Address, type PublicClient } from 'viem';
import pino from 'pino';
import { logger as defaultLogger, type Logger } from '../logger';
import { rpcPool } from '../rpc/pool';
import { asEndpointError, sentinel } from './aave-markets';
import { Pipeline } from './base';

/**
 * Compound v3 (Comet) markets on Ethereum and Arbitrum (COMET_MARKETS), read on-chain through the
 * shared RPC pool: base supply and borrow rates, totals, rate model, pause flags and every
 * collateral's factors, cap and total. One pinned block per chain, a few blocks behind head.
 * Hourly. A Comet that fails is carried forward from the previous snapshot and listed in `failed`;
 * the run throws only when every Comet fails. COMP rewards are not read.
 */
const HOUR = 3_600_000;
const PIN_LAG = 3n;
const CHUNK = 120;

const cometAbi = parseAbi([
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function baseToken() view returns (address)',
  'function baseTokenPriceFeed() view returns (address)',
  'function getPrice(address) view returns (uint256)',
  'function getUtilization() view returns (uint256)',
  'function getSupplyRate(uint256) view returns (uint64)',
  'function getBorrowRate(uint256) view returns (uint64)',
  'function totalSupply() view returns (uint256)',
  'function totalBorrow() view returns (uint256)',
  'function baseBorrowMin() view returns (uint256)',
  'function getReserves() view returns (int256)',
  'function targetReserves() view returns (uint256)',
  'function storeFrontPriceFactor() view returns (uint256)',
  'function numAssets() view returns (uint8)',
  'function getAssetInfo(uint8) view returns ((uint8 offset,address asset,address priceFeed,uint64 scale,uint64 borrowCollateralFactor,uint64 liquidateCollateralFactor,uint64 liquidationFactor,uint128 supplyCap))',
  'function getAssetInfoByAddress(address) view returns ((uint8 offset,address asset,address priceFeed,uint64 scale,uint64 borrowCollateralFactor,uint64 liquidateCollateralFactor,uint64 liquidationFactor,uint128 supplyCap))',
  'function totalsCollateral(address) view returns (uint128 totalSupplyAsset,uint128 _reserved)',
  'function supplyKink() view returns (uint256)',
  'function supplyPerSecondInterestRateSlopeLow() view returns (uint256)',
  'function supplyPerSecondInterestRateSlopeHigh() view returns (uint256)',
  'function supplyPerSecondInterestRateBase() view returns (uint256)',
  'function borrowKink() view returns (uint256)',
  'function borrowPerSecondInterestRateSlopeLow() view returns (uint256)',
  'function borrowPerSecondInterestRateSlopeHigh() view returns (uint256)',
  'function borrowPerSecondInterestRateBase() view returns (uint256)',
  'function isSupplyPaused() view returns (bool)',
  'function isTransferPaused() view returns (bool)',
  'function isWithdrawPaused() view returns (bool)',
  'function isAbsorbPaused() view returns (bool)',
  'function isBuyPaused() view returns (bool)',
]);
const erc20Abi = parseAbi([
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
]);

export interface Counter {
  rpc: number;
}
type Reader = <T>(fn: (client: PublicClient) => Promise<T>) => Promise<T>;
type CallResult = { status: string; result?: unknown };

async function multicall(
  read: Reader,
  contracts: readonly unknown[],
  blockNumber: bigint,
): Promise<CallResult[]> {
  const out: CallResult[] = [];
  for (let i = 0; i < contracts.length; i += CHUNK) {
    const chunk = contracts.slice(i, i + CHUNK);
    const res = await read(async (c) => {
      // The sentinel cannot fail: when it does, the endpoint did not run the calls (flashbots
      // answers every eth_call with an error), so throw and let the pool try the next one.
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

const ok = <T>(r: CallResult | undefined): T | null =>
  r?.status === 'success' ? (r.result as T) : null;
function must<T>(r: CallResult | undefined, what: string): T {
  if (r?.status !== 'success') throw new Error(`${what} failed`);
  return r.result as T;
}

const SCALARS = [
  'name',
  'symbol',
  'baseToken',
  'baseTokenPriceFeed',
  'getUtilization',
  'totalSupply',
  'totalBorrow',
  'baseBorrowMin',
  'getReserves',
  'targetReserves',
  'storeFrontPriceFactor',
  'numAssets',
  'supplyKink',
  'supplyPerSecondInterestRateSlopeLow',
  'supplyPerSecondInterestRateSlopeHigh',
  'supplyPerSecondInterestRateBase',
  'borrowKink',
  'borrowPerSecondInterestRateSlopeLow',
  'borrowPerSecondInterestRateSlopeHigh',
  'borrowPerSecondInterestRateBase',
  'isSupplyPaused',
  'isTransferPaused',
  'isWithdrawPaused',
  'isAbsorbPaused',
  'isBuyPaused',
] as const;

/** One Comet at `block`. */
export async function readComet(
  def: CometDef,
  read: Reader,
  block: { number: bigint; timestamp: bigint },
): Promise<CometMarket> {
  const comet = def.comet as Address;
  const blockNumber = block.number;
  const s = await multicall(
    read,
    SCALARS.map((functionName) => ({ address: comet, abi: cometAbi, functionName })),
    blockNumber,
  );
  const v = <T>(name: (typeof SCALARS)[number]) => ok<T>(s[SCALARS.indexOf(name)]);
  const m = <T>(name: (typeof SCALARS)[number]) =>
    must<T>(s[SCALARS.indexOf(name)], `${def.key} ${name}`);
  const baseToken = m<Address>('baseToken');
  const baseFeed = m<Address>('baseTokenPriceFeed');
  const utilization = m<bigint>('getUtilization');
  const n = Number(m<number>('numAssets'));

  const infos = await multicall(
    read,
    [
      { address: comet, abi: cometAbi, functionName: 'getSupplyRate', args: [utilization] },
      { address: comet, abi: cometAbi, functionName: 'getBorrowRate', args: [utilization] },
      { address: comet, abi: cometAbi, functionName: 'getPrice', args: [baseFeed] },
      { address: baseToken, abi: erc20Abi, functionName: 'symbol' },
      { address: baseToken, abi: erc20Abi, functionName: 'decimals' },
      ...Array.from({ length: n }, (_, i) => ({
        address: comet,
        abi: cometAbi,
        functionName: 'getAssetInfo',
        args: [i],
      })),
      // The base token's USD price from the USD Comet on this chain, for markets quoted in base.
      ...(def.quote === 'base' && def.usdRef
        ? [
            {
              address: def.usdRef as Address,
              abi: cometAbi,
              functionName: 'getAssetInfoByAddress',
              args: [baseToken],
            },
          ]
        : []),
    ],
    blockNumber,
  );
  type Info = {
    asset: Address;
    priceFeed: Address;
    borrowCollateralFactor: bigint;
    liquidateCollateralFactor: bigint;
    liquidationFactor: bigint;
    supplyCap: bigint;
  };
  const assets = Array.from({ length: n }, (_, i) =>
    must<Info>(infos[5 + i], `${def.key} asset ${i}`),
  );
  const refInfo = def.quote === 'base' ? ok<Info>(infos[5 + n]) : null;

  const per = await multicall(
    read,
    [
      ...assets.flatMap((a) => [
        { address: a.asset, abi: erc20Abi, functionName: 'symbol' },
        { address: a.asset, abi: erc20Abi, functionName: 'decimals' },
        { address: comet, abi: cometAbi, functionName: 'getPrice', args: [a.priceFeed] },
        { address: comet, abi: cometAbi, functionName: 'totalsCollateral', args: [a.asset] },
      ]),
      ...(refInfo
        ? [
            {
              address: def.usdRef as Address,
              abi: cometAbi,
              functionName: 'getPrice',
              args: [refInfo.priceFeed],
            },
          ]
        : []),
    ],
    blockNumber,
  );

  const basePriceRaw = ok<bigint>(infos[2]);
  const baseSymbol = must<string>(infos[3], `${def.key} base symbol`);
  const baseDecimals = Number(must<number>(infos[4], `${def.key} base decimals`));
  let baseUsd: number | null = null;
  let baseUsdSource = '';
  if (def.quote === 'usd') {
    baseUsd = basePriceRaw === null ? null : Number(basePriceRaw) / 1e8;
    baseUsdSource = `this market's own ${baseSymbol} price feed (${baseFeed})`;
  } else {
    const refPrice = refInfo ? ok<bigint>(per[assets.length * 4]) : null;
    baseUsd = refPrice === null ? null : Number(refPrice) / 1e8;
    baseUsdSource = refInfo
      ? `the ${baseSymbol} price feed (${refInfo.priceFeed}) of the USD Comet ${def.usdRef} on the same chain, same block`
      : `no USD price: ${baseSymbol} is not a collateral of ${def.usdRef}`;
  }

  const collaterals: RawCometCollateral[] = assets.map((a, i) => {
    const totals = ok<readonly [bigint, bigint]>(per[i * 4 + 3]);
    return {
      asset: a.asset,
      symbol: ok<string>(per[i * 4]) ?? a.asset,
      decimals: Number(must<number>(per[i * 4 + 1], `${def.key} ${a.asset} decimals`)),
      priceFeed: a.priceFeed,
      priceRaw: ok<bigint>(per[i * 4 + 2]),
      borrowCollateralFactor: a.borrowCollateralFactor,
      liquidateCollateralFactor: a.liquidateCollateralFactor,
      liquidationFactor: a.liquidationFactor,
      supplyCap: a.supplyCap,
      totalSupplyAsset: totals ? totals[0] : 0n,
    };
  });

  const irmKeys = [
    'supplyKink',
    'supplyPerSecondInterestRateSlopeLow',
    'supplyPerSecondInterestRateSlopeHigh',
    'supplyPerSecondInterestRateBase',
    'borrowKink',
    'borrowPerSecondInterestRateSlopeLow',
    'borrowPerSecondInterestRateSlopeHigh',
    'borrowPerSecondInterestRateBase',
  ] as const;
  const irmVals = irmKeys.map((k) => v<bigint>(k));
  const pauseKeys = [
    'isSupplyPaused',
    'isTransferPaused',
    'isWithdrawPaused',
    'isAbsorbPaused',
    'isBuyPaused',
  ] as const;
  const pauseVals = pauseKeys.map((k) => v<boolean>(k));

  return buildCometMarket({
    def,
    blockNumber,
    blockTimestamp: block.timestamp,
    name: m<string>('name'),
    symbol: m<string>('symbol'),
    base: { address: baseToken, symbol: baseSymbol, decimals: baseDecimals, priceFeed: baseFeed },
    basePriceRaw,
    baseUsd,
    baseUsdSource,
    utilization,
    supplyRate: BigInt(must<bigint>(infos[0], `${def.key} supply rate`)),
    borrowRate: BigInt(must<bigint>(infos[1], `${def.key} borrow rate`)),
    totalSupply: m<bigint>('totalSupply'),
    totalBorrow: m<bigint>('totalBorrow'),
    baseBorrowMin: v<bigint>('baseBorrowMin') ?? 0n,
    reserves: v<bigint>('getReserves'),
    targetReserves: v<bigint>('targetReserves'),
    storeFrontPriceFactor: v<bigint>('storeFrontPriceFactor'),
    irm: irmVals.every((x) => x !== null)
      ? {
          supplyKink: irmVals[0]!,
          supplySlopeLow: irmVals[1]!,
          supplySlopeHigh: irmVals[2]!,
          supplyBase: irmVals[3]!,
          borrowKink: irmVals[4]!,
          borrowSlopeLow: irmVals[5]!,
          borrowSlopeHigh: irmVals[6]!,
          borrowBase: irmVals[7]!,
        }
      : null,
    paused: pauseVals.every((x) => x !== null)
      ? {
          supply: pauseVals[0]!,
          transfer: pauseVals[1]!,
          withdraw: pauseVals[2]!,
          absorb: pauseVals[3]!,
          buy: pauseVals[4]!,
        }
      : null,
    collaterals,
  });
}

/** Every Comet in `markets`, one pinned block per chain. Throws only when every Comet fails. */
export async function collectCompoundSnapshot(
  counter: Counter = { rpc: 0 },
  warn: (msg: string) => void = () => {},
  log: Logger = defaultLogger,
  previous: CompoundSnapshot | null = null,
  markets: readonly CometDef[] = COMET_MARKETS,
): Promise<CompoundSnapshot> {
  const out: CometMarket[] = [];
  const failed: { key: string; error: string }[] = [];
  for (const chainId of new Set(markets.map((m) => m.chainId))) {
    const pool = rpcPool(chainId, log);
    const read: Reader = (fn) =>
      pool.call('archive', async (c) => {
        counter.rpc += 1;
        try {
          return await fn(c);
        } catch (err) {
          throw asEndpointError(err);
        }
      });
    let block: { number: bigint; timestamp: bigint } | null = null;
    let blockError = '';
    try {
      const head = await read((c) => c.getBlockNumber());
      block = await read((c) => c.getBlock({ blockNumber: head - PIN_LAG }));
    } catch (err) {
      blockError = err instanceof Error ? err.message : String(err);
    }
    for (const def of markets.filter((m) => m.chainId === chainId)) {
      const id = `${def.chainId}:${def.key}`;
      try {
        if (!block) throw new Error(`no block: ${blockError}`);
        const m = await readComet(def, read, block);
        const parsed = cometMarketSchema.safeParse(m);
        if (!parsed.success) {
          throw new Error(`failed validation: ${JSON.stringify(parsed.error.issues.slice(0, 2))}`);
        }
        out.push(parsed.data);
      } catch (err) {
        const error = err instanceof Error ? err.message.slice(0, 300) : String(err);
        warn(`compound: ${id} failed: ${error}`);
        failed.push({ key: id, error });
        const prev = previous?.markets.find((p) => p.chainId === def.chainId && p.key === def.key);
        if (prev) out.push(prev);
      }
    }
  }
  if (failed.length === markets.length) {
    throw new Error(`compound: every Comet failed: ${failed[0]?.error ?? ''}`);
  }
  const snapshot: CompoundSnapshot = {
    fetchedAt: new Date().toISOString(),
    markets: out,
    ...(failed.length ? { failed } : {}),
  };
  const parsed = compoundSnapshotSchema.safeParse(snapshot);
  if (!parsed.success) {
    throw new Error(
      `compound: snapshot failed validation: ${JSON.stringify(parsed.error.issues.slice(0, 3))}`,
    );
  }
  return parsed.data;
}

/** Hourly snapshot (source 'compound:markets'). */
export class CompoundMarketsPipeline extends Pipeline {
  readonly name = 'compound-markets';
  readonly intervalMs = 5 * 60_000;

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs(COMPOUND_MARKETS_SOURCE)) < HOUR - 5 * 60_000) return;
    const counter: Counter = { rpc: 0 };
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, COMPOUND_MARKETS_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const prev = compoundSnapshotSchema.safeParse(row?.payload);
    const snapshot = await collectCompoundSnapshot(
      counter,
      (msg) => this.logger.warn({ pipeline: this.name }, msg),
      this.logger,
      prev.success ? prev.data : null,
    );
    await this.db
      .insert(apiSnapshots)
      .values({ source: COMPOUND_MARKETS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      {
        pipeline: this.name,
        markets: snapshot.markets.length,
        failed: snapshot.failed?.map((f) => f.key) ?? [],
        rpcRequests: counter.rpc,
      },
      'snapshot stored',
    );
  }
}

/** Dry run: prints the snapshot, writes nothing. `bun src/pipelines/compound-markets.ts > out.json` */
if (import.meta.main) {
  const counter: Counter = { rpc: 0 };
  const snap = await collectCompoundSnapshot(
    counter,
    (m) => console.error('warn:', m),
    pino({ level: 'warn' }, pino.destination(2)),
  );
  process.stdout.write(JSON.stringify(snap, null, 2) + '\n');
  console.error(`requests: rpc=${counter.rpc}`);
}
