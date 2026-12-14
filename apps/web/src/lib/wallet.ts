import 'server-only';
import { CHAINS } from '@bearing/chains';
import { PRODUCTS } from '@bearing/registry';
import { sql } from 'drizzle-orm';
import { getAave, reserveId } from './aave';
import { getUniverse, type ApySource, type VaultSummary } from './data';
import { getDb } from './db';
import { productLogo, tokenLogo } from './logos';

/**
 * Read-only address view: what one EVM address holds in the products BearingInsider tracks.
 *
 * Two sources, both facts:
 *  1. Indexed share tokens (Midas, Accountable, Avant): Transfer logs in raw_logs, one query.
 *  2. Morpho vault shares, Lagoon and Euler vault shares, Tydro aTokens: not indexed, so one
 *     Multicall3 eth_call per chain against a public RPC, time-boxed. A chain that does not answer
 *     is listed as not checked.
 */

export const ZERO = '0x0000000000000000000000000000000000000000';
const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';
const RPC_BUDGET_MS = 5_000;
export const TRANSFERS_PER_PAGE = 25;

export const isEvmAddress = (v: string) => /^0x[0-9a-fA-F]{40}$/.test(v);

export interface WalletPosition {
  key: string;
  /** 'indexed': from Transfer logs. 'on-chain': a balanceOf read just now. */
  source: 'indexed' | 'on-chain';
  name: string;
  /** Product (or reserve token) mark; null shows initials. */
  logo: string | null;
  provider: VaultSummary['provider'];
  /** Link target: vault page or Tydro reserve page. */
  href: string;
  chainId: number;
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
  /** Net APY of the product (or Tydro supply APY), with how it is measured. Null when none. */
  netApy: number | null;
  apySource: ApySource | 'tydro-pool' | null;
  /** Why `usd` is null, in plain words. Null when it has a value. */
  usdNote: string | null;
  /** ISO time of the balanceOf read, for on-chain positions. */
  readAt: string | null;
  /** Share of the product's history still being indexed, when below 1. */
  backfill: number | null;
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

export interface WalletView {
  address: string;
  positions: WalletPosition[];
  history: WalletTransfer[];
  /** Total USD of positions that have a price. */
  totalUsd: number;
  /** Positions without a USD value (price unknown or still backfilling). */
  unpriced: number;
  /** Chains whose on-chain read did not answer in time: Morpho and Tydro holdings not checked. */
  notChecked: { chainId: number; what: string }[];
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

const word = (hex: string) => hex.padStart(64, '0');

/** aggregate3((address,bool,bytes)[]) with allowFailure = true, each call balanceOf(holder). */
function encodeBalanceCalls(targets: string[], holder: string): string {
  const callData = `70a08231${word(holder.slice(2))}`.padEnd(128, '0'); // 36 bytes, padded to 64
  const elementSize = 32 * 4 + 64;
  const offsets = targets.map((_, i) => word((targets.length * 32 + i * elementSize).toString(16)));
  const elements = targets.map(
    (t) => `${word(t.slice(2))}${word('1')}${word('60')}${word('24')}${callData}`,
  );
  return `0x82ad56cb${word('20')}${word(targets.length.toString(16))}${offsets.join('')}${elements.join('')}`;
}

/** Results of aggregate3: one bigint per call, null when that call failed. */
function decodeAggregate3(hex: string, count: number): (bigint | null)[] {
  const data = hex.startsWith('0x') ? hex.slice(2) : hex;
  const at = (byte: number) => BigInt(`0x${data.slice(byte * 2, byte * 2 + 64)}`);
  const arrayStart = Number(at(0));
  const base = arrayStart + 32;
  const out: (bigint | null)[] = [];
  for (let i = 0; i < count; i++) {
    const el = base + Number(at(arrayStart + 32 + i * 32));
    const ok = at(el) === 1n;
    const bytesAt = el + Number(at(el + 32));
    const len = Number(at(bytesAt));
    out.push(ok && len >= 32 ? at(bytesAt + 32) : null);
  }
  return out;
}

async function rpcCall(url: string, to: string, data: string, timeoutMs: number): Promise<string> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'eth_call',
      params: [{ to, data }, 'latest'],
    }),
    signal: AbortSignal.timeout(timeoutMs),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`rpc ${res.status}`);
  const json = (await res.json()) as { result?: string; error?: unknown };
  if (typeof json.result !== 'string') throw new Error('rpc error');
  return json.result;
}

/** One multicall per chain; tries the chain's endpoints in order inside one time budget. */
async function readBalances(chainId: number, targets: string[], holder: string) {
  const chain = (CHAINS as Record<number, { rpc: readonly { url: string }[] }>)[chainId];
  if (!chain || targets.length === 0) return null;
  const data = encodeBalanceCalls(targets, holder);
  const deadline = Date.now() + RPC_BUDGET_MS;
  for (const { url } of chain.rpc) {
    const left = deadline - Date.now();
    if (left < 300) break;
    try {
      const result = await rpcCall(url, MULTICALL3, data, Math.min(left, 3_000));
      return decodeAggregate3(result, targets.length);
    } catch {
      // next endpoint
    }
  }
  return null;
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

  // Morpho vaults and Tydro reserves: read live.
  const morpho = universe.vaults.filter((v) => v.morpho);
  const aave = await getAave();
  const targetsByChain = new Map<
    number,
    {
      address: string;
      kind: 'morpho' | 'tydro' | 'lagoon' | 'euler';
      ref: VaultSummary | NonNullable<typeof aave>['reserves'][number];
    }[]
  >();
  const add = (
    chainId: number,
    t: { address: string; kind: 'morpho' | 'tydro' | 'lagoon' | 'euler'; ref: never },
  ) => targetsByChain.set(chainId, [...(targetsByChain.get(chainId) ?? []), t]);
  for (const v of morpho)
    add(v.morpho!.chainId, {
      address: v.morpho!.address.toLowerCase(),
      kind: 'morpho',
      ref: v as never,
    });
  for (const v of universe.vaults) {
    if (v.lagoon)
      add(v.lagoon.chainId, {
        address: v.lagoon.address.toLowerCase(),
        kind: 'lagoon',
        ref: v as never,
      });
    if (v.euler)
      add(v.euler.chainId, {
        address: v.euler.address.toLowerCase(),
        kind: 'euler',
        ref: v as never,
      });
  }
  for (const r of aave?.reserves ?? [])
    add(r.chainId, { address: r.aToken.toLowerCase(), kind: 'tydro', ref: r as never });

  const [agg, supplyRows, onChain] = await Promise.all([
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
      [...targetsByChain.entries()].map(async ([chainId, targets]) => ({
        chainId,
        targets,
        balances: await readBalances(
          chainId,
          targets.map((t) => t.address),
          address,
        ),
      })),
    ),
  ]);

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
      netApy: t.summary.netApy,
      apySource: t.summary.apySource,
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

  const readAt = new Date(universe.now).toISOString();
  const onChainBase = {
    source: 'on-chain' as const,
    firstReceived: null,
    minted: null,
    burned: null,
    received: null,
    sent: null,
    backfill: null,
    readAt,
  };
  const notChecked: WalletView['notChecked'] = [];
  const KIND_NAME = {
    morpho: 'Morpho vaults',
    tydro: 'Tydro',
    lagoon: 'Lagoon vaults',
    euler: 'Euler vaults',
  };
  for (const { chainId, targets, balances } of onChain) {
    if (!balances) {
      const kinds = new Set(targets.map((t) => t.kind));
      notChecked.push({
        chainId,
        what: [...kinds].map((k) => KIND_NAME[k]).join(', '),
      });
      continue;
    }
    targets.forEach((t, i) => {
      const raw = balances[i];
      if (!raw || raw === 0n) return;
      if (t.kind === 'morpho') {
        const v = t.ref as VaultSummary;
        const m = v.morpho!;
        const shares = Number(raw) / 1e18; // Morpho vault shares are 18 decimals
        const assets = m.sharePrice === null ? null : shares * m.sharePrice;
        if (!(shares > 1e-9)) return;
        const usd = assets !== null && m.asset.priceUsd !== null ? assets * m.asset.priceUsd : null;
        positions.push({
          ...onChainBase,
          key: `${chainId}:${t.address}`,
          name: v.name,
          logo: productLogo(v),
          provider: 'morpho',
          href: `/vaults/${v.slug}`,
          chainId,
          balance: shares,
          usd,
          usdNote:
            usd !== null
              ? null
              : assets === null
                ? 'No share price in the Morpho snapshot'
                : `No USD price for ${m.asset.symbol}`,
          supplyShare: assets !== null && m.totalAssets > 0 ? assets / m.totalAssets : null,
          netApy: v.netApy,
          apySource: v.apySource,
        });
      } else if (t.kind === 'lagoon' || t.kind === 'euler') {
        // Share decimals equal the asset's decimals on Lagoon and Euler EVK vaults. Value =
        // shares × share price (assets per share) × TVL ÷ total assets, the vault page's own ratio.
        const v = t.ref as VaultSummary;
        const f = t.kind === 'lagoon' ? v.lagoon! : v.euler!;
        const shares = Number(raw) / 10 ** f.asset.decimals;
        if (!(shares > 1e-9)) return;
        const assets = f.sharePrice === null ? null : shares * f.sharePrice;
        const usd =
          assets !== null && f.tvlUsd !== null && f.totalAssets !== null && f.totalAssets > 0
            ? assets * (f.tvlUsd / f.totalAssets)
            : null;
        positions.push({
          ...onChainBase,
          key: `${chainId}:${t.address}`,
          name: v.name,
          logo: productLogo(v),
          provider: t.kind,
          href: `/vaults/${v.slug}`,
          chainId,
          balance: shares,
          usd,
          usdNote:
            usd !== null
              ? null
              : assets === null
                ? `No share price in ${t.kind === 'lagoon' ? 'Lagoon' : 'Euler'}’s API snapshot`
                : 'No TVL or total assets in the API snapshot to price the share',
          supplyShare:
            assets !== null && f.totalAssets !== null && f.totalAssets > 0
              ? assets / f.totalAssets
              : null,
          netApy: v.netApy,
          apySource: v.apySource,
        });
      } else {
        const r = t.ref as NonNullable<typeof aave>['reserves'][number];
        const bal = Number(raw) / 10 ** r.decimals;
        if (!(bal > 1e-9)) return;
        positions.push({
          ...onChainBase,
          key: `${chainId}:${t.address}`,
          name: `${r.symbol} supplied`,
          logo: tokenLogo(chainId, r.asset),
          provider: 'tydro',
          href: `/markets/aave/${reserveId(chainId, r.asset)}`,
          chainId,
          balance: bal,
          usd: r.priceUsd === null ? null : bal * r.priceUsd,
          usdNote: r.priceUsd === null ? `No Aave oracle price for ${r.symbol}` : null,
          supplyShare: r.totalSupplied > 0 ? bal / r.totalSupplied : null,
          netApy: r.small ? null : r.supplyApy,
          apySource: r.small ? null : 'tydro-pool',
        });
      }
    });
  }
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

  return {
    address,
    positions,
    history,
    totalUsd: positions.reduce((s, p) => s + (p.usd ?? 0), 0),
    unpriced: positions.filter((p) => p.usd === null).length,
    notChecked,
    heads: universe.heads,
    now: universe.now,
    touched,
    product,
    page: Math.floor(offset / TRANSFERS_PER_PAGE) + 1,
    pages: Math.max(1, Math.ceil(transferTotal / TRANSFERS_PER_PAGE)),
    transferTotal,
  };
}
