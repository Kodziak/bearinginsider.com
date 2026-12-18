import { CHAIN_IDS } from '@bearing/chains';
import { JSON_HEADERS } from '../http';
import {
  LAGOON_DISCOVERY,
  LAGOON_DISCOVERY_SOURCE,
  LAGOON_SLOTS,
  LAGOON_VAULTS_SOURCE,
  DISCOVERY_SLACK_BLOCKS,
  discoveredVaults,
  discoveryDone,
  discoverySnapshotSchema,
  lagoonBaseRow,
  lagoonDetailSchema,
  lagoonListItemSchema,
  lagoonListSchema,
  lagoonListUrl,
  lagoonSnapshotSchema,
  lagoonVaultUrl,
  lagoonStartReading,
  slotAddress,
  slotState,
  slotUint,
  units,
  withLagoonOnchain,
  type DiscoverySnapshot,
  type FallbackPrice,
  type LagoonDailyPrice,
  type LagoonDetail,
  type LagoonListItem,
  type LagoonOnchain,
  type LagoonRegistryFacts,
  type LagoonSlot,
  type LagoonSnapshot,
  type LagoonVault,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { LAGOON_CURATORS, LAGOON_VAULTS } from '@bearing/registry';
import { desc, eq, sql } from 'drizzle-orm';
import { parseAbi } from 'viem';
import type { RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';
import { loadFallbackPrices } from './morpho-prices';
import { multicallAt } from './onchain-vaults';

/**
 * Hourly snapshot of Lagoon vaults (source lagoon:vaults): the vault list from Lagoon's factory
 * logs (lagoon-discovery), every figure from the vault contracts, display facts from our registry,
 * and Lagoon's app API only for what no contract holds.
 *
 * List: per chain, the vaults lagoon:discovery found (once its scan reached the head; until then,
 * also the previous snapshot's list of that chain) that our registry knows (LAGOON_VAULTS): those
 * are listed whatever their TVL. Every other discovered vault is screened with two cheap multicalls
 * (asset, totalAssets, the asset's decimals); the ones at or above the $100K floor are stored in
 * `lists` (count and addresses) and not listed, until a registry entry names them.
 *
 * Chain: per chain, at the finalized block, two multicalls (getters, then the share price, the
 * silo balances and the protocol rate that need the first answers) and nine eth_getStorageAt per
 * listed vault for the values that have no getter (LAGOON_SLOTS). The share price only moves when a
 * valuation settles, so the 7- and 30-day windows run between valuations: from the latest
 * (lastFeeTime now, at the current price) back to the one at or before 30 (or 7) days earlier,
 * found as lastFeeTime read at the block of the newest daily reading in vault_tvl_daily (written by
 * vault-tvl-history) at or before that cutoff, with that reading's price. Those archive reads are
 * a few per vault once a day; a time read once is carried in the snapshot.
 *
 * API (app.lagoon.finance/api): one list request (Lagoon's count of vaults on other chains, and the
 * asset price of the rare vault no feed prices), then one detail request per listed vault at or
 * above the floor that Lagoon lists, one at a time, spaced 1.5 s apart, for the incentives, native
 * yields, description, settlement time, bundle and Lagoon's own APRs. A 429 or 5xx waits for
 * Retry-After (or 10 s, doubling) up to three tries. A vault whose detail fails keeps the previous
 * snapshot's API fields.
 */
const HOUR = 3_600_000;
const GAP_MS = 1_500;
const FLOOR_USD = 100_000;
const SUPPORTED = new Set<number>(CHAIN_IDS);
/** Storage reads in flight in one pool call. */
const SLOTS_PER_CALL = 3;
/** Vaults per multicall: about 15 calls each. */
const VAULTS_PER_CALL = 25;

const vaultAbi = parseAbi([
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function asset() view returns (address)',
  'function totalAssets() view returns (uint256)',
  'function totalSupply() view returns (uint256)',
  'function convertToAssets(uint256 shares) view returns (uint256)',
  'function version() view returns (string)',
  'function paused() view returns (bool)',
  'function owner() view returns (address)',
  'function safe() view returns (address)',
  'function isAsyncOnly() view returns (bool)',
  'function balanceOf(address) view returns (uint256)',
  'function maxCap() view returns (uint256)',
]);
/** v0.5: two rates. v0.6 adds entry, exit and haircut in the same struct. */
const rates2Abi = parseAbi([
  'function feeRates() view returns ((uint16 managementRate, uint16 performanceRate))',
]);
const rates5Abi = parseAbi([
  'function feeRates() view returns ((uint16 managementRate, uint16 performanceRate, uint16 entryRate, uint16 exitRate, uint16 haircutRate))',
]);
const erc20Abi = parseAbi([
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function balanceOf(address) view returns (uint256)',
]);
const registryAbi = parseAbi(['function protocolRate(address vault) view returns (uint256)']);
/** Rocket Pool rETH: ETH per rETH, 18 decimals. Prices rETH where no feed does. */
const RETH = '1:0xae78736cd615f374d3085123a210448e74fc6393';
const WETH = '1:0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
const rethAbi = parseAbi(['function getExchangeRate() view returns (uint256)']);
const MAX_UINT = 2n ** 256n - 1n;

export interface Counter {
  http: number;
}

/** Lagoon's list: items by `${chainId}:${address}`, its total count and the chains we do not read. */
export interface LagoonApiList {
  fetchedAt: string;
  listed: number;
  items: Map<string, LagoonListItem>;
  otherChains: LagoonSnapshot['otherChains'];
}

/** A vault to read: its address and Lagoon's price of its asset (the last-resort price). */
export interface LagoonTarget {
  address: string;
  asset: { priceUsd: number | null };
}

const vkey = (chainId: number, address: string) => `${chainId}:${address.toLowerCase()}`;

/** Registry facts of a vault, curators resolved; null when the registry does not know it. */
export function lagoonRegistry(chainId: number, address: string): LagoonRegistryFacts | null {
  const e = LAGOON_VAULTS[vkey(chainId, address)];
  if (!e) return null;
  return {
    name: e.name,
    curators: e.curators.map((id) => ({
      id,
      name: LAGOON_CURATORS[id]?.name ?? id,
      url: LAGOON_CURATORS[id]?.url ?? null,
    })),
    category: e.category,
    assetClass: e.assetClass,
  };
}

export interface LagoonCollectInput {
  discovery: DiscoverySnapshot | null;
  prev: LagoonSnapshot | null;
  prices: ReadonlyMap<string, FallbackPrice>;
  history: ReadonlyMap<string, LagoonDailyPrice[]>;
  /** Lagoon's list, null when it failed (or in a dry run). */
  api: LagoonApiList | null;
  /** One vault's detail from Lagoon's API; absent in a dry run (the previous API fields stay). */
  detail?: (chainId: number, address: string) => Promise<LagoonDetail | null>;
}

export class LagoonVaultsPipeline extends Pipeline {
  readonly name = 'lagoon-vaults';
  readonly intervalMs = 5 * 60_000;

  constructor(
    deps: PipelineDeps,
    private readonly pools: Map<number, RpcPool>,
  ) {
    super(deps);
  }

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs(LAGOON_VAULTS_SOURCE)) < HOUR - 5 * 60_000) return;
    const warn = (msg: string) => this.logger.warn({ pipeline: this.name }, msg);
    const latest = async (source: string) =>
      (
        await this.db
          .select({ payload: apiSnapshots.payload })
          .from(apiSnapshots)
          .where(eq(apiSnapshots.source, source))
          .orderBy(desc(apiSnapshots.fetchedAt))
          .limit(1)
      )[0]?.payload;
    const prevParsed = lagoonSnapshotSchema.safeParse(await latest(LAGOON_VAULTS_SOURCE));
    const prev = prevParsed.success ? prevParsed.data : null;
    const discParsed = discoverySnapshotSchema.safeParse(await latest(LAGOON_DISCOVERY_SOURCE));
    const discovery = discParsed.success ? discParsed.data : null;

    const counter: Counter = { http: 0 };
    let api: LagoonApiList | null = null;
    try {
      api = await fetchLagoonList(counter, warn);
    } catch (err) {
      warn(`lagoon: API list failed, carrying its fields forward: ${String(err).slice(0, 200)}`);
    }
    const prices = await loadFallbackPrices(this.db);
    const history = await loadLagoonHistory(this.db);
    const snapshot = await this.collect({
      discovery,
      prev,
      prices,
      history,
      api,
      detail: async (chainId, address) => {
        try {
          const parsed = lagoonDetailSchema.safeParse(
            await paced(lagoonVaultUrl(chainId, address), counter),
          );
          if (parsed.success) return parsed.data;
          warn(`lagoon: detail for ${address} did not parse`);
        } catch (err) {
          warn(`lagoon: detail for ${address} failed: ${String(err).slice(0, 200)}`);
        }
        return null;
      },
    });
    await this.db
      .insert(apiSnapshots)
      .values({ source: LAGOON_VAULTS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      {
        pipeline: this.name,
        vaults: snapshot.vaults.length,
        onchain: snapshot.vaults.filter((v) => v.onchain).length,
        lists: snapshot.lists,
        apiOk: api !== null,
        httpRequests: counter.http,
      },
      'snapshot stored',
    );
  }

  /**
   * The snapshot: the list from discovery (or the previous snapshot per chain while discovery
   * catches up), contract reads for every listed vault, registry facts, and Lagoon's API fields
   * where it lists the vault. Pure apart from the RPC reads and the `detail` requests.
   */
  async collect(input: LagoonCollectInput): Promise<LagoonSnapshot> {
    const { discovery, prev, prices, history, api } = input;
    const cache = new Map<string, number>();
    for (const v of prev?.vaults ?? [])
      for (const r of v.onchain?.valuationReads ?? [])
        cache.set(`${v.chainId}:${v.address}:${r.block}`, r.at);
    const prevRows = new Map((prev?.vaults ?? []).map((v) => [vkey(v.chainId, v.address), v]));
    const chains: NonNullable<LagoonSnapshot['chains']> = [];
    const lists: NonNullable<LagoonSnapshot['lists']> = [];
    const rows: LagoonVault[] = [];
    const errors: string[] = [];

    await Promise.all(
      [...this.pools].map(async ([chainId, pool]) => {
        const state = discovery?.chains[String(chainId)];
        const done = discoveryDone(state, DISCOVERY_SLACK_BLOCKS);
        const found = discoveredVaults(LAGOON_DISCOVERY, chainId, state);
        // Until the scan reached the head, the previous list of this chain stays, plus what was
        // found so far.
        const candidates = new Set<string>(found.keys());
        if (!done)
          for (const v of prev?.vaults ?? [])
            if (v.chainId === chainId) candidates.add(v.address.toLowerCase());
        if (candidates.size === 0) return;
        const apiPrice = (a: string) =>
          api?.items.get(vkey(chainId, a))?.asset.priceUsd ??
          prevRows.get(vkey(chainId, a))?.asset.priceUsd ??
          null;
        try {
          const block = (await pool.call('any', (c) => c.getBlock({ blockTag: 'finalized' })))
            .number;
          // Listed: what the registry knows (and, while the scan catches up, the previous list).
          const known = (a: string) =>
            lagoonRegistry(chainId, a) !== null || (!done && prevRows.has(vkey(chainId, a)));
          const listed = [...candidates].filter(known);
          const unknown = [...candidates].filter((a) => !known(a));
          const tvl = await screenTvl(pool, block, unknown, prices, apiPrice);
          const unlistedVaults = unknown
            .map((address) => ({ address, tvlUsd: tvl.get(address) ?? 0 }))
            .filter((v) => v.tvlUsd >= FLOOR_USD)
            .toSorted((a, b) => b.tvlUsd - a.tvlUsd);
          lists.push({
            chainId,
            source: done ? 'factory-logs' : 'previous',
            discovered: found.size,
            listed: listed.length,
            unlisted: unlistedVaults.length,
            unlistedVaults,
          });
          const targets = listed.map((address) => ({
            address,
            asset: { priceUsd: apiPrice(address) },
          }));
          const r = await readChain(pool, targets, prices, history, cache, block);
          chains.push(r.chain);
          for (const address of listed) {
            const k = vkey(chainId, address);
            const oc = r.reads.get(k) ?? null;
            const item = api?.items.get(k) ?? null;
            const prevRow = prevRows.get(k) ?? null;
            if (!oc && !prevRow) continue;
            const tvlUsd = oc?.priceUsd != null ? oc.totalAssets * oc.priceUsd : null;
            // Lagoon's detail only for a vault it lists, at or above the floor.
            let detail: LagoonDetail | null = null;
            if (item && input.detail && (tvlUsd ?? 0) >= FLOOR_USD)
              detail = await input.detail(chainId, address);
            const base = oc
              ? lagoonBaseRow({
                  chainId,
                  address,
                  contract: oc,
                  registry: lagoonRegistry(chainId, address),
                  item,
                  detail,
                })
              : prevRow!;
            rows.push(withLagoonOnchain(carryApiFields(base, detail, prevRow), oc));
          }
        } catch (err) {
          errors.push(`chain ${chainId}: ${String(err).slice(0, 200)}`);
          // The chain failed: its previous rows stay, without contract reads.
          for (const v of prev?.vaults ?? [])
            if (v.chainId === chainId) rows.push({ ...v, onchain: null });
        }
      }),
    );
    if (errors.length)
      this.logger.warn({ pipeline: this.name, errors }, 'lagoon chain reads failed');
    if (rows.length === 0) throw new Error('lagoon: no vaults (no discovery, no previous)');
    const snapshot: LagoonSnapshot = {
      fetchedAt: new Date().toISOString(),
      listed: api?.listed ?? prev?.listed ?? rows.length,
      floorUsd: FLOOR_USD,
      vaults: rows.toSorted((a, b) => (b.tvlUsd ?? 0) - (a.tvlUsd ?? 0)),
      apiFetchedAt: api?.fetchedAt ?? prev?.apiFetchedAt ?? prev?.fetchedAt,
      chains: chains.toSorted((a, b) => a.chainId - b.chainId),
      lists: lists.toSorted((a, b) => a.chainId - b.chainId),
      otherChains: api?.otherChains ?? prev?.otherChains ?? [],
    };
    const parsed = lagoonSnapshotSchema.safeParse(snapshot);
    if (!parsed.success)
      throw new Error(
        `lagoon: snapshot failed validation: ${JSON.stringify(parsed.error.issues.slice(0, 3))}`,
      );
    return parsed.data;
  }
}

/**
 * Lagoon's API-only fields: from this run's detail, else the previous snapshot's row (a failed or
 * skipped detail request keeps what Lagoon last said).
 */
export function carryApiFields(
  row: LagoonVault,
  detail: LagoonDetail | null,
  prevRow: LagoonVault | null,
): LagoonVault {
  if (detail || !prevRow?.detailOk) return row;
  return {
    ...row,
    description: prevRow.description,
    return7d: prevRow.return7d,
    return30d: prevRow.return30d,
    returnSinceInception: prevRow.returnSinceInception,
    apr7d: prevRow.apr7d,
    apr30d: prevRow.apr30d,
    apr30dBase: prevRow.apr30dBase,
    apy30d: prevRow.apy30d,
    window30dDays: prevRow.window30dDays,
    extras: prevRow.extras,
    disableAnnualization: prevRow.disableAnnualization,
    inceptionAt: prevRow.inceptionAt,
    settlementSec: prevRow.settlementSec,
    bundle: prevRow.bundle,
    detailOk: true,
  };
}

/** USD TVL of vaults the registry does not know: asset, totalAssets and the asset's decimals. */
async function screenTvl(
  pool: RpcPool,
  block: bigint,
  vaults: string[],
  prices: ReadonlyMap<string, FallbackPrice>,
  apiPrice: (address: string) => number | null,
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const first = new Map<string, Record<string, Res>>();
  for (const part of chunks(vaults, VAULTS_PER_CALL * 2)) {
    const calls = new Map(
      part.map((a) => {
        const address = a as `0x${string}`;
        return [
          a,
          {
            asset: { address, abi: vaultAbi, functionName: 'asset' },
            totalAssets: { address, abi: vaultAbi, functionName: 'totalAssets' },
          },
        ];
      }),
    );
    for (const [k, v] of await multicallAt(pool, block, calls)) first.set(k, v as never);
  }
  const assets = [
    ...new Set([...first.values()].map((r) => ok<string>(r.asset)?.toLowerCase()).filter(Boolean)),
  ] as string[];
  const decimals = new Map<string, number>();
  for (const part of chunks(assets, VAULTS_PER_CALL * 2)) {
    const calls = new Map(
      part.map((a) => [
        a,
        { d: { address: a as `0x${string}`, abi: erc20Abi, functionName: 'decimals' } },
      ]),
    );
    for (const [k, v] of await multicallAt(pool, block, calls)) {
      const d = ok<number>((v as Record<string, Res>).d);
      if (d !== null) decimals.set(k, Number(d));
    }
  }
  for (const [a, r] of first) {
    const asset = ok<string>(r.asset)?.toLowerCase();
    const raw = ok<bigint>(r.totalAssets);
    const d = asset ? decimals.get(asset) : undefined;
    if (!asset || raw === null || d === undefined) continue;
    const p = assetPrice(pool.chainId, asset, prices, null, apiPrice(a));
    if (p.price !== null) out.set(a, units(raw, d) * p.price);
  }
  return out;
}

type Res = { status: 'success'; result: unknown } | { status: 'failure'; error: unknown };
const ok = <T>(r: Res | undefined): T | null =>
  r && r.status === 'success' ? (r.result as T) : null;
const bpsRatio = (v: number | bigint | null | undefined) =>
  v === null || v === undefined ? null : Number(v) / 10_000;

/** Contract reads of every vault of one chain at its finalized block. */
export async function readChain(
  pool: RpcPool,
  list: LagoonTarget[],
  prices: ReadonlyMap<string, FallbackPrice>,
  history: ReadonlyMap<string, LagoonDailyPrice[]>,
  /** lastFeeTime already read at a past block, by `${chainId}:${vault}:${block}`. */
  cache: ReadonlyMap<string, number> = new Map(),
  /** The block to read at; the finalized block when absent. */
  at?: bigint,
): Promise<{
  chain: { chainId: number; blockNumber: number; blockTime: number };
  reads: Map<string, LagoonOnchain | null>;
}> {
  const chainId = pool.chainId;
  const head = await pool.call('any', (c) =>
    at === undefined ? c.getBlock({ blockTag: 'finalized' }) : c.getBlock({ blockNumber: at }),
  );
  const block = head.number;
  const blockTime = Number(head.timestamp);
  const key = (v: LagoonTarget) => `${chainId}:${v.address.toLowerCase()}`;
  const addr = (v: LagoonTarget) => v.address as `0x${string}`;

  // Round 1: getters.
  const first = new Map<string, Record<string, Res>>();
  for (const part of chunks(list, VAULTS_PER_CALL)) {
    const calls = new Map(
      part.map((v) => {
        const a = addr(v);
        const g = (functionName: string) => ({ address: a, abi: vaultAbi, functionName });
        return [
          key(v),
          {
            name: g('name'),
            symbol: g('symbol'),
            decimals: g('decimals'),
            asset: g('asset'),
            totalAssets: g('totalAssets'),
            totalSupply: g('totalSupply'),
            version: g('version'),
            paused: g('paused'),
            owner: g('owner'),
            safe: g('safe'),
            asyncOnly: g('isAsyncOnly'),
            maxCap: g('maxCap'),
            rates2: { address: a, abi: rates2Abi, functionName: 'feeRates' },
            rates5: { address: a, abi: rates5Abi, functionName: 'feeRates' },
          },
        ];
      }),
    );
    for (const [k, v] of await multicallAt(pool, block, calls)) first.set(k, v as never);
  }

  // Storage words with no getter, SLOTS_PER_CALL per pool call: public endpoints answer a wider
  // burst with "request exceeds defined limit". A vault whose reads fail keeps its getters; its
  // storage fields are then null.
  const slots = new Map<string, Partial<Record<LagoonSlot, string | null>>>();
  const names = Object.keys(LAGOON_SLOTS) as LagoonSlot[];
  for (const v of list) {
    const words: Partial<Record<LagoonSlot, string | null>> = {};
    try {
      for (const part of chunks(names, SLOTS_PER_CALL)) {
        const got = await pool.call('archive', (c) =>
          Promise.all(
            part.map((n) =>
              c.getStorageAt({ address: addr(v), slot: LAGOON_SLOTS[n], blockNumber: block }),
            ),
          ),
        );
        part.forEach((n, i) => (words[n] = got[i] ?? null));
      }
    } catch {
      for (const n of names) words[n] = null;
    }
    slots.set(key(v), words);
  }

  // Round 2: what needs round 1 (share decimals, asset, silo, fee registry).
  const second = new Map<string, Record<string, Res>>();
  const calls2 = new Map<
    string,
    Record<
      string,
      {
        address: `0x${string}`;
        abi: readonly unknown[];
        functionName: string;
        args?: readonly unknown[];
      }
    >
  >();
  for (const v of list) {
    const r = first.get(key(v)) ?? {};
    const decimals = ok<number>(r.decimals);
    const asset = ok<string>(r.asset);
    const s = slots.get(key(v)) ?? {};
    const silo = slotAddress(s.silo) as `0x${string}` | null;
    const registry = slotAddress(s.feeRegistry) as `0x${string}` | null;
    const c: Record<
      string,
      {
        address: `0x${string}`;
        abi: readonly unknown[];
        functionName: string;
        args?: readonly unknown[];
      }
    > = {};
    if (decimals !== null)
      c.price = {
        address: addr(v),
        abi: vaultAbi,
        functionName: 'convertToAssets',
        args: [10n ** BigInt(decimals)],
      };
    if (asset) {
      const a = asset as `0x${string}`;
      c.assetSymbol = { address: a, abi: erc20Abi, functionName: 'symbol' };
      c.assetDecimals = { address: a, abi: erc20Abi, functionName: 'decimals' };
      if (silo)
        c.pendingAssets = { address: a, abi: erc20Abi, functionName: 'balanceOf', args: [silo] };
      if (`${chainId}:${asset.toLowerCase()}` === RETH)
        c.reth = { address: a, abi: rethAbi, functionName: 'getExchangeRate' };
    }
    if (silo)
      c.pendingShares = {
        address: addr(v),
        abi: vaultAbi,
        functionName: 'balanceOf',
        args: [silo],
      };
    if (registry)
      c.protocol = {
        address: registry,
        abi: registryAbi,
        functionName: 'protocolRate',
        args: [addr(v)],
      };
    calls2.set(key(v), c);
  }
  for (const part of chunks([...calls2], VAULTS_PER_CALL)) {
    for (const [k, v] of await multicallAt(pool, block, new Map(part) as never))
      second.set(k, v as never);
  }

  const reads = new Map<string, LagoonOnchain | null>();
  for (const v of list) {
    const r = first.get(key(v)) ?? {};
    const r2 = second.get(key(v)) ?? {};
    const s = slots.get(key(v)) ?? {};
    const decimals = ok<number>(r.decimals);
    const asset = ok<string>(r.asset)?.toLowerCase() ?? null;
    const totalAssetsRaw = ok<bigint>(r.totalAssets);
    const totalSupplyRaw = ok<bigint>(r.totalSupply);
    const assetDecimals = ok<number>(r2.assetDecimals);
    if (
      decimals === null ||
      !asset ||
      totalAssetsRaw === null ||
      totalSupplyRaw === null ||
      assetDecimals === null
    ) {
      reads.set(key(v), null);
      continue;
    }
    const priceRaw = ok<bigint>(r2.price);
    const sharePrice = priceRaw === null ? null : units(priceRaw, assetDecimals);
    const hwmRaw = slotUint(s.highWaterMark);
    const lastFee = slotUint(s.lastFeeTime);
    const access = slotUint(s.access);
    const r5 = ok<{
      managementRate: number;
      performanceRate: number;
      entryRate: number;
      exitRate: number;
    }>(r.rates5);
    const r2rates = ok<{ managementRate: number; performanceRate: number }>(r.rates2);
    const rates = r5 ?? r2rates;
    // A vault answering only the two-rate struct (v0.5) has no entry or exit fee in its code.
    const entry = r5 ? bpsRatio(r5.entryRate) : r2rates ? 0 : null;
    const exit = r5 ? bpsRatio(r5.exitRate) : r2rates ? 0 : null;
    const pendingAssets = ok<bigint>(r2.pendingAssets);
    const pendingShares = ok<bigint>(r2.pendingShares);
    const price = assetPrice(chainId, asset, prices, ok<bigint>(r2.reth), v.asset.priceUsd);
    const cap = ok<bigint>(r.maxCap);
    reads.set(key(v), {
      blockNumber: Number(block),
      blockTime,
      name: ok<string>(r.name),
      symbol: ok<string>(r.symbol),
      decimals,
      asset: { address: asset, symbol: ok<string>(r2.assetSymbol), decimals: assetDecimals },
      totalAssets: units(totalAssetsRaw, assetDecimals),
      totalSupply: units(totalSupplyRaw, decimals),
      sharePrice,
      highWaterMark: hwmRaw === null || hwmRaw === 0n ? null : units(hwmRaw, assetDecimals),
      maxCap: cap === null || cap === MAX_UINT ? null : units(cap, assetDecimals),
      fees: {
        management: bpsRatio(rates?.managementRate),
        performance: bpsRatio(rates?.performanceRate),
        entry,
        exit,
        protocol: bpsRatio(ok<bigint>(r2.protocol)),
      },
      pendingDeposits: pendingAssets === null ? null : units(pendingAssets, assetDecimals),
      pendingRedemptions: pendingShares === null ? null : units(pendingShares, decimals),
      lastValuationAt: lastFee === null || lastFee === 0n ? null : Number(lastFee),
      owner: lower(ok<string>(r.owner)),
      safe: lower(ok<string>(r.safe)),
      valuationManager: slotAddress(s.valuationManager),
      whitelistManager: slotAddress(s.whitelistManager),
      feeReceiver: slotAddress(s.feeReceiver),
      feeRegistry: slotAddress(s.feeRegistry),
      silo: slotAddress(s.silo),
      state: slotState(s.state),
      paused: ok<boolean>(r.paused),
      whitelist: access === null ? null : access === 1n,
      asyncOnly: ok<boolean>(r.asyncOnly),
      version: ok<string>(r.version),
      priceUsd: price.price,
      priceSource: price.source,
      priceAt: price.at,
      from7d: null,
      from30d: null,
      window7dDays: null,
      apy7d: null,
    });
  }

  // Window starts: lastFeeTime (the time of the valuation in effect) at the block of the newest
  // daily reading at or before 30 and 7 days before the latest valuation. Past blocks never
  // change, so a time read once is carried in the snapshot and not read again.
  const want = new Map<string, { v: LagoonTarget; block: number }>();
  const plans = new Map<string, { c30: LagoonDailyPrice[]; c7: LagoonDailyPrice[] }>();
  for (const v of list) {
    const oc = reads.get(key(v));
    if (!oc || oc.lastValuationAt === null) continue;
    const hist = history.get(key(v)) ?? [];
    const s30 = lagoonStartReading(hist, oc.lastValuationAt, 30);
    const s7 = lagoonStartReading(hist, oc.lastValuationAt, 7);
    const c30 = s30 ? [s30] : [];
    const c7 = s7 ? [s7] : [];
    plans.set(key(v), { c30, c7 });
    for (const c of [...c30, ...c7]) {
      const k = `${key(v)}:${c.block}`;
      if (!cache.has(k)) want.set(k, { v, block: c.block! });
    }
  }
  const times = new Map(cache);
  for (const part of chunks([...want], SLOTS_PER_CALL)) {
    try {
      const got = await Promise.all(
        part.map(([, w]) =>
          pool.call('archive', (c) =>
            c.getStorageAt({
              address: addr(w.v),
              slot: LAGOON_SLOTS.lastFeeTime,
              blockNumber: BigInt(w.block),
            }),
          ),
        ),
      );
      part.forEach(([k], i) => {
        const t = slotUint(got[i] ?? null);
        if (t !== null) times.set(k, Number(t));
      });
    } catch {
      // Left unread: the window falls back to Lagoon's figure this run.
    }
  }
  for (const v of list) {
    const oc = reads.get(key(v));
    const plan = plans.get(key(v));
    if (!oc || !plan || oc.lastValuationAt === null) continue;
    const endAt = oc.lastValuationAt;
    // The valuation in effect at the reading, with the price that reading saw; none at or after
    // the latest valuation (no settled valuation inside the window).
    const start = (c: LagoonDailyPrice[]) => {
      const p = c[0];
      const at = p ? times.get(`${key(v)}:${p.block}`) : undefined;
      return p && at !== undefined && at > 0 && at < endAt ? { ...p, at } : null;
    };
    oc.from30d = start(plan.c30);
    oc.from7d = start(plan.c7);
    oc.valuationReads = [...plan.c30, ...plan.c7].flatMap((p) => {
      const at = times.get(`${key(v)}:${p.block}`);
      return at === undefined ? [] : [{ block: p.block!, at }];
    });
  }
  return { chain: { chainId, blockNumber: Number(block), blockTime }, reads };
}

const lower = (a: string | null) =>
  a && a !== '0x0000000000000000000000000000000000000000' ? a.toLowerCase() : null;

/**
 * USD price of the deposit asset: the fallback map (Chainlink first, then CoinGecko), rETH as its
 * on-chain exchange rate times the ETH price, else Lagoon's own price, said so in the source.
 */
export function assetPrice(
  chainId: number,
  asset: string,
  prices: ReadonlyMap<string, FallbackPrice>,
  rethRate: bigint | null,
  apiPrice: number | null,
): { price: number | null; source: string | null; at: string | null } {
  const k = `${chainId}:${asset.toLowerCase()}`;
  const p = prices.get(k);
  if (p) return { price: p.price, source: p.source, at: p.at };
  const eth = prices.get(WETH);
  if (k === RETH && rethRate !== null && eth)
    return {
      price: units(rethRate, 18) * eth.price,
      source: `rETH exchange rate (getExchangeRate, on-chain) × ${eth.source}`,
      at: eth.at,
    };
  if (apiPrice !== null) return { price: apiPrice, source: 'Lagoon API', at: null };
  return { price: null, source: null, at: null };
}

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/**
 * Daily on-chain share prices of every Lagoon vault over the last 75 days (vault_tvl_daily, written
 * by vault-tvl-history), by `${chainId}:${address}`, in asset units.
 */
export async function loadLagoonHistory(
  db: PipelineDeps['db'],
): Promise<Map<string, LagoonDailyPrice[]>> {
  const rows = (await db.execute(sql`
    select chain_id, vault, day::text as day, share_price::text as share_price, asset_decimals,
      block_number::text as block
    from vault_tvl_daily
    where provider = 'lagoon' and share_price is not null and day >= current_date - 75
    order by day`)) as unknown as {
    chain_id: number;
    vault: string;
    day: string;
    share_price: string;
    asset_decimals: number;
    block: string;
  }[];
  const out = new Map<string, LagoonDailyPrice[]>();
  for (const r of rows) {
    const v = units(BigInt(r.share_price), Number(r.asset_decimals));
    if (!(v > 0)) continue;
    const k = `${r.chain_id}:${r.vault.toLowerCase()}`;
    const list = out.get(k) ?? [];
    list.push({ day: r.day, sharePrice: v, block: Number(r.block) });
    out.set(k, list);
  }
  return out;
}

let nextAt = 0;
async function paced(url: string, counter: Counter): Promise<unknown> {
  let backoff = 10_000;
  for (let attempt = 0; ; attempt++) {
    const wait = nextAt - Date.now();
    if (wait > 0) await Bun.sleep(wait);
    nextAt = Date.now() + GAP_MS;
    counter.http += 1;
    const res = await fetch(url, {
      headers: JSON_HEADERS,
      signal: AbortSignal.timeout(20_000),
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

/** Lagoon's list (all chains): items by vault, its count and the chains we do not read. */
export async function fetchLagoonList(
  counter: Counter,
  warn: (m: string) => void,
): Promise<LagoonApiList> {
  const items = new Map<string, LagoonListItem>();
  let listed = 0;
  const other = new Map<number, { name: string; vaults: number; tvlUsd: number }>();
  for (let page = 0; page < 10; page++) {
    const parsed = lagoonListSchema.safeParse(await paced(lagoonListUrl(page), counter));
    if (!parsed.success) throw new Error('lagoon: vault list did not parse');
    listed = parsed.data.totalCount ?? listed;
    for (const raw of parsed.data.vaults) {
      const item = lagoonListItemSchema.safeParse(raw);
      if (!item.success) {
        warn(`lagoon: list item skipped, schema drift: ${JSON.stringify(raw).slice(0, 120)}`);
        continue;
      }
      const i = item.data;
      const chainId = Number(i.chain.id);
      if (!SUPPORTED.has(chainId)) {
        const o = other.get(chainId) ?? { name: i.chain.name, vaults: 0, tvlUsd: 0 };
        o.vaults += 1;
        o.tvlUsd += i.state?.totalAssetsUsd ?? 0;
        other.set(chainId, o);
        continue;
      }
      if (i.isVisible === false) continue;
      items.set(vkey(chainId, i.address), i);
    }
    if (!parsed.data.hasNextPage) break;
  }
  if (items.size === 0 && other.size === 0) throw new Error('lagoon: empty vault list');
  return {
    fetchedAt: new Date().toISOString(),
    listed: listed || items.size,
    items,
    otherChains: [...other.entries()]
      .map(([chainId, o]) => ({ chainId, name: o.name, vaults: o.vaults, tvlUsd: o.tvlUsd }))
      .toSorted((a, b) => b.tvlUsd - a.tvlUsd),
  };
}
