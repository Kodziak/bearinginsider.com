import {
  ACCOUNTABLE_VAULTS_SOURCE,
  accountableListSchema,
  accountableOnchain,
  accountableVaultsSnapshotSchema,
  units,
  type AccountableLoan,
  type AccountableOnchain,
  type AccountableVaultsSnapshot,
  type FallbackPrice,
  type LagoonDailyPrice,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { and, desc, eq, sql } from 'drizzle-orm';
import { parseAbi } from 'viem';
import type { RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';
import { loadFallbackPrices } from './morpho-prices';
import { multicallAt } from './onchain-vaults';

/**
 * Hourly contract reads of every listed Accountable vault (source accountable:vaults).
 *
 * The vault list is the newest Accountable API snapshot already in the database (accountable-api
 * fetches it; this pipeline makes no HTTP request): its factories are not verified, and which loans
 * are public is only in the API. Per chain, at the finalized block, two multicalls on the share
 * contracts (supply, decimals, asset, convertToAssets, idle cash, reserved liquidity, queued
 * shares; then the asset's symbol and decimals), about 30 sub-calls in all. The 7- and 30-day
 * windows start from the daily share price evm-state stores in state_samples (one query, no
 * archive calls here). A vault whose reads fail is left out; the web then keeps the API figures.
 */
const HOUR = 3_600_000;

const sharesAbi = parseAbi([
  'function decimals() view returns (uint8)',
  'function asset() view returns (address)',
  'function totalSupply() view returns (uint256)',
  'function totalAssets() view returns (uint256)',
  'function convertToAssets(uint256 shares) view returns (uint256)',
  'function reservedLiquidity() view returns (uint256)',
  'function totalQueuedShares() view returns (uint256)',
]);
const erc20Abi = parseAbi([
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
]);

type Res = { status: 'success'; result: unknown } | { status: 'failure'; error: unknown };
const ok = <T>(r: Res | undefined): T | null =>
  r && r.status === 'success' ? (r.result as T) : null;

/** A listed vault with a share contract, from the API list. */
export interface AccountableTarget {
  id: number;
  chainId: number;
  shares: `0x${string}`;
}

/** Public vaults of the API list on the chains we read, with their share contract. */
export function accountableTargets(
  items: readonly AccountableLoan[],
  chains: ReadonlySet<number>,
): AccountableTarget[] {
  return items
    .filter((l) => chains.has(l.chain_id) && l.shares_address)
    .filter((l) => (l as { visible?: boolean | null }).visible !== false)
    .map((l) => ({ id: l.id, chainId: l.chain_id, shares: l.shares_address as `0x${string}` }));
}

export class AccountableVaultsPipeline extends Pipeline {
  readonly name = 'accountable-vaults';
  readonly intervalMs = 5 * 60_000;

  constructor(
    deps: PipelineDeps,
    private readonly pools: Map<number, RpcPool>,
  ) {
    super(deps);
  }

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs(ACCOUNTABLE_VAULTS_SOURCE)) < HOUR - 5 * 60_000) return;
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload, fetchedAt: apiSnapshots.fetchedAt })
      .from(apiSnapshots)
      .where(and(eq(apiSnapshots.source, 'accountable'), eq(apiSnapshots.status, 200)))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const parsed = accountableListSchema.safeParse(row?.payload);
    if (!row || !parsed.success) throw new Error('accountable-vaults: no parsable API list');
    const targets = accountableTargets(parsed.data.items, new Set(this.pools.keys()));
    const [prices, history] = await Promise.all([
      loadFallbackPrices(this.db),
      loadAccountableHistory(this.db),
    ]);
    const snapshot = await collectAccountable(
      targets,
      new Date(row.fetchedAt).toISOString(),
      this.pools,
      prices,
      history,
      (msg) => this.logger.warn({ pipeline: this.name }, msg),
    );
    await this.db
      .insert(apiSnapshots)
      .values({ source: ACCOUNTABLE_VAULTS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      { pipeline: this.name, listed: targets.length, read: snapshot.items.length },
      'snapshot stored',
    );
  }
}

/** Reads every target, chain by chain; a chain that fails is logged and left out. */
export async function collectAccountable(
  targets: readonly AccountableTarget[],
  apiFetchedAt: string,
  pools: ReadonlyMap<number, RpcPool>,
  prices: ReadonlyMap<string, FallbackPrice>,
  history: ReadonlyMap<string, RawDailyPrice[]>,
  warn: (msg: string) => void,
): Promise<AccountableVaultsSnapshot> {
  const chains: AccountableVaultsSnapshot['chains'] = [];
  const items: AccountableOnchain[] = [];
  await Promise.all(
    [...Map.groupBy(targets, (t) => t.chainId)].map(async ([chainId, list]) => {
      const pool = pools.get(chainId);
      if (!pool) return;
      try {
        const r = await readAccountableChain(pool, list, prices, history);
        chains.push(r.chain);
        items.push(...r.items);
        if (r.failed.length)
          warn(`accountable: reads failed on ${chainId}: ${r.failed.join(', ')}`);
      } catch (err) {
        warn(`accountable: chain ${chainId} failed: ${String(err).slice(0, 200)}`);
      }
    }),
  );
  const parsed = accountableVaultsSnapshotSchema.safeParse({
    fetchedAt: new Date().toISOString(),
    apiFetchedAt,
    chains: chains.toSorted((a, b) => a.chainId - b.chainId),
    items: items.toSorted((a, b) => a.id - b.id),
  });
  if (!parsed.success)
    throw new Error(
      `accountable: snapshot failed validation: ${JSON.stringify(parsed.error.issues.slice(0, 3))}`,
    );
  return parsed.data;
}

/** Share-contract reads of one chain's vaults at its finalized block. */
export async function readAccountableChain(
  pool: RpcPool,
  list: readonly AccountableTarget[],
  prices: ReadonlyMap<string, FallbackPrice>,
  history: ReadonlyMap<string, RawDailyPrice[]>,
): Promise<{
  chain: { chainId: number; blockNumber: number; blockTime: number };
  items: AccountableOnchain[];
  failed: number[];
}> {
  const chainId = pool.chainId;
  const head = await pool.call('any', (c) => c.getBlock({ blockTag: 'finalized' }));
  const block = head.number;
  const blockTime = Number(head.timestamp);
  const key = (t: AccountableTarget) => String(t.id);
  const call = (address: `0x${string}`, functionName: string) => ({
    address,
    abi: sharesAbi,
    functionName,
  });

  const first = await multicallAt(
    pool,
    block,
    new Map(
      list.map((t) => [
        key(t),
        {
          decimals: call(t.shares, 'decimals'),
          asset: call(t.shares, 'asset'),
          totalSupply: call(t.shares, 'totalSupply'),
          totalAssets: call(t.shares, 'totalAssets'),
          reservedLiquidity: call(t.shares, 'reservedLiquidity'),
          totalQueuedShares: call(t.shares, 'totalQueuedShares'),
        },
      ]),
    ) as never,
  );
  const second = new Map<string, Record<string, unknown>>();
  for (const t of list) {
    const r = first.get(key(t)) as Record<string, Res> | undefined;
    const dec = ok<number>(r?.decimals);
    const asset = ok<`0x${string}`>(r?.asset);
    if (dec === null || !asset) continue;
    second.set(key(t), {
      price: {
        address: t.shares,
        abi: sharesAbi,
        functionName: 'convertToAssets',
        args: [10n ** BigInt(dec)],
      },
      symbol: { address: asset, abi: erc20Abi, functionName: 'symbol' },
      assetDecimals: { address: asset, abi: erc20Abi, functionName: 'decimals' },
    });
  }
  const res2 = second.size ? await multicallAt(pool, block, second as never) : new Map();

  const items: AccountableOnchain[] = [];
  const failed: number[] = [];
  for (const t of list) {
    const r1 = first.get(key(t)) as Record<string, Res> | undefined;
    const r2 = res2.get(key(t)) as Record<string, Res> | undefined;
    const dec = ok<number>(r1?.decimals);
    const asset = ok<string>(r1?.asset);
    const supply = ok<bigint>(r1?.totalSupply);
    const priceRaw = ok<bigint>(r2?.price);
    const assetDec = ok<number>(r2?.assetDecimals);
    if (dec === null || !asset || supply === null || priceRaw === null || assetDec === null) {
      failed.push(t.id);
      continue;
    }
    const opt = (v: bigint | null, d: number) => (v === null ? null : units(v, d));
    const p = prices.get(`${chainId}:${asset.toLowerCase()}`);
    items.push(
      accountableOnchain({
        id: t.id,
        chainId,
        shares: t.shares.toLowerCase(),
        blockNumber: Number(block),
        blockTime,
        decimals: Number(dec),
        asset: {
          address: asset.toLowerCase(),
          symbol: ok<string>(r2?.symbol),
          decimals: Number(assetDec),
        },
        totalSupply: units(supply, Number(dec)),
        sharePrice: units(priceRaw, Number(assetDec)),
        idleAssets: opt(ok<bigint>(r1?.totalAssets), Number(assetDec)),
        reservedLiquidity: opt(ok<bigint>(r1?.reservedLiquidity), Number(assetDec)),
        queuedShares: opt(ok<bigint>(r1?.totalQueuedShares), Number(dec)),
        price: p ? { usd: p.price, source: p.source } : null,
        history: scaleHistory(
          history.get(`${chainId}:${t.shares.toLowerCase()}`),
          Number(assetDec),
        ),
      }),
    );
  }
  return { chain: { chainId, blockNumber: Number(block), blockTime }, items, failed };
}

/** A daily share price as stored: convertToAssets(10^decimals), raw asset units. */
export interface RawDailyPrice {
  day: string;
  raw: string;
}

/**
 * Daily share prices of every Accountable share contract over the last 40 days (state_samples,
 * written by evm-state at 00:00 UTC), on days with shares outstanding, by `${chainId}:${address}`.
 */
export async function loadAccountableHistory(
  db: PipelineDeps['db'],
): Promise<Map<string, RawDailyPrice[]>> {
  const rows = (await db.execute(sql`
    select chain_id, address, hour::date::text as day, share_price::text as share_price
    from state_samples
    where share_price is not null and total_supply > 0 and hour >= current_date - 40
    order by hour`)) as unknown as {
    chain_id: number;
    address: string;
    day: string;
    share_price: string;
  }[];
  const out = new Map<string, RawDailyPrice[]>();
  for (const r of rows) {
    const k = `${r.chain_id}:${r.address.toLowerCase()}`;
    const list = out.get(k) ?? [];
    list.push({ day: r.day, raw: r.share_price });
    out.set(k, list);
  }
  return out;
}

/** Raw daily prices in asset units. */
export function scaleHistory(
  list: readonly RawDailyPrice[] | undefined,
  assetDecimals: number,
): LagoonDailyPrice[] {
  return (list ?? [])
    .map((p) => ({ day: p.day, sharePrice: units(BigInt(p.raw), assetDecimals) }))
    .filter((p) => p.sharePrice > 0);
}
