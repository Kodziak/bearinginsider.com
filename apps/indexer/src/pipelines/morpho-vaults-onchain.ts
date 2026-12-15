import {
  MORPHO_BLUE_ADDRESS,
  MORPHO_VAULTS_SOURCE,
  morphoVaultsSnapshotSchema,
  type FallbackPrice,
  type MorphoVault,
  type MorphoVaultsSnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq, sql } from 'drizzle-orm';
import type { Abi, ContractFunctionParameters } from 'viem';
import type { RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';
import { loadFallbackPrices } from './morpho-prices';
import {
  ADAPTER_ABI,
  APY_METHOD,
  ERC20_ABI,
  IRM_ABI,
  MORPHO_ABI,
  VAULT_ABI,
  accrueMarket,
  applyOnchain,
  marketLiquidity,
  sharesToAssets,
  type MarketState,
  type PositionRead,
  type VaultRead,
} from './morpho-onchain';

const ZERO = '0x0000000000000000000000000000000000000000';
const BATCH = 150;
/** An API snapshot younger than this means the API pipeline works again: it wins, we stand down. */
const API_FRESH_MS = 65 * 60_000;
/** Below this share of vaults read, the overlay would mostly be the stale base: write nothing. */
const MIN_REFRESHED = 0.8;
/** Pause before the second pass over chains whose read failed. */
const RETRY_PAUSE_MS = 45_000;

type Req = { key: string } & ContractFunctionParameters;
type Res = { status: 'success'; result: unknown } | { status: 'failure'; error: unknown };

interface Vault {
  base: MorphoVault;
  key: string;
  v2: boolean;
  dec: number;
}

const bigOf = (r: Res | undefined): bigint | null =>
  r?.status === 'success' && typeof r.result === 'bigint' ? r.result : null;

/**
 * Keeps morpho:vaults fresh from chain state while the Morpho REST API is unavailable (it blocked
 * our IP for 7 days on 2026-12-04). Newest row (API or a previous on-chain one) is the base for
 * names, curators, fees, asset price and history; every amount is read from MetaMorpho / Vault V2
 * and Morpho Blue through our own RPC pool. Same source as the API pipeline, so the web needs no
 * change. The API pipeline wins whenever it has written within the last hour.
 */
export class MorphoVaultsOnchainPipeline extends Pipeline {
  readonly name = 'morpho-vaults-onchain';
  readonly intervalMs = 60 * 60_000;

  constructor(
    deps: PipelineDeps,
    private readonly pools: Map<number, RpcPool>,
  ) {
    super(deps);
  }

  async poll(): Promise<void> {
    // Only API-origin rows count: an on-chain row must not make the API pipeline skip its run.
    const [api] = await this.db
      .select({ fetchedAt: apiSnapshots.fetchedAt })
      .from(apiSnapshots)
      .where(
        sql`${apiSnapshots.source} = ${MORPHO_VAULTS_SOURCE} and coalesce(${apiSnapshots.payload}->>'origin', 'api') <> 'onchain'`,
      )
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    if (api && Date.now() - api.fetchedAt.getTime() < API_FRESH_MS) return;

    const [latest] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, MORPHO_VAULTS_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    if (!latest) return; // nothing to carry metadata from; the API pipeline seeds the first row
    const base = morphoVaultsSnapshotSchema.parse(latest.payload);

    const snapshot = await this.collect(base, Date.now(), await loadFallbackPrices(this.db));
    await this.db
      .insert(apiSnapshots)
      .values({ source: MORPHO_VAULTS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      { pipeline: this.name, ...snapshot.onchain, onchainAt: snapshot.onchainAt },
      'on-chain snapshot stored',
    );
  }

  /**
   * Read every vault and overlay it on `base`. Asset USD prices are refreshed from `prices` where
   * one is newer than the base's (see repriceAssets). Touches no database.
   */
  async collect(
    base: MorphoVaultsSnapshot,
    nowMs = Date.now(),
    prices: ReadonlyMap<string, FallbackPrice> = new Map(),
  ): Promise<MorphoVaultsSnapshot> {
    const baseFetchedAt = base.baseFetchedAt ?? base.fetchedAt;
    const repriced = repriceAssets(base.vaults, prices, baseFetchedAt);
    const byChain = new Map<number, Vault[]>();
    for (const b of repriced.vaults) {
      if (!MORPHO_BLUE_ADDRESS[b.chainId] || !this.pools.has(b.chainId)) continue;
      const list = byChain.get(b.chainId) ?? [];
      list.push({
        base: b,
        key: `${b.chainId}:${b.address.toLowerCase()}`,
        v2: b.version === 'v2',
        dec: b.asset.decimals,
      });
      byChain.set(b.chainId, list);
    }

    const reads = new Map<string, VaultRead>();
    // Two passes: public RPCs throttle in bursts (other pipelines share them, e.g. xstocks-supply),
    // so a chain that failed gets one more try after a pause before the run is judged.
    for (let pass = 0; pass < 2; pass++) {
      const pending = [...byChain].filter(([, vs]) => !vs.every((v) => reads.has(v.key)));
      if (!pending.length) break;
      if (pass > 0) await Bun.sleep(RETRY_PAUSE_MS);
      for (const [chainId, vaults] of pending) {
        try {
          for (const [k, r] of await this.readChain(
            chainId,
            vaults,
            BigInt(Math.floor(nowMs / 1000)),
          ))
            reads.set(k, r);
        } catch (err) {
          // A dead chain keeps its base values; the count below decides if the run is still useful.
          this.logger.warn({ chainId, pass, err: String(err).slice(0, 200) }, 'chain read failed');
        }
      }
    }

    let refreshed = 0;
    const vaults = repriced.vaults.map((b) => {
      const read = reads.get(`${b.chainId}:${b.address.toLowerCase()}`);
      if (!read) return b;
      refreshed++;
      return applyOnchain(b, read, nowMs, { v2: b.version === 'v2' });
    });
    if (refreshed < base.vaults.length * MIN_REFRESHED)
      throw new Error(`morpho on-chain: only ${refreshed}/${base.vaults.length} vaults read`);

    const snapshot: MorphoVaultsSnapshot = {
      fetchedAt: new Date(nowMs).toISOString(),
      vaults,
      skipped: base.skipped,
      origin: 'onchain',
      onchainAt: new Date(nowMs).toISOString(),
      // Chain of custody: a base that is itself on-chain keeps the date of the API row it came from.
      baseFetchedAt,
      priceAsOf: repriced.priceAsOf,
      apyMethod: APY_METHOD,
      onchain: { refreshed, kept: base.vaults.length - refreshed },
    };
    return morphoVaultsSnapshotSchema.parse(snapshot);
  }

  private async multicall(chainId: number, reqs: Req[]): Promise<Res[]> {
    const out: Res[] = [];
    for (let i = 0; i < reqs.length; i += BATCH) {
      const part = reqs.slice(i, i + BATCH);
      const res = await this.pools.get(chainId)!.call(
        'any',
        (c) =>
          c.multicall({
            contracts: part.map(({ key: _key, ...c }) => c) as ContractFunctionParameters[],
            allowFailure: true,
            // One eth_call per chunk: viem's 1 KB default fans a chunk out into parallel calls that
            // trip public-RPC rate limits, and a limited chunk comes back as per-call failures.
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
    vaults: Vault[],
    nowSec: bigint,
  ): Promise<Map<string, VaultRead>> {
    const morpho = MORPHO_BLUE_ADDRESS[chainId]!;
    const fn = (
      address: string,
      abi: Abi,
      functionName: string,
      args: unknown[] = [],
    ): Omit<Req, 'key'> => ({ address, abi, functionName, args }) as never;
    const run = async (items: { key: string; call: Omit<Req, 'key'> }[]) => {
      const res = await this.multicall(
        chainId,
        items.map((i) => ({ key: i.key, ...i.call })) as Req[],
      );
      const m = new Map<string, Res[]>();
      items.forEach((i, n) => (m.get(i.key) ?? m.set(i.key, []).get(i.key)!).push(res[n]!));
      return m;
    };
    const ok = new Set(vaults.map((v) => v.key));
    const fail = (key: string, why = '') => {
      if (ok.delete(key)) this.logger.debug({ vault: key, why }, 'vault read failed');
    };

    // Step A: totals, vault decimals, queue / adapter counts, idle balance.
    const a = await run(
      vaults.flatMap((v) => [
        { key: v.key, call: fn(v.base.address, VAULT_ABI, 'decimals') },
        { key: v.key, call: fn(v.base.address, VAULT_ABI, 'totalAssets') },
        {
          key: v.key,
          call: fn(v.base.address, VAULT_ABI, v.v2 ? 'adaptersLength' : 'withdrawQueueLength'),
        },
        { key: v.key, call: fn(v.base.asset.address, ERC20_ABI, 'balanceOf', [v.base.address]) },
        // V2 stores totalAssets between accruals; this view is the up-to-date figure.
        ...(v.v2
          ? [{ key: v.key, call: fn(v.base.address, VAULT_ABI, 'accrueInterestView') }]
          : []),
      ]),
    );
    const state = new Map<
      string,
      { vdec: number; totalAssets: bigint; idle: bigint; count: number }
    >();
    for (const v of vaults) {
      const [dec, ta, count, idle, accr] = a.get(v.key)!;
      const totalAssets =
        v.v2 && accr?.status === 'success' ? (accr.result as readonly bigint[])[0]! : bigOf(ta);
      const n = bigOf(count);
      if (dec?.status !== 'success' || totalAssets === null || n === null || bigOf(idle) === null) {
        fail(v.key, 'step A');
        continue;
      }
      state.set(v.key, {
        vdec: Number(dec.result),
        totalAssets,
        idle: bigOf(idle)!,
        count: Number(n),
      });
    }

    // Step B: share price, queue entries (V1) or adapters (V2).
    const b = await run(
      vaults
        .filter((v) => ok.has(v.key))
        .flatMap((v) => {
          const s = state.get(v.key)!;
          return [
            {
              key: v.key,
              call: fn(v.base.address, VAULT_ABI, 'convertToAssets', [10n ** BigInt(s.vdec)]),
            },
            ...Array.from({ length: s.count }, (_, i) => ({
              key: v.key,
              call: fn(v.base.address, VAULT_ABI, v.v2 ? 'adapters' : 'withdrawQueue', [BigInt(i)]),
            })),
          ];
        }),
    );
    const detail = new Map<string, { perShare: bigint; entries: string[] }>();
    for (const v of vaults) {
      if (!ok.has(v.key)) continue;
      const [price, ...entries] = b.get(v.key)!;
      const perShare = bigOf(price);
      if (perShare === null || entries.some((e) => e.status !== 'success')) {
        fail(
          v.key,
          `step B ${price?.status} ${entries.map((e) => e.status).join()} ${String((entries.find((e) => e.status !== 'success') as { error?: unknown } | undefined)?.error).slice(0, 150)}`,
        );
        continue;
      }
      detail.set(v.key, {
        perShare,
        entries: entries.map((e) => (e as { result: unknown }).result as string),
      });
    }

    // Step C: V2 adapter assets and market ids; V1 caps.
    const adapterOf = new Map<string, { realAssets: bigint | null; ids: string[] }[]>();
    const c1 = await run(
      vaults
        .filter((v) => ok.has(v.key) && v.v2)
        .flatMap((v) =>
          detail.get(v.key)!.entries.flatMap((ad) => [
            { key: `${v.key}|${ad}`, call: fn(ad, ADAPTER_ABI, 'realAssets') },
            { key: `${v.key}|${ad}`, call: fn(ad, ADAPTER_ABI, 'marketIdsLength') },
          ]),
        ),
    );
    const idCalls: { key: string; call: Omit<Req, 'key'> }[] = [];
    for (const v of vaults) {
      if (!ok.has(v.key) || !v.v2) continue;
      for (const ad of detail.get(v.key)!.entries) {
        const len = bigOf(c1.get(`${v.key}|${ad}`)?.[1]);
        for (let i = 0n; len !== null && i < len; i++)
          idCalls.push({ key: `${v.key}|${ad}`, call: fn(ad, ADAPTER_ABI, 'marketIds', [i]) });
      }
    }
    const c2 = await run(idCalls);
    for (const v of vaults) {
      if (!ok.has(v.key) || !v.v2) continue;
      adapterOf.set(
        v.key,
        detail.get(v.key)!.entries.map((ad) => {
          const rows = c1.get(`${v.key}|${ad}`)!;
          const ids = (c2.get(`${v.key}|${ad}`) ?? [])
            .filter((r) => r.status === 'success')
            .map((r) => String((r as { result: unknown }).result).toLowerCase());
          return { realAssets: bigOf(rows[0]), ids };
        }),
      );
    }

    // Market ids and the accounts holding a position in them, per vault.
    const holders = new Map<string, { holder: string; ids: string[] }[]>();
    for (const v of vaults) {
      if (!ok.has(v.key)) continue;
      if (!v.v2) {
        holders.set(v.key, [
          { holder: v.base.address, ids: detail.get(v.key)!.entries.map((e) => e.toLowerCase()) },
        ]);
      } else {
        // Adapter-reported ids first; base ids cover an adapter that does not list its markets.
        const baseIds = v.base.allocations.map((x) => x.marketId.toLowerCase());
        holders.set(
          v.key,
          adapterOf.get(v.key)!.map((ad, i) => ({
            holder: detail.get(v.key)!.entries[i]!,
            ids: [...new Set([...ad.ids, ...baseIds])],
          })),
        );
      }
    }

    const uniqueIds = [...new Set([...holders.values()].flatMap((hs) => hs.flatMap((h) => h.ids)))];
    const mk = await run(
      uniqueIds.flatMap((id) => [
        { key: id, call: fn(morpho, MORPHO_ABI, 'market', [id]) },
        { key: id, call: fn(morpho, MORPHO_ABI, 'idToMarketParams', [id]) },
      ]),
    );
    const pos = await run(
      vaults.flatMap((v) =>
        (holders.get(v.key) ?? []).flatMap((h) =>
          h.ids.map((id) => ({
            key: `${v.key}|${h.holder}|${id}`,
            call: fn(morpho, MORPHO_ABI, 'position', [id, h.holder]),
          })),
        ),
      ),
    );
    const caps = await run(
      vaults
        .filter((v) => ok.has(v.key) && !v.v2)
        .flatMap((v) =>
          holders.get(v.key)![0]!.ids.map((id) => ({
            key: `${v.key}|${id}`,
            call: fn(v.base.address, VAULT_ABI, 'config', [id]),
          })),
        ),
    );

    // Step D: borrow rates of markets that accrue, then symbols of unseen collaterals.
    const markets = new Map<string, { m: MarketState; params: readonly string[] }>();
    for (const id of uniqueIds) {
      const [m, p] = mk.get(id)!;
      if (m?.status !== 'success' || p?.status !== 'success') continue;
      const r = m.result as readonly bigint[];
      markets.set(id, {
        m: {
          totalSupplyAssets: r[0]!,
          totalSupplyShares: r[1]!,
          totalBorrowAssets: r[2]!,
          totalBorrowShares: r[3]!,
          lastUpdate: r[4]!,
          fee: r[5]!,
        },
        params: p.result as readonly string[],
      });
    }
    const accruing = [...markets].filter(
      ([, { m, params }]) =>
        m.totalBorrowAssets > 0n && nowSec > m.lastUpdate && params[3]!.toLowerCase() !== ZERO,
    );
    const rates = await run(
      accruing.map(([id, { m, params }]) => ({
        key: id,
        call: fn(params[3]!, IRM_ABI, 'borrowRateView', [
          {
            loanToken: params[0],
            collateralToken: params[1],
            oracle: params[2],
            irm: params[3],
            lltv: params[4],
          },
          m,
        ]),
      })),
    );
    const baseSymbols = new Set(
      vaults.flatMap((v) => v.base.allocations.map((x) => `${v.key}|${x.marketId.toLowerCase()}`)),
    );
    const accrued = new Map<string, MarketState>();
    for (const [id, { m }] of markets) {
      const rate = bigOf(rates.get(id)?.[0]);
      // An accruing market whose IRM read failed is not trustworthy: leave it out (fails its vaults).
      if (m.totalBorrowAssets > 0n && nowSec > m.lastUpdate && rates.has(id) && rate === null)
        continue;
      accrued.set(id, accrueMarket(m, rate, nowSec));
    }
    const symbolFor = new Map<string, string | null>();
    const need = new Set<string>();
    for (const v of vaults)
      for (const h of holders.get(v.key) ?? [])
        for (const id of h.ids) {
          const coll = markets.get(id)?.params[1]?.toLowerCase();
          if (coll && coll !== ZERO && !baseSymbols.has(`${v.key}|${id}`)) need.add(coll);
        }
    const sy = await run([...need].map((t) => ({ key: t, call: fn(t, ERC20_ABI, 'symbol') })));
    for (const t of need) {
      const r = sy.get(t)![0];
      symbolFor.set(t, r?.status === 'success' ? String(r.result) : null);
    }

    const out = new Map<string, VaultRead>();
    for (const v of vaults) {
      if (!ok.has(v.key)) continue;
      const positions: PositionRead[] = [];
      let good = true;
      const supplyByMarket = new Map<string, bigint>();
      for (const h of holders.get(v.key)!) {
        for (const id of h.ids) {
          const p = pos.get(`${v.key}|${h.holder}|${id}`)?.[0];
          if (p?.status !== 'success') {
            good = false;
            continue;
          }
          const shares = (p.result as readonly bigint[])[0]!;
          if (shares === 0n) continue;
          const mkt = accrued.get(id);
          if (!mkt) {
            good = false;
            continue;
          }
          supplyByMarket.set(id, (supplyByMarket.get(id) ?? 0n) + sharesToAssets(shares, mkt));
        }
      }
      if (!good) {
        this.logger.debug({ vault: v.key }, 'vault positions failed');
        continue;
      }
      for (const [id, supply] of supplyByMarket) {
        const mkt = accrued.get(id)!;
        const params = markets.get(id)!.params;
        const coll = params[1]!.toLowerCase();
        const cfg = caps.get(`${v.key}|${id}`)?.[0];
        positions.push({
          marketId: id,
          supply,
          liquidity: marketLiquidity(mkt),
          cap: cfg?.status === 'success' ? (cfg.result as readonly [bigint])[0] : null,
          loanToken: params[0]!,
          collateral: coll === ZERO ? null : coll,
          collateralSymbol: coll === ZERO ? null : (symbolFor.get(coll) ?? null),
        });
      }
      const ad = adapterOf.get(v.key);
      const allocatedTotal =
        v.v2 && ad && ad.every((x) => x.realAssets !== null)
          ? ad.reduce((s, x) => s + x.realAssets!, 0n)
          : null;
      const s = state.get(v.key)!;
      out.set(v.key, {
        totalAssets: s.totalAssets,
        assetsPerShare: detail.get(v.key)!.perShare,
        idle: s.idle,
        positions,
        allocatedTotal,
      });
    }
    return out;
  }
}

/**
 * Asset USD prices for an on-chain row: a vault takes the fallback price of its asset when it is
 * newer than the one it has (asset.priceAt, else the API row's time), and records source and time.
 * priceAsOf is the oldest asset price in use. Pure.
 */
export function repriceAssets(
  vaults: MorphoVault[],
  prices: ReadonlyMap<string, FallbackPrice>,
  baseFetchedAt: string,
): { vaults: MorphoVault[]; priceAsOf: string } {
  let oldest: string | null = null;
  const out = vaults.map((v) => {
    const at = v.asset.priceAt ?? baseFetchedAt;
    const f = prices.get(`${v.chainId}:${v.asset.address.toLowerCase()}`);
    const next =
      f && Date.parse(f.at) > Date.parse(at)
        ? {
            ...v,
            asset: { ...v.asset, priceUsd: f.price, priceSource: f.source, priceAt: f.at },
            tvlUsd: v.totalAssets * f.price,
          }
        : v;
    if (next.asset.priceUsd !== null) {
      const t = next.asset.priceAt ?? baseFetchedAt;
      if (oldest === null || Date.parse(t) < Date.parse(oldest)) oldest = t;
    }
    return next;
  });
  return { vaults: out, priceAsOf: oldest ?? baseFetchedAt };
}
