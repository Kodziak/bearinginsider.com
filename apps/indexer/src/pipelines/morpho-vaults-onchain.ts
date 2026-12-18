import {
  MORPHO_BLUE_ADDRESS,
  MORPHO_DISCOVERY_SOURCE,
  MORPHO_LISTED_VAULTS,
  MORPHO_SEED_VAULTS,
  MORPHO_VAULTS_SOURCE,
  VAULT_V2_TIMELOCKED,
  discoveryComplete,
  morphoDiscoverySnapshotSchema,
  morphoVaultsSnapshotSchema,
  type FallbackPrice,
  type MorphoDiscoverySnapshot,
  type MorphoVault,
  type MorphoVaultsSnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { morphoCuratorByAddress } from '@bearing/registry';
import { desc, eq } from 'drizzle-orm';
import { parseAbi, toFunctionSelector, type Abi, type ContractFunctionParameters } from 'viem';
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
/** Below this share of vaults read, the row would mostly be carried values: write nothing. */
const MIN_REFRESHED = 0.8;
/** Pause before the second pass over chains whose read failed. */
const RETRY_PAUSE_MS = 45_000;
const V2_TIMELOCK_SELECTORS = VAULT_V2_TIMELOCKED.map((s) => toFunctionSelector(s));

/** Vault metadata reads (MetaMorpho v1.1 and Vault V2). */
const META_ABI = parseAbi([
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function asset() view returns (address)',
  'function curator() view returns (address)',
  'function owner() view returns (address)',
  'function guardian() view returns (address)',
  'function fee() view returns (uint96)',
  'function feeRecipient() view returns (address)',
  'function timelock() view returns (uint256)',
  'function performanceFee() view returns (uint96)',
  'function managementFee() view returns (uint96)',
  'function performanceFeeRecipient() view returns (address)',
  'function managementFeeRecipient() view returns (address)',
  'function timelock(bytes4 selector) view returns (uint256)',
  'function absoluteCap(bytes32 id) view returns (uint256)',
]);
const ADAPTER_IDS_ABI = parseAbi([
  'function ids((address loanToken, address collateralToken, address oracle, address irm, uint256 lltv) marketParams) view returns (bytes32[])',
]);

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
const strOf = (r: Res | undefined): string | null =>
  r?.status === 'success' && typeof r.result === 'string' ? r.result : null;
const addrOf = (r: Res | undefined): string | null => strOf(r)?.toLowerCase() ?? null;
const WAD = 1e18;

/** One listed vault's metadata, read on-chain. */
export interface VaultMeta {
  name: string;
  symbol: string;
  asset: { address: string; symbol: string; decimals: number };
  curatorAddress: string | null;
  owner: string | null;
  guardian: string | null;
  performanceFee: number | null;
  managementFee: number | null;
  feeRecipient: string | null;
  managementFeeRecipient: string | null;
  timelockSeconds: number | null;
}

/**
 * The listed vault's curator: the registry curator of its curator() address, or of owner() when
 * curator() is the zero address; an address the registry does not know is shown as the address.
 */
export function curatorOf(
  chainId: number,
  meta: Pick<VaultMeta, 'curatorAddress' | 'owner'>,
): { curator: MorphoVault['curator']; address: string | null; known: boolean } {
  const c = meta.curatorAddress && meta.curatorAddress !== ZERO ? meta.curatorAddress : meta.owner;
  const hit = c ? morphoCuratorByAddress(chainId, c) : null;
  if (hit)
    return { curator: { id: hit.id, name: hit.name, imageUrl: null }, address: c, known: true };
  return {
    curator: { id: c ?? 'unknown', name: c ?? 'Unknown', imageUrl: null },
    address: c,
    known: false,
  };
}

/**
 * morpho:vaults, read on-chain. The vault list is MORPHO_LISTED_VAULTS plus the reviewed
 * MORPHO_SEED_VAULTS; name, symbol, asset and its metadata, curator / owner / guardian, fees and
 * fee recipients, timelock (V2: the longest timelock of its curator functions) are vault and ERC-20
 * reads; the curator name is the registry's for that address (morphoCuratorByAddress); createdAt
 * is the block time of the factory's Create event (morpho:discovery); totals, share price,
 * allocations with caps and withdrawable are MetaMorpho / Vault V2 and Morpho Blue reads. The
 * previous row supplies the daily share-price and TVL series (which reach back into the Read API
 * history), asset USD prices it dated (repriced from Chainlink or CoinGecko when newer), and block
 * times already read.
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
    if ((await this.snapshotAgeMs(MORPHO_VAULTS_SOURCE)) < this.intervalMs - 60_000) return;
    const latest = async (source: string) =>
      (
        await this.db
          .select({ payload: apiSnapshots.payload })
          .from(apiSnapshots)
          .where(eq(apiSnapshots.source, source))
          .orderBy(desc(apiSnapshots.fetchedAt))
          .limit(1)
      )[0]?.payload;
    const prevRow = await latest(MORPHO_VAULTS_SOURCE);
    const disc = await latest(MORPHO_DISCOVERY_SOURCE);
    const snapshot = await this.collect(
      prevRow ? morphoVaultsSnapshotSchema.parse(prevRow) : null,
      disc ? morphoDiscoverySnapshotSchema.parse(disc) : null,
      Date.now(),
      await loadFallbackPrices(this.db),
    );
    await this.db
      .insert(apiSnapshots)
      .values({ source: MORPHO_VAULTS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      { pipeline: this.name, ...snapshot.onchain, onchainAt: snapshot.onchainAt },
      'on-chain snapshot stored',
    );
  }

  /**
   * Read every listed vault: metadata first, then amounts. A vault whose metadata cannot be read
   * keeps its previous entry; one never seen before is left out. Touches no database.
   */
  async collect(
    prev: MorphoVaultsSnapshot | null,
    discovery: MorphoDiscoverySnapshot | null,
    nowMs = Date.now(),
    prices: ReadonlyMap<string, FallbackPrice> = new Map(),
  ): Promise<MorphoVaultsSnapshot> {
    const keyOf = (chainId: number, address: string) => `${chainId}:${address.toLowerCase()}`;
    const prevByKey = new Map((prev?.vaults ?? []).map((v) => [keyOf(v.chainId, v.address), v]));
    const blockTimes: Record<string, number> = { ...prev?.blockTimes };
    const listed = [
      ...new Map(
        [...MORPHO_LISTED_VAULTS, ...MORPHO_SEED_VAULTS]
          .filter((v) => MORPHO_BLUE_ADDRESS[v.chainId] && this.pools.has(v.chainId))
          .map((v) => [keyOf(v.chainId, v.address), v]),
      ).values(),
    ];

    // 1. Metadata, then the vault entries the amount reads start from.
    const meta = new Map<string, VaultMeta>();
    // Two passes, as for the amounts: a throttled batch leaves its vaults for the second.
    for (let pass = 0; pass < 2; pass++) {
      const missing = listed.filter((v) => !meta.has(keyOf(v.chainId, v.address)));
      if (!missing.length) break;
      if (pass > 0) await Bun.sleep(RETRY_PAUSE_MS);
      for (const [chainId, list] of Map.groupBy(missing, (v) => v.chainId)) {
        try {
          for (const [k, m] of await this.readMeta(chainId, list)) meta.set(k, m);
        } catch (err) {
          this.logger.warn(
            { chainId, pass, err: String(err).slice(0, 200) },
            'vault metadata failed',
          );
        }
      }
    }
    const noMeta = listed.filter((v) => !meta.has(keyOf(v.chainId, v.address)));
    if (noMeta.length)
      this.logger.warn(
        { vaults: noMeta.map((v) => `${v.chainId}:${v.address}`).slice(0, 20), n: noMeta.length },
        'vault metadata not read: previous entry carried, or vault left out',
      );
    // createdAt: block time of the factory's Create event for the vault.
    const createdBlock = new Map<string, { chainId: number; block: number }>();
    for (const v of listed) {
      const d = discovery?.chains[String(v.chainId)]?.vaults[v.address.toLowerCase()];
      if (d) createdBlock.set(keyOf(v.chainId, v.address), { chainId: v.chainId, block: d[3] });
    }
    await this.readBlockTimes([...createdBlock.values()], blockTimes);

    let unknownCurator = 0;
    let carried = 0;
    const bases: MorphoVault[] = [];
    for (const v of listed) {
      const k = keyOf(v.chainId, v.address);
      const m = meta.get(k);
      const before = prevByKey.get(k);
      if (!m) {
        if (before) {
          bases.push(before);
          carried++;
        }
        continue;
      }
      const c = curatorOf(v.chainId, m);
      if (!c.known) unknownCurator++;
      const cb = createdBlock.get(k);
      const t = cb ? blockTimes[`${cb.chainId}:${cb.block}`] : undefined;
      const sameAsset = before?.asset.address.toLowerCase() === m.asset.address;
      bases.push({
        chainId: v.chainId,
        address: v.address.toLowerCase(),
        version: v.version,
        name: m.name,
        symbol: m.symbol,
        asset: {
          ...m.asset,
          priceUsd: sameAsset ? before!.asset.priceUsd : null,
          ...(sameAsset && before!.asset.priceSource
            ? { priceSource: before!.asset.priceSource }
            : {}),
          ...(sameAsset && before!.asset.priceAt ? { priceAt: before!.asset.priceAt } : {}),
        },
        curator: c.curator,
        totalAssets: before?.totalAssets ?? 0,
        tvlUsd: before?.tvlUsd ?? null,
        withdrawableAssets: before?.withdrawableAssets ?? null,
        sharePrice: before?.sharePrice ?? null,
        performanceFee: m.performanceFee,
        managementFee: m.managementFee,
        timelockSeconds: m.timelockSeconds,
        apy: before?.apy ?? { d1: null, d7: null, d30: null, d90: null },
        history: before?.history ?? [],
        tvlHistory: before?.tvlHistory ?? [],
        // Our previous on-chain allocations: market ids for adapters that do not list them, caps
        // and symbols where a read fails.
        allocations: before?.allocations ?? [],
        createdAt: t !== undefined ? t * 1000 : (before?.createdAt ?? null),
        roles: {
          curator: c.address,
          owner: m.owner,
          guardian: m.guardian,
          feeRecipient: m.feeRecipient,
          managementFeeRecipient: m.managementFeeRecipient,
        },
      });
    }

    // 2. Amounts.
    const baseFetchedAt = prev?.baseFetchedAt ?? prev?.fetchedAt ?? new Date(nowMs).toISOString();
    const repriced = repriceAssets(bases, prices, baseFetchedAt);
    const byChain = new Map<number, Vault[]>();
    for (const b of repriced.vaults) {
      const list = byChain.get(b.chainId) ?? [];
      list.push({
        base: b,
        key: keyOf(b.chainId, b.address),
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
          this.logger.warn({ chainId, pass, err: String(err).slice(0, 200) }, 'chain read failed');
        }
      }
    }

    let refreshed = 0;
    const vaults = repriced.vaults.flatMap((b) => {
      const read = reads.get(keyOf(b.chainId, b.address));
      if (read) {
        refreshed++;
        return [applyOnchain(b, read, nowMs, { v2: b.version === 'v2' })];
      }
      // Amounts not read: the previous entry's amounts with today's metadata, or nothing for a
      // vault never read before (zero totals would read as an empty vault).
      return prevByKey.has(keyOf(b.chainId, b.address)) ? [b] : [];
    });
    if (refreshed < listed.length * MIN_REFRESHED)
      throw new Error(`morpho on-chain: only ${refreshed}/${listed.length} vaults read`);

    // Factory vaults whose curator the registry knows but that are not listed: reported only.
    const unlisted = await this.countUnlisted(
      discovery,
      new Set(listed.map((v) => keyOf(v.chainId, v.address))),
    );

    const apiPriced = vaults.some((v) => v.asset.priceUsd !== null && !v.asset.priceSource);
    const snapshot: MorphoVaultsSnapshot = {
      fetchedAt: new Date(nowMs).toISOString(),
      vaults,
      skipped: { unverifiedCurator: 0, failed: listed.length - vaults.length },
      origin: 'onchain',
      onchainAt: new Date(nowMs).toISOString(),
      // Kept while an asset price the Read API dated, or a vault whose metadata could not be read
      // (carried from a row without on-chain metadata), still comes from that row.
      ...(apiPriced || carried > 0 ? { baseFetchedAt } : {}),
      priceAsOf: repriced.priceAsOf,
      apyMethod: APY_METHOD,
      metadataOnchain: true,
      blockTimes,
      onchain: {
        refreshed,
        kept: carried + (vaults.length - refreshed),
        unknownCurator,
        ...(unlisted === null ? {} : { unlisted }),
      },
    };
    return morphoVaultsSnapshotSchema.parse(snapshot);
  }

  /** Name, symbol, asset (and its symbol and decimals), roles, fees and timelock of each vault. */
  async readMeta(
    chainId: number,
    list: readonly { address: string; version: 'v1' | 'v2' }[],
  ): Promise<Map<string, VaultMeta>> {
    const fn = (address: string, functionName: string, args: unknown[] = []) =>
      ({ address, abi: META_ABI as Abi, functionName, args }) as Omit<Req, 'key'>;
    const V1 = [
      'name',
      'symbol',
      'asset',
      'curator',
      'owner',
      'guardian',
      'fee',
      'feeRecipient',
      'timelock',
    ];
    const V2 = [
      'name',
      'symbol',
      'asset',
      'curator',
      'owner',
      'performanceFee',
      'managementFee',
      'performanceFeeRecipient',
      'managementFeeRecipient',
    ];
    const items = list.flatMap((v) => [
      ...(v.version === 'v1' ? V1 : V2).map((f) => ({ key: v.address, call: fn(v.address, f) })),
      ...(v.version === 'v2'
        ? V2_TIMELOCK_SELECTORS.map((sel) => ({
            key: v.address,
            call: fn(v.address, 'timelock', [sel]),
          }))
        : []),
    ]);
    const res = await this.multicall(
      chainId,
      items.map((i) => ({ key: i.key, ...i.call })) as Req[],
    );
    const by = new Map<string, Res[]>();
    items.forEach((it, n) => (by.get(it.key) ?? by.set(it.key, []).get(it.key)!).push(res[n]!));
    const assets = [...new Set(list.flatMap((v) => addrOf(by.get(v.address)![2]) ?? []))];
    const ar = await this.multicall(
      chainId,
      assets.flatMap((a) => [
        { key: a, address: a, abi: ERC20_ABI as Abi, functionName: 'symbol' },
        { key: a, address: a, abi: ERC20_ABI as Abi, functionName: 'decimals' },
      ]) as Req[],
    );
    const assetMeta = new Map(
      assets.map((a, i) => [a, { symbol: strOf(ar[2 * i]), decimals: ar[2 * i + 1] }]),
    );
    const out = new Map<string, VaultMeta>();
    for (const v of list) {
      const r = by.get(v.address)!;
      const [name, symbol, asset, curator, owner] = r;
      const a = addrOf(asset);
      const am = a ? assetMeta.get(a) : undefined;
      if (strOf(name) === null || strOf(symbol) === null || !a || am?.symbol == null) continue;
      if (am.decimals?.status !== 'success') continue;
      const wad = (x: Res | undefined) => {
        const b = bigOf(x);
        return b === null ? null : Number(b) / WAD;
      };
      const common = {
        name: strOf(name)!,
        symbol: strOf(symbol)!,
        asset: { address: a, symbol: am.symbol, decimals: Number(am.decimals.result) },
        curatorAddress: addrOf(curator),
        owner: addrOf(owner),
      };
      if (v.version === 'v1') {
        const [, , , , , guardian, fee, feeRecipient, timelock] = r;
        const tl = bigOf(timelock);
        if (bigOf(fee) === null || tl === null) continue;
        out.set(`${chainId}:${v.address.toLowerCase()}`, {
          ...common,
          guardian: addrOf(guardian),
          performanceFee: wad(fee),
          managementFee: null,
          feeRecipient: addrOf(feeRecipient),
          managementFeeRecipient: null,
          timelockSeconds: Number(tl),
        });
      } else {
        const [, , , , , pf, mf, pfr, mfr, ...tls] = r;
        const locks = tls.map(bigOf);
        if (bigOf(pf) === null || bigOf(mf) === null || locks.some((x) => x === null)) continue;
        out.set(`${chainId}:${v.address.toLowerCase()}`, {
          ...common,
          guardian: null,
          performanceFee: wad(pf),
          // Per second, as Vault V2 stores it (and as the Read API gave it).
          managementFee: wad(mf),
          feeRecipient: addrOf(pfr),
          managementFeeRecipient: addrOf(mfr),
          timelockSeconds: Number(locks.reduce((x, y) => (y! > x! ? y : x), 0n)),
        });
      }
    }
    return out;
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
   * Factory vaults (morpho:discovery) not on the list whose curator, or owner when there is no
   * curator, is a registry curator address. Null while any chain's scan is incomplete.
   */
  async countUnlisted(
    discovery: MorphoDiscoverySnapshot | null,
    listed: ReadonlySet<string>,
  ): Promise<number | null> {
    if (!discovery) return null;
    let n = 0;
    for (const [id, d] of Object.entries(discovery.chains)) {
      const chainId = Number(id);
      if (!this.pools.has(chainId)) continue;
      if (!discoveryComplete(d, 100_000)) return null;
      const cand = Object.keys(d.vaults).filter((a) => !listed.has(`${chainId}:${a}`));
      if (!cand.length) continue;
      const res = await this.multicall(
        chainId,
        cand.flatMap((a) => [
          { key: a, address: a, abi: META_ABI as Abi, functionName: 'curator' },
          { key: a, address: a, abi: META_ABI as Abi, functionName: 'owner' },
        ]) as Req[],
      );
      cand.forEach((_, i) => {
        if (
          curatorOf(chainId, { curatorAddress: addrOf(res[2 * i]), owner: addrOf(res[2 * i + 1]) })
            .known
        )
          n++;
      });
    }
    return n;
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
    // V2 supply caps: the vault's absoluteCap of the market's id as its adapter hashes it (the
    // last of the adapter's ids(marketParams), the "this/marketParams" id).
    const capIdCalls: { key: string; call: Omit<Req, 'key'> }[] = [];
    for (const v of vaults) {
      if (!ok.has(v.key) || !v.v2) continue;
      adapterOf.get(v.key)!.forEach((ad, i) => {
        const adapter = detail.get(v.key)!.entries[i]!;
        for (const id of ad.ids) {
          const p = markets.get(id)?.params;
          if (!p) continue;
          capIdCalls.push({
            key: `${v.key}|${adapter}|${id}`,
            call: fn(adapter, ADAPTER_IDS_ABI as Abi, 'ids', [
              { loanToken: p[0], collateralToken: p[1], oracle: p[2], irm: p[3], lltv: p[4] },
            ]),
          });
        }
      });
    }
    const capIds = await run(capIdCalls);
    const capCalls: { key: string; call: Omit<Req, 'key'> }[] = [];
    for (const c of capIdCalls) {
      const r = capIds.get(c.key)?.[0];
      const ids = r?.status === 'success' ? (r.result as readonly string[]) : [];
      const [vkey, , id] = c.key.split('|') as [string, string, string];
      const v = vaults.find((x) => x.key === vkey)!;
      if (ids.length)
        capCalls.push({
          key: `${vkey}|${id}`,
          call: fn(v.base.address, META_ABI as Abi, 'absoluteCap', [ids[ids.length - 1]]),
        });
    }
    const v2caps = await run(capCalls);
    const accrued = new Map<string, MarketState>();
    for (const [id, { m }] of markets) {
      const rate = bigOf(rates.get(id)?.[0]);
      // An accruing market whose IRM read failed is not trustworthy: leave it out (fails its vaults).
      if (m.totalBorrowAssets > 0n && nowSec > m.lastUpdate && rates.has(id) && rate === null)
        continue;
      accrued.set(id, accrueMarket(m, rate, nowSec));
    }
    // Loan and collateral symbols of every market a vault is in.
    const symbolFor = new Map<string, string | null>();
    const need = new Set<string>();
    for (const v of vaults)
      for (const h of holders.get(v.key) ?? [])
        for (const id of h.ids)
          for (const t of (markets.get(id)?.params ?? []).slice(0, 2)) {
            const a = String(t).toLowerCase();
            if (a !== ZERO) need.add(a);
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
        const cfg = (v.v2 ? v2caps : caps).get(`${v.key}|${id}`)?.[0];
        const cap =
          cfg?.status !== 'success'
            ? null
            : v.v2
              ? (cfg.result as bigint)
              : (cfg.result as readonly [bigint])[0];
        positions.push({
          marketId: id,
          supply,
          liquidity: marketLiquidity(mkt),
          cap,
          loanToken: params[0]!,
          loanSymbol: symbolFor.get(params[0]!.toLowerCase()) ?? null,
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
