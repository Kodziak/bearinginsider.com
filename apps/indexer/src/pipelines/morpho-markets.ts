import { morphoFetch } from '../morpho-http';
import { apiSnapshots } from '@bearing/db';
import { registryContracts } from '@bearing/registry';
import { desc, eq } from 'drizzle-orm';
import {
  EMBER_VAULTS_SOURCE,
  MORPHO_API_HISTORY_SOURCE,
  MORPHO_API_MARKETS_SOURCE,
  MORPHO_VAULT_CHAINS,
  NEST_VAULTS_SOURCE,
  emberSnapshotSchema,
  morphoApyHistoryResponseSchema,
  morphoChainsResponseSchema,
  morphoLiquidityResponseSchema,
  morphoMarketListSchema,
  morphoMarketStateResponseSchema,
  morphoPriceResponseSchema,
  morphoStateHistoryResponseSchema,
  morphoTokenResponseSchema,
  type MorphoHistorySnapshot,
  morphoApiCrosscheck,
  type MorphoSnapshot,
} from '@bearing/core';
import { Pipeline } from './base';

/**
 * Morpho Read API. The GraphQL API (blue-api.morpho.org) shuts down on 2027-01-31, so this
 * pipeline uses the REST routes only: https://docs.morpho.org/api.md
 */
const BASE = 'https://api.morpho.org/v0';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const CONCURRENCY = 5;
// Nest and Ember share tokens are not registry contracts: they come from the newest nest:vaults and
// ember:vaults rows.
const TRACKED_ROLES = new Set(['midas.token', 'accountable.shares']);
const HISTORY_SOURCE = MORPHO_API_HISTORY_SOURCE;

type Market = MorphoSnapshot['markets'][number];
type MarketConfig = Market['config'];

/** The slice of a zod schema we use, so the indexer does not need its own zod dependency. */
interface Parser<T> {
  safeParse(
    input: unknown,
  ): { success: true; data: T } | { success: false; error: { issues: unknown[] } };
}

/**
 * Optional cross-check (MORPHO_API_CROSSCHECK=1), writing to MORPHO_API_MARKETS_SOURCE and
 * MORPHO_API_HISTORY_SOURCE: the site reads the on-chain rows of morpho-markets-onchain.
 *
 * Hourly snapshot of Morpho Blue markets where a tracked token (registry Midas and Accountable
 * tokens, and every Nest and Ember share token on each chain its API names) is the collateral or the loan
 * asset (source 'morpho'), plus a daily 7-day hourly history of utilization and APY for the
 * markets that hold supply (source 'morpho:history'). Raw API fields are kept as received.
 */
export class MorphoMarketsPipeline extends Pipeline {
  readonly name = 'morpho-markets';
  readonly intervalMs = 5 * 60_000;
  override readonly enabled = morphoApiCrosscheck();

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs(MORPHO_API_MARKETS_SOURCE)) < HOUR - 60_000) return;

    const snapshot = await this.collect();
    await this.db.insert(apiSnapshots).values({
      source: MORPHO_API_MARKETS_SOURCE,
      status: 200,
      payload: { ...snapshot, origin: 'api' },
    });
    this.logger.info(
      {
        pipeline: this.name,
        markets: snapshot.markets.length,
        perChain: Object.fromEntries(
          MORPHO_VAULT_CHAINS.map((id) => [
            id,
            snapshot.markets.filter((m) => m.config.chain_id === id).length,
          ]),
        ),
      },
      'snapshot stored',
    );

    try {
      await this.maybeStoreHistory(snapshot.markets);
    } catch (err) {
      // History is a bonus; the hourly snapshot above already committed.
      this.logger.warn(
        { pipeline: this.name, err: err instanceof Error ? err.message : String(err) },
        'history snapshot failed',
      );
    }
  }

  private async collect(): Promise<MorphoSnapshot> {
    const chains = (await this.get('/chains', morphoChainsResponseSchema)).data.filter((c) =>
      (MORPHO_VAULT_CHAINS as readonly number[]).includes(c.chain_id),
    );
    for (const id of MORPHO_VAULT_CHAINS) {
      if (!chains.some((c) => c.chain_id === id)) {
        this.logger.warn({ pipeline: this.name, chainId: id }, 'chain not served by Morpho API');
      }
    }

    // Registry token addresses per chain.
    const tracked = new Map<number, string[]>();
    for (const c of registryContracts()) {
      if (!TRACKED_ROLES.has(c.role) || !chains.some((x) => x.chain_id === c.chainId)) continue;
      tracked.set(c.chainId, [...(tracked.get(c.chainId) ?? []), c.address]);
    }
    for (const n of [...(await this.nestTokens()), ...(await this.emberTokens())]) {
      for (const chainId of n.chains) {
        if (!chains.some((x) => x.chain_id === chainId)) continue;
        tracked.set(chainId, [...(tracked.get(chainId) ?? []), n.address]);
      }
    }

    const configs = new Map<string, MarketConfig>();
    for (const [chainId, addresses] of tracked) {
      for (const batch of chunk([...new Set(addresses)], 100)) {
        const asCollateral = new URLSearchParams({ chain_id: String(chainId), limit: '1000' });
        batch.forEach((a) => asCollateral.append('collateral_tokens', a));
        const asLoan = new URLSearchParams({ limit: '1000' });
        batch.forEach((a) => asLoan.append('loan_token', `${chainId}:${a}`));
        for (const query of [asCollateral, asLoan]) {
          for (const row of await this.listMarkets(query)) {
            // The loan filter is not scoped by chain_id, so keep this chain's rows only.
            if (row.chain_id === chainId) configs.set(`${row.chain_id}:${row.market_id}`, row);
          }
        }
      }
    }

    const markets = (
      await mapLimit([...configs.values()], CONCURRENCY, async (config): Promise<Market | null> => {
        const selector = `${config.chain_id}:${config.market_id}`;
        try {
          const { data: state } = await this.get(
            `/blue/markets/${selector}/state`,
            morphoMarketStateResponseSchema,
          );
          const liquidity = await this.get(
            `/blue/markets/${selector}/liquidity`,
            morphoLiquidityResponseSchema,
          )
            .then((r) => r.data)
            .catch(() => null);
          return { config, state, liquidity };
        } catch (err) {
          this.logger.warn(
            { pipeline: this.name, market: selector, err: errMessage(err) },
            'market skipped',
          );
          return null;
        }
      })
    ).filter((m): m is Market => m !== null);
    if (configs.size > 0 && markets.length === 0)
      throw new Error('morpho: no market state fetched');

    const tokenKeys = new Set(
      markets.flatMap((m) =>
        [m.config.loan_token, m.config.collateral_token].map(
          (a) => `${m.config.chain_id}:${a.toLowerCase()}`,
        ),
      ),
    );
    const tokens: MorphoSnapshot['tokens'] = {};
    await mapLimit([...tokenKeys], CONCURRENCY, async (key) => {
      const meta = await this.get(`/tokens/${key}`, morphoTokenResponseSchema)
        .then((r) => r.data)
        .catch((err) => {
          this.logger.warn({ pipeline: this.name, token: key, err: errMessage(err) }, 'token meta');
          return null;
        });
      const price = await this.get(`/tokens/${key}/price`, morphoPriceResponseSchema)
        .then((r) => r.data)
        .catch(() => null);
      tokens[key] = { meta, price };
    });

    return {
      source: 'morpho-read-api',
      baseUrl: BASE,
      fetchedAt: new Date().toISOString(),
      chains,
      markets,
      tokens,
    };
  }

  /** Nest share token addresses and their chains, from the newest nest:vaults row. */
  private async nestTokens(): Promise<{ address: string; chains: number[] }[]> {
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, NEST_VAULTS_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const vaults = (row?.payload as { vaults?: unknown } | undefined)?.vaults;
    if (!Array.isArray(vaults)) return [];
    return vaults.flatMap((v: { address?: unknown; chains?: unknown }) =>
      typeof v.address === 'string' &&
      /^0x[0-9a-f]{40}$/i.test(v.address) &&
      Array.isArray(v.chains)
        ? [
            {
              address: v.address,
              chains: v.chains.filter((c): c is number => typeof c === 'number'),
            },
          ]
        : [],
    );
  }

  /** Ember share tokens on EVM chains, from the newest ember:vaults row. */
  private async emberTokens(): Promise<{ address: string; chains: number[] }[]> {
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, EMBER_VAULTS_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const parsed = emberSnapshotSchema.safeParse(row?.payload);
    if (!parsed.success) return [];
    return parsed.data.vaults.flatMap((v) =>
      v.chains
        .filter((c) => /^0x[0-9a-f]{40}$/.test(c.token))
        .map((c) => ({ address: c.token, chains: [c.chainId] })),
    );
  }

  /** Daily: 7 days of hourly utilization and APY for every market that holds supply. */
  private async maybeStoreHistory(markets: Market[]): Promise<void> {
    const [last] = await this.db
      .select({ fetchedAt: apiSnapshots.fetchedAt })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, HISTORY_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    if (last && Date.now() - last.fetchedAt.getTime() < DAY - 5 * 60_000) return;

    const live = markets.filter((m) => BigInt(m.state.total_supply_assets) > 0n);
    const series = await mapLimit(live, CONCURRENCY, async (m) => {
      const selector = `${m.config.chain_id}:${m.config.market_id}`;
      try {
        const q = '?lookback=seven_days';
        const [apy, st] = await Promise.all([
          this.get(`/blue/markets/${selector}/apy/history${q}`, morphoApyHistoryResponseSchema),
          this.get(`/blue/markets/${selector}/state/history${q}`, morphoStateHistoryResponseSchema),
        ]);
        const apyAt = new Map(apy.data.map((p) => [p.timestamp, p]));
        return {
          chain_id: m.config.chain_id,
          market_id: m.config.market_id,
          points: st.data.map((p) => ({
            timestamp: p.timestamp,
            total_supply_assets: p.total_supply_assets,
            total_borrow_assets: p.total_borrow_assets,
            borrow_apy: apyAt.get(p.timestamp)?.borrow_apy ?? null,
            supply_apy: apyAt.get(p.timestamp)?.supply_apy ?? null,
          })),
        };
      } catch (err) {
        this.logger.warn(
          { pipeline: this.name, market: selector, err: errMessage(err) },
          'history skipped',
        );
        return null;
      }
    });

    const payload: MorphoHistorySnapshot = {
      source: 'morpho-read-api',
      fetchedAt: new Date().toISOString(),
      lookback: 'seven_days',
      apyWindow: '24h trailing average, hourly samples',
      markets: series.filter((s) => s !== null),
    };
    await this.db.insert(apiSnapshots).values({ source: HISTORY_SOURCE, status: 200, payload });
    this.logger.info(
      { pipeline: this.name, markets: payload.markets.length },
      'history snapshot stored',
    );
  }

  private async listMarkets(query: URLSearchParams) {
    const out: MarketConfig[] = [];
    let cursor: string | null | undefined;
    do {
      const q = new URLSearchParams(query);
      if (cursor) q.set('cursor', cursor);
      const page = await this.get(`/blue/markets?${q}`, morphoMarketListSchema);
      out.push(...page.data);
      cursor = page.cursor;
    } while (cursor);
    return out;
  }

  /** GET with retries on 429 and 5xx, validated with a looseObject schema at the edge. */
  private async get<T>(path: string, schema: Parser<T>): Promise<T> {
    let lastStatus = 0;
    for (let attempt = 0; attempt < 4; attempt++) {
      const res = await morphoFetch(`${BASE}${path}`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(30_000),
      });
      lastStatus = res.status;
      // A 429 has already paused every Morpho request inside morphoFetch; a block throws there.
      if (res.status === 429 || res.status >= 500) {
        if (res.status >= 500) await Bun.sleep(2 ** attempt * 2_000);
        continue;
      }
      if (!res.ok) throw new Error(`morpho ${path.split('?')[0]} ${res.status}`);
      const parsed = schema.safeParse(await res.json());
      if (!parsed.success) {
        throw new Error(
          `morpho ${path.split('?')[0]} payload drifted: ${JSON.stringify(parsed.error.issues.slice(0, 3))}`,
        );
      }
      return parsed.data;
    }
    throw new Error(`morpho ${path.split('?')[0]} ${lastStatus}`);
  }
}

const errMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = Array.from({ length: items.length });
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]!);
      }
    }),
  );
  return out;
}
