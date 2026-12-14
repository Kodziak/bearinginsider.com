import { chainConfig } from '@bearing/chains';
import { apiSnapshots } from '@bearing/db';
import {
  AAVE_MARKETS_SOURCE,
  AVANT_INK,
  INK_CHAIN_ID,
  TYDRO_INK,
  aaveSnapshotSchema,
  buildAaveReserve,
  avantPercentToRatio,
  bonusToRatio,
  bpsToRatio,
  sharePriceApy,
  sumUsd,
  unitsToNumber,
  type AaveEMode,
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
import { Pipeline } from './base';

/**
 * Tydro (Aave v3 on Ink) lending reserves plus the Avant Earn products Tydro lists, read on-chain
 * at a single block through multicall. Hourly. Merkl (campaign APR) and Avant's APY endpoint are
 * best-effort extras: a failure there leaves null, a failure on-chain throws.
 *
 * Ink RPCs come from packages/chains (all archive and multicall3-capable). State reads need no
 * log range.
 */
export const INK_RPC = chainConfig(INK_CHAIN_ID).rpc.map((e) => e.url);
const HOUR = 3_600_000;
const WINDOW_DAYS = 7;
const INK_BLOCK_SEC = 1;
const MERKL = `https://api.merkl.xyz/v4/opportunities?chainId=${INK_CHAIN_ID}&items=100&status=LIVE&campaigns=true`;

export const providerAbi = parseAbi([
  'function getPoolDataProvider() view returns (address)',
  'function getPriceOracle() view returns (address)',
]);
export const dataProviderAbi = parseAbi([
  'function getAllReservesTokens() view returns ((string symbol,address tokenAddress)[])',
  'function getReserveConfigurationData(address) view returns (uint256 decimals,uint256 ltv,uint256 liquidationThreshold,uint256 liquidationBonus,uint256 reserveFactor,bool usageAsCollateralEnabled,bool borrowingEnabled,bool stableBorrowRateEnabled,bool isActive,bool isFrozen)',
  'function getReserveData(address) view returns (uint256 unbacked,uint256 accruedToTreasuryScaled,uint256 totalAToken,uint256 totalStableDebt,uint256 totalVariableDebt,uint256 liquidityRate,uint256 variableBorrowRate,uint256 stableBorrowRate,uint256 averageStableBorrowRate,uint256 liquidityIndex,uint256 variableBorrowIndex,uint40 lastUpdateTimestamp)',
  'function getReserveCaps(address) view returns (uint256 borrowCap,uint256 supplyCap)',
  'function getPaused(address) view returns (bool)',
  'function getReserveTokensAddresses(address) view returns (address aToken,address stableDebt,address variableDebt)',
  'function getInterestRateStrategyAddress(address) view returns (address)',
]);
export const poolAbi = parseAbi([
  'function getReservesList() view returns (address[])',
  'function getEModeCategoryCollateralConfig(uint8) view returns ((uint16 ltv,uint16 liquidationThreshold,uint16 liquidationBonus))',
  'function getEModeCategoryLabel(uint8) view returns (string)',
  'function getEModeCategoryCollateralBitmap(uint8) view returns (uint128)',
  'function getEModeCategoryBorrowableBitmap(uint8) view returns (uint128)',
]);
/** Category ids probed (Aave allows 255; Tydro uses a handful). An empty category ends nothing: ids may be sparse. */
const EMODE_MAX_ID = 32;

/**
 * E-mode categories per reserve id (position in pool.getReservesList), read on the v3.2+ pool.
 * A category exists when its collateral bitmap is non-zero. Pools without these views give {}.
 */
async function readEModes(
  client: PublicClient,
  blockNumber: bigint,
  assets: string[],
): Promise<Map<string, AaveEMode[]>> {
  const out = new Map<string, AaveEMode[]>();
  const pool = TYDRO_INK.pool as Address;
  const list = (await client.readContract({
    address: pool,
    abi: poolAbi,
    functionName: 'getReservesList',
    blockNumber,
  })) as Address[];
  const ids = Array.from({ length: EMODE_MAX_ID }, (_, i) => i + 1);
  const res = (await client.multicall({
    contracts: ids.flatMap((id) => [
      { address: pool, abi: poolAbi, functionName: 'getEModeCategoryCollateralConfig', args: [id] },
      { address: pool, abi: poolAbi, functionName: 'getEModeCategoryLabel', args: [id] },
      { address: pool, abi: poolAbi, functionName: 'getEModeCategoryCollateralBitmap', args: [id] },
      { address: pool, abi: poolAbi, functionName: 'getEModeCategoryBorrowableBitmap', args: [id] },
    ]) as never,
    allowFailure: true,
    blockNumber,
  })) as Array<{ status: string; result?: unknown }>;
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
    const snapshot = await collectAaveSnapshot(counter, (msg) =>
      this.logger.warn({ pipeline: this.name }, msg),
    );
    await this.db
      .insert(apiSnapshots)
      .values({ source: AAVE_MARKETS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      {
        pipeline: this.name,
        reserves: snapshot.markets.reduce((n, m) => n + m.reserves.length, 0),
        earn: snapshot.earn.length,
        rpcRequests: counter.rpc,
        httpRequests: counter.http,
      },
      'snapshot stored',
    );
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

async function reportedApy(url: string, counter: Counter): Promise<number | null> {
  try {
    const body = (await getJson(url, counter)) as { apy?: string | number };
    return avantPercentToRatio(body.apy);
  } catch {
    return null;
  }
}

export async function collectAaveSnapshot(
  counter: Counter = { rpc: 0, http: 0 },
  warn: (msg: string) => void = () => {},
): Promise<AaveSnapshot> {
  const client = inkClient(counter);
  const block = await client.getBlock();
  const blockNumber = block.number;
  const oldBlock = blockNumber - BigInt((WINDOW_DAYS * 86_400) / INK_BLOCK_SEC);
  const provider = TYDRO_INK.addressesProvider as Address;

  const [dataProvider, oracle] = (await Promise.all([
    client.readContract({
      address: provider,
      abi: providerAbi,
      functionName: 'getPoolDataProvider',
      blockNumber,
    }),
    client.readContract({
      address: provider,
      abi: providerAbi,
      functionName: 'getPriceOracle',
      blockNumber,
    }),
  ])) as [Address, Address];

  const tokens = await client.readContract({
    address: dataProvider,
    abi: dataProviderAbi,
    functionName: 'getAllReservesTokens',
    blockNumber,
  });
  if (tokens.length === 0) throw new Error('aave: data provider returned no reserves');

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
  const round1 = await client.multicall({
    contracts: perAsset as never,
    allowFailure: false,
    blockNumber,
  });
  const baseUnit = await client.readContract({
    address: oracle,
    abi: oracleAbi,
    functionName: 'BASE_CURRENCY_UNIT',
    blockNumber,
  });

  // Round 2: depends on aToken / strategy addresses.
  const r1 = (i: number, k: number) => round1[i * STRIDE + k] as never as unknown as never;
  const round2: Array<{ status: string; result?: unknown }> = (await client.multicall({
    contracts: tokens.flatMap((t, i) => {
      const aToken = r1(i, 4)[0] as Address;
      return [
        { address: t.tokenAddress, abi: erc20Abi, functionName: 'balanceOf', args: [aToken] },
        {
          address: r1(i, 5) as Address,
          abi: irmAbi,
          functionName: 'getInterestRateDataBps',
          args: [t.tokenAddress],
        },
      ] as const;
    }) as never,
    allowFailure: true,
    blockNumber,
  })) as never;

  const incentives = await merklIncentives(counter, warn);
  let eModes = new Map<string, AaveEMode[]>();
  try {
    eModes = await readEModes(
      client,
      blockNumber,
      tokens.map((t) => t.tokenAddress),
    );
  } catch (err) {
    warn(`e-mode categories unavailable: ${err instanceof Error ? err.message : String(err)}`);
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
    const irmRes = round2[i * 2 + 1];
    const irmData =
      irmRes?.status === 'success'
        ? (irmRes.result as {
            optimalUsageRatio: number;
            baseVariableBorrowRate: number;
            variableRateSlope1: number;
            variableRateSlope2: number;
          })
        : null;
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
        round2[i * 2]?.status === 'success' ? (round2[i * 2]!.result as bigint) : 0n,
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
      irm: irmData ? { strategy: r1(i, 5) as string, ...irmData } : null,
      incentivesApr:
        incentives.supply.get(key) ?? incentives.supply.get(addrs[0].toLowerCase()) ?? null,
      incentivesBorrowApr: incentives.borrow.get(addrs[2].toLowerCase()) ?? null,
      supplyPoints:
        incentives.supplyPoints.get(key) ?? incentives.supplyPoints.get(addrs[0].toLowerCase()),
      borrowPoints: incentives.borrowPoints.get(addrs[2].toLowerCase()),
      eModes: eModes.get(key),
    };
    return buildAaveReserve(raw);
  });

  const market: AaveMarket = {
    protocol: TYDRO_INK.protocol,
    chainId: TYDRO_INK.chainId,
    pool: TYDRO_INK.pool,
    addressesProvider: TYDRO_INK.addressesProvider,
    dataProvider,
    oracle,
    blockNumber: Number(blockNumber),
    blockTimestamp: Number(block.timestamp),
    totalSuppliedUsd: sumUsd(reserves, 'totalSuppliedUsd'),
    totalBorrowedUsd: sumUsd(reserves, 'totalBorrowedUsd'),
    reserves,
  };

  const kbtc = reserves.find((r) => r.asset.toLowerCase() === AVANT_INK.kbtc.toLowerCase());
  if (!kbtc) throw new Error('aave: kBTC reserve missing, cannot price Avant products');
  const products = await collectAvant(
    client,
    blockNumber,
    oldBlock,
    block.timestamp,
    kbtc.priceUsd,
    counter,
    warn,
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
    markets: [market],
    earn,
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
  counter: Counter,
  warn: (m: string) => void,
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

  const [seniorReported, juniorReported] = await Promise.all([
    reportedApy(AVANT_INK.apiSenior, counter),
    reportedApy(AVANT_INK.apiJunior, counter),
  ]);
  if (seniorReported === null || juniorReported === null) warn('avant reported APY unavailable');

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
      apyReportedSource: AVANT_INK.apiSenior,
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
      apyReportedSource: AVANT_INK.apiJunior,
      cooldownSeconds: null,
    },
  ];
}

if (import.meta.main) {
  const counter: Counter = { rpc: 0, http: 0 };
  const snap = await collectAaveSnapshot(counter, (m) => console.error('warn:', m));
  process.stdout.write(JSON.stringify(snap, null, 2) + '\n');
  console.error(`requests: rpc=${counter.rpc} http=${counter.http}`);
}
