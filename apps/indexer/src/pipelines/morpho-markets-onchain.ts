import { readChainConfig } from '@bearing/chains';
import {
  EMBER_VAULTS_SOURCE,
  MORPHO_BLUE_ADDRESS,
  MORPHO_CONTRACTS,
  MORPHO_DISCOVERY_SOURCE,
  MORPHO_SEED_MARKETS,
  NEST_VAULTS_SOURCE,
  applyFallbackPrices,
  applyOraclePrices,
  borrowToTarget,
  discoveryComplete,
  emberSnapshotSchema,
  listedMarketIds,
  morphoDiscoverySnapshotSchema,
  morphoPriceAsOf,
  morphoSnapshotSchema,
  type FallbackPrice,
  type MorphoDiscoverySnapshot,
  type MorphoSnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { registryContracts } from '@bearing/registry';
import { desc, eq } from 'drizzle-orm';
import { getAddress, parseAbi, type Abi, type ContractFunctionParameters } from 'viem';
import type { RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';
import {
  ERC20_ABI,
  IRM_ABI,
  MORPHO_ABI,
  applyMarketOnchain,
  type MarketRead,
} from './morpho-onchain';
import { loadFallbackPrices } from './morpho-prices';

export const MORPHO_MARKETS_SOURCE = 'morpho';
const BATCH = 150;
/** Below this share of markets read, the row would mostly be carried values: write nothing. */
const MIN_REFRESHED = 0.8;
const RETRY_PAUSE_MS = 45_000;
const ZERO = /^0x0+$/;
const ORACLE_ABI = parseAbi(['function price() view returns (uint256)']);
// Nest and Ember share tokens are not registry contracts: they come from the newest rows.
const TRACKED_ROLES = new Set(['midas.token', 'accountable.shares']);

type Res = { status: 'success'; result: unknown } | { status: 'failure'; error: unknown };
type Market = MorphoSnapshot['markets'][number];
type Tokens = MorphoSnapshot['tokens'];

export interface CollectOptions {
  /** Fallback USD prices by `${chainId}:${address}` (loadFallbackPrices). */
  prices?: ReadonlyMap<string, FallbackPrice>;
  /** Reviewed market ids listed although no tracked token is in them (MORPHO_SEED_MARKETS). */
  seeds?: readonly { chainId: number; marketId: string }[];
}

/**
 * Tokens whose Morpho markets are listed, by chain: registry Midas and Accountable tokens, and
 * every Nest and Ember share token on each chain their newest rows name. Lowercase.
 */
export async function loadTrackedTokens(db: PipelineDeps['db']): Promise<Map<number, Set<string>>> {
  const out = new Map<number, Set<string>>();
  const add = (chainId: number, address: string) => {
    if (!/^0x[0-9a-fA-F]{40}$/.test(address)) return;
    (out.get(chainId) ?? out.set(chainId, new Set()).get(chainId)!).add(address.toLowerCase());
  };
  for (const c of registryContracts()) if (TRACKED_ROLES.has(c.role)) add(c.chainId, c.address);
  const latest = async (source: string) =>
    (
      await db
        .select({ payload: apiSnapshots.payload })
        .from(apiSnapshots)
        .where(eq(apiSnapshots.source, source))
        .orderBy(desc(apiSnapshots.fetchedAt))
        .limit(1)
    )[0]?.payload;
  const nest = (await latest(NEST_VAULTS_SOURCE)) as { vaults?: unknown } | undefined;
  if (Array.isArray(nest?.vaults))
    for (const v of nest.vaults as { address?: unknown; chains?: unknown }[])
      if (typeof v.address === 'string' && Array.isArray(v.chains))
        for (const c of v.chains) if (typeof c === 'number') add(c, v.address);
  const ember = emberSnapshotSchema.safeParse(await latest(EMBER_VAULTS_SOURCE));
  if (ember.success)
    for (const v of ember.data.vaults) for (const c of v.chains) add(c.chainId, c.token);
  return out;
}

/**
 * The 'morpho' market snapshot, read on-chain. The market list comes from Morpho Blue's
 * CreateMarket logs (morpho:discovery) with the listing rule the Read API pipeline used: a tracked
 * token is the collateral or the loan token, plus the reviewed MORPHO_SEED_MARKETS. Parameters and
 * the creation block come from the same log, createdAt from that block's time; token symbol, name
 * and decimals are ERC-20 reads; totals, fee and rate at target are Morpho Blue and IRM reads;
 * idle liquidity and the borrowing to reach 90% utilization follow from them. Reallocatable
 * liquidity is not computed (absent). USD prices: Chainlink or the market's oracle where they exist, else CoinGecko, else
 * the last Read API price carried with its own date (MORPHO_FALLBACK_PRICE_NOTE). Token tags (a
 * Read API label behind the leverage denomination) are carried from the previous row.
 */
export class MorphoMarketsOnchainPipeline extends Pipeline {
  readonly name = 'morpho-markets-onchain';
  readonly intervalMs = 60 * 60_000;

  constructor(
    deps: PipelineDeps,
    private readonly pools: Map<number, RpcPool>,
  ) {
    super(deps);
  }

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs(MORPHO_MARKETS_SOURCE)) < this.intervalMs - 60_000) return;
    const latest = async (source: string) =>
      (
        await this.db
          .select({ payload: apiSnapshots.payload })
          .from(apiSnapshots)
          .where(eq(apiSnapshots.source, source))
          .orderBy(desc(apiSnapshots.fetchedAt))
          .limit(1)
      )[0]?.payload;
    const disc = await latest(MORPHO_DISCOVERY_SOURCE);
    if (!disc) return; // morpho-discovery has not run yet
    const prevRow = await latest(MORPHO_MARKETS_SOURCE);
    const snapshot = await this.collect(
      morphoDiscoverySnapshotSchema.parse(disc),
      prevRow ? morphoSnapshotSchema.parse(prevRow) : null,
      await loadTrackedTokens(this.db),
      Date.now(),
      { prices: await loadFallbackPrices(this.db), seeds: MORPHO_SEED_MARKETS },
    );
    await this.db
      .insert(apiSnapshots)
      .values({ source: MORPHO_MARKETS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      { pipeline: this.name, onchain: snapshot.onchain },
      'on-chain market snapshot stored',
    );
  }

  /**
   * List, read and price every market. `prev` (the newest 'morpho' row) only supplies prices it
   * dated, token tags, block times already read and, for a chain whose discovery scan has not
   * reached its head, that chain's market list. Touches no database.
   */
  async collect(
    discovery: MorphoDiscoverySnapshot,
    prev: MorphoSnapshot | null,
    tracked: ReadonlyMap<number, ReadonlySet<string>>,
    nowMs = Date.now(),
    opts: CollectOptions = {},
  ): Promise<MorphoSnapshot> {
    const nowSec = BigInt(Math.floor(nowMs / 1000));
    const keyOf = (m: Market) => `${m.config.chain_id}:${m.config.market_id.toLowerCase()}`;
    const prevByKey = new Map((prev?.markets ?? []).map((m) => [keyOf(m), m]));
    const p = prev as (MorphoSnapshot & { blockTimes?: Record<string, number> }) | null;
    const blockTimes: Record<string, number> = { ...p?.blockTimes };

    // 1. The list: discovered markets on chains whose scan is complete, else the previous list.
    const listed: Market[] = [];
    let carriedList = 0;
    const chainIds = Object.keys(MORPHO_CONTRACTS)
      .map(Number)
      .filter((id) => this.pools.has(id));
    for (const chainId of chainIds) {
      const d = discovery.chains[String(chainId)];
      if (!discoveryComplete(d, 100_000)) {
        const kept = (prev?.markets ?? []).filter((m) => m.config.chain_id === chainId);
        listed.push(...kept);
        carriedList += kept.length;
        continue;
      }
      const seeds = (opts.seeds ?? []).filter((s) => s.chainId === chainId).map((s) => s.marketId);
      for (const id of listedMarketIds(d!, tracked.get(chainId) ?? new Set(), seeds)) {
        const [loan, coll, oracle, irm, lltv, block] = d!.markets[id]!;
        listed.push({
          config: {
            chain_id: chainId,
            market_id: id,
            loan_token: getAddress(loan),
            collateral_token: getAddress(coll),
            oracle_address: getAddress(oracle),
            irm_address: getAddress(irm),
            lltv_wad: lltv,
            creation_block_number: String(block),
          },
          state: {
            chain_id: chainId,
            market_id: id,
            last_indexed_block: '0',
            last_accrual_timestamp: 0,
            total_supply_assets: '0',
            total_borrow_assets: '0',
            fee_wad: '0',
            rate_at_target_per_second_wad: '0',
          },
          liquidity: null,
        });
      }
    }

    // 2. Creation time of each market: its CreateMarket block's timestamp.
    await this.readBlockTimes(
      listed.flatMap((m) =>
        m.config.creation_block_number === undefined
          ? []
          : [{ chainId: m.config.chain_id, block: Number(m.config.creation_block_number) }],
      ),
      blockTimes,
    );
    for (const m of listed) {
      const t = blockTimes[`${m.config.chain_id}:${m.config.creation_block_number}`];
      if (t !== undefined) m.config = { ...m.config, creation_timestamp: t };
    }

    // 3. Token metadata (ERC-20 reads) on top of what the previous row knew (prices, tags).
    const tokens = await this.readTokens(listed, prev?.tokens ?? {});

    // 4. State of every listed market.
    const byChain = Map.groupBy(listed, (m) => m.config.chain_id);
    const reads = new Map<string, MarketRead>();
    for (let pass = 0; pass < 2; pass++) {
      const pending = [...byChain].filter(([, ms]) => !ms.every((m) => reads.has(keyOf(m))));
      if (!pending.length) break;
      if (pass > 0) await Bun.sleep(RETRY_PAUSE_MS);
      for (const [chainId, markets] of pending) {
        try {
          for (const r of (await this.readChain(chainId, markets)).values())
            reads.set(keyOf(r.m), r.read);
        } catch (err) {
          this.logger.warn({ chainId, pass, err: String(err).slice(0, 200) }, 'chain read failed');
        }
      }
    }
    let refreshed = 0;
    let kept = 0;
    const markets = listed.flatMap((m): Market[] => {
      const read = reads.get(keyOf(m));
      if (read) {
        refreshed++;
        return [{ ...m, ...applyMarketOnchain(m, read, nowSec) }];
      }
      // A market whose state could not be read keeps its previous state; a new one is left out
      // (zero totals would read as an empty market).
      const before = prevByKey.get(keyOf(m));
      if (!before) return [];
      kept++;
      return [{ ...m, state: before.state, liquidity: before.liquidity }];
    });
    if (refreshed < listed.length * MIN_REFRESHED)
      throw new Error(`morpho markets on-chain: only ${refreshed}/${listed.length} read`);

    // 5. Exit liquidity: idle liquidity and the borrowing that would bring utilization to 90%.
    // Reallocatable liquidity is not computed: a PublicAllocator flow-cap computation did not
    // reproduce the Read API's figure (1.66M against 4.87M USDC for mF-ONE / USDC at its block).
    const withLiquidity = markets.map((m): Market => {
      if (!reads.has(keyOf(m))) return m;
      const supply = BigInt(m.state.total_supply_assets);
      const borrow = BigInt(m.state.total_borrow_assets);
      return {
        ...m,
        liquidity: {
          market_liquidity: (supply > borrow ? supply - borrow : 0n).toString(),
          borrow_amount_to_target_utilization: borrowToTarget(supply, borrow).toString(),
        },
      } as Market;
    });

    // 6. USD prices.
    const baseFetchedAt = String(
      (p as { baseFetchedAt?: string } | null)?.baseFetchedAt ??
        prev?.fetchedAt ??
        new Date(nowMs).toISOString(),
    );
    const fallback = applyFallbackPrices(
      tokens,
      withLiquidity,
      opts.prices ?? new Map(),
      baseFetchedAt,
    );
    const oracle = await this.readOracles(withLiquidity);
    const withOracle = applyOraclePrices(
      fallback.tokens,
      withLiquidity,
      oracle,
      new Date(nowMs).toISOString(),
      baseFetchedAt,
    );
    const asOf = morphoPriceAsOf(withOracle.tokens, withLiquidity, baseFetchedAt);
    // The Read API's date stays only while a price it dated is still in use.
    const apiPriced = Object.values(withOracle.tokens).some((t) =>
      (t.priceSource ?? '').startsWith('Morpho Read API'),
    );

    return morphoSnapshotSchema.parse({
      source: 'morpho-blue-onchain',
      fetchedAt: new Date(nowMs).toISOString(),
      chains: chainIds.map((id) => ({ chain_id: id, name: readChainConfig(id).name })),
      markets: withLiquidity,
      tokens: withOracle.tokens,
      origin: 'onchain',
      onchainAt: new Date(nowMs).toISOString(),
      ...(apiPriced ? { baseFetchedAt } : {}),
      priceAsOf: asOf.priceAsOf,
      loanPriceAsOf: asOf.loanPriceAsOf,
      liquidityOnchain: true,
      blockTimes,
      onchain: {
        refreshed,
        kept,
        carriedList,
        pricesRefreshed: fallback.refreshed,
        oraclePriced: withOracle.refreshed,
      },
    });
  }

  /** Timestamps of blocks not yet in `into` (`${chainId}:${block}` -> unix s). Failures stay absent. */
  private async readBlockTimes(
    blocks: { chainId: number; block: number }[],
    into: Record<string, number>,
  ): Promise<void> {
    const need = [...new Set(blocks.map((b) => `${b.chainId}:${b.block}`))].filter(
      (k) => into[k] === undefined,
    );
    for (const k of need) {
      const [chainId, block] = k.split(':').map(Number) as [number, number];
      const pool = this.pools.get(chainId);
      if (!pool) continue;
      try {
        const b = await pool.call('any', (c) => c.getBlock({ blockNumber: BigInt(block) }), {
          maxAttempts: 4,
        });
        into[k] = Number(b.timestamp);
      } catch (err) {
        this.logger.warn({ chainId, block, err: String(err).slice(0, 200) }, 'block time failed');
      }
    }
  }

  /**
   * symbol, name and decimals of every token of the listed markets (the zero address of an idle
   * market is skipped). A token whose decimals cannot be read keeps its previous entry; price,
   * price source and date, and tags are carried from `prev`.
   */
  private async readTokens(markets: readonly Market[], prev: Tokens): Promise<Tokens> {
    const out: Tokens = {};
    const byChain = Map.groupBy(
      [
        ...new Set(
          markets.flatMap((m) =>
            [m.config.loan_token, m.config.collateral_token]
              .filter((a) => !ZERO.test(a))
              .map((a) => `${m.config.chain_id}:${a.toLowerCase()}`),
          ),
        ),
      ],
      (k) => Number(k.split(':')[0]),
    );
    for (const [chainId, keys] of byChain) {
      let res: Res[] = [];
      try {
        res = await this.multicall(
          chainId,
          keys.flatMap((k) =>
            (['symbol', 'name', 'decimals'] as const).map(
              (fn) =>
                ({
                  address: k.split(':')[1]!,
                  abi: ERC20_ABI as Abi,
                  functionName: fn,
                }) as ContractFunctionParameters,
            ),
          ),
        );
      } catch (err) {
        this.logger.warn({ chainId, err: String(err).slice(0, 200) }, 'token metadata failed');
      }
      keys.forEach((k, i) => {
        const before = prev[k];
        const [sym, name, dec] = [res[3 * i], res[3 * i + 1], res[3 * i + 2]];
        const str = (r: Res | undefined) =>
          r?.status === 'success' && typeof r.result === 'string' ? r.result : null;
        if (dec?.status !== 'success') {
          if (before) out[k] = before;
          return;
        }
        out[k] = {
          ...before,
          meta: {
            chain_id: chainId,
            address: getAddress(k.split(':')[1]!),
            symbol: str(sym) ?? before?.meta?.symbol ?? null,
            name: str(name) ?? before?.meta?.name ?? null,
            decimals: Number(dec.result),
            tags: before?.meta?.tags ?? null,
          },
          price: before?.price ?? null,
        };
      });
    }
    return out;
  }

  /** price() of every market oracle with something supplied, by `${chainId}:${marketId}`. */
  private async readOracles(markets: readonly Market[]): Promise<Map<string, bigint>> {
    const out = new Map<string, bigint>();
    const byChain = Map.groupBy(
      markets.filter(
        (m) =>
          !ZERO.test(m.config.oracle_address) &&
          this.pools.has(m.config.chain_id) &&
          m.state.total_supply_assets !== '0',
      ),
      (m) => m.config.chain_id,
    );
    for (const [chainId, list] of byChain) {
      try {
        const res = await this.multicall(
          chainId,
          list.map(
            (m) =>
              ({
                address: m.config.oracle_address,
                abi: ORACLE_ABI as Abi,
                functionName: 'price',
              }) as ContractFunctionParameters,
          ),
        );
        list.forEach((m, i) => {
          const r = res[i];
          if (r?.status === 'success' && typeof r.result === 'bigint')
            out.set(`${chainId}:${m.config.market_id.toLowerCase()}`, r.result);
        });
      } catch (err) {
        this.logger.warn({ chainId, err: String(err).slice(0, 200) }, 'oracle read failed');
      }
    }
    return out;
  }

  private async multicall(
    chainId: number,
    contracts: ContractFunctionParameters[],
    blockNumber?: bigint,
  ): Promise<Res[]> {
    const out: Res[] = [];
    for (let i = 0; i < contracts.length; i += BATCH) {
      const res = await this.pools.get(chainId)!.call(
        blockNumber === undefined ? 'any' : 'archive',
        (c) =>
          c.multicall({
            contracts: contracts.slice(i, i + BATCH),
            allowFailure: true,
            batchSize: 1_000_000,
            ...(blockNumber === undefined ? {} : { blockNumber }),
          }),
        { maxAttempts: 4 },
      );
      out.push(...(res as Res[]));
    }
    return out;
  }

  private async readChain(
    chainId: number,
    markets: Market[],
  ): Promise<Map<string, { m: Market; read: MarketRead }>> {
    const morpho = MORPHO_BLUE_ADDRESS[chainId]!;
    const block = await this.pools.get(chainId)!.call('any', (c) => c.getBlockNumber(), {
      maxAttempts: 4,
    });
    const a = await this.multicall(
      chainId,
      markets.map(
        (m) =>
          ({
            address: morpho,
            abi: MORPHO_ABI as Abi,
            functionName: 'market',
            args: [m.config.market_id],
          }) as ContractFunctionParameters,
      ),
    );
    const states = markets.map((m, i) => {
      const r = a[i]!;
      if (r.status !== 'success') return null;
      const [tsa, tss, tba, tbs, lu, fee] = r.result as readonly bigint[];
      return {
        totalSupplyAssets: tsa!,
        totalSupplyShares: tss!,
        totalBorrowAssets: tba!,
        totalBorrowShares: tbs!,
        lastUpdate: lu!,
        fee: fee!,
      };
    });

    // IRM: view rate (for accrual) and stored rate at target, for markets with an IRM.
    const withIrm = markets
      .map((m, i) => ({ m, s: states[i] }))
      .filter((x) => x.s && !ZERO.test(x.m.config.irm_address));
    const b = await this.multicall(
      chainId,
      withIrm.flatMap(({ m, s }) => {
        const params = {
          loanToken: m.config.loan_token,
          collateralToken: m.config.collateral_token,
          oracle: m.config.oracle_address,
          irm: m.config.irm_address,
          lltv: BigInt(m.config.lltv_wad),
        };
        return [
          {
            address: m.config.irm_address,
            abi: IRM_ABI as Abi,
            functionName: 'borrowRateView',
            args: [params, s],
          },
          {
            address: m.config.irm_address,
            abi: IRM_ABI as Abi,
            functionName: 'rateAtTarget',
            args: [m.config.market_id],
          },
        ] as ContractFunctionParameters[];
      }),
    );
    const irm = new Map<Market, { borrowRate: bigint | null; rateAtTarget: bigint | null }>();
    withIrm.forEach(({ m }, i) => {
      const big = (r: Res | undefined) =>
        r?.status === 'success' && typeof r.result === 'bigint' ? r.result : null;
      irm.set(m, { borrowRate: big(b[2 * i]), rateAtTarget: big(b[2 * i + 1]) });
    });

    const out = new Map<string, { m: Market; read: MarketRead }>();
    markets.forEach((m, i) => {
      const state = states[i];
      if (!state) return;
      const r = irm.get(m);
      // A market with an IRM whose view rate failed cannot be accrued: keep its base values.
      if (!ZERO.test(m.config.irm_address) && r?.borrowRate == null) return;
      out.set(m.config.market_id, {
        m,
        read: {
          state,
          borrowRate: r?.borrowRate ?? null,
          rateAtTarget: r?.rateAtTarget ?? null,
          block,
        },
      });
    });
    return out;
  }
}
