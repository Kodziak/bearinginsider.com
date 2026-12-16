import { apiSnapshots } from '@bearing/db';
import {
  CURVANCE_CHAIN_ID,
  CURVANCE_EARN_VAULTS,
  CURVANCE_MARKETS_SOURCE,
  CURVANCE_REGISTRY,
  buildCurvanceMarket,
  curvanceMarketSchema,
  curvanceSnapshotSchema,
  type CurvanceMarket,
  type CurvanceSnapshot,
  type RawCurvanceMarket,
  type RawCurvanceToken,
} from '@bearing/core';
import { desc, eq } from 'drizzle-orm';
import { parseAbi, type Address, type PublicClient } from 'viem';
import pino from 'pino';
import { logger as defaultLogger, type Logger } from '../logger';
import { rpcPool } from '../rpc/pool';
import { asEndpointError, sentinel } from './aave-markets';
import { Pipeline } from './base';

/**
 * Curvance lending markets on Monad, read on-chain through the shared RPC pool at one pinned block
 * a few blocks behind head: every market manager the CentralRegistry lists, its two cTokens, the
 * rate model's current rate, caps, risk parameters, pause flags and the oracle's USD price of each
 * underlying. Hourly. A market that fails is carried forward from the previous snapshot and listed
 * in `failed`; the run throws only when every market fails. Incentives are not read.
 */
const HOUR = 3_600_000;
const PIN_LAG = 3n;
const CHUNK = 120;

const registryAbi = parseAbi([
  'function marketManagers() view returns (address[])',
  'function oracleManager() view returns (address)',
]);
const managerAbi = parseAbi([
  'function queryTokensListed() view returns (address[])',
  'function redeemPaused() view returns (uint8)',
  'function liquidationPaused() view returns (uint8)',
  'function transferPaused() view returns (uint8)',
  'function MIN_HOLD_PERIOD() view returns (uint256)',
  'function collateralCaps(address) view returns (uint256)',
  'function debtCaps(address) view returns (uint256)',
  'function collConfig(address) view returns (uint256,uint256,uint256)',
  'function liquidationConfig(address) view returns (uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256)',
  'function actionsPaused(address) view returns (bool,bool,bool)',
]);
const tokenAbi = parseAbi([
  'function asset() view returns (address)',
  'function symbol() view returns (string)',
  'function name() view returns (string)',
  'function decimals() view returns (uint8)',
  'function totalAssets() view returns (uint256)',
  'function totalSupply() view returns (uint256)',
  'function marketCollateralPosted() view returns (uint256)',
  'function marketOutstandingDebt() view returns (uint256)',
  'function assetsHeld() view returns (uint256)',
  'function interestFee() view returns (uint256)',
  'function vestingPeriod() view returns (uint256)',
  'function getYieldInformation() view returns (uint256,uint256,uint256,uint256)',
  'function IRM() view returns (address)',
  'function balanceOf(address) view returns (uint256)',
]);
const irmAbi = parseAbi(['function predictedBorrowRate(uint256,uint256) view returns (uint256)']);
const assetAbi = parseAbi([
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function expiry() view returns (uint256)',
]);
const oracleAbi = parseAbi(['function getPrice(address,bool,bool) view returns (uint256,uint256)']);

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
      // The sentinel cannot fail: when it does, the endpoint did not run the calls, so throw and
      // let the pool try the next one.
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

const TOKEN_FNS = [
  'asset',
  'symbol',
  'name',
  'decimals',
  'totalAssets',
  'totalSupply',
  'marketCollateralPosted',
  'marketOutstandingDebt',
  'assetsHeld',
  'interestFee',
  'vestingPeriod',
  'getYieldInformation',
  'IRM',
] as const;
const MANAGER_TOKEN_FNS = [
  'collateralCaps',
  'debtCaps',
  'collConfig',
  'liquidationConfig',
  'actionsPaused',
] as const;

/** One market manager and its two cTokens at `blockNumber`. */
export async function readCurvanceMarket(
  manager: Address,
  oracle: Address,
  read: Reader,
  blockNumber: bigint,
): Promise<RawCurvanceMarket> {
  const head = await multicall(
    read,
    [
      { address: manager, abi: managerAbi, functionName: 'queryTokensListed' },
      { address: manager, abi: managerAbi, functionName: 'redeemPaused' },
      { address: manager, abi: managerAbi, functionName: 'liquidationPaused' },
      { address: manager, abi: managerAbi, functionName: 'transferPaused' },
      { address: manager, abi: managerAbi, functionName: 'MIN_HOLD_PERIOD' },
    ],
    blockNumber,
  );
  const tokens = must<readonly Address[]>(head[0], `${manager} tokens`);
  if (tokens.length !== 2) throw new Error(`${manager} lists ${tokens.length} tokens, expected 2`);

  const perToken = await multicall(
    read,
    tokens.flatMap((t) => [
      ...TOKEN_FNS.map((functionName) => ({ address: t, abi: tokenAbi, functionName })),
      ...MANAGER_TOKEN_FNS.map((functionName) => ({
        address: manager,
        abi: managerAbi,
        functionName,
        args: [t],
      })),
      ...CURVANCE_EARN_VAULTS.map((v) => ({
        address: t,
        abi: tokenAbi,
        functionName: 'balanceOf',
        args: [v.address],
      })),
    ]),
    blockNumber,
  );
  const width = TOKEN_FNS.length + MANAGER_TOKEN_FNS.length + CURVANCE_EARN_VAULTS.length;

  const slots = tokens.map((t, i) => {
    const at = (fn: string, group: readonly string[], base: number) =>
      perToken[i * width + base + group.indexOf(fn)];
    const f = (fn: (typeof TOKEN_FNS)[number]) => at(fn, TOKEN_FNS, 0);
    const mf = (fn: (typeof MANAGER_TOKEN_FNS)[number]) =>
      at(fn, MANAGER_TOKEN_FNS, TOKEN_FNS.length);
    const vaults = CURVANCE_EARN_VAULTS.map((v, k) => ({
      vault: v.address as string,
      shares:
        ok<bigint>(perToken[i * width + TOKEN_FNS.length + MANAGER_TOKEN_FNS.length + k]) ?? 0n,
    }));
    return { t, f, mf, vaults };
  });

  // Second stage: what depends on the first. The underlying's symbol, decimals, maturity and
  // oracle price; the rate model's rate at this token's own assets held and debt.
  const second = await multicall(
    read,
    slots.flatMap(({ t, f }) => {
      const asset = must<Address>(f('asset'), `${t} asset`);
      const irm = ok<Address>(f('IRM'));
      const held = ok<bigint>(f('assetsHeld'));
      const debt = must<bigint>(f('marketOutstandingDebt'), `${t} debt`);
      return [
        { address: asset, abi: assetAbi, functionName: 'symbol' },
        { address: asset, abi: assetAbi, functionName: 'decimals' },
        { address: asset, abi: assetAbi, functionName: 'expiry' },
        { address: oracle, abi: oracleAbi, functionName: 'getPrice', args: [asset, true, false] },
        irm && held !== null
          ? {
              address: irm,
              abi: irmAbi,
              functionName: 'predictedBorrowRate',
              args: [held, debt],
            }
          : {
              address: oracle,
              abi: oracleAbi,
              functionName: 'getPrice',
              args: [asset, true, true],
            },
      ];
    }),
    blockNumber,
  );

  const raw: RawCurvanceToken[] = slots.map(({ t, f, mf, vaults }, i) => {
    const s = (k: number) => second[i * 5 + k];
    const price = ok<readonly [bigint, bigint]>(s(3));
    const irm = ok<Address>(f('IRM'));
    const held = ok<bigint>(f('assetsHeld'));
    const yieldInfo = must<readonly [bigint, bigint, bigint, bigint]>(
      f('getYieldInformation'),
      `${t} yield`,
    );
    const coll = must<readonly [bigint, bigint, bigint]>(mf('collConfig'), `${t} collConfig`);
    const liq = must<readonly bigint[]>(mf('liquidationConfig'), `${t} liquidationConfig`);
    const actions = must<readonly [boolean, boolean, boolean]>(mf('actionsPaused'), `${t} actions`);
    const assetDecimals = Number(must<number>(s(1), `${t} asset decimals`));
    return {
      address: t,
      symbol: must<string>(f('symbol'), `${t} symbol`),
      name: must<string>(f('name'), `${t} name`),
      decimals: Number(must<number>(f('decimals'), `${t} decimals`)),
      asset: {
        address: must<string>(f('asset'), `${t} asset`),
        symbol: must<string>(s(0), `${t} asset symbol`),
        decimals: assetDecimals,
        priceRaw: price ? price[0] : null,
        priceError: price ? Number(price[1]) : null,
        expiry: ok<bigint>(s(2)),
      },
      totalAssets: must<bigint>(f('totalAssets'), `${t} totalAssets`),
      totalSupply: must<bigint>(f('totalSupply'), `${t} totalSupply`),
      marketCollateralPosted: must<bigint>(f('marketCollateralPosted'), `${t} collateral`),
      marketOutstandingDebt: must<bigint>(f('marketOutstandingDebt'), `${t} debt`),
      assetsHeld: held,
      interestFee: must<bigint>(f('interestFee'), `${t} interestFee`),
      vestingPeriod: must<bigint>(f('vestingPeriod'), `${t} vestingPeriod`),
      vestingRate: yieldInfo[0],
      vestingEnd: yieldInfo[1],
      predictedRate: irm && held !== null ? ok<bigint>(s(4)) : null,
      collateralCap: must<bigint>(mf('collateralCaps'), `${t} collateralCaps`),
      debtCap: must<bigint>(mf('debtCaps'), `${t} debtCaps`),
      collRatio: coll[0],
      collReqSoft: coll[1],
      collReqHard: coll[2],
      liqIncBase: liq[0]!,
      liqIncMax: liq[3]!,
      closeFactorBase: liq[4]!,
      actions: { mint: actions[0], collateralization: actions[1], borrow: actions[2] },
      vaultShares: vaults,
    };
  });

  return {
    manager,
    tokens: raw,
    redeemPaused: Number(must<number>(head[1], `${manager} redeemPaused`)) === 2,
    liquidationPaused: Number(must<number>(head[2], `${manager} liquidationPaused`)) === 2,
    transferPaused: Number(must<number>(head[3], `${manager} transferPaused`)) === 2,
    holdPeriodSeconds: Number(ok<bigint>(head[4]) ?? 0n),
  };
}

/** Every market the registry lists, one pinned block. Throws only when every market fails. */
export async function collectCurvanceSnapshot(
  counter: Counter = { rpc: 0 },
  warn: (msg: string) => void = () => {},
  log: Logger = defaultLogger,
  previous: CurvanceSnapshot | null = null,
): Promise<CurvanceSnapshot> {
  const pool = rpcPool(CURVANCE_CHAIN_ID, log);
  const read: Reader = (fn) =>
    pool.call('archive', async (c) => {
      counter.rpc += 1;
      try {
        return await fn(c);
      } catch (err) {
        throw asEndpointError(err);
      }
    });
  const headNumber = await read((c) => c.getBlockNumber());
  const blockNumber = headNumber - PIN_LAG;
  const block = await read((c) => c.getBlock({ blockNumber }));
  const registry = CURVANCE_REGISTRY as Address;
  const [managers, oracle] = await (async () => {
    const r = await multicall(
      read,
      [
        { address: registry, abi: registryAbi, functionName: 'marketManagers' },
        { address: registry, abi: registryAbi, functionName: 'oracleManager' },
      ],
      blockNumber,
    );
    return [must<readonly Address[]>(r[0], 'marketManagers'), must<Address>(r[1], 'oracleManager')];
  })();

  const out: CurvanceMarket[] = [];
  const failed: { key: string; error: string }[] = [];
  for (const manager of managers) {
    try {
      const raw = await readCurvanceMarket(manager, oracle, read, blockNumber);
      const parsed = curvanceMarketSchema.safeParse(buildCurvanceMarket(raw));
      if (!parsed.success) {
        throw new Error(`failed validation: ${JSON.stringify(parsed.error.issues.slice(0, 2))}`);
      }
      out.push(parsed.data);
    } catch (err) {
      const error = err instanceof Error ? err.message.slice(0, 300) : String(err);
      warn(`curvance: ${manager} failed: ${error}`);
      failed.push({ key: manager, error });
      const prev = previous?.markets.find((p) => p.manager.toLowerCase() === manager.toLowerCase());
      if (prev) out.push(prev);
    }
  }
  if (failed.length === managers.length) {
    throw new Error(`curvance: every market failed: ${failed[0]?.error ?? ''}`);
  }
  const snapshot: CurvanceSnapshot = {
    fetchedAt: new Date().toISOString(),
    chainId: CURVANCE_CHAIN_ID,
    registry,
    oracleManager: oracle,
    blockNumber: Number(blockNumber),
    blockTimestamp: Number(block.timestamp),
    markets: out,
    ...(failed.length ? { failed } : {}),
  };
  const parsed = curvanceSnapshotSchema.safeParse(snapshot);
  if (!parsed.success) {
    throw new Error(
      `curvance: snapshot failed validation: ${JSON.stringify(parsed.error.issues.slice(0, 3))}`,
    );
  }
  return parsed.data;
}

/** Hourly snapshot (source 'curvance:markets'). */
export class CurvanceMarketsPipeline extends Pipeline {
  readonly name = 'curvance-markets';
  readonly intervalMs = 5 * 60_000;

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs(CURVANCE_MARKETS_SOURCE)) < HOUR - 5 * 60_000) return;
    const counter: Counter = { rpc: 0 };
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, CURVANCE_MARKETS_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const prev = curvanceSnapshotSchema.safeParse(row?.payload);
    const snapshot = await collectCurvanceSnapshot(
      counter,
      (msg) => this.logger.warn({ pipeline: this.name }, msg),
      this.logger,
      prev.success ? prev.data : null,
    );
    await this.db
      .insert(apiSnapshots)
      .values({ source: CURVANCE_MARKETS_SOURCE, status: 200, payload: snapshot });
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

/** Dry run: prints the snapshot, writes nothing. `bun src/pipelines/curvance-markets.ts > out.json` */
if (import.meta.main) {
  const counter: Counter = { rpc: 0 };
  const snap = await collectCurvanceSnapshot(
    counter,
    (m) => console.error('warn:', m),
    pino({ level: 'warn' }, pino.destination(2)),
  );
  process.stdout.write(JSON.stringify(snap, null, 2) + '\n');
  console.error(`requests: rpc=${counter.rpc}`);
}
