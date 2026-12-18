import {
  CHAINLINK_TOKENS_SOURCE,
  CHAINLINK_ETHEREUM_EQUIVALENT,
  CURVE_META_REGISTRY,
  DEX_LIQUIDITY_FLOOR_USD,
  DEX_QUOTE_TOKENS,
  MORPHO_REFERENCE_PRICED,
  PEG_ASSETS,
  PENDLE_MARKETS_SOURCE,
  SPOT_ONLY_ASSETS,
  TOKEN_DEX_SOURCE,
  UNISWAP_V3_FACTORIES,
  chainlinkKeyFor,
  chainlinkTokenFallback,
  type ChainlinkTokenSnapshot,
  type TokenDexPrice,
  type TokenDexSnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq, sql } from 'drizzle-orm';
import { parseAbi, formatUnits, type Address } from 'viem';
import type { RpcPool } from '../rpc/pool';
import { rpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';
import { readDexChain, type DexTarget } from './equity-dex-prices';

/** A little under 30 minutes, so the hourly overlays always find a read under 30 minutes old. */
const REFRESH_MS = 29 * 60_000;
const BATCH = 200;
const ISSUER = 'token-dex';
/** Curve quote tokens besides the v3 ones (DEX_QUOTE_TOKENS): EURC prices the euro coins. */
const CURVE_QUOTES: Record<number, { symbol: string; address: string }[]> = {
  1: [
    { symbol: 'USDC', address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48' },
    { symbol: 'USDT', address: '0xdac17f958d2ee523a2206206994597c13d831ec7' },
    { symbol: 'EURC', address: '0x1abaea1f7c830bd89acc67ec4af516284b1bc33c' },
  ],
};

const REGISTRY = parseAbi([
  'function find_pools_for_coins(address, address) view returns (address[])',
  'function get_coins(address) view returns (address[8])',
  'function get_balances(address) view returns (uint256[8])',
]);
const CURVE_POOL = parseAbi([
  'function get_dy(int128 i, int128 j, uint256 dx) view returns (uint256)',
  'function fee() view returns (uint256)',
]);
const CURVE_POOL_UINT = parseAbi([
  'function get_dy(uint256 i, uint256 j, uint256 dx) view returns (uint256)',
]);
const ERC20 = parseAbi([
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
]);

type Res = { status: 'success'; result?: unknown } | { status: 'failure'; error?: unknown };
const ok = (r: Res | undefined): unknown => (r?.status === 'success' ? r.result : undefined);

export interface TokenTarget {
  key: string;
  chainId: number;
  address: string;
}

/**
 * Tokens to price from pools: the stablecoins we price by address (PEG_ASSETS, SPOT_ONLY_ASSETS) and
 * the accounting assets of Pendle's markets, minus every token Chainlink already prices. Only
 * chains with a Uniswap v3 factory and a quote token.
 */
export function tokenTargets(
  chainlink: ChainlinkTokenSnapshot,
  pendleKeys: readonly string[],
): Map<number, TokenTarget[]> {
  const keys = [
    ...new Set(
      [...Object.keys(PEG_ASSETS), ...Object.keys(SPOT_ONLY_ASSETS), ...pendleKeys].map((k) =>
        k.toLowerCase(),
      ),
    ),
  ];
  const priced = chainlinkTokenFallback(chainlink, keys);
  const out = new Map<number, TokenTarget[]>();
  for (const key of keys) {
    const [chain, address] = key.split(':');
    const chainId = Number(chain);
    if (!address || /^0x0+$/.test(address) || priced.has(key)) continue;
    if (key in MORPHO_REFERENCE_PRICED || key in CHAINLINK_ETHEREUM_EQUIVALENT) continue;
    if (!UNISWAP_V3_FACTORIES[chainId] || !DEX_QUOTE_TOKENS[chainId]) continue;
    if (DEX_QUOTE_TOKENS[chainId]!.some((q) => q.address === address)) continue;
    const list = out.get(chainId) ?? [];
    list.push({ key, chainId, address });
    out.set(chainId, list);
  }
  return out;
}

/** A quote token's Chainlink USD price (own row on its chain, else its Ethereum equivalent's). */
export function quoteUsdOf(
  chainlink: ChainlinkTokenSnapshot,
  chainId: number,
  address: string,
): { usd: number; source: string } | null {
  const key = `${chainId}:${address.toLowerCase()}`;
  const row = chainlink.tokens[key] ?? chainlink.tokens[chainlinkKeyFor(key) ?? ''];
  return row && row.usd > 0 ? { usd: row.usd, source: row.pair.replaceAll(' / ', '/') } : null;
}

interface Found {
  target: TokenTarget;
  dex: TokenDexPrice['dex'];
  pool: string;
  fee: number | null;
  quoteSymbol: string;
  quoteAddress: string;
  quotePrice: number;
  quoteBalance: number;
  tokenBalance: number;
}

/**
 * USD prices of tokens without a Chainlink feed, from the deepest on-chain pool (see
 * TOKEN_DEX_SOURCE): Uniswap v3 on every chain with a factory, Curve on Ethereum. Discovery runs
 * on every read (a few hundred getPool and registry calls per run).
 */
export class TokenDexPricesPipeline extends Pipeline {
  readonly name = 'token-dex-prices';
  readonly intervalMs = 5 * 60_000;

  constructor(
    deps: PipelineDeps,
    private readonly pools: (chainId: number) => RpcPool = (id) => rpcPool(id, deps.logger),
  ) {
    super(deps);
  }

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs(TOKEN_DEX_SOURCE)) < REFRESH_MS) return;
    const { chainlink, pendleKeys } = await this.loadInputs();
    const snapshot = await this.collect(chainlink, pendleKeys);
    await this.db
      .insert(apiSnapshots)
      .values({ source: TOKEN_DEX_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      { pipeline: this.name, priced: Object.keys(snapshot.prices).length, failed: snapshot.failed },
      'token dex prices stored',
    );
  }

  /** Newest chainlink:tokens row and the Ethereum, Arbitrum and Monad accounting assets of Pendle's markets. */
  async loadInputs(): Promise<{ chainlink: ChainlinkTokenSnapshot; pendleKeys: string[] }> {
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, CHAINLINK_TOKENS_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    if (!row) throw new Error('token dex prices: no chainlink:tokens row yet');
    const keys = (await this.db.execute(sql`
      select distinct (m->>'chainId') || ':' || lower(coalesce(m->'asset'->'wraps'->>'address', m->'asset'->>'address')) as k
      from (
        select payload from ${apiSnapshots} where source = ${PENDLE_MARKETS_SOURCE}
        order by fetched_at desc limit 1
      ) s, jsonb_array_elements(s.payload->'markets') m
      where m->'asset'->>'address' <> '0x0000000000000000000000000000000000000000'
    `)) as unknown as { k: string }[];
    return { chainlink: row.payload as ChainlinkTokenSnapshot, pendleKeys: keys.map((r) => r.k) };
  }

  /** Read every chain's pools. Touches no database. */
  async collect(
    chainlink: ChainlinkTokenSnapshot,
    pendleKeys: readonly string[],
  ): Promise<TokenDexSnapshot> {
    const byChain = tokenTargets(chainlink, pendleKeys);
    const chainIds = [...byChain.keys()].toSorted((a, b) => a - b);
    const snap: TokenDexSnapshot = {
      readAt: new Date().toISOString(),
      chains: {},
      failed: [],
      prices: {},
    };
    for (const chainId of chainIds) {
      try {
        const targets = byChain.get(chainId)!;
        const { block, blockTime, found } = await this.readChain(chainId, targets);
        const best = new Map<
          string,
          { f: Found; usd: number; quoteUsd: { usd: number; source: string }; depth: number }
        >();
        for (const f of found) {
          const quoteUsd = quoteUsdOf(chainlink, chainId, f.quoteAddress);
          if (!quoteUsd) continue;
          const usd = f.quotePrice * quoteUsd.usd;
          const depth = f.quoteBalance * quoteUsd.usd;
          // The floor of the equities' rule, in USD on each side, with the quote at its own price.
          if (
            !(usd > 0) ||
            depth < DEX_LIQUIDITY_FLOOR_USD ||
            f.tokenBalance * usd < DEX_LIQUIDITY_FLOOR_USD
          )
            continue;
          const have = best.get(f.target.key);
          if (!have || depth > have.depth) best.set(f.target.key, { f, usd, quoteUsd, depth });
        }
        const symbols = await this.symbols(
          chainId,
          [...best.values()].map((b) => b.f.target.address),
          block,
        );
        for (const [key, { f, usd, quoteUsd }] of best) {
          snap.prices[key] = {
            usd,
            symbol: symbols.get(f.target.address) ?? `${f.target.address.slice(0, 8)}…`,
            chainId,
            dex: f.dex,
            pool: f.pool,
            fee: f.fee,
            quoteSymbol: f.quoteSymbol,
            quoteAddress: f.quoteAddress,
            quotePrice: f.quotePrice,
            quoteUsd: quoteUsd.usd,
            quoteUsdSource: quoteUsd.source,
            quoteBalance: f.quoteBalance,
            tokenBalance: f.tokenBalance,
            block,
            at: blockTime,
          };
        }
        snap.chains[String(chainId)] = { block, blockTime };
      } catch (err) {
        snap.failed.push(chainId);
        this.logger.warn(
          { chainId, err: String(err).slice(0, 300) },
          'token dex prices: chain failed',
        );
      }
    }
    if (chainIds.length && Object.keys(snap.chains).length === 0)
      throw new Error('token dex prices: every chain failed');
    return snap;
  }

  private async readChain(chainId: number, targets: TokenTarget[]) {
    const dexTargets: DexTarget[] = targets.map((t) => ({
      issuer: ISSUER,
      symbol: t.key,
      chainId,
      token: t.address,
      traded: t.address,
      wrapped: false,
    }));
    const v3 = await readDexChain(chainId, dexTargets, null);
    const found: Found[] = v3.pools.map((p) => ({
      target: targets.find((t) => t.address === p.token)!,
      dex: 'uniswap-v3' as const,
      pool: p.pool,
      fee: p.fee,
      quoteSymbol: p.quoteSymbol,
      quoteAddress: p.quoteAddress,
      quotePrice: p.price,
      quoteBalance: p.quoteBalance,
      tokenBalance: p.tokenBalance,
    }));
    // deepestPools keeps one pool per token; a Curve pool can still be deeper, so offer it too.
    if (CURVE_QUOTES[chainId]) found.push(...(await this.curve(chainId, targets, v3.block)));
    return { block: v3.block, blockTime: v3.blockTime, found };
  }

  private async multicall(chainId: number, contracts: unknown[], block: number): Promise<Res[]> {
    const pool = this.pools(chainId);
    const out: Res[] = [];
    for (let i = 0; i < contracts.length; i += BATCH) {
      const res = await pool.call(
        'any',
        (c) =>
          c.multicall({
            contracts: contracts.slice(i, i + BATCH) as never,
            allowFailure: true,
            blockNumber: BigInt(block),
            batchSize: 1_000_000,
          }),
        { maxAttempts: 4 },
      );
      out.push(...(res as Res[]));
    }
    return out;
  }

  /** Curve pools holding exactly a target and a quote token, priced by get_dy for one token. */
  private async curve(chainId: number, targets: TokenTarget[], block: number): Promise<Found[]> {
    const quotes = CURVE_QUOTES[chainId] ?? [];
    const pairs = targets.flatMap((t) => quotes.map((q) => ({ t, q })));
    const reg = (functionName: string, args: unknown[]) => ({
      address: CURVE_META_REGISTRY as Address,
      abi: REGISTRY as never,
      functionName,
      args,
    });
    const lists = await this.multicall(
      chainId,
      pairs.map(({ t, q }) => reg('find_pools_for_coins', [t.address, q.address])),
      block,
    );
    const cands: { t: TokenTarget; q: (typeof quotes)[number]; pool: string }[] = [];
    pairs.forEach((p, i) => {
      const list = ok(lists[i]);
      if (Array.isArray(list))
        for (const pool of list) cands.push({ ...p, pool: String(pool).toLowerCase() });
    });
    if (!cands.length) return [];
    const uniquePools = [...new Set(cands.map((c) => c.pool))];
    const facts = await this.multicall(
      chainId,
      uniquePools.flatMap((p) => [reg('get_coins', [p]), reg('get_balances', [p])]),
      block,
    );
    const poolFacts = new Map<string, { coins: string[]; balances: bigint[] }>();
    uniquePools.forEach((p, i) => {
      const coins = ok(facts[2 * i]);
      const balances = ok(facts[2 * i + 1]);
      if (Array.isArray(coins) && Array.isArray(balances))
        poolFacts.set(p, {
          coins: coins.map((c) => String(c).toLowerCase()).filter((c) => !/^0x0+$/.test(c)),
          balances: balances as bigint[],
        });
    });
    // Only plain two-coin pools of exactly the token and the quote (no metapool LP tokens).
    const plain = cands.filter((c) => {
      const f = poolFacts.get(c.pool);
      return (
        f && f.coins.length === 2 && f.coins.includes(c.t.address) && f.coins.includes(c.q.address)
      );
    });
    if (!plain.length) return [];
    const decimalsOf = [...new Set(plain.flatMap((c) => [c.t.address, c.q.address]))];
    const decRes = await this.multicall(
      chainId,
      decimalsOf.map((a) => ({ address: a as Address, abi: ERC20, functionName: 'decimals' })),
      block,
    );
    const dec = new Map(decimalsOf.map((a, i) => [a, Number(ok(decRes[i]))]));
    const dyCalls = plain.flatMap((c) => {
      const f = poolFacts.get(c.pool)!;
      const i = BigInt(f.coins.indexOf(c.t.address));
      const j = BigInt(f.coins.indexOf(c.q.address));
      const dx = 10n ** BigInt(dec.get(c.t.address) ?? 18);
      return [
        { address: c.pool as Address, abi: CURVE_POOL, functionName: 'get_dy', args: [i, j, dx] },
        {
          address: c.pool as Address,
          abi: CURVE_POOL_UINT,
          functionName: 'get_dy',
          args: [i, j, dx],
        },
        { address: c.pool as Address, abi: CURVE_POOL, functionName: 'fee' },
      ];
    });
    const dy = await this.multicall(chainId, dyCalls, block);
    const out: Found[] = [];
    plain.forEach((c, n) => {
      const f = poolFacts.get(c.pool)!;
      const out1 = ok(dy[3 * n]);
      const out2 = ok(dy[3 * n + 1]);
      const fee = ok(dy[3 * n + 2]);
      const got = typeof out1 === 'bigint' ? out1 : typeof out2 === 'bigint' ? out2 : null;
      const dt = dec.get(c.t.address);
      const dq = dec.get(c.q.address);
      if (got === null || typeof fee !== 'bigint' || !Number.isFinite(dt) || !Number.isFinite(dq))
        return;
      // One token in, quote out, grossed up by the pool fee (1e10 scale).
      const gross = Number(formatUnits(got, dq!)) / (1 - Number(fee) / 1e10);
      if (!(gross > 0)) return;
      out.push({
        target: c.t,
        dex: 'curve',
        pool: c.pool,
        fee: Number(fee),
        quoteSymbol: c.q.symbol,
        quoteAddress: c.q.address,
        quotePrice: gross,
        quoteBalance: Number(formatUnits(f.balances[f.coins.indexOf(c.q.address)]!, dq!)),
        tokenBalance: Number(formatUnits(f.balances[f.coins.indexOf(c.t.address)]!, dt!)),
      });
    });
    return out;
  }

  /** symbol() of each token, one multicall at the read block; a token that does not answer is left out. */
  private async symbols(
    chainId: number,
    addresses: string[],
    block: number,
  ): Promise<Map<string, string>> {
    if (!addresses.length) return new Map();
    const res = await this.multicall(
      chainId,
      addresses.map((a) => ({ address: a as Address, abi: ERC20, functionName: 'symbol' })),
      block,
    );
    return new Map(
      addresses.flatMap((a, i) => {
        const v = ok(res[i]);
        return typeof v === 'string' && v ? [[a, v] as const] : [];
      }),
    );
  }
}
