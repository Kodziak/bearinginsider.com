import { MorphoRateLimited, morphoFetch } from '../morpho-http';
import {
  MORPHO_VAULTS_SOURCE,
  MORPHO_VAULT_HISTORY_SOURCE,
  MORPHO_VAULT_CHAINS,
  MORPHO_SEED_VAULTS,
  ZERO_ADDRESS,
  allocationShares,
  buildCuratorIndex,
  capToNumber,
  historyPoints,
  matchCurator,
  morphoApiApyAverageSchema,
  morphoApiCuratorsSchema,
  morphoApiMarketSchema,
  morphoApiV1AllocationsSchema,
  morphoApiV2AllocationsSchema,
  morphoApiVaultDetailSchema,
  morphoApiVaultHistorySchema,
  morphoApiVaultListSchema,
  morphoApiVaultStateSchema,
  morphoPriceResponseSchema,
  morphoTokenResponseSchema,
  morphoVaultHistorySnapshotSchema,
  morphoVaultsSnapshotSchema,
  rayToNumber,
  thinToMonthly,
  tvlHistoryPoints,
  unitsToNumber,
  vaultHistoryPoints,
  wadToRatio,
  type MorphoVault,
  type MorphoVaultHistoryEntry,
  type MorphoVaultHistorySnapshot,
  type MorphoVaultAllocation,
  type MorphoVaultsSnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq, sql } from 'drizzle-orm';
import { Pipeline } from './base';

/**
 * Morpho vaults (V1 MetaMorpho and V2) over the Morpho REST Read API, https://docs.morpho.org/api.md.
 * Scope rules live in @bearing/core morpho-vaults.ts. Routes (checked against the OpenAPI 2026-12-04):
 * V2 state and apy-averages live under /v1, everything else under /v0.
 */
const BASE = 'https://api.morpho.org';
const CONCURRENCY = 5;
const FRESH_MS = 55 * 60_000;
/** The long history changes weekly at best; refetch it once a day (23h so a slow cycle never skips a day). */
const HISTORY_FRESH_MS = 23 * 3_600_000;
const LOOKBACKS = [
  ['d1', 'one_day'],
  ['d7', 'seven_days'],
  ['d30', 'thirty_days'],
  ['d90', 'ninety_days'],
] as const;

type Version = 'v1' | 'v2';
type ListRow = ReturnType<typeof morphoApiVaultListSchema.parse>['data'][number];

interface Parser<T> {
  safeParse(
    input: unknown,
  ): { success: true; data: T } | { success: false; error: { issues: unknown[] } };
}

interface TokenInfo {
  symbol: string | null;
  decimals: number;
  priceUsd: number | null;
}

/** Hourly snapshot of curated Morpho vaults (source morpho:vaults). */
export class MorphoVaultsPipeline extends Pipeline {
  readonly name = 'morpho-vaults';
  readonly intervalMs = 60 * 60_000;

  async poll(): Promise<void> {
    // Rows written by the on-chain overlay must not count as fresh: the API wins whenever it works.
    const [last] = await this.db
      .select({ fetchedAt: apiSnapshots.fetchedAt })
      .from(apiSnapshots)
      .where(
        sql`${apiSnapshots.source} = ${MORPHO_VAULTS_SOURCE} and coalesce(${apiSnapshots.payload}->>'origin', 'api') <> 'onchain'`,
      )
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    if (last && Date.now() - last.fetchedAt.getTime() < FRESH_MS) return;

    const snapshot = await this.collect();
    await this.db
      .insert(apiSnapshots)
      .values({ source: MORPHO_VAULTS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      { pipeline: this.name, vaults: snapshot.vaults.length, skipped: snapshot.skipped },
      'snapshot stored',
    );
  }

  /** Fetch everything and validate it against the contract. Touches no database. */
  async collect(): Promise<MorphoVaultsSnapshot> {
    const run = new Run(this.logger);
    const snapshot = await run.collect();
    return morphoVaultsSnapshotSchema.parse(snapshot);
  }
}

/**
 * Daily long history of every vault in the latest morpho:vaults snapshot (source
 * morpho:vault-history): weekly points for one year and monthly points since inception, two
 * requests per vault (about 500 a day), paced by the shared limiter in morpho-http.ts.
 * The vault list comes from the stored snapshot, so no list or curator requests are spent.
 */
export class MorphoVaultHistoryPipeline extends Pipeline {
  readonly name = 'morpho-vault-history';
  readonly intervalMs = 60 * 60_000;

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs(MORPHO_VAULT_HISTORY_SOURCE)) < HISTORY_FRESH_MS) return;
    const [latest] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, MORPHO_VAULTS_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    if (!latest) return; // nothing to expand yet; the hourly run comes first
    const list = morphoVaultsSnapshotSchema.parse(latest.payload);
    const snapshot = await this.collect(
      list.vaults.map((v) => ({
        chainId: v.chainId,
        address: v.address,
        version: v.version,
        decimals: v.asset.decimals,
      })),
    );
    await this.db
      .insert(apiSnapshots)
      .values({ source: MORPHO_VAULT_HISTORY_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      { pipeline: this.name, vaults: snapshot.vaults.length, skipped: snapshot.skipped },
      'history snapshot stored',
    );
  }

  /** Fetch both lookbacks for each vault and validate. Touches no database. */
  async collect(
    vaults: { chainId: number; address: string; version: Version; decimals: number }[],
  ): Promise<MorphoVaultHistorySnapshot> {
    const run = new Run(this.logger);
    const results = await mapLimit(vaults, CONCURRENCY, async (v) => {
      try {
        return await run.vaultHistory(v.version, v.chainId, v.address, v.decimals);
      } catch (err) {
        if (err instanceof MorphoRateLimited) throw err;
        this.logger.warn(
          { vault: `${v.chainId}:${v.address}`, err: errMessage(err) },
          'vault history skipped',
        );
        return null;
      }
    });
    run.assertNotBanned();
    const entries = results.filter((r): r is MorphoVaultHistoryEntry => r !== null);
    if (vaults.length > 0 && entries.length === 0) {
      throw new Error('morpho-vault-history: every vault failed');
    }
    return morphoVaultHistorySnapshotSchema.parse({
      fetchedAt: new Date().toISOString(),
      vaults: entries,
      skipped: { failed: vaults.length - entries.length },
    });
  }
}

class Run {
  private readonly tokens = new Map<string, Promise<TokenInfo>>();
  private readonly markets = new Map<
    string,
    Promise<{ loan: string | null; coll: string | null }>
  >();

  constructor(private readonly logger: { warn: (o: object, m: string) => void }) {}

  async collect(): Promise<MorphoVaultsSnapshot> {
    const curators = await this.paged('/v0/curators?limit=100', morphoApiCuratorsSchema);
    const index = buildCuratorIndex(curators);
    if (index.size === 0) throw new Error('morpho-vaults: no verified curators returned');

    const chainIds = MORPHO_VAULT_CHAINS.join(',');
    const listed: { version: Version; row: ListRow }[] = [];
    for (const version of ['v1', 'v2'] as const) {
      const rows = await this.paged(
        `/v0/vaults-${version}?chain_ids=${chainIds}&limit=100`,
        morphoApiVaultListSchema,
      );
      for (const row of rows) {
        if ((MORPHO_VAULT_CHAINS as readonly number[]).includes(row.chain_id)) {
          listed.push({ version, row });
        }
      }
    }
    if (listed.length === 0) throw new Error('morpho-vaults: vault list is empty');
    // Reviewed vaults the list routes leave out (the V2 list is listed vaults only): read by
    // selector, then held to the same verified-curator rule as every listed vault.
    for (const seed of MORPHO_SEED_VAULTS) {
      const has = listed.some(
        (l) =>
          l.row.chain_id === seed.chainId &&
          l.row.vault_address.toLowerCase() === seed.address.toLowerCase(),
      );
      if (has) continue;
      try {
        listed.push({ version: seed.version, row: await this.seedRow(seed) });
      } catch (err) {
        if (err instanceof MorphoRateLimited) throw err;
        this.logger.warn(
          { vault: `${seed.chainId}:${seed.address}`, err: errMessage(err) },
          'seed vault skipped',
        );
      }
    }

    let unverifiedCurator = 0;
    const kept: {
      version: Version;
      row: ListRow;
      curator: NonNullable<ReturnType<typeof matchCurator>>;
    }[] = [];
    for (const { version, row } of listed) {
      const curator = matchCurator(index, row.chain_id, row);
      if (curator) kept.push({ version, row, curator });
      else unverifiedCurator++;
    }

    const results = await mapLimit(kept, CONCURRENCY, async ({ version, row, curator }) => {
      try {
        return await this.vault(version, row, curator);
      } catch (err) {
        if (err instanceof MorphoRateLimited) throw err;
        this.logger.warn(
          { vault: `${row.chain_id}:${row.vault_address}`, version, err: errMessage(err) },
          'vault skipped',
        );
        return null;
      }
    });
    if (this.banned) throw this.banned;
    const vaults = results.filter((v): v is MorphoVault => v !== null);
    if (kept.length > 0 && vaults.length === 0)
      throw new Error('morpho-vaults: every vault failed');

    return {
      fetchedAt: new Date().toISOString(),
      origin: 'api',
      vaults,
      skipped: { unverifiedCurator, failed: kept.length - vaults.length },
    };
  }

  /** A list row for a vault the list routes leave out, from its detail route. */
  private async seedRow(seed: { chainId: number; address: string; version: Version }) {
    const { data } = await this.get(
      `/v0/vaults-${seed.version}/${seed.chainId}:${seed.address}`,
      morphoApiVaultDetailSchema,
    );
    const d = data as typeof data & Record<string, unknown>;
    const s = (v: unknown) => (typeof v === 'string' ? v : null);
    const row: ListRow = {
      chain_id: seed.chainId,
      vault_address: s(d.address) ?? seed.address,
      name: s(d.name) ?? seed.address,
      symbol: s(d.symbol) ?? '',
      asset_address: d.asset.address,
      creation_timestamp: typeof d.creation_timestamp === 'number' ? d.creation_timestamp : null,
      performance_fee_wad: s(d.performance_fee_wad),
      management_fee_wad: s(d.management_fee_wad),
      owner: s(d.owner),
      curator: s(d.curator),
    };
    return row;
  }

  /** Weekly (one_year) and monthly (inception) series of one vault: two requests. */
  async vaultHistory(
    version: Version,
    chainId: number,
    address: string,
    decimals: number,
  ): Promise<MorphoVaultHistoryEntry> {
    const base = `/v0/vaults-${version}/${chainId}:${address}/state/history?lookback=`;
    const [year, inception] = await Promise.all([
      this.get(`${base}one_year`, morphoApiVaultHistorySchema),
      this.get(`${base}inception`, morphoApiVaultHistorySchema),
    ]);
    return {
      chainId,
      address: address.toLowerCase(),
      version,
      weekly: vaultHistoryPoints(year.data, decimals),
      monthly: thinToMonthly(vaultHistoryPoints(inception.data, decimals)),
    };
  }

  assertNotBanned(): void {
    if (this.banned) throw this.banned;
  }

  private async vault(
    version: Version,
    row: ListRow,
    curator: { id: string; name: string; imageUrl: string | null },
  ): Promise<MorphoVault> {
    const sel = `${row.chain_id}:${row.vault_address}`;
    const v1 = version === 'v1';
    const stateBase = v1 ? '/v0/vaults-v1' : '/v1/vaults-v2';

    const [detail, state, allocations] = await Promise.all([
      this.get(`/v0/vaults-${version}/${sel}`, morphoApiVaultDetailSchema),
      this.get(`${stateBase}/${sel}/state`, morphoApiVaultStateSchema),
      this.get(
        `/v0/vaults-${version}/${sel}/allocations`,
        v1 ? morphoApiV1AllocationsSchema : morphoApiV2AllocationsSchema,
      ),
    ]);
    const [apys, series] = await Promise.all([
      Promise.all(
        LOOKBACKS.map(([, lookback]) =>
          this.get(
            `${stateBase}/${sel}/apy-averages?lookback=${lookback}`,
            morphoApiApyAverageSchema,
          )
            .then((r) => r.data.apy)
            .catch((err) => {
              this.logger.warn({ vault: sel, lookback, err: errMessage(err) }, 'apy missing');
              return null;
            }),
        ),
      ),
      this.get(
        `/v0/vaults-${version}/${sel}/state/history?lookback=ninety_days`,
        morphoApiVaultHistorySchema,
      )
        .then((r) => ({
          // One request carries both series: share_price_ray and total_assets per day.
          prices: historyPoints(
            r.data.map((p) => ({ ...p, share_price_ray: p.share_price_ray ?? null })),
          ),
          rows: r.data,
        }))
        .catch((err) => {
          this.logger.warn({ vault: sel, err: errMessage(err) }, 'history missing');
          return { prices: [] as [number, number][], rows: [] };
        }),
    ]);

    const { asset, timelock_seconds } = detail.data;
    const token = await this.token(row.chain_id, asset.address);
    const decimals = asset.decimals;
    const history = series.prices;
    const tvlHistory = tvlHistoryPoints(series.rows, decimals);
    const totalAssets = unitsToNumber(state.data.total_assets, decimals);
    const priceUsd = token.priceUsd;

    // Collect the positions that hold supply (zero rows are queue entries, not allocations).
    const raw: { marketId: string; supply: bigint; cap: string | null }[] = [];
    if (v1) {
      for (const a of (allocations as ReturnType<typeof morphoApiV1AllocationsSchema.parse>).data
        .allocations) {
        raw.push({
          marketId: a.market_id,
          supply: BigInt(a.supply_assets),
          cap: a.supply_cap ?? null,
        });
      }
    } else {
      const byMarket = new Map<string, { supply: bigint; cap: string | null }>();
      for (const a of (allocations as ReturnType<typeof morphoApiV2AllocationsSchema.parse>).data
        .allocations) {
        for (const c of a.caps) {
          if (c.cap_type !== 'market_v1' || !c.market_id) continue;
          const prev = byMarket.get(c.market_id);
          byMarket.set(c.market_id, {
            supply: (prev?.supply ?? 0n) + BigInt(c.allocated_assets),
            cap: prev?.cap ?? c.absolute_cap ?? null,
          });
        }
      }
      for (const [marketId, v] of byMarket) raw.push({ marketId, ...v });
    }
    const live = raw.filter((r) => r.supply > 0n);
    const supplies = live.map((r) => unitsToNumber(r.supply, decimals));
    // V2 reports allocated_assets (may include non-market adapters); V1 shares are over listed rows.
    const total =
      !v1 && state.data.allocated_assets
        ? unitsToNumber(state.data.allocated_assets, decimals)
        : undefined;
    const shares = allocationShares(supplies, total);
    const allocs: MorphoVaultAllocation[] = await Promise.all(
      live.map(async (r, i) => {
        const m = await this.market(row.chain_id, r.marketId);
        return {
          marketId: r.marketId,
          loanSymbol: m.loan,
          collateralSymbol: m.coll,
          supplyAssets: supplies[i]!,
          share: shares[i]!,
          supplyCap: capToNumber(r.cap, decimals),
        };
      }),
    );
    allocs.sort((a, b) => b.supplyAssets - a.supplyAssets);

    return {
      chainId: row.chain_id,
      address: row.vault_address.toLowerCase(),
      version,
      name: row.name,
      symbol: row.symbol,
      asset: {
        address: asset.address.toLowerCase(),
        symbol: asset.symbol,
        decimals,
        priceUsd,
      },
      curator,
      totalAssets,
      tvlUsd: priceUsd === null ? null : totalAssets * priceUsd,
      withdrawableAssets:
        state.data.withdrawable_assets == null
          ? null
          : unitsToNumber(state.data.withdrawable_assets, decimals),
      sharePrice: rayToNumber(state.data.share_price_ray),
      performanceFee: wadToRatio(row.performance_fee_wad),
      managementFee: wadToRatio(row.management_fee_wad),
      timelockSeconds: timelock_seconds ?? null,
      apy: {
        d1: apys[0] ?? null,
        d7: apys[1] ?? null,
        d30: apys[2] ?? null,
        d90: apys[3] ?? null,
      },
      history,
      tvlHistory,
      allocations: allocs,
      createdAt: row.creation_timestamp ? row.creation_timestamp * 1000 : null,
    };
  }

  private token(chainId: number, address: string): Promise<TokenInfo> {
    const key = `${chainId}:${address.toLowerCase()}`;
    let p = this.tokens.get(key);
    if (!p) {
      p = (async () => {
        const meta = await this.get(`/v0/tokens/${key}`, morphoTokenResponseSchema)
          .then((r) => r.data)
          .catch(() => null);
        const price = await this.get(`/v0/tokens/${key}/price`, morphoPriceResponseSchema)
          .then((r) => r.data.price)
          .catch(() => null);
        return { symbol: meta?.symbol ?? null, decimals: meta?.decimals ?? 18, priceUsd: price };
      })();
      this.tokens.set(key, p);
    }
    return p;
  }

  /** Loan/collateral symbols of a market; symbols stay null when the lookup fails or is idle. */
  private market(chainId: number, marketId: string) {
    const key = `${chainId}:${marketId}`;
    let p = this.markets.get(key);
    if (!p) {
      p = (async () => {
        try {
          const { data } = await this.get(`/v0/blue/markets/${key}`, morphoApiMarketSchema);
          const idle = data.collateral_token.toLowerCase() === ZERO_ADDRESS;
          const [loan, coll] = await Promise.all([
            this.token(chainId, data.loan_token),
            idle ? null : this.token(chainId, data.collateral_token),
          ]);
          return { loan: loan.symbol, coll: coll?.symbol ?? null };
        } catch (err) {
          this.logger.warn({ market: key, err: errMessage(err) }, 'market symbols missing');
          return { loan: null, coll: null };
        }
      })();
      this.markets.set(key, p);
    }
    return p;
  }

  /** Set when the IP is blocked, so a run whose inner catches swallowed it still aborts. */
  private banned: MorphoRateLimited | null = null;
  private active = 0;
  private readonly waiting: (() => void)[] = [];

  /** Cap on in-flight requests, whatever the fan-out above it. Pacing is morphoFetch's job. */
  private async slot<R>(fn: () => Promise<R>): Promise<R> {
    if (this.active >= CONCURRENCY) await new Promise<void>((r) => this.waiting.push(r));
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      this.waiting.shift()?.();
    }
  }

  private async paged<T>(
    path: string,
    schema: Parser<{ data: T[]; cursor?: string | null }>,
  ): Promise<T[]> {
    const out: T[] = [];
    let cursor: string | null | undefined;
    do {
      const page = await this.get(
        cursor ? `${path}&cursor=${encodeURIComponent(cursor)}` : path,
        schema,
      );
      out.push(...page.data);
      cursor = page.cursor;
    } while (cursor);
    return out;
  }

  /** GET with two retries on 429, 5xx and network errors; schema drift throws loudly. */
  private async get<T>(path: string, schema: Parser<T>): Promise<T> {
    const route = path.split('?')[0];
    let lastError = '';
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt > 0) await Bun.sleep(2 ** attempt * 1_000);
      let res: Response;
      try {
        res = await this.slot(() =>
          morphoFetch(`${BASE}${path}`, {
            headers: { accept: 'application/json' },
            signal: AbortSignal.timeout(20_000),
          }),
        );
      } catch (err) {
        // A blocked IP fails the whole run at once; retrying only digs the hole deeper.
        if (err instanceof MorphoRateLimited) throw (this.banned = err);
        lastError = errMessage(err);
        continue;
      }
      // 429 already paused every Morpho request inside morphoFetch.
      if (res.status === 429 || res.status >= 500) {
        lastError = String(res.status);
        continue;
      }
      if (!res.ok) throw new Error(`morpho ${route} ${res.status}`);
      const parsed = schema.safeParse(await res.json());
      if (!parsed.success) {
        throw new Error(
          `morpho ${route} payload drifted: ${JSON.stringify(parsed.error.issues.slice(0, 3))}`,
        );
      }
      return parsed.data;
    }
    throw new Error(`morpho ${route} ${lastError}`);
  }
}

const errMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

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
