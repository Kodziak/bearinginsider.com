import {
  MORPHO_BLUE_ADDRESS,
  MORPHO_SEED_MARKETS,
  applyFallbackPrices,
  applyOraclePrices,
  morphoPriceAsOf,
  morphoSnapshotSchema,
  type FallbackPrice,
  type MorphoSnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq, sql } from 'drizzle-orm';
import { parseAbi, type Abi, type ContractFunctionParameters } from 'viem';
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
/** An API snapshot younger than this means the API pipeline works again: it wins, we stand down. */
const API_FRESH_MS = 65 * 60_000;
/** Below this share of markets read, the overlay would mostly be the stale base: write nothing. */
const MIN_REFRESHED = 0.8;
const RETRY_PAUSE_MS = 45_000;
const ZERO = /^0x0+$/;
const ORACLE_ABI = parseAbi(['function price() view returns (uint256)']);

type Res = { status: 'success'; result: unknown } | { status: 'failure'; error: unknown };
type Market = MorphoSnapshot['markets'][number];
type Tokens = MorphoSnapshot['tokens'];

export interface CollectOptions {
  /** Fallback USD prices by `${chainId}:${address}` (loadFallbackPrices). None keeps base prices. */
  prices?: ReadonlyMap<string, FallbackPrice>;
  /** Reviewed market ids to add when the base does not list them (MORPHO_SEED_MARKETS). */
  seeds?: readonly { chainId: number; marketId: string; createdAt?: number }[];
}

/** The query both Morpho market pipelines use to find the newest API-origin 'morpho' row. */
export const apiOriginMorpho = sql`${apiSnapshots.source} = ${MORPHO_MARKETS_SOURCE} and coalesce(${apiSnapshots.payload}->>'origin', 'api') <> 'onchain'`;

/**
 * Keeps the 'morpho' market snapshot fresh from chain state while the Morpho REST API is
 * unavailable. Market ids, token metadata and reallocatable liquidity come from the newest row (API
 * or a previous on-chain one); totals, fee and rate at target are read from Morpho Blue and the IRM
 * through our RPC pool. USD prices are refreshed per token from sources we already poll where one
 * exists (MORPHO_FALLBACK_PRICE_NOTE), else kept and dated as the API had them. Markets the base
 * does not list are added only from the reviewed MORPHO_SEED_MARKETS (idToMarketParams and ERC-20
 * reads); other markets created after the API row stay out.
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
    const [api] = await this.db
      .select({ fetchedAt: apiSnapshots.fetchedAt })
      .from(apiSnapshots)
      .where(apiOriginMorpho)
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    if (api && Date.now() - api.fetchedAt.getTime() < API_FRESH_MS) return;
    if ((await this.snapshotAgeMs(MORPHO_MARKETS_SOURCE)) < this.intervalMs - 60_000) return;

    const [latest] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, MORPHO_MARKETS_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    if (!latest) return;
    const base = morphoSnapshotSchema.parse(latest.payload);

    const snapshot = await this.collect(base, Date.now(), {
      prices: await loadFallbackPrices(this.db),
      seeds: MORPHO_SEED_MARKETS,
    });
    await this.db
      .insert(apiSnapshots)
      .values({ source: MORPHO_MARKETS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      { pipeline: this.name, onchain: snapshot.onchain },
      'on-chain market snapshot stored',
    );
  }

  /** Read every market and overlay it on `base`. Touches no database. */
  async collect(
    base: MorphoSnapshot,
    nowMs = Date.now(),
    opts: CollectOptions = {},
  ): Promise<MorphoSnapshot> {
    const nowSec = BigInt(Math.floor(nowMs / 1000));
    const keyOf = (m: Market) => `${m.config.chain_id}:${m.config.market_id.toLowerCase()}`;
    const known = new Set(base.markets.map(keyOf));
    const seeds = (opts.seeds ?? []).filter(
      (s) =>
        !known.has(`${s.chainId}:${s.marketId.toLowerCase()}`) &&
        MORPHO_BLUE_ADDRESS[s.chainId] &&
        this.pools.has(s.chainId),
    );
    const seeded = seeds.length
      ? await this.seedMarkets(seeds, base.tokens)
      : { markets: [], tokens: {} };

    const byChain = new Map<number, Market[]>();
    for (const m of [...base.markets, ...seeded.markets]) {
      const id = m.config.chain_id;
      if (!MORPHO_BLUE_ADDRESS[id] || !this.pools.has(id)) continue;
      byChain.set(id, [...(byChain.get(id) ?? []), m]);
    }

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
    const markets = base.markets.map((m) => {
      const read = reads.get(keyOf(m));
      if (!read) return m;
      refreshed++;
      return { ...m, ...applyMarketOnchain(m, read, nowSec) };
    });
    if (refreshed < base.markets.length * MIN_REFRESHED)
      throw new Error(`morpho markets on-chain: only ${refreshed}/${base.markets.length} read`);
    // A seed whose state could not be read is left out: zero totals would read as an empty market.
    const added = seeded.markets.flatMap((m) => {
      const read = reads.get(keyOf(m));
      return read ? [{ ...m, ...applyMarketOnchain(m, read, nowSec) }] : [];
    });
    const all = [...markets, ...added];

    const b = base as MorphoSnapshot & { baseFetchedAt?: string };
    const baseFetchedAt = b.baseFetchedAt ?? base.fetchedAt;
    const fallback = applyFallbackPrices(
      { ...base.tokens, ...seeded.tokens },
      all,
      opts.prices ?? new Map(),
      baseFetchedAt,
    );
    // Collateral at each market's own oracle price, times the loan token's USD price.
    const oracle = await this.readOracles(all);
    const withOracle = applyOraclePrices(
      fallback.tokens,
      all,
      oracle,
      new Date(nowMs).toISOString(),
      baseFetchedAt,
    );
    const priced = {
      tokens: withOracle.tokens,
      refreshed: fallback.refreshed,
      ...morphoPriceAsOf(withOracle.tokens, all, baseFetchedAt),
    };
    return morphoSnapshotSchema.parse({
      ...base,
      fetchedAt: new Date(nowMs).toISOString(),
      markets: all,
      tokens: priced.tokens,
      origin: 'onchain',
      onchainAt: new Date(nowMs).toISOString(),
      baseFetchedAt,
      priceAsOf: priced.priceAsOf,
      loanPriceAsOf: priced.loanPriceAsOf,
      onchain: {
        refreshed,
        kept: base.markets.length - refreshed,
        seeded: added.length,
        pricesRefreshed: priced.refreshed,
        oraclePriced: withOracle.refreshed,
      },
    });
  }

  /**
   * Config and token metadata of reviewed markets the base lacks: idToMarketParams on Morpho Blue,
   * then symbol, name and decimals of any token the base has no entry for. A market whose params or
   * token decimals cannot be read is skipped. State is a placeholder until readChain fills it.
   */
  private async seedMarkets(
    seeds: readonly { chainId: number; marketId: string; createdAt?: number }[],
    known: Tokens,
  ): Promise<{ markets: Market[]; tokens: Tokens }> {
    const markets: Market[] = [];
    const tokens: Tokens = {};
    const byChain = Map.groupBy(seeds, (s) => s.chainId);
    for (const [chainId, list] of byChain) {
      try {
        const morpho = MORPHO_BLUE_ADDRESS[chainId]!;
        const params = await this.multicall(
          chainId,
          list.map(
            (s) =>
              ({
                address: morpho,
                abi: MORPHO_ABI as Abi,
                functionName: 'idToMarketParams',
                args: [s.marketId],
              }) as ContractFunctionParameters,
          ),
        );
        const configs = list.flatMap((s, i) => {
          const r = params[i]!;
          if (r.status !== 'success') return [];
          const [loan, collateral, oracle, irm, lltv] = r.result as readonly [
            string,
            string,
            string,
            string,
            bigint,
          ];
          // An id Morpho Blue does not know returns zeros.
          if (/^0x0+$/.test(loan)) return [];
          return [
            {
              chain_id: chainId,
              market_id: s.marketId.toLowerCase(),
              loan_token: loan,
              collateral_token: collateral,
              oracle_address: oracle,
              irm_address: irm,
              lltv_wad: lltv.toString(),
              ...(s.createdAt ? { creation_timestamp: s.createdAt } : {}),
            },
          ];
        });
        const need = [
          ...new Set(
            configs
              .flatMap((c) => [c.loan_token, c.collateral_token])
              .filter((a) => !/^0x0+$/.test(a) && !known[`${chainId}:${a.toLowerCase()}`])
              .map((a) => a.toLowerCase()),
          ),
        ];
        const meta = await this.multicall(
          chainId,
          need.flatMap((a) =>
            (['symbol', 'name', 'decimals'] as const).map(
              (fn) =>
                ({
                  address: a,
                  abi: ERC20_ABI as Abi,
                  functionName: fn,
                }) as ContractFunctionParameters,
            ),
          ),
        );
        need.forEach((a, i) => {
          const [sym, name, dec] = [meta[3 * i], meta[3 * i + 1], meta[3 * i + 2]];
          if (dec?.status !== 'success') return;
          const str = (r: Res | undefined) =>
            r?.status === 'success' && typeof r.result === 'string' ? r.result : null;
          tokens[`${chainId}:${a}`] = {
            meta: {
              chain_id: chainId,
              address: a,
              symbol: str(sym),
              name: str(name),
              decimals: Number(dec.result),
              tags: null,
            },
            price: null,
          };
        });
        for (const c of configs) {
          const has = (a: string) =>
            /^0x0+$/.test(a) ||
            !!known[`${chainId}:${a.toLowerCase()}`] ||
            !!tokens[`${chainId}:${a.toLowerCase()}`];
          if (!has(c.loan_token) || !has(c.collateral_token)) continue;
          markets.push({
            config: c,
            state: {
              chain_id: chainId,
              market_id: c.market_id,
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
      } catch (err) {
        this.logger.warn({ chainId, err: String(err).slice(0, 200) }, 'seed markets read failed');
      }
    }
    return { markets, tokens };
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
  ): Promise<Res[]> {
    const out: Res[] = [];
    for (let i = 0; i < contracts.length; i += BATCH) {
      const res = await this.pools.get(chainId)!.call(
        'any',
        (c) =>
          c.multicall({
            contracts: contracts.slice(i, i + BATCH),
            allowFailure: true,
            batchSize: 1_000_000,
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
