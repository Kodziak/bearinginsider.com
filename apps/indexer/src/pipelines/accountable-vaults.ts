import {
  ACCOUNTABLE_DISCOVERY,
  ACCOUNTABLE_DISCOVERY_SOURCE,
  ACCOUNTABLE_RATE_UNIT,
  ACCOUNTABLE_VAULTS_SOURCE,
  LOAN_STRUCT_FIELDS,
  accountableListSchema,
  accountableOnchain,
  accountableTerms,
  accountableVaultsSnapshotSchema,
  DISCOVERY_SLACK_BLOCKS,
  discoveredVaults,
  discoveryDone,
  discoverySnapshotSchema,
  units,
  type AccountableLoan,
  type AccountableOnchain,
  type AccountableVaultsSnapshot,
  type DiscoverySnapshot,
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
 * Hourly contract reads of every Accountable vault on the chains we read (source
 * accountable:vaults).
 *
 * The list is the share vaults Accountable's factories created (accountable:discovery) once a
 * chain's scan reached its head; until then, the newest Accountable API snapshot's vaults (fetched
 * by accountable-api; this pipeline makes no HTTP request). The API snapshot still gives each vault
 * its Accountable id, which joins the API-only facts (name, borrower, visibility, rewards).
 *
 * Per chain, at the finalized block, three rounds of multicalls, 25 vaults per call: the share
 * vaults (supply, decimals, asset, idle cash, reserved liquidity, queued shares, strategy,
 * permission level, transferability); then the share price, the asset's symbol and decimals and
 * the loan (vault, FeeManager, loan() terms, paused, state); then the loan's fee rates on its
 * FeeManager. A discovered vault with no shares that the API does not list is read in the first
 * round only and left out. The 7- and 30-day windows start from the daily share price evm-state
 * stores in state_samples (one query, no archive calls here). A vault whose reads fail is left out;
 * the web then keeps the API figures.
 */
const HOUR = 3_600_000;
const VAULTS_PER_CALL = 25;

const sharesAbi = parseAbi([
  'function decimals() view returns (uint8)',
  'function asset() view returns (address)',
  'function totalSupply() view returns (uint256)',
  'function totalAssets() view returns (uint256)',
  'function convertToAssets(uint256 shares) view returns (uint256)',
  'function reservedLiquidity() view returns (uint256)',
  'function totalQueuedShares() view returns (uint256)',
  'function strategy() view returns (address)',
  'function permissionLevel() view returns (uint8)',
  'function transferableShares() view returns (bool)',
]);
const erc20Abi = parseAbi([
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
]);
const struct = LOAN_STRUCT_FIELDS.map((f) => `uint256 ${f}`).join(', ');
/** Getters of the verified loan implementations (AccountableOpenTerm, EarlyExitOpenTerm, AccountableYield, AccountableCollateralFixedTerm). */
const loanAbi = parseAbi([
  `function loan() view returns ((${struct}) terms)`,
  'function vault() view returns (address)',
  'function feeManager() view returns (address)',
  'function paused() view returns (bool)',
  'function loanState() view returns (uint8)',
]);
/** FeeManager getters (implementation not verified: signature-database names of its selectors). */
const feeAbi = parseAbi([
  'function performanceFee(address loan) view returns (uint256)',
  'function managementFee(address loan) view returns (uint256)',
  'function establishmentFee(address loan) view returns (uint256)',
]);

type Res = { status: 'success'; result: unknown } | { status: 'failure'; error: unknown };
const ok = <T>(r: Res | undefined): T | null =>
  r && r.status === 'success' ? (r.result as T) : null;
const lower = (a: string) => a.toLowerCase();
const ZERO = '0x0000000000000000000000000000000000000000';

/** A vault to read: its share contract and, when Accountable's API lists it, its id. */
export interface AccountableTarget {
  id: number | null;
  chainId: number;
  shares: `0x${string}`;
}

/** Every vault of the API list (public and private) on the chains we read, with its share contract. */
export function accountableTargets(
  items: readonly AccountableLoan[],
  chains: ReadonlySet<number>,
): AccountableTarget[] {
  return items
    .filter((l) => chains.has(l.chain_id) && l.shares_address)
    .map((l) => ({ id: l.id, chainId: l.chain_id, shares: l.shares_address as `0x${string}` }));
}

/**
 * The vaults to read per chain: the discovered ones where the scan reached the head (with the API
 * id where the API lists the vault), else the API list's. Also says where each list came from.
 */
export function accountableReadList(
  api: readonly AccountableLoan[],
  discovery: DiscoverySnapshot | null,
  chains: ReadonlySet<number>,
): { targets: AccountableTarget[]; lists: NonNullable<AccountableVaultsSnapshot['lists']> } {
  const fromApi = accountableTargets(api, chains);
  const idOf = new Map(fromApi.map((t) => [`${t.chainId}:${lower(t.shares)}`, t.id]));
  const targets: AccountableTarget[] = [];
  const lists: NonNullable<AccountableVaultsSnapshot['lists']> = [];
  for (const chainId of [...chains].toSorted((a, b) => a - b)) {
    const state = discovery?.chains[String(chainId)];
    const found = discoveredVaults(ACCOUNTABLE_DISCOVERY, chainId, state);
    if (discoveryDone(state, DISCOVERY_SLACK_BLOCKS)) {
      const mine = [...found.keys()].map((a) => ({
        id: idOf.get(`${chainId}:${a}`) ?? null,
        chainId,
        shares: a as `0x${string}`,
      }));
      targets.push(...mine);
      lists.push({ chainId, source: 'factory-logs', discovered: found.size, read: mine.length });
    } else {
      const mine = fromApi.filter((t) => t.chainId === chainId);
      if (mine.length === 0 && !ACCOUNTABLE_DISCOVERY.chains[chainId]) continue;
      targets.push(...mine);
      lists.push({ chainId, source: 'api', discovered: found.size, read: mine.length });
    }
  }
  return { targets, lists };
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
    const [disc] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, ACCOUNTABLE_DISCOVERY_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const discParsed = discoverySnapshotSchema.safeParse(disc?.payload);
    const { targets, lists } = accountableReadList(
      [...parsed.data.items, ...parsed.data.private_items],
      discParsed.success ? discParsed.data : null,
      new Set(this.pools.keys()),
    );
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
      lists,
    );
    await this.db
      .insert(apiSnapshots)
      .values({ source: ACCOUNTABLE_VAULTS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      { pipeline: this.name, lists, read: snapshot.items.length },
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
  lists?: AccountableVaultsSnapshot['lists'],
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
    items: items.toSorted(
      (a, b) => (a.id ?? Infinity) - (b.id ?? Infinity) || (a.shares < b.shares ? -1 : 1),
    ),
    ...(lists ? { lists } : {}),
  });
  if (!parsed.success)
    throw new Error(
      `accountable: snapshot failed validation: ${JSON.stringify(parsed.error.issues.slice(0, 3))}`,
    );
  return parsed.data;
}

type Call = {
  address: `0x${string}`;
  abi: readonly unknown[];
  functionName: string;
  args?: readonly unknown[];
};

/** multicallAt over chunks of VAULTS_PER_CALL keys. */
async function chunked(
  pool: RpcPool,
  block: bigint,
  calls: Map<string, Record<string, Call>>,
): Promise<Map<string, Record<string, Res>>> {
  const out = new Map<string, Record<string, Res>>();
  const all = [...calls];
  for (let i = 0; i < all.length; i += VAULTS_PER_CALL) {
    const part = new Map(all.slice(i, i + VAULTS_PER_CALL));
    for (const [k, v] of await multicallAt(pool, block, part as never)) out.set(k, v as never);
  }
  return out;
}

/** Share-vault and loan reads of one chain's vaults at its finalized block. */
export async function readAccountableChain(
  pool: RpcPool,
  list: readonly AccountableTarget[],
  prices: ReadonlyMap<string, FallbackPrice>,
  history: ReadonlyMap<string, RawDailyPrice[]>,
): Promise<{
  chain: { chainId: number; blockNumber: number; blockTime: number };
  items: AccountableOnchain[];
  failed: string[];
}> {
  const chainId = pool.chainId;
  const head = await pool.call('any', (c) => c.getBlock({ blockTag: 'finalized' }));
  const block = head.number;
  const blockTime = Number(head.timestamp);
  const key = (t: AccountableTarget) => lower(t.shares);
  const call = (address: `0x${string}`, functionName: string): Call => ({
    address,
    abi: sharesAbi,
    functionName,
  });

  const first = await chunked(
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
          strategy: call(t.shares, 'strategy'),
          permissionLevel: call(t.shares, 'permissionLevel'),
          transferable: call(t.shares, 'transferableShares'),
        },
      ]),
    ),
  );
  // A discovered vault no API lists and with no shares is a test or an unused deployment.
  const kept = list.filter((t) => {
    const supply = ok<bigint>(first.get(key(t))?.totalSupply);
    return t.id !== null || (supply !== null && supply > 0n);
  });
  const second = new Map<string, Record<string, Call>>();
  for (const t of kept) {
    const r = first.get(key(t));
    const dec = ok<number>(r?.decimals);
    const asset = ok<`0x${string}`>(r?.asset);
    const strategy = ok<`0x${string}`>(r?.strategy);
    if (dec === null || !asset) continue;
    const c: Record<string, Call> = {
      price: { ...call(t.shares, 'convertToAssets'), args: [10n ** BigInt(dec)] },
      symbol: { address: asset, abi: erc20Abi, functionName: 'symbol' },
      assetDecimals: { address: asset, abi: erc20Abi, functionName: 'decimals' },
    };
    if (strategy && strategy !== ZERO) {
      const g = (functionName: string): Call => ({ address: strategy, abi: loanAbi, functionName });
      c.loanVault = g('vault');
      c.feeManager = g('feeManager');
      c.loan = g('loan');
      c.paused = g('paused');
      c.loanState = g('loanState');
    }
    second.set(key(t), c);
  }
  const res2 = second.size ? await chunked(pool, block, second) : new Map();

  // The loan counts only when it names this share vault back.
  const loanOf = (t: AccountableTarget): `0x${string}` | null => {
    const strategy = ok<`0x${string}`>(first.get(key(t))?.strategy);
    const back = ok<string>(res2.get(key(t))?.loanVault);
    return strategy && back && lower(back) === key(t) ? strategy : null;
  };
  const third = new Map<string, Record<string, Call>>();
  for (const t of kept) {
    const loan = loanOf(t);
    const fm = ok<`0x${string}`>(res2.get(key(t))?.feeManager);
    if (!loan || !fm || fm === ZERO) continue;
    const f = (functionName: string): Call => ({
      address: fm,
      abi: feeAbi,
      functionName,
      args: [loan],
    });
    third.set(key(t), {
      performance: f('performanceFee'),
      management: f('managementFee'),
      establishment: f('establishmentFee'),
    });
  }
  const res3 = third.size ? await chunked(pool, block, third) : new Map();

  const items: AccountableOnchain[] = [];
  const failed: string[] = [];
  for (const t of kept) {
    const r1 = first.get(key(t));
    const r2 = res2.get(key(t)) as Record<string, Res> | undefined;
    const r3 = res3.get(key(t)) as Record<string, Res> | undefined;
    const dec = ok<number>(r1?.decimals);
    const asset = ok<string>(r1?.asset);
    const supply = ok<bigint>(r1?.totalSupply);
    const priceRaw = ok<bigint>(r2?.price);
    const assetDec = ok<number>(r2?.assetDecimals);
    if (dec === null || !asset || supply === null || priceRaw === null || assetDec === null) {
      failed.push(t.id === null ? t.shares : String(t.id));
      continue;
    }
    const opt = (v: bigint | null, d: number) => (v === null ? null : units(v, d));
    const rate = (v: bigint | null) => (v === null ? null : Number(v) / ACCOUNTABLE_RATE_UNIT);
    const p = prices.get(`${chainId}:${asset.toLowerCase()}`);
    const loan = loanOf(t);
    const struct = loan ? ok<Record<string, unknown>>(r2?.loan) : null;
    const maxCapacity =
      struct && typeof struct.maxCapacity === 'bigint' ? struct.maxCapacity : null;
    const level = ok<number>(r1?.permissionLevel);
    const state = ok<number>(r2?.loanState);
    items.push(
      accountableOnchain({
        id: t.id,
        chainId,
        shares: key(t),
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
        history: scaleHistory(history.get(`${chainId}:${key(t)}`), Number(assetDec)),
        loan: loan ? lower(loan) : null,
        permissionLevel: level === null ? null : Number(level),
        transferable: ok<boolean>(r1?.transferable),
        fees: r3
          ? {
              performance: rate(ok<bigint>(r3.performance)),
              management: rate(ok<bigint>(r3.management)),
              establishment: rate(ok<bigint>(r3.establishment)),
            }
          : null,
        capacity: maxCapacity === null ? null : units(maxCapacity, Number(assetDec)),
        terms: struct
          ? accountableTerms(struct, Number(assetDec), {
              loanState: state === null ? null : Number(state),
              paused: ok<boolean>(r2?.paused),
            })
          : null,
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
