import { rpcEndpoints } from '@bearing/chains';
import {
  NATIVE_ASSET,
  PENDLE_DEPLOYMENTS_URL,
  PENDLE_MARKET_FACTORIES,
  PENDLE_MARKETS_SOURCE,
  PENDLE_MATURED_KEEP_DAYS,
  PENDLE_SEED,
  coingeckoTokenPricesSchema,
  impliedRateFromLn,
  liquidityInAsset,
  pendleSnapshotSchema,
  ptPriceFromLn,
  type FallbackPrice,
  type PendleChainRead,
  type PendleMarket,
  type PendleSnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq } from 'drizzle-orm';
import { parseAbi, parseAbiItem, type Abi, type ContractFunctionParameters } from 'viem';
import { isRangeError } from '../rpc/errors';
import type { RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';
import { endpoint } from './coingecko-pegs';
import { loadFallbackPrices } from './morpho-prices';

/** Calls per multicall batch. */
const BATCH = 150;
/** Contract addresses per CoinGecko price call. */
const PRICE_BATCH = 25;
/** Native assets take the price of their wrapped token: WETH on Ethereum, WMON on Monad. */
const WMON = '0x3bd359c1119da7da1d913d1c4d2b7c461115433a';
const NATIVE_PRICE_KEY: Record<number, string> = {
  1: '1:0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',
  42161: '1:0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',
  143: `143:${WMON}`,
};
const COINGECKO_PLATFORM: Record<number, string> = {
  1: 'ethereum',
  42161: 'arbitrum-one',
  143: 'monad',
};
/**
 * eth_getLogs calls one run may spend on market discovery per chain. Discovery starts from
 * PENDLE_SEED, so a run needs a few; a chain whose scan is not complete is reported in `failed` and
 * none of its markets are shown (a partial list would read as complete).
 */
const LOG_CALLS_PER_RUN = 4_000;

const CREATE_NEW_MARKET = parseAbiItem(
  'event CreateNewMarket(address indexed market, address indexed PT, int256 scalarRoot, int256 initialAnchor, uint256 lnFeeRateRoot)',
);

/** From contracts/interfaces/IPMarket.sol, IStandardizedYield.sol at PENDLE_COMMIT. */
export const MARKET_ABI = parseAbi([
  'function expiry() view returns (uint256)',
  'function factory() view returns (address)',
  'function readTokens() view returns (address _SY, address _PT, address _YT)',
  'function _storage() view returns (int128 totalPt, int128 totalSy, uint96 lastLnImpliedRate, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext)',
]);
export const SY_ABI = parseAbi([
  'function exchangeRate() view returns (uint256)',
  'function assetInfo() view returns (uint8 assetType, address assetAddress, uint8 assetDecimals)',
  'function yieldToken() view returns (address)',
  'function name() view returns (string)',
]);
/** Pendle's wrapper that shows a token with fewer decimals as an 18-decimal one, one to one. */
const WRAPPER_ABI = parseAbi(['function rawToken() view returns (address)']);
const ERC20_ABI = parseAbi([
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
]);

const call = (address: Hex, abi: Abi, functionName: string) =>
  ({ address, abi, functionName }) as ContractFunctionParameters;

type Res = { status: 'success'; result: unknown } | { status: 'failure'; error: unknown };
type Hex = `0x${string}`;
const ok = <T>(r: Res | undefined): T | null => (r?.status === 'success' ? (r.result as T) : null);
/** The whole aggregate3 call failed (endpoint error), as opposed to one contract reverting inside it. */
export const isUnserved = (r: Res): boolean =>
  r.status === 'failure' &&
  (r.error as { functionName?: string } | null)?.functionName === 'aggregate3';
const lower = (a: string) => a.toLowerCase() as Hex;

export interface MarketReads {
  market: Hex;
  factory: Hex;
  expiry: number;
  tokens: { sy: Hex; pt: Hex; yt: Hex };
  storage: { totalPt: bigint; totalSy: bigint; lastLnImpliedRate: bigint };
  sy: {
    exchangeRate: bigint;
    assetType: number;
    asset: Hex;
    assetDecimals: number;
    yieldToken: Hex | null;
    name: string | null;
  };
  pt: { symbol: string | null; decimals: number | null };
  assetSymbol: string | null;
  /** The token behind Pendle's 18-decimal wrapper, when the accounting asset is one. */
  wraps?: { address: Hex; symbol: string | null };
  yieldTokenSymbol: string | null;
}

/**
 * One market's snapshot row from its raw reads at a block. Pure. Liquidity is left null when the PT's
 * decimals differ from the accounting asset's (the raw units then do not line up and we would guess).
 * USD value only from a dated price we already hold for the accounting asset (`prices`, keyed
 * `${chainId}:${address}`), or the wrapped token's when the asset is Pendle's 18-decimal wrapper; a native asset takes its wrapped token's (NATIVE_PRICE_KEY).
 */
export function marketRow(
  chainId: number,
  r: MarketReads,
  blockTimeSec: number,
  prices: ReadonlyMap<string, FallbackPrice>,
): PendleMarket {
  const expired = r.expiry <= blockTimeSec;
  const secondsLeft = r.expiry - blockTimeSec;
  const ln = r.storage.lastLnImpliedRate;
  const ptPrice = ptPriceFromLn(ln, secondsLeft);
  const unitsAlign = r.pt.decimals === r.sy.assetDecimals && r.sy.assetType === 0;
  const liquidityAsset = unitsAlign
    ? liquidityInAsset(
        r.storage.totalPt,
        r.storage.totalSy,
        r.sy.exchangeRate,
        ptPrice,
        r.sy.assetDecimals,
      )
    : null;
  const native = r.sy.asset === NATIVE_ASSET ? NATIVE_PRICE_KEY[chainId] : undefined;
  const priceKey = native ?? `${chainId}:${r.wraps?.address ?? r.sy.asset}`;
  const price = r.sy.assetType === 0 ? (prices.get(priceKey) ?? null) : null;
  return {
    chainId,
    market: r.market,
    factory: r.factory,
    pt: r.tokens.pt,
    yt: r.tokens.yt,
    sy: r.tokens.sy,
    expiry: r.expiry,
    expired,
    ptSymbol: r.pt.symbol,
    ptDecimals: r.pt.decimals,
    syName: r.sy.name,
    yieldToken: r.sy.yieldToken,
    yieldTokenSymbol: r.yieldTokenSymbol,
    asset: {
      type: r.sy.assetType,
      address: r.sy.asset,
      symbol: r.sy.asset === NATIVE_ASSET ? (chainId === 143 ? 'MON' : 'ETH') : r.assetSymbol,
      decimals: r.sy.assetDecimals,
      ...(r.wraps ? { wraps: r.wraps } : {}),
    },
    raw: {
      totalPt: r.storage.totalPt.toString(),
      totalSy: r.storage.totalSy.toString(),
      lastLnImpliedRate: ln.toString(),
      syExchangeRate: r.sy.exchangeRate.toString(),
    },
    impliedRate: expired ? null : impliedRateFromLn(ln),
    ptPrice: expired ? 1 : ptPrice,
    liquidityAsset,
    liquidityUsd: liquidityAsset !== null && price ? liquidityAsset * price.price : null,
    assetUsd: price ? { price: price.price, at: price.at, source: price.source } : null,
  };
}

/** Union of known markets and newly logged ones, first sighting wins, order kept. */
export function mergeKnown(
  known: PendleChainRead['known'],
  found: { market: string; factory: string }[],
): PendleChainRead['known'] {
  const seen = new Set(known.map((k) => k.market.toLowerCase()));
  const out = [...known];
  for (const f of found) {
    const m = f.market.toLowerCase();
    if (seen.has(m)) continue;
    seen.add(m);
    out.push({ market: m, factory: f.factory.toLowerCase() });
  }
  return out;
}

/**
 * Pendle V2 markets on Ethereum, Arbitrum and Monad, read from the chain at one finalized block per
 * chain: market discovery from the factories' CreateNewMarket logs (cursor carried in the snapshot),
 * then expiry, tokens, pool state and the SY's exchange rate and accounting asset by multicall.
 *
 * Pendle's terms restrict automated data collection (see packages/core pendle.ts). The owner decided on
 * 2026-12-15 to read and show public chain state; Pendle's API and website stay unused.
 */
export class PendleMarketsPipeline extends Pipeline {
  readonly name = 'pendle-markets';
  readonly intervalMs = 60 * 60_000;

  /** Prices in the previous snapshot, at most a day old: the fallback when CoinGecko fails. */
  private lastPrices = new Map<string, FallbackPrice>();

  constructor(
    deps: PipelineDeps,
    private readonly pools: Map<number, RpcPool>,
  ) {
    super(deps);
  }

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs(PENDLE_MARKETS_SOURCE)) < this.intervalMs - 60_000) return;
    const [latest] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, PENDLE_MARKETS_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const prev = latest ? pendleSnapshotSchema.safeParse(latest.payload) : null;
    const snapshot = await this.collect(
      prev?.success ? prev.data : null,
      await loadFallbackPrices(this.db),
    );
    await this.db
      .insert(apiSnapshots)
      .values({ source: PENDLE_MARKETS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      { pipeline: this.name, markets: snapshot.markets.length, failed: snapshot.failed },
      'pendle markets stored',
    );
  }

  /** Read every chain. Touches no database. A chain that fails keeps its cursor from `prev`. */
  async collect(
    prev: PendleSnapshot | null,
    prices: ReadonlyMap<string, FallbackPrice>,
    nowMs = Date.now(),
  ): Promise<PendleSnapshot> {
    this.lastPrices = new Map(
      (prev?.markets ?? []).flatMap((m) =>
        m.assetUsd && nowMs - Date.parse(m.assetUsd.at) < 86_400_000
          ? [[`${m.chainId}:${m.asset.wraps?.address ?? m.asset.address}`, m.assetUsd] as const]
          : [],
      ),
    );
    const chains: PendleChainRead[] = [];
    const markets: PendleMarket[] = [];
    const failed: { chainId: number; error: string }[] = [];
    for (const chainId of Object.keys(PENDLE_MARKET_FACTORIES).map(Number)) {
      const before = prev?.chains.find((c) => c.chainId === chainId) ?? null;
      const start = before ?? PENDLE_SEED[chainId] ?? null;
      if (!this.pools.has(chainId)) continue;
      try {
        const res = await this.readChain(chainId, start, prices);
        chains.push(res.chain);
        if (res.complete) markets.push(...res.markets);
        else
          failed.push({
            chainId,
            error: `market discovery reached block ${res.chain.scannedTo} of ${res.chain.blockNumber}`,
          });
      } catch (err) {
        this.logger.warn({ chainId, err: String(err).slice(0, 300) }, 'pendle chain read failed');
        // Keep the last good read of this chain, at the block it was read at.
        if (before) {
          chains.push(before);
          markets.push(...prev!.markets.filter((m) => m.chainId === chainId));
        }
        failed.push({ chainId, error: String(err).slice(0, 200) });
      }
    }
    return pendleSnapshotSchema.parse({
      fetchedAt: new Date(nowMs).toISOString(),
      source: `On-chain: Pendle V2 market contracts and their SY, at one finalized block per chain. Markets from the factories in ${PENDLE_DEPLOYMENTS_URL}`,
      chains,
      markets,
      failed,
    });
  }

  private async readChain(
    chainId: number,
    before: Pick<PendleChainRead, 'scannedTo' | 'known'> | null,
    prices: ReadonlyMap<string, FallbackPrice>,
  ): Promise<{ chain: PendleChainRead; markets: PendleMarket[]; complete: boolean }> {
    const pool = this.pools.get(chainId)!;
    const factories = PENDLE_MARKET_FACTORIES[chainId]!;
    const blockNumber = await pool.finalizedBlock();
    const block = await pool.call('any', (c) => c.getBlock({ blockNumber: BigInt(blockNumber) }));
    const blockTimeSec = Number(block.timestamp);

    const from = before ? before.scannedTo + 1 : Math.min(...factories.map((f) => f.deployBlock));
    const scan = await this.scanLogs(
      pool,
      factories.map((f) => f.address),
      from,
      blockNumber,
    );
    const known = mergeKnown(before?.known ?? [], scan.found);
    const chain: PendleChainRead = {
      chainId,
      blockNumber,
      blockTime: new Date(blockTimeSec * 1000).toISOString(),
      scannedTo: scan.scannedTo,
      known,
    };
    if (scan.scannedTo < blockNumber) return { chain, markets: [], complete: false };

    const at = BigInt(blockNumber);

    // 1. Expiry and factory for every known market: keep active ones and the recently matured.
    const keepAfter = blockTimeSec - PENDLE_MATURED_KEEP_DAYS * 86_400;
    const head = await this.multicall(
      pool,
      known.flatMap((k) => [
        call(k.market as Hex, MARKET_ABI, 'expiry'),
        call(k.market as Hex, MARKET_ABI, 'factory'),
      ]),
      at,
    );
    const live = known.flatMap((k, i) => {
      const expiry = ok<bigint>(head[2 * i]);
      const factory = ok<string>(head[2 * i + 1]);
      // Every Pendle market answers both; a gap here would drop a market without a trace.
      if (expiry === null || !factory) throw new Error(`no expiry or factory from ${k.market}`);
      // A market counts only when its own factory() is the factory that logged it.
      if (lower(factory) !== lower(k.factory)) return [];
      return Number(expiry) > keepAfter ? [{ ...k, expiry: Number(expiry) }] : [];
    });

    // 2. Tokens and pool state.
    const state = await this.multicall(
      pool,
      live.flatMap((k) => [
        call(k.market as Hex, MARKET_ABI, 'readTokens'),
        call(k.market as Hex, MARKET_ABI, '_storage'),
      ]),
      at,
    );
    const withState = live.flatMap((k, i) => {
      const t = ok<readonly [Hex, Hex, Hex]>(state[2 * i]);
      const s = ok<readonly [bigint, bigint, bigint, number, number, number]>(state[2 * i + 1]);
      if (!t || !s) throw new Error(`no tokens or pool state from ${k.market}`);
      return [
        {
          ...k,
          tokens: { sy: lower(t[0]), pt: lower(t[1]), yt: lower(t[2]) },
          storage: { totalPt: s[0], totalSy: s[1], lastLnImpliedRate: s[2] },
        },
      ];
    });

    // 3. SY (exchange rate, accounting asset, yield token, name) and PT metadata.
    const sys = [...new Set(withState.map((m) => m.tokens.sy))];
    const pts = [...new Set(withState.map((m) => m.tokens.pt))];
    const syRes = await this.multicall(
      pool,
      sys.flatMap((a) =>
        (['exchangeRate', 'assetInfo', 'yieldToken', 'name'] as const).map((fn) =>
          call(a, SY_ABI, fn),
        ),
      ),
      at,
    );
    const ptRes = await this.multicall(
      pool,
      pts.flatMap((a) => [call(a, ERC20_ABI, 'symbol'), call(a, ERC20_ABI, 'decimals')]),
      at,
    );
    const syInfo = new Map(
      sys.map((a, i) => {
        const info = ok<readonly [number, Hex, number]>(syRes[4 * i + 1]);
        const yt = ok<string>(syRes[4 * i + 2]);
        return [
          a,
          {
            exchangeRate: ok<bigint>(syRes[4 * i]),
            info,
            yieldToken: yt ? lower(yt) : null,
            name: ok<string>(syRes[4 * i + 3]),
          },
        ] as const;
      }),
    );
    const ptInfo = new Map(
      pts.map((a, i) => {
        const dec = ok<number>(ptRes[2 * i + 1]);
        return [
          a,
          { symbol: ok<string>(ptRes[2 * i]), decimals: dec === null ? null : Number(dec) },
        ];
      }),
    );

    // 4. Symbols of accounting assets and yield tokens.
    const symbolOf = [
      ...new Set(
        [...syInfo.values()].flatMap((s) =>
          [s.info?.[1] ? lower(s.info[1]) : null, s.yieldToken].filter(
            (a): a is Hex => !!a && a !== NATIVE_ASSET,
          ),
        ),
      ),
    ];
    const symRes = await this.multicall(
      pool,
      symbolOf.map((a) => call(a, ERC20_ABI, 'symbol')),
      at,
    );
    const symbols = new Map(symbolOf.map((a, i) => [a, ok<string>(symRes[i])]));

    // 5. Tokens behind Pendle's 18-decimal wrappers, then prices the peg and Chainlink rows lack.
    const assets = [
      ...new Set(
        [...syInfo.values()].flatMap((s) =>
          s.info && Number(s.info[0]) === 0 && lower(s.info[1]) !== NATIVE_ASSET
            ? [lower(s.info[1])]
            : [],
        ),
      ),
    ];
    const wrappers = assets.filter((a) => symbols.get(a)?.endsWith('-scaled18'));
    const rawRes = await this.multicall(
      pool,
      wrappers.map((a) => call(a, WRAPPER_ABI, 'rawToken')),
      at,
    );
    const wraps = new Map(
      wrappers.flatMap((a, i) => {
        const raw = ok<string>(rawRes[i]);
        return raw
          ? [[a, { address: lower(raw), symbol: symbols.get(a)!.replace(/-scaled18$/, '') }]]
          : [];
      }) as [Hex, { address: Hex; symbol: string }][],
    );
    const priced = new Map(prices);
    const wanted: Hex[] = assets.map((a) => wraps.get(a)?.address ?? a);
    if (chainId === 143) wanted.push(WMON);
    const missing = [...new Set(wanted)].filter((a) => !priced.has(`${chainId}:${a}`));
    for (const [a, p] of await this.contractPrices(chainId, missing)) priced.set(a, p);

    const markets = withState.flatMap((m) => {
      const sy = syInfo.get(m.tokens.sy);
      if (!sy?.info || sy.exchangeRate === null) return [];
      const asset = lower(sy.info[1]);
      return [
        marketRow(
          chainId,
          {
            market: lower(m.market),
            factory: lower(m.factory),
            expiry: m.expiry,
            tokens: m.tokens,
            storage: m.storage,
            sy: {
              exchangeRate: sy.exchangeRate,
              assetType: Number(sy.info[0]),
              asset,
              assetDecimals: Number(sy.info[2]),
              yieldToken: sy.yieldToken,
              name: sy.name,
            },
            pt: ptInfo.get(m.tokens.pt) ?? { symbol: null, decimals: null },
            assetSymbol: symbols.get(asset) ?? null,
            ...(wraps.has(asset) ? { wraps: wraps.get(asset)! } : {}),
            yieldTokenSymbol: sy.yieldToken ? (symbols.get(sy.yieldToken) ?? null) : null,
          },
          blockTimeSec,
          priced,
        ),
      ];
    });
    this.logger.info(
      {
        chainId,
        blockNumber,
        known: known.length,
        kept: markets.length,
        noRate: withState.length - markets.length,
      },
      'pendle chain read',
    );
    return { chain, markets, complete: true };
  }

  /**
   * CoinGecko USD prices by contract address: the last fallback, for accounting assets that no
   * Chainlink feed and no on-chain DEX pool prices (loadFallbackPrices covers those, and the two
   * indexer pipelines that feed it take these markets' assets as candidates). A failed call is not fatal: those markets stay unpriced, or keep the last price we stored
   * (`lastPrices`), with its own date.
   */
  private async contractPrices(
    chainId: number,
    addresses: Hex[],
  ): Promise<[string, FallbackPrice][]> {
    const out = new Map<string, FallbackPrice>();
    for (const a of addresses) {
      const last = this.lastPrices.get(`${chainId}:${a}`);
      if (last) out.set(`${chainId}:${a}`, last);
    }
    const { base, headers, gapMs } = endpoint();
    for (let i = 0; i < addresses.length; i += PRICE_BATCH) {
      const batch = addresses.slice(i, i + PRICE_BATCH);
      try {
        const res = await fetch(
          `${base}/simple/token_price/${COINGECKO_PLATFORM[chainId]}?contract_addresses=${batch.join(',')}&vs_currencies=usd&include_last_updated_at=true`,
          { headers, signal: AbortSignal.timeout(20_000) },
        );
        if (!res.ok) throw new Error(`coingecko ${res.status}`);
        for (const [a, p] of Object.entries(coingeckoTokenPricesSchema.parse(await res.json())))
          if (p.usd && p.last_updated_at)
            out.set(`${chainId}:${a.toLowerCase()}`, {
              price: p.usd,
              at: new Date(p.last_updated_at * 1000).toISOString(),
              source: 'CoinGecko',
            });
      } catch (err) {
        this.logger.warn({ chainId, err: String(err).slice(0, 200) }, 'pendle asset prices failed');
      }
      await Bun.sleep(gapMs);
    }
    return [...out];
  }

  /**
   * CreateNewMarket logs from the factories over [from, to], within the per-run call budget. An
   * endpoint that refuses a range is remembered with that range as its cap and skipped for wider
   * windows (the skip counts as a failed attempt, so the pool moves to the next endpoint): Tenderly's
   * keyless gateway now caps eth_getLogs at 1,500 blocks (answer seen 2026-12-15) while the chain
   * config still says 100,000, so without this every window would shrink to Tenderly's cap.
   */
  private async scanLogs(
    pool: RpcPool,
    factories: Hex[],
    from: number,
    to: number,
  ): Promise<{ found: { market: string; factory: string }[]; scannedTo: number }> {
    const found: { market: string; factory: string }[] = [];
    const cap = new Map<string, number>();
    // The widest window some endpoint is still believed to serve.
    const widest = () =>
      Math.max(
        100,
        ...rpcEndpoints(pool.chainId).map((e) =>
          Math.min(e.maxLogRange, cap.get(e.url) ?? Infinity),
        ),
      );
    let size = widest();
    let cursor = from;
    let calls = 0;
    let throttled = 0;
    while (cursor <= to && calls < LOG_CALLS_PER_RUN) {
      const end = Math.min(to, cursor + size - 1);
      const span = end - cursor + 1;
      calls++;
      try {
        const logs = await pool.call(
          'logs',
          async (c, endpoint) => {
            if ((cap.get(endpoint.url) ?? Infinity) < span)
              throw new Error(
                `skip: ${endpoint.url} refused ranges above ${cap.get(endpoint.url)}`,
              );
            try {
              return await c.getLogs({
                address: factories,
                event: CREATE_NEW_MARKET,
                fromBlock: BigInt(cursor),
                toBlock: BigInt(end),
              });
            } catch (err) {
              if (isRangeError(err)) cap.set(endpoint.url, Math.floor(span / 2));
              throw err;
            }
          },
          { minRange: span, maxAttempts: 6 },
        );
        for (const l of logs)
          if (l.args.market) found.push({ market: l.args.market, factory: l.address });
        cursor = end + 1;
        throttled = 0;
        if (calls % 250 === 0)
          this.logger.info({ chainId: pool.chainId, cursor, to, calls }, 'pendle market discovery');
      } catch (err) {
        if (/\b429\b/.test(String(err))) {
          if (++throttled > 20) throw err;
          await Bun.sleep(5_000);
          continue;
        }
        if (!isRangeError(err) || size <= 100) throw err;
        const next = widest();
        size = next < size ? next : Math.max(100, Math.floor(size / 2));
      }
    }
    return { found, scannedTo: cursor - 1 };
  }

  /**
   * Multicall in batches at one block. viem reports a batch the endpoint did not serve as a failure of
   * every call in it, which would read as "these markets do not exist", so such a batch is retried on
   * the next endpoint, then in halves, and fails the chain if it still cannot be read.
   */
  private async multicall(
    pool: RpcPool,
    contracts: ContractFunctionParameters[],
    blockNumber: bigint,
    batch = BATCH,
  ): Promise<Res[]> {
    const out: Res[] = [];
    for (let i = 0; i < contracts.length; i += batch) {
      const part = contracts.slice(i, i + batch);
      try {
        const res = await pool.call(
          'archive',
          async (c) => {
            const r = (await c.multicall({
              contracts: part,
              allowFailure: true,
              blockNumber,
              batchSize: 1_000_000,
            })) as Res[];
            const unserved = r.find(isUnserved);
            if (unserved) throw new Error('multicall batch not served', { cause: unserved });
            return r;
          },
          { maxAttempts: 4 },
        );
        out.push(...res);
      } catch (err) {
        if (part.length <= 20) throw err;
        out.push(...(await this.multicall(pool, part, blockNumber, Math.ceil(part.length / 2))));
      }
    }
    return out;
  }
}
