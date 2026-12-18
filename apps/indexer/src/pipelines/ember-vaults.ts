import {
  EMBER_API,
  EMBER_CHAIN_KEYS,
  EMBER_DISCOVERY_SEED,
  EMBER_DISCOVERY_SOURCE,
  EMBER_VAULTS_SOURCE,
  SUI_CHAIN_ID,
  emberCatalogue,
  emberChainTvl,
  emberDiscoverySnapshotSchema,
  emberInScope,
  emberPocSchema,
  emberPriceHistorySchema,
  emberSeries,
  emberSnapshotSchema,
  emberTokenIndex,
  emberTvlHistorySchema,
  emberVaultRawSchema,
  nestClosedDays,
  readEmberPoc,
  toEmberVault,
  type EmberDiscoverySnapshot,
  type EmberExtras,
  type EmberSnapshot,
  type EmberVault,
  type EmberVaultRaw,
  type FallbackPrice,
} from '@bearing/core';
import { EMBER_VAULTS } from '@bearing/registry';
import { apiSnapshots } from '@bearing/db';
import { desc, eq } from 'drizzle-orm';
import { JSON_HEADERS } from '../http';
import type { RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';
import { readEmberOnchain } from './ember-onchain';
import { readEmberSui } from './ember-sui';
import { loadFallbackPrices } from './morpho-prices';
import type { ImplementationCache } from './upshift-onchain';
import { UpshiftHttpError, upshiftWaitMs, type Counter } from './upshift-vaults';

/**
 * Ember vaults. Which EVM vaults exist on Ethereum, Monad and Base is read on chain: the vaults the
 * ember-discovery pipeline found from their VaultCreated logs (EMBER_DISCOVERY_SEED until its first
 * row). Sui vaults are Ember's list checked against the vaults Ember's package announced
 * (ember-sui.ts); Pharos, which we have no RPC for, is Ember's list. A vault is listed while Ember's
 * API has it live and its TVL is at least $100K; one found on chain that the API does not have is
 * read for its TVL and reported in the snapshot (`discovery.notInApi`), not listed. Names and
 * managers come from our registry (@bearing/registry EMBER_VAULTS), else the contract's name().
 *
 * Ember's public Vaults API (no key) is read for what has no chain path. Curators set a share
 * price at most once a day, so one run every 6 hours is enough. A run makes 1 list call, then
 * three calls for each listed vault (share price and TVL history, 120 days, and the capital
 * report): about 55 requests, paced 1.5 s apart. Ember documents no rate limit and sent no
 * rate-limit headers when probed. A failed or limited request is never retried inside the run:
 * the pipeline stays quiet for at least 30 minutes (doubling to 6 hours on repeated failures, or
 * the longer Retry-After the server gives).
 *
 * Each vault's contract on every EVM chain we have an RPC pool for (Ethereum, Monad, Base) is read
 * (ember-onchain.ts): rate and share price, total assets, cap, pauses, the withdrawal allow-list
 * and the platform fee, and a daily share-price history from the vault's rate, backfilled through
 * archive RPCs on its largest chain we read and kept in the snapshot, and the redemption fee and
 * deposit allow-list from the vault's validator. Sui vault objects are read through Sui's public
 * GraphQL service (ember-sui.ts): rate, supply, cap, pause, platform and redemption fees. From the
 * API: whether a vault is live, the performance fee, withdrawal period, target APY, depositor
 * count, the capital report and the daily share price of a vault with no EVM chain we read, which
 * have no getter we can use (the Sui price history would need every rate update event replayed:
 * not done), and the TVL of Pharos deployments.
 */
const HOUR = 3_600_000;
const MIN_AGE_MS = 6 * HOUR - 10 * 60_000;
const FLOOR_USD = 100_000;
const HISTORY_DAYS = 120;
const PACE_MS = 1_500;
const MIN_BACKOFF_MS = 30 * 60_000;
const MAX_BACKOFF_MS = 6 * HOUR;

export class EmberVaultsPipeline extends Pipeline {
  readonly name = 'ember-vaults';
  readonly intervalMs = 15 * 60_000;
  private blockedUntil = 0;
  private failures = 0;
  private readonly implementations: ImplementationCache = new Map();

  constructor(
    deps: PipelineDeps,
    private readonly pools: ReadonlyMap<number, Pick<RpcPool, 'call'>> = new Map(),
    /** Read the Sui vault objects through Sui's public GraphQL service. */
    private readonly readSui = true,
  ) {
    super(deps);
  }

  async poll(): Promise<void> {
    if (Date.now() < this.blockedUntil) return;
    if ((await this.snapshotAgeMs(EMBER_VAULTS_SOURCE)) < MIN_AGE_MS) return;
    const counter: Counter = { http: 0 };
    const warn = (msg: string) => this.logger.warn({ pipeline: this.name }, msg);
    try {
      const rows = await fetchEmberRows(counter, warn);
      const [prevRow] = await this.db
        .select({ payload: apiSnapshots.payload })
        .from(apiSnapshots)
        .where(eq(apiSnapshots.source, EMBER_VAULTS_SOURCE))
        .orderBy(desc(apiSnapshots.fetchedAt))
        .limit(1);
      const [discRow] = await this.db
        .select({ payload: apiSnapshots.payload })
        .from(apiSnapshots)
        .where(eq(apiSnapshots.source, EMBER_DISCOVERY_SOURCE))
        .orderBy(desc(apiSnapshots.fetchedAt))
        .limit(1);
      const prev = emberSnapshotSchema.safeParse(prevRow?.payload);
      const disc = emberDiscoverySnapshotSchema.safeParse(discRow?.payload);
      const listed = await this.collect(
        rows,
        disc.success ? disc.data : EMBER_DISCOVERY_SEED,
        prev.success ? prev.data : null,
        await loadFallbackPrices(this.db),
      );
      // Ember's history and capital report, only for the vaults listed.
      const index = emberTokenIndex(rows);
      const raws = new Map(rows.map((r) => [r.id, r]));
      const vaults: EmberVault[] = [];
      for (const v of listed.vaults)
        vaults.push({
          ...v,
          ...(await fetchEmberExtras(
            raws.get(v.id)!,
            v.symbol,
            index,
            counter,
            warn,
            listed.fetchedAt,
          )),
        });
      const snapshot = emberSnapshotSchema.parse({ ...listed, vaults } satisfies EmberSnapshot);
      if (snapshot.vaults.length === 0) throw new Error('ember: no vault in scope');
      await this.db
        .insert(apiSnapshots)
        .values({ source: EMBER_VAULTS_SOURCE, status: 200, payload: snapshot });
      this.failures = 0;
      this.logger.info(
        {
          pipeline: this.name,
          vaults: snapshot.vaults.length,
          onchain: snapshot.vaults.filter((v) => v.onchain).length,
          pendingDays: snapshot.onchain?.pendingDays,
          onchainErrors: snapshot.onchain?.errors.length,
          listed: snapshot.listed,
          notInApi: snapshot.discovery?.notInApi.length,
          notOnChain: snapshot.discovery?.notOnChain.length,
          httpRequests: counter.http,
        },
        'snapshot stored',
      );
    } catch (err) {
      this.failures += 1;
      const wait = err instanceof UpshiftHttpError ? err.waitMs : 0;
      const backoff = Math.min(MAX_BACKOFF_MS, MIN_BACKOFF_MS * 2 ** (this.failures - 1));
      this.blockedUntil = Date.now() + Math.max(backoff, wait);
      throw err;
    }
  }

  /**
   * The vaults that exist (EVM: found on chain, ember-discovery; Sui and Pharos: Ember's list),
   * their contract reads, and the listing rule: live in Ember's API and at least FLOOR_USD of TVL
   * (contract reads where every chain of the vault was read and priced, else Ember's figure).
   * Ember's per-vault history and capital report are left empty (see fetchEmberExtras). Discovered
   * vaults Ember's API does not have are read for their TVL and reported, not listed.
   * Writes nothing.
   */
  async collect(
    rows: EmberVaultRaw[],
    discovery: EmberDiscoverySnapshot,
    prev: EmberSnapshot | null,
    fallback: ReadonlyMap<string, FallbackPrice>,
    opts: { now?: number; backfillDaysPerRun?: number } = {},
  ): Promise<EmberSnapshot> {
    const now = opts.now ?? Date.now();
    const at = new Date(now).toISOString();
    const apiAddresses = new Set<string>();
    for (const r of rows)
      for (const [k, c] of Object.entries(r.detailsByChain)) {
        const chainId = EMBER_CHAIN_KEYS[k];
        if (chainId !== undefined && chainId !== SUI_CHAIN_ID)
          apiAddresses.add(`${chainId}:${c.address.toLowerCase()}`);
      }
    const cat = emberCatalogue({
      vaults: rows.filter(emberInScope).map((r) => toEmberVault(r, NO_EXTRAS)),
      apiAddresses,
      discovery,
      listings: EMBER_VAULTS,
    });
    // Discovered vaults no API row has: read like the others for their TVL only. createdAt = now
    // keeps the daily price backfill off them.
    const unknown: EmberVault[] = cat.notInApi.map((u) => ({
      id: `discovered:${u.chainId}:${u.address}`,
      symbol: `discovered:${u.chainId}:${u.address}`,
      name: u.name,
      strategy: null,
      category: null,
      description: null,
      managers: [],
      isPrivate: false,
      kycRequired: false,
      deprecated: false,
      withdrawalsDisabled: false,
      withdrawalAllowlist: false,
      createdAt: at,
      depositors: null,
      deposit: { symbol: '' },
      chains: [
        {
          chainId: u.chainId,
          address: u.address,
          token: u.address,
          status: null,
          tvlUsd: 0,
          depositAddress: null,
          totalAssets: null,
          cap: null,
        },
      ],
      tvlUsd: null,
      sharePrice: null,
      performanceFee: null,
      managementFee: null,
      redemptionFee: null,
      withdrawalDays: null,
      withdrawalText: null,
      priceUpdates: null,
      targetApy: null,
      instant: null,
      ...NO_EXTRAS,
    }));
    const { chains, series, run } = await readEmberOnchain({
      pools: this.pools,
      vaults: [...cat.vaults, ...unknown],
      prev,
      fallback,
      log: (m) => this.logger.warn({ pipeline: this.name }, m),
      implementations: this.implementations,
      now,
      backfillDaysPerRun: opts.backfillDaysPerRun,
    });
    // Sui vault objects, a few GraphQL requests. On failure the previous Sui readings stay.
    if (this.readSui) {
      try {
        const sui = await readEmberSui({ vaults: cat.vaults, fallback });
        for (const [k, c] of sui.chains) chains.set(k, c);
        run.blocks[String(SUI_CHAIN_ID)] = sui.checkpoint;
        run.sui = { created: sui.created, read: sui.chains.size };
        run.errors.push(...sui.errors);
      } catch (err) {
        run.errors.push(`sui: read failed: ${String(err).slice(0, 200)}`);
        for (const v of prev?.vaults ?? [])
          for (const c of v.chains)
            if (c.chainId === SUI_CHAIN_ID && c.onchain)
              chains.set(`${c.chainId}:${c.address.toLowerCase()}`, c.onchain);
      }
    }
    if (run.errors.length)
      this.logger.warn({ pipeline: this.name, errors: run.errors.slice(0, 10) }, 'on-chain errors');
    const withReads = (v: EmberVault): EmberVault => ({
      ...v,
      chains: v.chains.map((c) => {
        const o = chains.get(`${c.chainId}:${c.address.toLowerCase()}`);
        return o ? { ...c, onchain: o } : c;
      }),
      ...(series.has(v.symbol) ? { onchain: series.get(v.symbol)! } : {}),
    });
    const vaults: EmberVault[] = [];
    let below = { vaults: 0, tvlUsd: 0 };
    for (const v of cat.vaults.map(withReads)) {
      const usd = emberChainTvl(v) ?? v.tvlUsd;
      if (usd === null || usd < FLOOR_USD)
        below = { vaults: below.vaults + 1, tvlUsd: below.tvlUsd + (usd ?? 0) };
      else vaults.push(v);
    }
    return emberSnapshotSchema.parse({
      fetchedAt: at,
      listed: cat.vaults.length,
      floorUsd: FLOOR_USD,
      vaults,
      belowFloor: below,
      onchain: run,
      discovery: {
        chains: Object.fromEntries(
          Object.entries(discovery.chains).map(([id, c]) => [
            id,
            { scannedTo: c.scannedTo, head: c.head },
          ]),
        ),
        notInApi: cat.notInApi.map((u) => ({
          ...u,
          tvlUsd: chains.get(`${u.chainId}:${u.address}`)?.tvlUsd ?? null,
        })),
        notOnChain: cat.notOnChain,
      },
    } satisfies EmberSnapshot);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** `missing`: a 404 is an answer (no capital report for this vault), returned as null. */
async function getJson(
  path: string,
  counter: Counter,
  warn: (m: string) => void,
  missing = false,
): Promise<unknown> {
  if (counter.http > 0) await sleep(PACE_MS);
  counter.http += 1;
  const url = `${EMBER_API}${path}`;
  const res = await fetch(url, { headers: JSON_HEADERS, signal: AbortSignal.timeout(60_000) });
  const wait = upshiftWaitMs(res.headers);
  if (missing && res.status === 404) return null;
  if (!res.ok) throw new UpshiftHttpError(`ember: ${url} -> ${res.status}`, wait);
  if (wait > 0) warn(`ember: server asks for ${Math.round(wait / 1000)} s before the next call`);
  return (await res.json()) as unknown;
}

const NO_EXTRAS: EmberExtras = { history: [], tvlHistory: [], capital: null, heldInEmber: [] };

/** Ember's vault list: one request. */
export async function fetchEmberRows(
  counter: Counter,
  warn: (m: string) => void,
): Promise<EmberVaultRaw[]> {
  const list = (await getJson('', counter, warn)) as unknown;
  if (!Array.isArray(list) || list.length === 0) throw new Error('ember: empty vault list');
  return list.flatMap((r) => {
    const p = emberVaultRawSchema.safeParse(r);
    if (!p.success) warn(`ember: vault row skipped: ${JSON.stringify(p.error.issues.slice(0, 2))}`);
    return p.success ? [p.data] : [];
  });
}

/** Share price and TVL history and the capital report of one listed vault: three requests. */
export async function fetchEmberExtras(
  raw: EmberVaultRaw,
  symbol: string,
  index: Map<string, string>,
  counter: Counter,
  warn: (m: string) => void,
  at: string,
): Promise<EmberExtras> {
  const id = encodeURIComponent(raw.id);
  const prices = emberPriceHistorySchema.parse(
    await getJson(`/share-price-history/${id}?limit=${HISTORY_DAYS}`, counter, warn),
  );
  const tvls = emberTvlHistorySchema.parse(
    await getJson(`/tvl-history/${id}?limit=${HISTORY_DAYS}`, counter, warn),
  );
  // Today's row is the live value and still moves: closed days only.
  const history = nestClosedDays(
    emberSeries(prices.map((p) => ({ timestamp: p.timestamp, value: p.sharePriceE9 }))),
    at,
  );
  const tvlHistory = nestClosedDays(
    emberSeries(tvls.map((p) => ({ timestamp: p.timestamp, value: p.tvlUsdE9 }))),
    at,
  );
  const poc = emberPocSchema.nullable().safeParse(await getJson(`/poc/${id}`, counter, warn, true));
  if (!poc.success) warn(`ember: ${symbol}: capital report not readable`);
  return poc.success && poc.data
    ? { history, tvlHistory, ...readEmberPoc(poc.data, symbol, index) }
    : { history, tvlHistory, capital: null, heldInEmber: [] };
}

if (import.meta.main) {
  const counter: Counter = { http: 0 };
  const rows = await fetchEmberRows(counter, (m) => console.error('warn:', m));
  process.stdout.write(
    JSON.stringify(
      rows.filter(emberInScope).map((r) => toEmberVault(r, NO_EXTRAS)),
      null,
      2,
    ) + '\n',
  );
  console.error(`requests: http=${counter.http}`);
}
