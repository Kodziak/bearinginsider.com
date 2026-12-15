import { xstockChain } from '@bearing/chains';
import {
  COINBASE_CATALOG_SOURCE,
  DEX_FEE_TIERS,
  DEX_QUOTE_TOKENS,
  EQUITY_DEX_SOURCE,
  EQUITY_SUPPLY_SOURCE,
  ROBINHOOD_CATALOG_SOURCE,
  UNISWAP_V3_FACTORIES,
  XSTOCKS_CATALOG_SOURCE,
  XSTOCKS_MARKET_SOURCE,
  XSTOCKS_SUPPLY_SOURCE,
  XSTOCK_NETWORKS,
  deepestPools,
  deploymentKey,
  equityDexSnapshotSchema,
  issuerCatalogSnapshotSchema,
  ondoTokens,
  passesDexFloor,
  v3Price,
  xstocksCatalogSnapshotSchema,
  type EquityDexCandidate,
  type EquityDexPool,
  type EquityDexSnapshot,
  type IssuerToken,
  type XstocksCatalogSnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { and, desc, eq, lt } from 'drizzle-orm';
import {
  createPublicClient,
  fallback,
  formatUnits,
  http,
  parseAbi,
  zeroAddress,
  type Address,
  type PublicClient,
} from 'viem';
import { Pipeline } from './base';
import { chunk } from './xstocks-supply';

/**
 * Trading prices of tokenized equities from Uniswap v3 pools, read on-chain (see the rule on
 * EQUITY_DEX_SOURCE in packages/core/src/equity-issuers.ts). Two steps:
 * - Discovery, once a day: `getPool(token, quote, fee)` on the official factory of each chain for
 *   every token (and wrapped xStock) with supply on that chain, four fee tiers, each listed quote.
 * - Reads, every run: one pinned block per chain, then token0, liquidity, slot0 and both balances
 *   of each pool found, plus decimals and, for wrappers, asset() and convertToAssets().
 * Due hourly, and right after a new xStocks quote run so the two prices sit close in time.
 * Writes one api_snapshots row; never calls a price API.
 */

const HOUR = 3_600_000;
const REFRESH_MS = 55 * 60_000;
const DISCOVER_MS = 24 * HOUR;
/** A run due because of new quotes still waits this long after our last one. */
const MIN_GAP_MS = 15 * 60_000;
/** After a restart, wait so this does not share a burst with the two supply readers. */
const STARTUP_DELAY_S = 50 * 60;
const CHUNK_PAUSE_MS = 250;
const CHUNK_ATTEMPTS = 3;

const FACTORY = parseAbi(['function getPool(address,address,uint24) view returns (address)']);
const POOL = parseAbi([
  'function token0() view returns (address)',
  'function liquidity() view returns (uint128)',
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)',
]);
const ERC20 = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function decimals() view returns (uint8)',
]);
const WRAPPER = parseAbi([
  'function asset() view returns (address)',
  'function convertToAssets(uint256) view returns (uint256)',
]);

/** One token (or wrapped xStock) to look for pools of, on one chain. */
export interface DexTarget {
  issuer: string;
  symbol: string;
  chainId: number;
  /** The equity token, lower-cased. */
  token: string;
  /** Token a pool would hold: the equity token or its wrapper, lower-cased. */
  traded: string;
  wrapped: boolean;
}

type CallResult = { status: 'success'; result: unknown } | { status: 'failure'; error?: unknown };

export interface DexInputs {
  xstocks: XstocksCatalogSnapshot | null;
  /** chain id -> lower-cased xStock address -> supply outside Backed's wallets. */
  xstockSupply: Map<number, Map<string, number>>;
  issuers: { issuer: string; tokens: IssuerToken[] }[];
  /** deploymentKey -> on-chain supply, for Robinhood, Coinbase and Ondo. */
  issuerSupply: Map<string, number>;
}

const chainOfNetwork = (n: string) => XSTOCK_NETWORKS.find((x) => x.network === n)?.chainId ?? null;

/** Tokens with supply on a chain, plus each xStock's wrappers there; chains with a factory only. */
export function dexTargets(inp: DexInputs): Map<number, DexTarget[]> {
  const out = new Map<number, DexTarget[]>();
  const seen = new Set<string>();
  const push = (t: DexTarget) => {
    if (!UNISWAP_V3_FACTORIES[t.chainId] || !DEX_QUOTE_TOKENS[t.chainId]) return;
    const k = `${t.issuer}|${t.chainId}|${t.traded}`;
    if (seen.has(k)) return;
    seen.add(k);
    const list = out.get(t.chainId) ?? [];
    list.push(t);
    out.set(t.chainId, list);
  };
  for (const a of inp.xstocks?.assets ?? []) {
    for (const d of a.evm) {
      const token = d.address.toLowerCase();
      for (const n of d.networks) {
        const chainId = chainOfNetwork(n);
        if (chainId === null) continue;
        if (!((inp.xstockSupply.get(chainId)?.get(token) ?? 0) > 0)) continue;
        push({
          issuer: 'xstocks',
          symbol: a.symbol,
          chainId,
          token,
          traded: token,
          wrapped: false,
        });
        for (const w of d.wrappers ?? [])
          push({
            issuer: 'xstocks',
            symbol: a.symbol,
            chainId,
            token,
            traded: w.toLowerCase(),
            wrapped: true,
          });
      }
    }
  }
  for (const c of inp.issuers) {
    for (const t of c.tokens) {
      for (const d of t.deployments) {
        const token = d.address.toLowerCase();
        if (!((inp.issuerSupply.get(deploymentKey(d.chainId, token)) ?? 0) > 0)) continue;
        push({
          issuer: c.issuer,
          symbol: t.symbol,
          chainId: d.chainId,
          token,
          traded: token,
          wrapped: false,
        });
      }
    }
  }
  return out;
}

/** getPool calls of one chain, in target × quote × fee order (parseDiscovery reads the same). */
export function discoveryCalls(chainId: number, targets: readonly DexTarget[]) {
  const factory = UNISWAP_V3_FACTORIES[chainId] as Address;
  const quotes = DEX_QUOTE_TOKENS[chainId] ?? [];
  return targets.flatMap((t) =>
    quotes.flatMap((q) =>
      DEX_FEE_TIERS.map((fee) => ({
        address: factory,
        abi: FACTORY,
        functionName: 'getPool' as const,
        args: [t.traded as Address, q.address as Address, fee] as const,
      })),
    ),
  );
}

export function parseDiscovery(
  chainId: number,
  targets: readonly DexTarget[],
  results: readonly CallResult[],
): EquityDexCandidate[] {
  const quotes = DEX_QUOTE_TOKENS[chainId] ?? [];
  const out: EquityDexCandidate[] = [];
  let i = 0;
  for (const t of targets)
    for (const q of quotes)
      for (const fee of DEX_FEE_TIERS) {
        const r = results[i++];
        if (r?.status !== 'success' || typeof r.result !== 'string') continue;
        const pool = r.result.toLowerCase();
        if (pool === zeroAddress) continue;
        out.push({
          issuer: t.issuer,
          symbol: t.symbol,
          chainId,
          token: t.token,
          traded: t.traded,
          wrapped: t.wrapped,
          pool,
          fee,
          quoteSymbol: q.symbol,
          quoteAddress: q.address.toLowerCase(),
        });
      }
  if (i !== results.length) throw new Error(`expected ${i} results, got ${results.length}`);
  return out;
}

/** Per-chain reads: decimals of every token involved, wrapper facts, then 5 calls per pool. */
export function readPlan(cands: readonly EquityDexCandidate[]) {
  const tokens = [...new Set(cands.flatMap((c) => [c.token, c.traded, c.quoteAddress]))].toSorted();
  const wrappers = [...new Set(cands.filter((c) => c.wrapped).map((c) => c.traded))].toSorted();
  const calls = [
    ...tokens.map((a) => ({
      address: a as Address,
      abi: ERC20,
      functionName: 'decimals' as const,
    })),
    ...wrappers.map((a) => ({
      address: a as Address,
      abi: WRAPPER,
      functionName: 'asset' as const,
    })),
    ...cands.flatMap((c) => [
      { address: c.pool as Address, abi: POOL, functionName: 'token0' as const },
      { address: c.pool as Address, abi: POOL, functionName: 'liquidity' as const },
      { address: c.pool as Address, abi: POOL, functionName: 'slot0' as const },
      {
        address: c.quoteAddress as Address,
        abi: ERC20,
        functionName: 'balanceOf' as const,
        args: [c.pool as Address] as const,
      },
      {
        address: c.traded as Address,
        abi: ERC20,
        functionName: 'balanceOf' as const,
        args: [c.pool as Address] as const,
      },
    ]),
  ];
  return { tokens, wrappers, calls };
}

const ok = (r: CallResult | undefined): unknown => (r?.status === 'success' ? r.result : undefined);

/**
 * Turn the reads of one chain into kept pools. `rates` holds each wrapper's convertToAssets of one
 * whole share, raw (read in a second step, once decimals are known). A wrapper whose asset() is not
 * the equity token it is listed for is dropped.
 */
export function parseReads(
  cands: readonly EquityDexCandidate[],
  plan: ReturnType<typeof readPlan>,
  results: readonly CallResult[],
  rates: ReadonlyMap<string, bigint>,
): { pools: EquityDexPool[]; dropped: number } {
  let i = 0;
  const dec = new Map<string, number>();
  for (const t of plan.tokens) {
    const v = ok(results[i++]);
    if (typeof v === 'number' || typeof v === 'bigint') dec.set(t, Number(v));
  }
  const assetOf = new Map<string, string>();
  for (const w of plan.wrappers) {
    const v = ok(results[i++]);
    if (typeof v === 'string') assetOf.set(w, v.toLowerCase());
  }
  const pools: EquityDexPool[] = [];
  let dropped = 0;
  for (const c of cands) {
    const [t0, liq, slot, qBal, tBal] = [0, 1, 2, 3, 4].map(() => ok(results[i++]));
    const dq = dec.get(c.quoteAddress);
    const dt = dec.get(c.traded);
    if (
      typeof t0 !== 'string' ||
      typeof liq !== 'bigint' ||
      !Array.isArray(slot) ||
      typeof slot[0] !== 'bigint' ||
      typeof qBal !== 'bigint' ||
      typeof tBal !== 'bigint' ||
      dq === undefined ||
      dt === undefined
    ) {
      dropped += 1;
      continue;
    }
    const tradedIs0 = t0.toLowerCase() === c.traded;
    const price = v3Price(slot[0], tradedIs0 ? dt : dq, tradedIs0 ? dq : dt, tradedIs0);
    const quoteBalance = Number(formatUnits(qBal, dq));
    const tokenBalance = Number(formatUnits(tBal, dt));
    if (!passesDexFloor({ liquidity: liq, price, quoteBalance, tokenBalance })) continue;
    let assetsPerShare: number | null = null;
    let perToken = price!;
    if (c.wrapped) {
      const rate = rates.get(c.traded);
      const de = dec.get(c.token);
      if (assetOf.get(c.traded) !== c.token || rate === undefined || de === undefined) {
        dropped += 1;
        continue;
      }
      assetsPerShare = Number(formatUnits(rate, de));
      if (!(assetsPerShare > 0)) {
        dropped += 1;
        continue;
      }
      perToken = price! / assetsPerShare;
    }
    pools.push({
      issuer: c.issuer,
      symbol: c.symbol,
      chainId: c.chainId,
      token: c.token,
      traded: c.traded,
      wrapped: c.wrapped,
      assetsPerShare,
      pool: c.pool,
      dex: 'uniswap-v3',
      fee: c.fee,
      quoteSymbol: c.quoteSymbol,
      quoteAddress: c.quoteAddress,
      price: perToken,
      quoteBalance,
      tokenBalance,
    });
  }
  if (i !== results.length) throw new Error(`expected ${i} results, got ${results.length}`);
  return { pools: deepestPools(pools), dropped };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function clientFor(chainId: number): { client: PublicClient; maxBatch: number } {
  const cfg = xstockChain(chainId);
  const client = createPublicClient({
    chain: cfg.viem,
    transport: fallback(
      cfg.rpc.map((url) => http(url, { timeout: 20_000, retryCount: 1 })),
      { retryCount: 0 },
    ),
  }) as PublicClient;
  return { client, maxBatch: cfg.maxBatch };
}

async function multicall(
  client: PublicClient,
  calls: readonly unknown[],
  maxBatch: number,
  blockNumber: bigint,
): Promise<CallResult[]> {
  const out: CallResult[] = [];
  const parts = chunk(calls, maxBatch);
  for (let p = 0; p < parts.length; p++) {
    if (p > 0) await sleep(CHUNK_PAUSE_MS);
    let lastErr: unknown;
    let got: CallResult[] | null = null;
    for (let attempt = 1; attempt <= CHUNK_ATTEMPTS && !got; attempt++) {
      try {
        got = (await client.multicall({
          contracts: parts[p] as never,
          allowFailure: true,
          batchSize: 0,
          blockNumber,
        })) as CallResult[];
      } catch (err) {
        lastErr = err;
        await sleep(500 * attempt);
      }
    }
    if (!got) throw lastErr;
    out.push(...got);
  }
  return out;
}

export interface ChainDexRead {
  block: number;
  blockTime: string;
  candidates: EquityDexCandidate[];
  pools: EquityDexPool[];
  calls: number;
}

/** Discover (when `known` is null) and read one chain at one pinned block. Writes nothing. */
export async function readDexChain(
  chainId: number,
  targets: readonly DexTarget[],
  known: EquityDexCandidate[] | null,
): Promise<ChainDexRead> {
  const { client, maxBatch } = clientFor(chainId);
  const blockNumber = await client.getBlockNumber();
  const block = await client.getBlock({ blockNumber });
  let calls = 0;
  let candidates = known;
  if (!candidates) {
    const dc = discoveryCalls(chainId, targets);
    calls += dc.length;
    candidates = parseDiscovery(
      chainId,
      targets,
      await multicall(client, dc, maxBatch, blockNumber),
    );
  }
  const plan = readPlan(candidates);
  calls += plan.calls.length;
  const results = await multicall(client, plan.calls, maxBatch, blockNumber);
  // convertToAssets needs the wrapper's decimals for "one whole share", read above.
  const decOf = new Map<string, number>();
  plan.tokens.forEach((t, i) => {
    const v = ok(results[i]);
    if (typeof v === 'number' || typeof v === 'bigint') decOf.set(t, Number(v));
  });
  const wrappers = plan.wrappers.filter((w) => decOf.has(w));
  const rateResults = wrappers.length
    ? await multicall(
        client,
        wrappers.map((w) => ({
          address: w as Address,
          abi: WRAPPER,
          functionName: 'convertToAssets' as const,
          args: [10n ** BigInt(decOf.get(w)!)] as const,
        })),
        maxBatch,
        blockNumber,
      )
    : [];
  calls += wrappers.length;
  const rates = new Map<string, bigint>();
  wrappers.forEach((w, i) => {
    const v = ok(rateResults[i]);
    if (typeof v === 'bigint') rates.set(w, v);
  });
  const { pools } = parseReads(candidates, plan, results, rates);
  return {
    block: Number(blockNumber),
    blockTime: new Date(Number(block.timestamp) * 1000).toISOString(),
    candidates,
    pools,
    calls,
  };
}

/** Every chain with targets, in parallel. `previous` supplies the pool list between discoveries. */
export async function collectDex(
  inp: DexInputs,
  previous: EquityDexSnapshot | null,
  now = new Date(),
  log: (msg: string, extra?: object) => void = () => {},
): Promise<EquityDexSnapshot> {
  const byChain = dexTargets(inp);
  const discover = !previous || now.getTime() - Date.parse(previous.discoveredAt) >= DISCOVER_MS;
  const chainIds = [...byChain.keys()].toSorted((a, b) => a - b);
  const settled = await Promise.allSettled(
    chainIds.map((id) =>
      readDexChain(
        id,
        byChain.get(id) ?? [],
        discover ? null : previous!.candidates.filter((c) => c.chainId === id),
      ),
    ),
  );
  const snap: EquityDexSnapshot = {
    fetchedAt: now.toISOString(),
    discoveredAt: discover ? now.toISOString() : previous!.discoveredAt,
    chains: {},
    failed: [],
    candidates: [],
    pools: [],
  };
  settled.forEach((s, i) => {
    const id = chainIds[i]!;
    if (s.status === 'rejected') {
      snap.failed.push(id);
      // Keep the chain's known pools for the next run; no price from it this run.
      if (previous) snap.candidates.push(...previous.candidates.filter((c) => c.chainId === id));
      log('chain failed', { chain: id, err: String(s.reason).slice(0, 300) });
      return;
    }
    snap.chains[String(id)] = { block: s.value.block, blockTime: s.value.blockTime };
    snap.candidates.push(...s.value.candidates);
    snap.pools.push(...s.value.pools);
    log('chain read', {
      chain: id,
      targets: byChain.get(id)?.length ?? 0,
      candidates: s.value.candidates.length,
      pools: s.value.pools.length,
      calls: s.value.calls,
    });
  });
  if (chainIds.length && Object.keys(snap.chains).length === 0)
    throw new Error('equity dex: every chain failed');
  return equityDexSnapshotSchema.parse(snap);
}

/** xStocks supply snapshot is keyed by symbol: map it to chain → address via the catalog. */
export function xstockSupplyByAddress(
  catalog: XstocksCatalogSnapshot,
  supply: { assets: Record<string, { chains: Record<string, [number, number]> }> },
): Map<number, Map<string, number>> {
  const out = new Map<number, Map<string, number>>();
  for (const a of catalog.assets) {
    const s = supply.assets[a.symbol];
    if (!s) continue;
    for (const d of a.evm) {
      for (const n of d.networks) {
        const id = chainOfNetwork(n);
        const row = id === null ? undefined : s.chains[String(id)];
        if (id === null || !row) continue;
        const m = out.get(id) ?? new Map<string, number>();
        m.set(d.address.toLowerCase(), Math.max(0, row[0] - row[1]));
        out.set(id, m);
      }
    }
  }
  return out;
}

export class EquityDexPricesPipeline extends Pipeline {
  readonly name = 'equity-dex-prices';
  readonly intervalMs = 5 * 60_000;

  async poll(): Promise<void> {
    if (process.uptime() < STARTUP_DELAY_S && !process.argv.includes('run-once')) return;
    const age = await this.snapshotAgeMs(EQUITY_DEX_SOURCE);
    // Reference prices: xStocks quotes (every 2 hours), Robinhood and Coinbase lists (hourly).
    const refAges = await Promise.all(
      [XSTOCKS_MARKET_SOURCE, ROBINHOOD_CATALOG_SOURCE, COINBASE_CATALOG_SOURCE].map((s) =>
        this.snapshotAgeMs(s),
      ),
    );
    // Due hourly, or soon after a fresh reference price (newer than our last read), so the two
    // prices sit within the 30 minutes a premium needs.
    const due = age >= REFRESH_MS || (refAges.some((a) => a < age) && age >= MIN_GAP_MS);
    if (!due) return;
    const [inputs, previous] = await Promise.all([this.loadInputs(), this.latest()]);
    const payload = await collectDex(inputs, previous, new Date(), (msg, extra) =>
      this.logger.info({ pipeline: this.name, ...extra }, msg),
    );
    await this.db.transaction(async (tx) => {
      await tx.insert(apiSnapshots).values({ source: EQUITY_DEX_SOURCE, status: 200, payload });
      await tx
        .delete(apiSnapshots)
        .where(
          and(
            eq(apiSnapshots.source, EQUITY_DEX_SOURCE),
            lt(apiSnapshots.fetchedAt, new Date(Date.now() - 2 * 86_400_000)),
          ),
        );
    });
  }

  private async payloadOf(source: string): Promise<unknown> {
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, source))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    return row?.payload ?? null;
  }

  private async latest(): Promise<EquityDexSnapshot | null> {
    const p = equityDexSnapshotSchema.safeParse(await this.payloadOf(EQUITY_DEX_SOURCE));
    return p.success ? p.data : null;
  }

  async loadInputs(): Promise<DexInputs> {
    const [cat, xsup, rh, cb, isup] = await Promise.all(
      [
        XSTOCKS_CATALOG_SOURCE,
        XSTOCKS_SUPPLY_SOURCE,
        ROBINHOOD_CATALOG_SOURCE,
        COINBASE_CATALOG_SOURCE,
        EQUITY_SUPPLY_SOURCE,
      ].map((s) => this.payloadOf(s)),
    );
    return buildInputs({
      catalog: cat,
      xstocksSupply: xsup,
      robinhood: rh,
      coinbase: cb,
      issuerSupply: isup,
    });
  }
}

/** Raw snapshot payloads (any may be missing) to pipeline inputs. Shared with the dry run. */
export function buildInputs(raw: {
  catalog: unknown;
  xstocksSupply: unknown;
  robinhood: unknown;
  coinbase: unknown;
  issuerSupply: unknown;
}): DexInputs {
  const cat = xstocksCatalogSnapshotSchema.safeParse(raw.catalog);
  const xs = raw.xstocksSupply as {
    assets?: Record<string, { chains: Record<string, [number, number]> }>;
  } | null;
  const issuers: DexInputs['issuers'] = [{ issuer: 'ondo', tokens: ondoTokens() }];
  for (const [issuer, payload] of [
    ['robinhood', raw.robinhood],
    ['coinbase', raw.coinbase],
  ] as const) {
    const p = issuerCatalogSnapshotSchema.safeParse(payload);
    if (p.success) issuers.push({ issuer, tokens: p.data.tokens });
  }
  const issuerSupply = new Map<string, number>();
  const is = raw.issuerSupply as {
    issuers?: Record<string, Record<string, [number, number | null]>>;
  } | null;
  for (const byKey of Object.values(is?.issuers ?? {}))
    for (const [k, v] of Object.entries(byKey)) issuerSupply.set(k, v[0]);
  return {
    xstocks: cat.success ? cat.data : null,
    xstockSupply:
      cat.success && xs?.assets
        ? xstockSupplyByAddress(cat.data, { assets: xs.assets })
        : new Map(),
    issuers,
    issuerSupply,
  };
}

/**
 * Dry run against live chains, no database:
 *   bun apps/indexer/src/pipelines/equity-dex-prices.ts <inputs.json> <out.json>
 * `inputs.json` holds the raw payloads { catalog, xstocksSupply, robinhood, coinbase, issuerSupply }.
 */
if (import.meta.main) {
  const [inPath, outPath] = process.argv.slice(2);
  if (!inPath || !outPath) throw new Error('usage: equity-dex-prices.ts <inputs.json> <out.json>');
  const inputs = buildInputs(await Bun.file(inPath).json());
  const t0 = performance.now();
  const snap = await collectDex(inputs, null, new Date(), (msg, extra) =>
    console.log(msg, JSON.stringify(extra)),
  );
  await Bun.write(outPath, JSON.stringify(snap, null, 1));
  console.log(
    `candidates ${snap.candidates.length}, pools kept ${snap.pools.length}, failed ${snap.failed.join(',') || 'none'}, ${Math.round(performance.now() - t0)} ms`,
  );
}
