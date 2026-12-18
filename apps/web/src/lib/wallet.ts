import 'server-only';
import { CHAINS, READ_ONLY_CHAINS, XSTOCK_CHAINS } from '@bearing/chains';
import { emberVaultSlug, nestVaultSlug, type ExitTerm } from '@bearing/core';
import { PRODUCTS } from '@bearing/registry';
import { sql } from 'drizzle-orm';
import { getAave, TYDRO_KEY, type AaveReserveRow } from './aave';
import { oldest } from './as-of';
import {
  denominationOfAsset as denominationOf,
  getUniverse,
  UNALLOCATED_ID,
  type ApySource,
  type VaultSummary,
} from './data';
import { getDb } from './db';
import { EXIT_LABEL, apyMethodOf, type TermsBySlug } from './filters';
import { statedApy, type NetApyMethod } from './house-apy';
import { productLogo } from './logos';
import { tokenLogo } from './token-logo';
import { getMorpho } from './morpho';
import { CALLDATA, decodeAggregate3, encodeAggregate3, MULTICALL3 } from './multicall';
import { getTerms } from './terms';
import { UPSHIFT_SHARE_TOKEN } from './upshift-share-tokens';
import { productKey, type ExposureInput } from './wallet-exposure';

/**
 * Read-only address view: what one EVM address holds in the products BearingInsider tracks.
 *
 * Two sources, both facts:
 *  1. Indexed share tokens (Midas, Accountable, Avant, Atoma): Transfer logs in raw_logs, one query.
 *  2. Morpho, Lagoon and Euler vault shares, Upshift, Nest and Ember share tokens on EVM chains,
 *     savings tokens, Tydro aTokens: not indexed, so one Multicall3 eth_call per chain against a public RPC, time-boxed.
 *     What could not be read (no RPC configured, no answer in time, a share token we cannot
 *     confirm, a non-EVM chain) is listed as not checked, with the reason.
 */

export const ZERO = '0x0000000000000000000000000000000000000000';
const RPC_BUDGET_MS = 5_000;
export const TRANSFERS_PER_PAGE = 25;

export const isEvmAddress = (v: string) => /^0x[0-9a-fA-F]{40}$/.test(v);

export interface WalletPosition {
  key: string;
  /** 'indexed': from Transfer logs. 'on-chain': a balanceOf read just now. */
  source: 'indexed' | 'on-chain';
  name: string;
  /** Product page slug; null for a Tydro supply position. */
  slug: string | null;
  /** Product (or reserve token) mark; null shows initials. */
  logo: string | null;
  provider: VaultSummary['provider'];
  /** Link target: vault page or Tydro reserve page. */
  href: string;
  chainId: number;
  category: string;
  denomination: string;
  curator: string | null;
  balance: number;
  usd: number | null;
  /** Fraction of the token's (or vault's, or reserve's) supply. */
  supplyShare: number | null;
  firstReceived: string | null;
  /** Tokens minted to and burned from the address (indexed products only). */
  minted: number | null;
  burned: number | null;
  /** Tokens received from, and sent to, other addresses (not mints or burns). */
  received: number | null;
  sent: number | null;
  /** The product's stated APY (statedApy: the house 30-day figure, else the reported one). */
  apy: number | null;
  /** How `apy` is measured, for its badge. Null when there is no APY. */
  apyMethod: NetApyMethod | null;
  /** The provider-reported figure and its source, kept for the tooltip. */
  netApy: number | null;
  apySource: ApySource | 'tydro-pool' | null;
  /** Exit terms: a label and the fact it rests on. Null when nothing is on record. */
  exit: { label: string; basis: string | null } | null;
  /** Why `usd` is null, in plain words. Null when it has a value. */
  usdNote: string | null;
  /** How `usd` is derived, one line. */
  valueBasis: string | null;
  /** The oldest input behind `usd` (read time, snapshot or price date), ISO. */
  valueAsOf: string | null;
  /** ISO time of the balanceOf read, for on-chain positions. */
  readAt: string | null;
  /** Share of the product's history still being indexed, when below 1. */
  backfill: number | null;
  /** What the product holds, as fractions of its assets, where the data breaks it down. */
  underlying: ExposureInput['underlying'];
}

export interface WalletTransfer {
  at: string;
  chainId: number;
  txHash: string;
  name: string;
  logo: string | null;
  href: string;
  kind: 'mint' | 'burn' | 'in' | 'out';
  amount: number;
  counterparty: string | null;
  slug: string;
}

/** Why some holdings were not read. */
export type NotCheckedReason = 'timeout' | 'no-rpc' | 'non-evm' | 'token-unknown' | 'call-failed';

export interface NotChecked {
  /** Null for a group spanning chains (Solana, Stellar, Sui products). */
  chainId: number | null;
  /** What was not read, in plain words: "Upshift vaults (3)". */
  what: string;
  reason: NotCheckedReason;
}

export interface WalletView {
  address: string;
  positions: WalletPosition[];
  history: WalletTransfer[];
  /** Total USD of positions that have a price. */
  totalUsd: number;
  /** Oldest valueAsOf among the priced positions: the total is no fresher than this. */
  totalAsOf: string | null;
  /** Positions without a USD value (price unknown or still backfilling). */
  unpriced: number;
  /** Holdings that could not be read, with the reason. */
  notChecked: NotChecked[];
  /** Chains a multicall answered on, for the coverage line. */
  checkedChains: number[];
  heads: Record<number, { finalized: number; at: string }>;
  now: number;
  /** Products this address has transfers in, for the filter. */
  touched: { slug: string; name: string; count: number }[];
  /** Transfer paging: the filter, the page served (1-based), pages in total and rows matching. */
  product: string | null;
  page: number;
  pages: number;
  transferTotal: number;
}

export interface TokenInfo {
  slug: string;
  chainId: number;
  address: string;
  decimals: number;
  summary: VaultSummary;
}

const ROLES: Record<string, string> = {
  midas: 'midas.token',
  accountable: 'accountable.shares',
  avant: 'avant.shares',
  atoma: 'atoma.shares',
};

type Row = Record<string, unknown>;
export async function rows<T extends Row>(query: ReturnType<typeof sql>): Promise<T[]> {
  return (await getDb().execute(query)) as unknown as T[];
}

export function inList(values: string[]): string {
  if (values.length === 0) return `('')`;
  return `(${values.map((v) => `'${v.replace(/[^0-9a-fx]/gi, '')}'`).join(',')})`;
}

/* ---- Multicall3 over JSON-RPC, no client library --------------------------------------- */

/** Calls per aggregate3, the largest batch the public endpoints were measured to accept (xstock-chains.ts). */
const MAX_BATCH = 300;

/**
 * Several eth_calls to Multicall3 in one JSON-RPC batch request: one HTTP request per chain, each
 * aggregate3 at most MAX_BATCH calls. Throws when any of them fails, so the caller tries the next
 * endpoint.
 */
async function rpcBatch(url: string, datas: string[], timeoutMs: number): Promise<string[]> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(
      datas.map((data, id) => ({
        jsonrpc: '2.0',
        id,
        method: 'eth_call',
        params: [{ to: MULTICALL3, data }, 'latest'],
      })),
    ),
    signal: AbortSignal.timeout(timeoutMs),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`rpc ${res.status}`);
  const json = (await res.json()) as { id?: number; result?: string }[] | { error?: unknown };
  if (!Array.isArray(json)) throw new Error('rpc error');
  const byId = new Map(json.map((r) => [r.id, r.result]));
  return datas.map((_, id) => {
    const r = byId.get(id);
    if (typeof r !== 'string' || r === '0x') throw new Error('rpc error');
    return r;
  });
}

/**
 * Public endpoints for a chain: the xStocks list first (measured to answer inside multicall
 * batches), else the indexer's. Empty when we have none configured.
 */
function endpointsFor(chainId: number): string[] {
  const x = (XSTOCK_CHAINS as Record<number, { rpc: string[] } | undefined>)[chainId];
  if (x) return x.rpc;
  const c =
    (CHAINS as Record<number, { rpc: readonly { url: string }[] } | undefined>)[chainId] ??
    READ_ONLY_CHAINS[chainId];
  return c ? c.rpc.map((r) => r.url) : [];
}

/** One request per chain (aggregate3 chunks in one batch); endpoints in order inside one time budget. */
async function readChain(
  chainId: number,
  calls: { target: string; data: string }[],
): Promise<(bigint | null)[] | 'no-rpc' | 'timeout'> {
  const urls = endpointsFor(chainId);
  if (urls.length === 0) return 'no-rpc';
  if (calls.length === 0) return [];
  const chunks: { target: string; data: string }[][] = [];
  for (let i = 0; i < calls.length; i += MAX_BATCH) chunks.push(calls.slice(i, i + MAX_BATCH));
  const datas = chunks.map(encodeAggregate3);
  const deadline = Date.now() + RPC_BUDGET_MS;
  for (const url of urls) {
    const left = deadline - Date.now();
    if (left < 300) break;
    try {
      const results = await rpcBatch(url, datas, Math.min(left, 3_000));
      return results.flatMap((r, i) => decodeAggregate3(r, chunks[i]!.length));
    } catch {
      // next endpoint
    }
  }
  return 'timeout';
}

export const tokenKey = (chainId: number, a: string) => `${chainId}:${a}`;

/** Indexed share tokens (Midas, Accountable, Avant, Atoma): one per deployment contract, with its product. */
export function indexedTokens(bySlug: Map<string, VaultSummary>): TokenInfo[] {
  const tokens: TokenInfo[] = [];
  for (const p of PRODUCTS) {
    const summary = bySlug.get(p.slug);
    if (!summary) continue;
    const role = ROLES[p.provider];
    if (!role) continue;
    for (const d of p.deployments) {
      for (const c of d.contracts) {
        if (c.role !== role) continue;
        tokens.push({
          slug: p.slug,
          chainId: d.chainId,
          address: c.address.toLowerCase(),
          decimals:
            p.provider === 'accountable'
              ? (summary.accountable?.assetDecimals ?? 6)
              : p.provider === 'atoma'
                ? 12
                : 18,
          summary,
        });
      }
    }
  }
  return tokens;
}

/** Circulating tokens per product (all its chains), from the latest daily_supply rows. */
export function supplyTokensBySlug(
  tokens: TokenInfo[],
  supplyRows: { chain_id: number; address: string; supply: string }[],
): Map<string, number> {
  const supplyByToken = new Map(
    supplyRows.map((r) => [tokenKey(r.chain_id, r.address), Number(r.supply)]),
  );
  const out = new Map<string, number>();
  for (const t of tokens) {
    const raw = supplyByToken.get(tokenKey(t.chainId, t.address)) ?? 0;
    out.set(t.slug, (out.get(t.slug) ?? 0) + raw / 10 ** t.decimals);
  }
  return out;
}

/* ---- product facts shared by every position ------------------------------------------- */

const SOLANA = 501;
const NON_EVM_NAME: Record<number, string> = { 501: 'Solana', 148: 'Stellar', 784: 'Sui' };

/** Exit terms of a product as the vault list derives them; null when nothing is on record. */
function exitOf(slug: string, terms: TermsBySlug): WalletPosition['exit'] {
  const t = terms[slug];
  if (!t || t.exit === 'unknown') return null;
  return { label: EXIT_LABEL[t.exit as ExitTerm], basis: t.exitBasis };
}

/**
 * What a product holds, where our data breaks it down: a Morpho vault's market allocations
 * (restated against total assets, idle assets as their own row) and the shares of other listed
 * Nest or Ember vaults a Nest or Ember vault holds. Market links only for markets we list.
 */
function underlyingOf(
  v: VaultSummary,
  bySlug: Map<string, VaultSummary>,
  marketIds: Set<string>,
): WalletPosition['underlying'] {
  if (v.morpho) {
    const m = v.morpho;
    return m.allocations.map((a) => {
      if (a.marketId === UNALLOCATED_ID)
        return {
          key: `idle:${v.slug}`,
          label: `${v.name}: in the vault, not lent`,
          href: `/vaults/${v.slug}`,
          fraction: a.share,
        };
      const id = `${m.chainId}-${a.marketId}`;
      return {
        key: `market:${id}`,
        label: a.collateralSymbol
          ? `Morpho market ${a.collateralSymbol} / ${a.loanSymbol ?? m.asset.symbol}`
          : `Morpho idle market (${a.loanSymbol ?? m.asset.symbol})`,
        href: marketIds.has(id) ? `/markets/${id}` : null,
        fraction: a.share,
      };
    });
  }
  if (v.nest && v.tvlUsd && v.tvlUsd > 0) {
    const tvl = v.tvlUsd;
    return v.nest.heldInNest.flatMap((h) => {
      const held = bySlug.get(nestVaultSlug(h.slug));
      if (!held) return [];
      return [
        {
          key: productKey(`/vaults/${held.slug}`),
          label: held.name,
          href: `/vaults/${held.slug}`,
          fraction: h.usd / tvl,
        },
      ];
    });
  }
  if (v.ember && v.tvlUsd && v.tvlUsd > 0) {
    const tvl = v.tvlUsd;
    return v.ember.heldInEmber.flatMap((h) => {
      const held = h.symbol === null ? undefined : bySlug.get(emberVaultSlug(h.symbol));
      if (!held) return [];
      return [
        {
          key: productKey(`/vaults/${held.slug}`),
          label: held.name,
          href: `/vaults/${held.slug}`,
          fraction: h.usd / tvl,
        },
      ];
    });
  }
  return [];
}

function productFacts(
  v: VaultSummary,
  terms: TermsBySlug,
  bySlug: Map<string, VaultSummary>,
  marketIds: Set<string>,
) {
  const method = apyMethodOf(v);
  return {
    slug: v.slug,
    category: v.category,
    denomination: v.denomination,
    curator: v.curator,
    apy: statedApy(v),
    apyMethod: method === 'none' ? null : method,
    netApy: v.netApy,
    apySource: v.apySource,
    exit: exitOf(v.slug, terms),
    underlying: underlyingOf(v, bySlug, marketIds),
  };
}

/* ---- on-chain reads -------------------------------------------------------------------- */

type Kind =
  | 'morpho'
  | 'tydro'
  | 'lagoon'
  | 'euler'
  | 'upshift'
  | 'nest'
  | 'ember'
  | 'pareto'
  | 'wildcat'
  | 'concrete'
  | 'royco'
  | 'onchain';
type Read = 'balanceOf' | 'totalSupply' | 'decimals';

interface Target {
  kind: Kind;
  address: string;
  vault?: VaultSummary;
  reserve?: AaveReserveRow;
  reads: Read[];
}

const KIND_NAME: Record<Kind, string> = {
  morpho: 'Morpho vaults',
  tydro: 'Tydro supply',
  lagoon: 'Lagoon vaults',
  euler: 'Euler vaults',
  upshift: 'Upshift vaults',
  nest: 'Nest vault shares',
  ember: 'Ember vault shares',
  pareto: 'Pareto vault shares',
  wildcat: 'Wildcat market tokens',
  concrete: 'Concrete vault shares',
  royco: 'Royco tranche tokens (Blockhouse)',
  onchain: 'Savings tokens',
};

/** "Morpho vaults (3), Tydro supply (12)": what a list of targets covers. */
function describeTargets(targets: { kind: Kind }[]): string {
  const n = new Map<Kind, number>();
  for (const t of targets) n.set(t.kind, (n.get(t.kind) ?? 0) + 1);
  return [...n].map(([k, c]) => `${KIND_NAME[k]} (${c})`).join(', ');
}

/** Every on-chain target by chain, plus the non-EVM holdings we cannot read at all. */
function onChainTargets(
  vaults: VaultSummary[],
  reserves: AaveReserveRow[],
): { byChain: Map<number, Target[]>; nonEvm: NotChecked[] } {
  const byChain = new Map<number, Target[]>();
  const add = (chainId: number, t: Target) =>
    byChain.set(chainId, [...(byChain.get(chainId) ?? []), t]);
  const nonEvm = new Map<number, Map<string, number>>();
  const skip = (chainId: number, what: string) => {
    const m = nonEvm.get(chainId) ?? new Map<string, number>();
    m.set(what, (m.get(what) ?? 0) + 1);
    nonEvm.set(chainId, m);
  };
  for (const v of vaults) {
    if (v.morpho)
      add(v.morpho.chainId, {
        kind: 'morpho',
        address: v.morpho.address.toLowerCase(),
        vault: v,
        reads: ['balanceOf'],
      });
    if (v.lagoon)
      add(v.lagoon.chainId, {
        kind: 'lagoon',
        address: v.lagoon.address.toLowerCase(),
        vault: v,
        reads: ['balanceOf', 'decimals'],
      });
    if (v.euler)
      add(v.euler.chainId, {
        kind: 'euler',
        address: v.euler.address.toLowerCase(),
        vault: v,
        reads: ['balanceOf', 'decimals'],
      });
    if (v.upshift) {
      if (v.upshift.kind === 'evm')
        // The API names the vault contract. Where that is not the share token, the token comes
        // from the reviewed lpTokenAddress() map; a token that does not answer decimals() and
        // totalSupply() as an ERC-20 is listed as not checked.
        add(v.upshift.chainId, {
          kind: 'upshift',
          address:
            UPSHIFT_SHARE_TOKEN[v.upshift.address.toLowerCase()] ?? v.upshift.address.toLowerCase(),
          vault: v,
          reads: ['balanceOf', 'totalSupply', 'decimals'],
        });
      else skip(v.upshift.chainId, 'Upshift vaults');
    }
    if (v.nest)
      for (const c of v.nest.chains) {
        if (NON_EVM_NAME[c]) skip(c, 'Nest vault shares');
        else
          add(c, {
            kind: 'nest',
            address: v.nest.address.toLowerCase(),
            vault: v,
            reads: ['balanceOf', 'decimals'],
          });
      }
    if (v.ember)
      for (const c of v.ember.chains) {
        if (NON_EVM_NAME[c.chainId]) skip(c.chainId, 'Ember vault shares');
        else
          add(c.chainId, {
            kind: 'ember',
            address: c.token.toLowerCase(),
            vault: v,
            reads: ['balanceOf', 'decimals'],
          });
      }
    if (v.pareto)
      add(v.pareto.chainId, {
        kind: 'pareto',
        address: v.pareto.token.toLowerCase(),
        vault: v,
        reads: ['balanceOf', 'decimals'],
      });
    if (v.wildcat)
      add(v.wildcat.chainId, {
        kind: 'wildcat',
        address: v.wildcat.address,
        vault: v,
        reads: ['balanceOf', 'decimals'],
      });
    if (v.concrete)
      add(v.concrete.chainId, {
        kind: 'concrete',
        address: v.concrete.address.toLowerCase(),
        vault: v,
        reads: ['balanceOf', 'decimals'],
      });
    if (v.royco)
      add(v.royco.chainId, {
        kind: 'royco',
        address: v.royco.address.toLowerCase(),
        vault: v,
        reads: ['balanceOf', 'decimals'],
      });
    if (v.onchain)
      add(v.onchain.chainId, {
        kind: 'onchain',
        address: v.onchain.address.toLowerCase(),
        vault: v,
        reads: ['balanceOf'],
      });
    if (v.kamino) skip(SOLANA, 'Kamino vaults');
  }
  for (const r of reserves)
    add(r.chainId, {
      kind: 'tydro',
      address: r.aToken.toLowerCase(),
      reserve: r,
      reads: ['balanceOf'],
    });
  return {
    byChain,
    nonEvm: [...nonEvm].map(([chainId, m]) => ({
      chainId,
      what: [...m].map(([w, c]) => `${w} (${c})`).join(', '),
      reason: 'non-evm' as const,
    })),
  };
}

async function readTargets(chainId: number, targets: Target[], holder: string) {
  const calls = targets.flatMap((t) =>
    t.reads.map((r) => ({
      target: t.address,
      data: r === 'balanceOf' ? CALLDATA.balanceOf(holder) : CALLDATA[r](),
    })),
  );
  const out = await readChain(chainId, calls);
  if (typeof out === 'string') return out;
  let i = 0;
  return targets.map((t) => {
    const got: Partial<Record<Read, bigint | null>> = {};
    for (const r of t.reads) got[r] = out[i++] ?? null;
    return got;
  });
}

/* ---- main ---------------------------------------------------------------------------------- */

export async function getWallet(
  input: string,
  opts: { product?: string | null; page?: number } = {},
): Promise<WalletView | null> {
  if (!isEvmAddress(input)) return null;
  const address = input.toLowerCase();
  const universe = await getUniverse();
  const bySlug = new Map(universe.vaults.map((v) => [v.slug, v]));

  // Indexed share tokens.
  const tokens = indexedTokens(bySlug);
  const tokenByKey = new Map(tokens.map((t) => [tokenKey(t.chainId, t.address), t]));
  const list = inList(tokens.map((t) => t.address));
  const product = opts.product && bySlug.has(opts.product) ? opts.product : null;
  const txTokens = tokens.filter((t) => !product || t.slug === product);
  const txList = inList(txTokens.map((t) => t.address));
  const offset = Math.max(0, ((opts.page ?? 1) - 1) * TRANSFERS_PER_PAGE);

  const aave = await getAave();
  const { byChain, nonEvm } = onChainTargets(universe.vaults, aave?.reserves ?? []);

  const [agg, supplyRows, onChain, terms, morpho] = await Promise.all([
    rows<{
      kind: string;
      chain_id: number;
      address: string;
      block_time: Date | null;
      tx_hash: string | null;
      f: string | null;
      t: string | null;
      v: string | null;
      inflow: string | null;
      outflow: string | null;
      minted: string | null;
      burned: string | null;
      received: string | null;
      sent: string | null;
      n: string | null;
      first_in: Date | null;
    }>(sql`
      with m as (
        select chain_id, address, block_number, log_index, block_time, tx_hash,
          lower(args->>'from') as f, lower(args->>'to') as t, (args->>'value')::numeric as v
        from raw_logs
        where event = 'Transfer' and address in ${sql.raw(list)}
          and (lower(args->>'to') = ${address} or lower(args->>'from') = ${address})
      )
      select 'agg' as kind, chain_id, address, null::timestamptz as block_time, null::text as tx_hash,
        null::text as f, null::text as t, null::numeric as v,
        sum(case when t = ${address} then v else 0 end) as inflow,
        sum(case when f = ${address} then v else 0 end) as outflow,
        sum(case when t = ${address} and f = ${ZERO} then v else 0 end) as minted,
        sum(case when f = ${address} and t = ${ZERO} then v else 0 end) as burned,
        sum(case when t = ${address} and f <> ${ZERO} then v else 0 end) as received,
        sum(case when f = ${address} and t <> ${ZERO} then v else 0 end) as sent,
        count(*) as n,
        min(block_time) filter (where t = ${address}) as first_in
      from m group by chain_id, address
      union all
      (select 'tx', chain_id, address, block_time, tx_hash, f, t, v, null, null, null, null, null, null, null, null
        from m where address in ${sql.raw(txList)}
        order by block_number desc, log_index desc limit ${TRANSFERS_PER_PAGE} offset ${offset})`),
    // Latest end-of-day supply per token (precomputed by the pipeline), for supply share and USD per token.
    rows<{ chain_id: number; address: string; supply: string }>(sql`
      select distinct on (chain_id, address) chain_id, address, supply
      from daily_supply where address in ${sql.raw(list)}
      order by chain_id, address, day desc`),
    Promise.all(
      [...byChain.entries()].map(async ([chainId, targets]) => ({
        chainId,
        targets,
        reads: await readTargets(chainId, targets, address),
        at: new Date().toISOString(),
      })),
    ),
    getTerms(universe).catch((): TermsBySlug => ({})),
    getMorpho().catch(() => null),
  ]);
  const marketIds = new Set((morpho?.markets ?? []).map((m) => m.id));
  const facts = (v: VaultSummary) => productFacts(v, terms, bySlug, marketIds);

  // USD per token of a product: TVL ÷ circulating tokens, so it always matches the vault page.
  const supplyByToken = new Map(
    supplyRows.map((r) => [tokenKey(r.chain_id, r.address), Number(r.supply)]),
  );
  const productSupplyBySlug = supplyTokensBySlug(tokens, supplyRows);

  const positions: WalletPosition[] = [];
  for (const r of agg) {
    if (r.kind !== 'agg') continue;
    const t = tokenByKey.get(tokenKey(r.chain_id, r.address));
    if (!t) continue;
    const scale = 10 ** t.decimals;
    const balance = (Number(r.inflow) - Number(r.outflow)) / scale;
    if (!(balance > 1e-9)) continue;
    const productSupply = productSupplyBySlug.get(t.slug) ?? 0;
    const tokenSupply = (supplyByToken.get(tokenKey(t.chainId, t.address)) ?? 0) / scale;
    const tvl = t.summary.tvlUsd;
    const progress = t.summary.coverage.progress;
    const usd = tvl !== null && productSupply > 0 ? balance * (tvl / productSupply) : null;
    positions.push({
      ...facts(t.summary),
      key: `${t.chainId}:${t.address}`,
      source: 'indexed',
      name: t.summary.name,
      logo: productLogo(t.summary),
      provider: t.summary.provider,
      href: `/vaults/${t.slug}`,
      chainId: t.chainId,
      balance,
      usd,
      usdNote:
        usd !== null
          ? null
          : t.summary.tvlGap === 'backfill'
            ? 'TVL still backfilling, so no USD per token yet'
            : t.summary.tvlGap === 'no-nav'
              ? 'No NAV on record for this product, so no USD value'
              : t.summary.tvlGap === 'no-price'
                ? 'No USD price for the product’s quote unit'
                : productSupply <= 0
                  ? 'No circulating supply on record to price the token'
                  : 'No TVL on record',
      valueBasis: 'Balance from indexed Transfer events × the product’s TVL ÷ circulating tokens',
      valueAsOf: usd === null ? null : oldest(universe.heads[t.chainId]?.at, t.summary.asOf),
      readAt: null,
      received: Number(r.received) / scale,
      sent: Number(r.sent) / scale,
      supplyShare: tokenSupply > 0 ? balance / tokenSupply : null,
      firstReceived: r.first_in ? new Date(r.first_in).toISOString() : null,
      minted: Number(r.minted) / scale,
      burned: Number(r.burned) / scale,
      backfill: t.summary.coverage.complete ? null : progress,
    });
  }

  const notChecked: NotChecked[] = [];
  const checkedChains: number[] = [];
  for (const { chainId, targets, reads, at } of onChain) {
    if (typeof reads === 'string') {
      notChecked.push({ chainId, what: describeTargets(targets), reason: reads });
      continue;
    }
    checkedChains.push(chainId);
    const base = {
      source: 'on-chain' as const,
      firstReceived: null,
      minted: null,
      burned: null,
      received: null,
      sent: null,
      backfill: null,
      readAt: at,
      chainId,
    };
    const unknownToken: Target[] = [];
    const failed: Target[] = [];
    targets.forEach((t, i) => {
      const got = reads[i]!;
      const raw = got.balanceOf;
      if (t.kind === 'upshift' && (got.decimals == null || got.totalSupply == null)) {
        unknownToken.push(t);
        return;
      }
      if ((t.kind === 'nest' || t.kind === 'ember') && got.decimals == null) {
        unknownToken.push(t);
        return;
      }
      if (raw == null) {
        (t.kind === 'upshift' || t.kind === 'nest' || t.kind === 'ember'
          ? unknownToken
          : failed
        ).push(t);
        return;
      }
      if (raw === 0n) return;
      const key = `${chainId}:${t.address}`;
      if (t.kind === 'tydro') {
        const r = t.reserve!;
        const bal = Number(raw) / 10 ** r.decimals;
        if (!(bal > 1e-9)) return;
        const usd = r.priceUsd === null ? null : bal * r.priceUsd;
        positions.push({
          ...base,
          key,
          slug: null,
          name:
            r.marketKey === TYDRO_KEY
              ? `${r.symbol} supplied`
              : `${r.symbol} supplied, ${r.marketName}`,
          logo: tokenLogo(chainId, r.asset),
          provider: 'tydro',
          href: `/markets/aave/${r.id}`,
          category: 'lending',
          denomination: denominationOf(r.symbol),
          curator: null,
          balance: bal,
          usd,
          usdNote: r.priceUsd === null ? `No Aave oracle price for ${r.symbol}` : null,
          valueBasis: 'aToken balance read now × the Aave oracle price in the Tydro snapshot',
          valueAsOf: usd === null ? null : oldest(at, aave?.snapshotAt),
          supplyShare: r.totalSupplied > 0 ? bal / r.totalSupplied : null,
          apy: r.small ? null : r.supplyApy,
          apyMethod: r.small ? null : 'spot',
          netApy: r.small ? null : r.supplyApy,
          apySource: r.small ? null : 'tydro-pool',
          exit: {
            label: 'Up to pool liquidity',
            basis: `Withdrawals draw on what is supplied and not borrowed: ${Math.round(r.liquidityUsd).toLocaleString('en-US')} USD in the Tydro snapshot`,
          },
          underlying: [],
        });
        return;
      }
      const v = t.vault!;
      const common = {
        ...base,
        ...facts(v),
        key,
        name: v.name,
        logo: productLogo(v),
        provider: v.provider,
        href: `/vaults/${v.slug}`,
      };
      if (t.kind === 'morpho') {
        const m = v.morpho!;
        const shares = Number(raw) / 1e18; // Morpho vault shares are 18 decimals
        if (!(shares > 1e-9)) return;
        const assets = m.sharePrice === null ? null : shares * m.sharePrice;
        const usd = assets !== null && m.asset.priceUsd !== null ? assets * m.asset.priceUsd : null;
        positions.push({
          ...common,
          balance: shares,
          usd,
          usdNote:
            usd !== null
              ? null
              : assets === null
                ? 'No share price in the Morpho snapshot'
                : `No USD price for ${m.asset.symbol}`,
          valueBasis: `Shares read now × share price × ${m.asset.symbol} USD price (Morpho snapshot)`,
          valueAsOf: usd === null ? null : oldest(at, v.asOf),
          supplyShare: assets !== null && m.totalAssets > 0 ? assets / m.totalAssets : null,
        });
      } else if (t.kind === 'lagoon' || t.kind === 'euler') {
        // Share decimals as the vault states them (Lagoon shares can have 18 on a 6-decimal asset),
        // else the asset's. Value = shares × share price (assets per share) × TVL ÷ total assets,
        // the vault page's own ratio.
        const f = t.kind === 'lagoon' ? v.lagoon! : v.euler!;
        const decimals = got.decimals == null ? f.asset.decimals : Number(got.decimals);
        const shares = Number(raw) / 10 ** decimals;
        if (!(shares > 1e-9)) return;
        const assets = f.sharePrice === null ? null : shares * f.sharePrice;
        const usd =
          assets !== null && f.tvlUsd !== null && f.totalAssets !== null && f.totalAssets > 0
            ? assets * (f.tvlUsd / f.totalAssets)
            : null;
        const api = t.kind === 'lagoon' ? 'Lagoon' : 'Euler';
        positions.push({
          ...common,
          balance: shares,
          usd,
          usdNote:
            usd !== null
              ? null
              : assets === null
                ? `No share price in ${api}’s API snapshot`
                : 'No TVL or total assets in the API snapshot to price the share',
          valueBasis: `Shares read now × share price × TVL ÷ total assets (${api} API snapshot)`,
          valueAsOf: usd === null ? null : oldest(at, f.fetchedAt),
          supplyShare:
            assets !== null && f.totalAssets !== null && f.totalAssets > 0
              ? assets / f.totalAssets
              : null,
        });
      } else if (t.kind === 'upshift') {
        // Value = the address's share of the token supply × the TVL Upshift's API states.
        const u = v.upshift!;
        const decimals = Number(got.decimals);
        const supply = Number(got.totalSupply) / 10 ** decimals;
        const shares = Number(raw) / 10 ** decimals;
        if (!(shares > 1e-9)) return;
        const share = supply > 0 ? shares / supply : null;
        const usd = share !== null && u.tvlUsd !== null ? share * u.tvlUsd : null;
        positions.push({
          ...common,
          balance: shares,
          usd,
          usdNote:
            usd !== null
              ? null
              : u.tvlUsd === null
                ? 'No TVL in Upshift’s API snapshot'
                : 'No token supply read',
          valueBasis: 'Shares ÷ token supply, both read now, × the TVL Upshift’s API states',
          valueAsOf: usd === null ? null : oldest(at, u.asOf ?? u.fetchedAt),
          supplyShare: share,
        });
      } else if (t.kind === 'onchain') {
        const o = v.onchain!;
        const shares = Number(raw) / 10 ** o.product.shareDecimals;
        if (!(shares > 1e-9)) return;
        const usd = o.tvlUsd !== null && o.totalSupply ? (shares / o.totalSupply) * o.tvlUsd : null;
        positions.push({
          ...common,
          balance: shares,
          usd,
          usdNote: usd === null ? `No USD price for ${o.product.asset.symbol}` : null,
          valueBasis: 'Shares read now × the on-chain share price × the deposit asset’s USD price',
          valueAsOf: usd === null ? null : oldest(at, v.asOf),
          supplyShare: o.totalSupply ? shares / o.totalSupply : null,
        });
      } else if (t.kind === 'pareto') {
        // AA tokens: the address's share of the supply times the vault's value in USD.
        const p = v.pareto!;
        const shares = Number(raw) / 10 ** (got.decimals == null ? 18 : Number(got.decimals));
        if (!(shares > 1e-9)) return;
        const usd = p.tvlUsd !== null && p.totalSupply ? (shares / p.totalSupply) * p.tvlUsd : null;
        positions.push({
          ...common,
          balance: shares,
          usd,
          usdNote: usd === null ? `No USD price for ${p.asset.symbol}` : null,
          valueBasis: `Shares read now ÷ the AA token supply read at the vault’s last snapshot × the vault’s value in USD (${p.asset.symbol} at the Chainlink price)`,
          valueAsOf: usd === null ? null : oldest(at, p.blockAt),
          supplyShare: p.totalSupply ? shares / p.totalSupply : null,
        });
      } else if (t.kind === 'royco') {
        // Tranche tokens: the address's share of the supply times the tranche's NAV in USD.
        const r = v.royco!;
        const shares = Number(raw) / 10 ** (got.decimals == null ? 18 : Number(got.decimals));
        if (!(shares > 1e-9)) return;
        const usd = r.tvlUsd !== null && r.totalSupply ? (shares / r.totalSupply) * r.tvlUsd : null;
        positions.push({
          ...common,
          balance: shares,
          usd,
          usdNote:
            usd !== null
              ? null
              : r.navUsdc === null
                ? 'The tranche’s NAV could not be read: the market’s oracle refuses Bedrock’s price as too old'
                : 'No USD price for USDC',
          valueBasis:
            'Tokens read now ÷ the tranche supply read at the last snapshot × the tranche’s NAV in USD (USDC at the Chainlink price)',
          valueAsOf: usd === null ? null : oldest(at, r.blockAt),
          supplyShare: r.totalSupply ? shares / r.totalSupply : null,
        });
      } else if (t.kind === 'wildcat') {
        // The market token rebases: its balance is already what the market owes the holder, in
        // the asset (the scale factor is applied inside balanceOf). Value = balance × the USD
        // price of the asset, from this market's lender supply in USD ÷ in the asset.
        const w = v.wildcat!;
        const bal =
          Number(raw) / 10 ** (got.decimals == null ? w.asset.decimals : Number(got.decimals));
        if (!(bal > 1e-9)) return;
        const unit = w.supplyUsd !== null && w.supply > 0 ? w.supplyUsd / w.supply : null;
        positions.push({
          ...common,
          key,
          chainId,
          balance: bal,
          usd: unit === null ? null : bal * unit,
          usdNote: unit === null ? `No USD price for ${w.asset.symbol}` : null,
          valueBasis: `Balance read now (the token rebases, so it is already in ${w.asset.symbol}) × the USD price of ${w.asset.symbol}`,
          valueAsOf: unit === null ? null : oldest(at, w.fetchedAt),
          supplyShare: w.supply > 0 ? bal / w.supply : null,
        });
      } else if (t.kind === 'concrete') {
        // The vault is its own share token: the address's share of the supply times the vault's value in USD.
        const c = v.concrete!;
        const shares = Number(raw) / 10 ** (got.decimals == null ? 18 : Number(got.decimals));
        if (!(shares > 1e-9)) return;
        const usd = c.tvlUsd !== null && c.totalSupply ? (shares / c.totalSupply) * c.tvlUsd : null;
        positions.push({
          ...common,
          balance: shares,
          usd,
          usdNote: usd === null ? `No USD price for ${c.asset.symbol}` : null,
          valueBasis: `Shares read now ÷ the share supply read at the vault’s last snapshot × the vault’s value in USD (${c.asset.symbol} at ${c.assetUsd?.source ?? 'no price source'})`,
          valueAsOf: usd === null ? null : oldest(at, c.blockAt),
          supplyShare: c.totalSupply ? shares / c.totalSupply : null,
        });
      } else if (t.kind === 'ember') {
        // Price of the deposit coin as Ember values it: this chain's deposits in USD ÷ in coins.
        const e = v.ember!;
        const shares = Number(raw) / 10 ** Number(got.decimals);
        if (!(shares > 1e-9)) return;
        const priced = e.chains.find((c) => c.tvlUsd > 0 && c.totalAssets);
        const coinUsd = priced ? priced.tvlUsd / priced.totalAssets! : null;
        const usd =
          e.sharePrice !== null && coinUsd !== null ? shares * e.sharePrice * coinUsd : null;
        positions.push({
          ...common,
          key,
          chainId,
          balance: shares,
          usd,
          usdNote: usd === null ? 'No share price in Ember’s API snapshot' : null,
          valueBasis: `Shares read now × the share price in Ember’s API × its USD price of ${e.deposit.symbol}`,
          valueAsOf: usd === null ? null : oldest(at, e.fetchedAt),
          supplyShare: null,
        });
      } else {
        // Nest: the same token on several chains and TVL across all of them, so value = shares ×
        // the newest share price in the snapshot (the accountant's rate on Plume, in its dollar base).
        const n = v.nest!;
        const shares = Number(raw) / 10 ** Number(got.decimals);
        if (!(shares > 1e-9)) return;
        const last = n.history.at(-1);
        const usd = last ? shares * last[1] : null;
        positions.push({
          ...common,
          key,
          chainId,
          balance: shares,
          usd,
          usdNote: usd === null ? 'No share price in the Nest snapshot' : null,
          valueBasis: n.onchain
            ? `Shares read now × the accountant’s rate on Plume (${n.onchain.base.symbol ?? 'USD'} per share, counted as USD)`
            : 'Shares read now × the latest daily share price in Nest’s API (USD unit)',
          valueAsOf: usd === null || !last ? null : oldest(at, last[0], n.fetchedAt),
          supplyShare: null,
        });
      }
    });
    if (failed.length)
      notChecked.push({ chainId, what: describeTargets(failed), reason: 'call-failed' });
    if (unknownToken.length)
      notChecked.push({ chainId, what: describeTargets(unknownToken), reason: 'token-unknown' });
  }
  notChecked.push(...nonEvm);
  positions.sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1));

  const history = agg
    .filter((r) => r.kind === 'tx')
    .flatMap((r): WalletTransfer[] => {
      const t = tokenByKey.get(tokenKey(r.chain_id, r.address));
      if (!t || !r.block_time || !r.tx_hash) return [];
      const incoming = r.t === address;
      const mint = incoming && r.f === ZERO;
      const burn = !incoming && r.t === ZERO;
      return [
        {
          at: new Date(r.block_time).toISOString(),
          chainId: r.chain_id,
          txHash: r.tx_hash,
          name: t.summary.name,
          logo: productLogo(t.summary),
          href: `/vaults/${t.slug}`,
          slug: t.slug,
          kind: mint ? 'mint' : burn ? 'burn' : incoming ? 'in' : 'out',
          amount: Number(r.v) / 10 ** t.decimals,
          counterparty: mint || burn ? null : incoming ? r.f : r.t,
        },
      ];
    });

  const countBySlug = new Map<string, number>();
  for (const r of agg) {
    if (r.kind !== 'agg') continue;
    const t = tokenByKey.get(tokenKey(r.chain_id, r.address));
    if (t) countBySlug.set(t.slug, (countBySlug.get(t.slug) ?? 0) + Number(r.n));
  }
  const touched = [...countBySlug.entries()]
    .map(([slug, count]) => ({ slug, name: bySlug.get(slug)!.name, count }))
    .toSorted((x, y) => y.count - x.count);
  const transferTotal = product
    ? (countBySlug.get(product) ?? 0)
    : [...countBySlug.values()].reduce((x, y) => x + y, 0);
  const priced = positions.filter((p) => p.usd !== null);

  return {
    address,
    positions,
    history,
    totalUsd: priced.reduce((s, p) => s + p.usd!, 0),
    totalAsOf: oldest(...priced.map((p) => p.valueAsOf)),
    unpriced: positions.length - priced.length,
    notChecked,
    checkedChains: checkedChains.toSorted((a, b) => a - b),
    heads: universe.heads,
    now: universe.now,
    touched,
    product,
    page: Math.floor(offset / TRANSFERS_PER_PAGE) + 1,
    pages: Math.max(1, Math.ceil(transferTotal / TRANSFERS_PER_PAGE)),
    transferTotal,
  };
}
