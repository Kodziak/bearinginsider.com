import { CHAIN_IDS } from '@bearing/chains';
import {
  EULER_USD,
  EULER_VAULTS_SOURCE,
  eulerBatchUrl,
  eulerChainsUrl,
  eulerDetailSchema,
  eulerEntitiesUrl,
  eulerEntitySchema,
  eulerIntrinsicRowSchema,
  eulerIntrinsicUrl,
  eulerLabelSchema,
  eulerLabelsUrl,
  eulerListing,
  eulerListItemSchema,
  eulerListUrl,
  eulerPageSchema,
  eulerRewardRowSchema,
  eulerRewardsUrl,
  eulerSnapshotSchema,
  eulerUnitSymbol,
  isEulerLendingRow,
  toEulerVault,
  withEulerOnchain,
  type ChainlinkReference,
  type EulerDetail,
  type EulerEntity,
  type EulerIntrinsicRow,
  type EulerLabel,
  type EulerListItem,
  type EulerOnchainRead,
  type EulerRewardRow,
  type EulerSnapshot,
  type EulerVault,
  type FallbackPrice,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq } from 'drizzle-orm';
import { parseAbi, type Address, type PublicClient } from 'viem';
import { rpcPool, type RpcPool } from '../rpc/pool';
import { asEndpointError, sentinel } from './aave-markets';
import { Pipeline, type PipelineDeps } from './base';
import { loadFallbackPrices } from './morpho-prices';

/**
 * Hourly snapshot of Euler v2 lending vaults (source euler:vaults). Figures are read on-chain;
 * Euler's public Data API V3 (v3.euler.finance/v3) is the catalog.
 *
 * Catalog, from the API (about 20 requests a run, one at a time, 300 ms apart): the chain list; per
 * indexed chain the vault list (Euler's visibility verdict and TVL, for the listing rule: visible
 * or warning, not deprecated, listed for lending, $100K or more by Euler's TVL), one batch detail
 * POST (creation time, the rate model's type name, the escrow flag, and the figures used only when
 * the chain cannot be read), the labels (product, curator, deprecation); then entities, reward
 * campaigns and intrinsic APYs for all chains at once, and two filtered lists for hidden vaults and
 * chains we do not index. These have no chain path: the verdict and labels are Euler's own data.
 * A 429 or 5xx waits for Retry-After (or 5 s, doubling) up to three tries.
 *
 * Figures, on-chain (pool per chain, one pinned block a few blocks behind head, Multicall3 with a
 * sentinel, three rounds): per vault name, symbol, asset, totalAssets, cash, totalBorrows,
 * interestRate, interestFee, caps, interestRateModel, hookConfig, governorAdmin, creator, oracle,
 * unitOfAccount, LTVList, maxLiquidationDiscount, configFlags and convertToAssets; the asset's
 * symbol, decimals and name; the oracle router's getQuote of one asset in the unit of account; per
 * collateral LTVFull, LTVLiquidation and its asset and symbol. About 20 calls per vault plus 3 per
 * collateral, in 3 multicalls per chain for today's 26 vaults.
 *
 * USD: the vault's own oracle router prices one asset in the unit of account; a USD unit is taken as
 * is, ETH, BTC and EUR units are converted with the Chainlink reference feeds (row `chainlink`), a
 * token unit with another listed vault's oracle price of that token in USD, else our fallback price
 * of the token. A quote that reverts (a stale push oracle) falls back to our fallback price of the
 * asset (Chainlink by token, else CoinGecko), and the source says so.
 *
 * Failures: a chain whose list or batch fails keeps the previous snapshot's vault set and labels
 * (catalogCarried) and is still read on-chain. A chain that cannot be read keeps the API's figures
 * when the API answered (onchainFailed), else is left out (failedChains). Labels, rewards or
 * intrinsic APY failing leave those fields empty and set a flag. The run throws only when no chain
 * gives a vault.
 */
const HOUR = 3_600_000;
const GAP_MS = 300;
const FLOOR_USD = 100_000;
const INDEXED = new Set<number>(CHAIN_IDS);
const PIN_LAG = 3n;
const CHUNK = 60;

const CHAIN_NAME: Record<string, string> = {
  base: 'Base',
  hyperevm: 'HyperEVM',
  bsc: 'BNB Chain',
  unichain: 'Unichain',
  plasma: 'Plasma',
  avalanche: 'Avalanche',
  linea: 'Linea',
  arc: 'Arc',
  sonic: 'Sonic',
  optimism: 'Optimism',
  swell: 'Swell',
  berachain: 'Berachain',
  bob: 'BOB',
  tac: 'TAC',
};
const chainName = (n: string) => CHAIN_NAME[n] ?? n.charAt(0).toUpperCase() + n.slice(1);

export interface Counter {
  http: number;
  rpc: number;
}

/** USD prices the on-chain read converts with: fallback prices by token, Chainlink references. */
export interface EulerPrices {
  fallback: ReadonlyMap<string, FallbackPrice>;
  reference: ChainlinkReference | null;
}

export async function loadEulerPrices(db: PipelineDeps['db']): Promise<EulerPrices> {
  const [fallback, [ref]] = await Promise.all([
    loadFallbackPrices(db),
    db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, 'chainlink'))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1),
  ]);
  return { fallback, reference: (ref?.payload as ChainlinkReference | undefined) ?? null };
}

export class EulerVaultsPipeline extends Pipeline {
  readonly name = 'euler-vaults';
  readonly intervalMs = 5 * 60_000;

  constructor(
    deps: PipelineDeps,
    private readonly pools: Map<number, RpcPool> = new Map(
      [1, 42161, 143].map((id) => [id, rpcPool(id, deps.logger)]),
    ),
  ) {
    super(deps);
  }

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs(EULER_VAULTS_SOURCE)) < HOUR - 5 * 60_000) return;
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, EULER_VAULTS_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const prev = eulerSnapshotSchema.safeParse(row?.payload);
    const counter: Counter = { http: 0, rpc: 0 };
    const snapshot = await this.collect(
      prev.success ? prev.data : null,
      await loadEulerPrices(this.db),
      counter,
    );
    await this.db
      .insert(apiSnapshots)
      .values({ source: EULER_VAULTS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      {
        pipeline: this.name,
        vaults: snapshot.vaults.length,
        onchain: snapshot.vaults.filter((v) => v.onchainAt).length,
        failedChains: snapshot.failedChains,
        onchainFailed: snapshot.onchainFailed,
        catalogCarried: snapshot.catalogCarried,
        httpRequests: counter.http,
        rpcRequests: counter.rpc,
      },
      'snapshot stored',
    );
  }

  /** The catalog from Euler's API and every figure from the chain. Touches no database. */
  collect(
    prev: EulerSnapshot | null,
    prices: EulerPrices,
    counter: Counter = { http: 0, rpc: 0 },
  ): Promise<EulerSnapshot> {
    return collectEulerSnapshot(counter, (msg) => this.logger.warn({ pipeline: this.name }, msg), {
      pools: this.pools,
      prices,
      prev,
    });
  }
}

let nextAt = 0;
async function paced(url: string, counter: Counter, body?: unknown): Promise<unknown> {
  let backoff = 5_000;
  for (let attempt = 0; ; attempt++) {
    const wait = nextAt - Date.now();
    if (wait > 0) await Bun.sleep(wait);
    nextAt = Date.now() + GAP_MS;
    counter.http += 1;
    const res = await fetch(url, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    if (res.ok) return res.json();
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= 2) throw new Error(`${url} -> ${res.status}`);
    const retryAfter = Number(res.headers.get('retry-after') ?? 0) * 1_000;
    // A long Retry-After is a block, not a hiccup: give up this run instead of holding it.
    if (retryAfter > 120_000)
      throw new Error(`${url} -> ${res.status}, retry-after ${retryAfter}ms`);
    nextAt = Date.now() + Math.max(retryAfter, backoff);
    backoff *= 2;
  }
}

/** A row schema: anything with zod's safeParse. The indexer does not depend on zod itself. */
interface RowParser<T> {
  safeParse(x: unknown): { success: boolean; data?: T };
}

/** Every page of a paged GET (limit 100), parsed per row; drifted rows are skipped with a warning. */
async function allPages<T>(
  url: (offset: number) => string,
  row: RowParser<T>,
  counter: Counter,
  warn: (m: string) => void,
  maxPages = 10,
): Promise<{ rows: T[]; total: number }> {
  const rows: T[] = [];
  let total = 0;
  for (let page = 0; page < maxPages; page++) {
    const parsed = eulerPageSchema.safeParse(await paced(url(page * 100), counter));
    if (!parsed.success) throw new Error(`euler: page did not parse: ${url(page * 100)}`);
    total = parsed.data.meta?.total ?? parsed.data.data.length;
    for (const raw of parsed.data.data) {
      const r = row.safeParse(raw);
      if (r.success && r.data !== undefined) rows.push(r.data);
      else warn(`euler: row skipped, schema drift: ${JSON.stringify(raw).slice(0, 120)}`);
    }
    if ((page + 1) * 100 >= total || parsed.data.data.length === 0) break;
  }
  return { rows, total };
}

const tally = () => ({ vaults: 0, tvlUsd: 0 });
const addTo = (t: { vaults: number; tvlUsd: number }, tvl: number | null | undefined) => {
  t.vaults += 1;
  t.tvlUsd += tvl ?? 0;
};
const k = (chainId: number, address: string) => `${chainId}:${address.toLowerCase()}`;

type ChainRow = EulerSnapshot['chains'][number];

/** A vault that passed the listing rule, before its on-chain read. */
interface Entry {
  chainId: number;
  /** The API detail of this run, or null when the catalog was carried from the previous snapshot. */
  detail: EulerDetail | null;
  item: EulerListItem | null;
  /** Carried row from the previous snapshot (catalog carried). */
  carried: EulerVault | null;
}

// --- on-chain ------------------------------------------------------------------------------

const vaultAbi = parseAbi([
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function asset() view returns (address)',
  'function totalAssets() view returns (uint256)',
  'function cash() view returns (uint256)',
  'function totalBorrows() view returns (uint256)',
  'function interestRate() view returns (uint256)',
  'function interestFee() view returns (uint16)',
  'function caps() view returns (uint16, uint16)',
  'function interestRateModel() view returns (address)',
  'function hookConfig() view returns (address, uint32)',
  'function governorAdmin() view returns (address)',
  'function creator() view returns (address)',
  'function oracle() view returns (address)',
  'function unitOfAccount() view returns (address)',
  'function LTVList() view returns (address[])',
  'function maxLiquidationDiscount() view returns (uint16)',
  'function configFlags() view returns (uint32)',
  'function convertToAssets(uint256) view returns (uint256)',
  'function LTVFull(address) view returns (uint16, uint16, uint16, uint48, uint32)',
  'function LTVLiquidation(address) view returns (uint16)',
]);
const erc20Abi = parseAbi([
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function name() view returns (string)',
]);
const routerAbi = parseAbi([
  'function getQuote(uint256 inAmount, address base, address quote) view returns (uint256)',
]);

const VAULT_FNS = [
  'name',
  'symbol',
  'decimals',
  'asset',
  'totalAssets',
  'cash',
  'totalBorrows',
  'interestRate',
  'interestFee',
  'caps',
  'interestRateModel',
  'hookConfig',
  'governorAdmin',
  'creator',
  'oracle',
  'unitOfAccount',
  'LTVList',
  'maxLiquidationDiscount',
  'configFlags',
] as const;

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
      // The sentinel cannot fail: when it does, the endpoint did not run the calls.
      const r = (await c.multicall({
        contracts: [sentinel(c), ...chunk] as never,
        allowFailure: true,
        blockNumber,
        batchSize: 0,
      })) as CallResult[];
      if (r[0]?.status !== 'success')
        throw new Error(
          `multicall sentinel failed: ${String((r[0] as { error?: unknown } | undefined)?.error).slice(0, 160)}`,
        );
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

const DENOMINATED = (a: string) => eulerUnitSymbol(a, null) !== null;
const older = (...isos: string[]) =>
  isos.reduce((a, b) => (Date.parse(a) <= Date.parse(b) ? a : b));
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
/**
 * Shares to convert for the share price: many whole shares, so a 6-decimal asset keeps its
 * digits, but at most 1e30 base units, since EVK holds share amounts in a uint112 (about 5.2e33).
 */
const shareProbe = (decimals: number) => 10n ** BigInt(Math.min(decimals + 18, 30));

/** Raw figures of every vault, or an Error for a vault whose read failed. One pinned block. */
export async function readEulerChain(
  chainId: number,
  vaults: string[],
  pool: RpcPool,
  prices: EulerPrices,
  counter: Counter,
): Promise<Map<string, EulerOnchainRead | Error>> {
  const read: Reader = (fn) =>
    pool.call('any', async (c) => {
      counter.rpc += 1;
      try {
        return await fn(c);
      } catch (err) {
        throw asEndpointError(err);
      }
    });
  const head = await read((c) => c.getBlockNumber());
  const blockNumber = head - PIN_LAG;
  const block = await read((c) => c.getBlock({ blockNumber }));
  const readAt = new Date(Number(block.timestamp) * 1000).toISOString();

  // Round 1: the vault's own state.
  const r1 = await multicall(
    read,
    vaults.flatMap((address) =>
      VAULT_FNS.map((functionName) => ({
        address: address as Address,
        abi: vaultAbi,
        functionName,
      })),
    ),
    blockNumber,
  );
  const out = new Map<string, EulerOnchainRead | Error>();
  type First = {
    address: string;
    f: (fn: (typeof VAULT_FNS)[number]) => CallResult | undefined;
  };
  const firsts: First[] = vaults.map((address, i) => ({
    address,
    f: (fn) => r1[i * VAULT_FNS.length + VAULT_FNS.indexOf(fn)],
  }));

  // Round 2: what depends on round 1 (asset metadata, share price, oracle quote, collaterals).
  type Plan = {
    address: string;
    asset: Address;
    decimals: number;
    oracle: Address;
    unit: Address;
    ltvs: readonly Address[];
    base: number;
  };
  const plans: Plan[] = [];
  const calls2: unknown[] = [];
  const unitTokens = new Set<string>();
  for (const { address, f } of firsts) {
    try {
      const asset = must<Address>(f('asset'), 'asset');
      const decimals = Number(must<number>(f('decimals'), 'decimals'));
      const oracle = must<Address>(f('oracle'), 'oracle');
      const unit = must<Address>(f('unitOfAccount'), 'unitOfAccount');
      const ltvs = must<readonly Address[]>(f('LTVList'), 'LTVList');
      plans.push({ address, asset, decimals, oracle, unit, ltvs, base: calls2.length });
      if (!DENOMINATED(unit)) unitTokens.add(unit.toLowerCase());
      calls2.push(
        { address: asset, abi: erc20Abi, functionName: 'symbol' },
        { address: asset, abi: erc20Abi, functionName: 'decimals' },
        { address: asset, abi: erc20Abi, functionName: 'name' },
        {
          address,
          abi: vaultAbi,
          functionName: 'convertToAssets',
          args: [shareProbe(decimals)],
        },
        {
          address: oracle,
          abi: routerAbi,
          functionName: 'getQuote',
          args: [10n ** BigInt(decimals), asset, unit],
        },
        ...ltvs.flatMap((c) => [
          { address, abi: vaultAbi, functionName: 'LTVFull', args: [c] },
          { address, abi: vaultAbi, functionName: 'LTVLiquidation', args: [c] },
          { address: c, abi: vaultAbi, functionName: 'asset' },
        ]),
      );
    } catch (err) {
      out.set(address, new Error(`${address}: ${String(err).slice(0, 200)}`));
    }
  }
  const units = [...unitTokens];
  const unitBase = calls2.length;
  for (const u of units)
    calls2.push(
      { address: u, abi: erc20Abi, functionName: 'symbol' },
      { address: u, abi: erc20Abi, functionName: 'decimals' },
    );
  const r2 = calls2.length ? await multicall(read, calls2, blockNumber) : [];
  const unitMeta = new Map(
    units.map((u, i) => [
      u,
      {
        symbol: ok<string>(r2[unitBase + i * 2]),
        decimals: ok<number>(r2[unitBase + i * 2 + 1]),
      },
    ]),
  );

  // Round 3: collateral assets' symbols.
  const collAssets = [
    ...new Set(
      plans.flatMap((p) =>
        p.ltvs.flatMap((_, j) => {
          const a = ok<Address>(r2[p.base + 5 + j * 3 + 2]);
          return a ? [a.toLowerCase()] : [];
        }),
      ),
    ),
  ];
  const r3 = collAssets.length
    ? await multicall(
        read,
        collAssets.map((a) => ({ address: a as Address, abi: erc20Abi, functionName: 'symbol' })),
        blockNumber,
      )
    : [];
  const collSymbol = new Map(collAssets.map((a, i) => [a, ok<string>(r3[i])]));

  // Oracle prices in USD of assets of vaults whose unit is USD: the conversion for a token unit.
  const oracleUsd = new Map<string, { usd: number; source: string }>();
  for (const p of plans) {
    if (p.unit.toLowerCase() !== EULER_USD) continue;
    const q = ok<bigint>(r2[p.base + 4]);
    if (q && q > 0n)
      oracleUsd.set(p.asset.toLowerCase(), {
        usd: Number(q) / 1e18,
        source: `Euler oracle router ${short(p.oracle.toLowerCase())}`,
      });
  }
  const ref = (sym: string) => {
    const r = prices.reference?.[sym];
    return r && r.usd > 0 ? r : null;
  };
  /** One unit of account in USD. */
  const unitUsd = (unit: string): { usd: number; source: string | null; at: string } | null => {
    const u = unit.toLowerCase();
    if (u === EULER_USD) return { usd: 1, source: null, at: readAt };
    const den = eulerUnitSymbol(u, null);
    if (den) {
      const r = ref(den);
      return r
        ? { usd: r.usd, source: `Chainlink ${den}/USD`, at: older(readAt, r.updatedAt) }
        : null;
    }
    const o = oracleUsd.get(u);
    const sym = unitMeta.get(u)?.symbol ?? short(u);
    if (o) return { usd: o.usd, source: `${o.source}, ${sym}/USD`, at: readAt };
    const f = prices.fallback.get(`${chainId}:${u}`);
    return f ? { usd: f.price, source: f.source, at: older(readAt, f.at) } : null;
  };

  for (const p of plans) {
    const { f } = firsts.find((x) => x.address === p.address)!;
    try {
      const s = (j: number) => r2[p.base + j];
      const assetSymbol = must<string>(s(0), 'asset symbol');
      const unit = p.unit.toLowerCase();
      const meta = unitMeta.get(unit);
      const unitSymbol = eulerUnitSymbol(unit, meta?.symbol ?? null);
      // A token unit whose decimals() did not answer gives no usable quote (a guess could be off
      // by 10^12): the vault then takes the fallback price of its asset.
      const unitDecimals = DENOMINATED(unit)
        ? 18
        : meta?.decimals == null
          ? null
          : Number(meta.decimals);
      const quote = unitDecimals === null ? null : ok<bigint>(s(4));
      let price: EulerOnchainRead['price'] = null;
      const conv = quote && quote > 0n ? unitUsd(unit) : null;
      if (quote && quote > 0n && conv && unitDecimals !== null) {
        const oracle = `Euler oracle router ${short(p.oracle.toLowerCase())}, ${assetSymbol}/${unitSymbol ?? short(unit)}`;
        price = {
          usd: (Number(quote) / 10 ** unitDecimals) * conv.usd,
          source: conv.source ? `${oracle} × ${conv.source}` : oracle,
          at: conv.at,
        };
      } else {
        const fb = prices.fallback.get(`${chainId}:${p.asset.toLowerCase()}`);
        if (fb)
          price = {
            usd: fb.price,
            source: `${fb.source} (the vault's oracle gave no quote)`,
            at: older(readAt, fb.at),
          };
      }
      const caps = must<readonly [number, number]>(f('caps'), 'caps');
      const hook = must<readonly [Address, number]>(f('hookConfig'), 'hookConfig');
      const shares = shareProbe(p.decimals);
      const assets = ok<bigint>(s(3));
      out.set(p.address, {
        chainId,
        address: p.address.toLowerCase(),
        blockNumber: Number(blockNumber),
        readAt,
        name: must<string>(f('name'), 'name'),
        symbol: must<string>(f('symbol'), 'symbol'),
        asset: {
          address: p.asset.toLowerCase(),
          symbol: assetSymbol,
          decimals: Number(must<number>(s(1), 'asset decimals')),
          name: ok<string>(s(2)),
        },
        totalAssets: must<bigint>(f('totalAssets'), 'totalAssets'),
        cash: must<bigint>(f('cash'), 'cash'),
        totalBorrows: must<bigint>(f('totalBorrows'), 'totalBorrows'),
        interestRate: must<bigint>(f('interestRate'), 'interestRate'),
        interestFee: Number(must<number>(f('interestFee'), 'interestFee')),
        supplyCap: Number(caps[0]),
        borrowCap: Number(caps[1]),
        irm: must<string>(f('interestRateModel'), 'interestRateModel'),
        hookTarget: hook[0],
        hookedOps: Number(hook[1]),
        governor: must<string>(f('governorAdmin'), 'governorAdmin'),
        creator: must<string>(f('creator'), 'creator'),
        oracle: p.oracle,
        unitOfAccount: p.unit,
        unitSymbol,
        maxLiquidationDiscount: Number(
          must<number>(f('maxLiquidationDiscount'), 'maxLiquidationDiscount'),
        ),
        configFlags: Number(must<number>(f('configFlags'), 'configFlags')),
        sharePrice: assets === null ? null : { shares, assets },
        collaterals: p.ltvs.map((c, j) => {
          const full = must<readonly [number, number, number, number, number]>(
            s(5 + j * 3),
            `LTVFull ${c}`,
          );
          const asset = ok<Address>(s(5 + j * 3 + 2))?.toLowerCase() ?? null;
          return {
            vault: c,
            asset,
            symbol: asset ? (collSymbol.get(asset) ?? null) : null,
            borrowLtv: Number(full[0]),
            liquidationLtv: Number(ok<number>(s(5 + j * 3 + 1)) ?? full[1]),
            targetTimestamp: Number(full[3]),
            rampDuration: Number(full[4]),
          };
        }),
        price,
      });
    } catch (err) {
      out.set(p.address, new Error(`${p.address}: ${String(err).slice(0, 200)}`));
    }
  }
  return out;
}

// --- the run -------------------------------------------------------------------------------

export async function collectEulerSnapshot(
  counter: Counter,
  warn: (m: string) => void,
  opts: { pools: Map<number, RpcPool>; prices: EulerPrices; prev: EulerSnapshot | null },
): Promise<EulerSnapshot> {
  const { prev } = opts;
  const now = Date.now();
  const prevChains = new Map((prev?.chains ?? []).map((c) => [c.chainId, c]));
  const prevVaults = (chainId: number) => (prev?.vaults ?? []).filter((v) => v.chainId === chainId);

  let ours: number[];
  let others: { id: number; name: string }[] = [];
  let chainsOk = true;
  try {
    const chainsRaw = eulerPageSchema.parse(await paced(eulerChainsUrl, counter)).data as {
      id?: number;
      name?: string;
      status?: string;
    }[];
    const served = chainsRaw
      .filter((c) => typeof c.id === 'number' && (c.status ?? 'active') === 'active')
      .map((c) => ({ id: c.id!, name: chainName(c.name ?? String(c.id)) }));
    ours = served.filter((c) => INDEXED.has(c.id)).map((c) => c.id);
    others = served.filter((c) => !INDEXED.has(c.id));
  } catch (err) {
    chainsOk = false;
    warn(
      `euler: chain list failed, the previous snapshot's chains are kept: ${String(err).slice(0, 200)}`,
    );
    ours = [...prevChains.keys()];
  }

  const failedChains: number[] = [];
  const catalogCarried: number[] = [];
  const chains: ChainRow[] = [];
  const entries: Entry[] = [];
  const labels = new Map<string, EulerLabel>();
  let labelsOk = true;

  const carry = (chainId: number, why: string) => {
    const row = prevChains.get(chainId);
    const vaults = prevVaults(chainId);
    if (!row || vaults.length === 0) {
      failedChains.push(chainId);
      warn(`euler: chain ${chainId} left out: ${why}, and no previous snapshot to carry`);
      return;
    }
    warn(`euler: chain ${chainId} catalog carried from the previous snapshot: ${why}`);
    catalogCarried.push(chainId);
    chains.push(structuredClone(row));
    for (const v of vaults) entries.push({ chainId, detail: null, item: null, carried: v });
  };

  for (const chainId of ours) {
    if (!chainsOk) {
      carry(chainId, 'chain list failed');
      continue;
    }
    try {
      const { rows: items, total } = await allPages(
        (o) => eulerListUrl([chainId], o),
        eulerListItemSchema,
        counter,
        warn,
      );
      const row: ChainRow = {
        chainId,
        listed: total,
        included: tally(),
        deprecated: tally(),
        notLendable: tally(),
        collateralOnly: tally(),
        belowFloor: tally(),
        unpriced: 0,
      };
      const candidates: EulerListItem[] = [];
      for (const i of items) {
        const listing = eulerListing(i);
        const tvl = i.totalSupplyUsd;
        if (listing === 'deprecated') addTo(row.deprecated, tvl);
        else if (listing === 'not-lendable') addTo(row.notLendable, tvl);
        else if (tvl === null || tvl === undefined) row.unpriced += 1;
        else if (tvl < FLOOR_USD) addTo(row.belowFloor, tvl);
        else candidates.push(i);
      }
      const byAddr = new Map(candidates.map((i) => [i.address.toLowerCase(), i]));
      const picked: Entry[] = [];
      if (candidates.length > 0) {
        const batch = eulerPageSchema.parse(
          await paced(eulerBatchUrl, counter, {
            chainId,
            addresses: candidates.map((i) => i.address),
            include: ['collaterals'],
          }),
        );
        for (const raw of batch.data) {
          const d = eulerDetailSchema.safeParse(raw);
          if (!d.success) {
            warn(`euler: detail skipped, schema drift: ${JSON.stringify(raw).slice(0, 120)}`);
            continue;
          }
          const item = byAddr.get(d.data.address.toLowerCase());
          if (item) picked.push({ chainId, detail: d.data, item, carried: null });
        }
        // Labels for the candidates (at most 100 addresses a request).
        const addrs = picked.map((p) => p.item!.address);
        for (let i = 0; i < addrs.length; i += 100) {
          try {
            const page = eulerPageSchema.parse(
              await paced(eulerLabelsUrl(chainId, addrs.slice(i, i + 100)), counter),
            );
            for (const raw of page.data) {
              const l = eulerLabelSchema.safeParse(raw);
              if (l.success) labels.set(k(l.data.chainId, l.data.address), l.data);
            }
          } catch (err) {
            labelsOk = false;
            warn(`euler: labels for chain ${chainId} failed: ${String(err).slice(0, 200)}`);
          }
        }
      }
      // The labels can mark a vault deprecated before the visibility verdict does: either drops it.
      for (const p of picked) {
        const l = labels.get(k(chainId, p.item!.address));
        if (l?.isDeprecated || l?.resolved?.deprecated)
          addTo(row.deprecated, p.item!.totalSupplyUsd);
        else entries.push(p);
      }
      chains.push(row);
    } catch (err) {
      carry(chainId, String(err).slice(0, 200));
    }
  }

  // Only chains whose catalog answered are queried below.
  const okChains = chains.map((c) => c.chainId).filter((id) => !catalogCarried.includes(id));

  const entities = new Map<string, EulerEntity>();
  const rewards = new Map<string, EulerRewardRow>();
  const intrinsic = new Map<string, EulerIntrinsicRow>();
  let rewardsOk = true;
  let intrinsicOk = true;
  let hidden: EulerSnapshot['hidden'] = [];
  let otherChains: EulerSnapshot['otherChains'] = [];
  if (okChains.length > 0) {
    try {
      const { rows } = await allPages(
        (o) => `${eulerEntitiesUrl}&offset=${o}`,
        eulerEntitySchema,
        counter,
        warn,
        3,
      );
      for (const e of rows) entities.set(e.id, e);
    } catch (err) {
      labelsOk = false;
      warn(`euler: entities failed: ${String(err).slice(0, 200)}`);
    }

    try {
      const page = eulerPageSchema.parse(await paced(eulerRewardsUrl(okChains), counter));
      for (const raw of page.data) {
        const r = eulerRewardRowSchema.safeParse(raw);
        if (r.success) rewards.set(k(r.data.chainId, r.data.vault), r.data);
      }
    } catch (err) {
      rewardsOk = false;
      warn(`euler: rewards failed: ${String(err).slice(0, 200)}`);
    }

    try {
      const { rows } = await allPages(
        (o) => `${eulerIntrinsicUrl(okChains)}&offset=${o}`,
        eulerIntrinsicRowSchema,
        counter,
        warn,
        3,
      );
      for (const r of rows) intrinsic.set(k(r.chainId, r.address), r);
    } catch (err) {
      intrinsicOk = false;
      warn(`euler: intrinsic APYs failed: ${String(err).slice(0, 200)}`);
    }

    // Hidden vaults (Euler's checks failed) at or above the floor: counted, never listed.
    try {
      const { rows } = await allPages(
        (o) => eulerListUrl(okChains, o, `&visibility=hidden,pending_review&minTvl=${FLOOR_USD}`),
        eulerListItemSchema,
        counter,
        warn,
        2,
      );
      for (const chainId of okChains) {
        const on = rows.filter((r) => r.chainId === chainId);
        if (on.length)
          hidden.push({
            chainId,
            vaults: on.length,
            tvlUsd: on.reduce((a, r) => a + (r.totalSupplyUsd ?? 0), 0),
          });
      }
    } catch (err) {
      warn(`euler: hidden count failed: ${String(err).slice(0, 200)}`);
    }
  } else {
    rewardsOk = prev?.rewardsOk ?? false;
    intrinsicOk = prev?.intrinsicOk ?? false;
  }
  // Carried chains keep their hidden count too.
  hidden = [...hidden, ...(prev?.hidden ?? []).filter((h) => catalogCarried.includes(h.chainId))];

  // Chains we do not index: vaults Euler lists for lending at or above the floor.
  if (others.length > 0) {
    try {
      const { rows } = await allPages(
        (o) => eulerListUrl(others.map((c) => c.id).slice(0, 20), o, `&minTvl=${FLOOR_USD}`),
        eulerListItemSchema,
        counter,
        warn,
        3,
      );
      for (const c of others) {
        const on = rows.filter((r) => r.chainId === c.id && eulerListing(r) === 'listed');
        if (on.length)
          otherChains.push({
            chainId: c.id,
            name: c.name,
            vaults: on.length,
            tvlUsd: on.reduce((a, r) => a + (r.totalSupplyUsd ?? 0), 0),
          });
      }
      otherChains.sort((a, b) => b.tvlUsd - a.tvlUsd);
    } catch (err) {
      warn(`euler: other chains failed: ${String(err).slice(0, 200)}`);
      otherChains = prev?.otherChains ?? [];
    }
  } else if (!chainsOk) otherChains = prev?.otherChains ?? [];

  // Catalog rows: the API detail with labels and rewards, or the carried previous row.
  const bases = entries.map((e) => {
    if (e.carried) return { e, base: e.carried };
    const d = e.detail!;
    const key = k(d.chainId, d.address);
    return {
      e,
      base: toEulerVault(d, {
        label: labels.get(key),
        entities,
        rewards: rewards.get(key),
        intrinsic: intrinsic.get(k(d.chainId, d.asset.address)),
        visibility: e.item!.visibility,
        now,
      }),
    };
  });

  // Figures, on-chain, per chain.
  const onchainFailed: number[] = [];
  const vaults: EulerVault[] = [];
  const byChain = Map.groupBy(bases, (b) => b.e.chainId);
  for (const row of chains) {
    const list = byChain.get(row.chainId) ?? [];
    const carried = catalogCarried.includes(row.chainId);
    const pool = opts.pools.get(row.chainId);
    let reads = new Map<string, EulerOnchainRead | Error>();
    let chainError: string | null = pool ? null : 'no RPC pool';
    if (pool && list.length > 0) {
      try {
        reads = await readEulerChain(
          row.chainId,
          list.map((b) => b.base.address),
          pool,
          opts.prices,
          counter,
        );
      } catch (err) {
        chainError = String(err).slice(0, 200);
      }
    }
    if (chainError && list.length > 0) {
      warn(`euler: chain ${row.chainId} on-chain read failed: ${chainError}`);
      if (carried) {
        failedChains.push(row.chainId);
        continue;
      }
      onchainFailed.push(row.chainId);
    }
    const included = tally();
    const collateralOnly = tally();
    for (const { e, base } of list) {
      const r = reads.get(base.address);
      let v: EulerVault = base;
      if (r instanceof Error || (!r && !chainError)) {
        warn(`euler: on-chain read failed for ${row.chainId}:${base.address}: ${String(r)}`);
        // An API row of this run keeps the API's figures; a carried row keeps the previous
        // snapshot's row as it was, dated by its own onchainAt.
      } else if (r) v = withEulerOnchain(base, r);
      const tvl = v.tvlUsd ?? e.item?.totalSupplyUsd ?? null;
      if (e.detail?.isEscrow || !isEulerLendingRow(v)) {
        addTo(collateralOnly, tvl);
        continue;
      }
      addTo(included, tvl);
      vaults.push(v);
    }
    // A carried chain keeps the previous tallies; a fresh one counts what was read.
    if (!carried) {
      row.included = included;
      row.collateralOnly = collateralOnly;
    }
  }
  if (vaults.length === 0 && chains.every((c) => failedChains.includes(c.chainId)))
    throw new Error('euler: every indexed chain failed');

  const snapshot: EulerSnapshot = {
    fetchedAt: new Date(now).toISOString(),
    floorUsd: FLOOR_USD,
    vaults,
    chains: chains.filter((c) => !failedChains.includes(c.chainId)),
    hidden,
    otherChains,
    failedChains,
    labelsOk,
    rewardsOk,
    intrinsicOk,
    onchainFailed,
    catalogCarried,
  };
  const parsed = eulerSnapshotSchema.safeParse(snapshot);
  if (!parsed.success)
    throw new Error(
      `euler: snapshot failed validation: ${JSON.stringify(parsed.error.issues.slice(0, 3))}`,
    );
  return parsed.data;
}
