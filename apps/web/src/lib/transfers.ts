import 'server-only';
import { sql } from 'drizzle-orm';
import { connection } from 'next/server';
import { getUniverse } from './data';
import { productLogo } from './logos';
import { oncePerRequest } from './request-memo';
import { TRANSFER_SIZES, TRANSFERS_PER_TAB } from './transfer-sizes';
import { indexedTokens, inList, rows, supplyTokensBySlug, tokenKey, ZERO } from './wallet';

/**
 * Largest mints and redemptions of the products whose share token the indexer reads: a Transfer
 * from the zero address is a mint, a Transfer to it a redemption (burn). Secondary transfers are
 * not counted. USD is tokens × (product TVL ÷ circulating tokens), the same ratio the vault page
 * and the wallet view use, so numbers match. A product with no TVL, no supply or an unfinished
 * backfill is skipped, never guessed.
 */

export interface LargeTransfer {
  /** ISO time of the block. */
  at: string;
  chainId: number;
  txHash: string;
  name: string;
  slug: string;
  logo: string | null;
  kind: 'mint' | 'redeem';
  tokens: number;
  usd: number;
}

export interface LargeTransfers {
  days: number;
  /** Top rows of every size tab (at most TRANSFERS_PER_TAB each), biggest first. */
  rows: LargeTransfer[];
  /** Epoch ms the indexed chains were read up to (oldest head among the chains used), else load time. */
  asOf: number;
  /** Products read, and products skipped for lack of a price or a finished backfill. */
  products: number;
  skipped: number;
}

const TTL_MS = 5 * 60_000;
const cache = new Map<number, { at: number; value: LargeTransfers }>();

export async function getLargeTransfers({
  days = 7,
}: { days?: 7 | 30 | number } = {}): Promise<LargeTransfers> {
  await connection();
  const d = days >= 30 ? 30 : 7;
  const hit = cache.get(d);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  return oncePerRequest(
    `getLargeTransfers:${d}`,
    async () => {
      const value = await load(d);
      cache.set(d, { at: Date.now(), value });
      return value;
    },
    TTL_MS,
  );
}

async function load(days: number): Promise<LargeTransfers> {
  const universe = await getUniverse();
  const bySlug = new Map(universe.vaults.map((v) => [v.slug, v]));
  const all = indexedTokens(bySlug);
  const priced = all.filter(
    (t) => t.summary.coverage.complete && t.summary.tvlUsd !== null && t.summary.tvlUsd > 0,
  );
  const tokens = priced;
  if (tokens.length === 0) {
    return { days, rows: [], asOf: universe.now, products: 0, skipped: all.length };
  }
  const list = inList(tokens.map((t) => t.address));
  const chainIds = [...new Set(tokens.map((t) => t.chainId))];
  const since = new Date(universe.now - days * 86_400_000).toISOString();

  // raw_logs has no block_time index, so bound each chain by block number (indexed with the
  // address). The hourly state_samples give a block just before the window; a chain without
  // samples is read unbounded. block_time below keeps the window exact.
  const bounds = await rows<{ chain_id: number; bn: string }>(sql`
    select chain_id, min(block_number) as bn from state_samples
    where hour >= ${since}::timestamptz - interval '3 hours' group by chain_id`);
  const bound = new Map(bounds.map((b) => [b.chain_id, String(b.bn).replace(/\D/g, '')]));
  const chainCond = chainIds
    .map((c) =>
      bound.get(c) ? `(chain_id = ${c} and block_number >= ${bound.get(c)})` : `chain_id = ${c}`,
    )
    .join(' or ');

  const [logs, supplyRows] = await Promise.all([
    rows<{
      chain_id: number;
      address: string;
      block_time: Date;
      tx_hash: string;
      log_index: number;
      f: string;
      t: string;
      v: string;
    }>(sql`
      select chain_id, address, block_time, tx_hash, log_index,
        lower(args->>'from') as f, lower(args->>'to') as t, (args->>'value')::numeric as v
      from raw_logs
      where (${sql.raw(chainCond)}) and address in ${sql.raw(list)}
        and event = 'Transfer' and block_time >= ${since}::timestamptz
        and (lower(args->>'from') = ${ZERO} or lower(args->>'to') = ${ZERO})`),
    rows<{ chain_id: number; address: string; supply: string }>(sql`
      select distinct on (chain_id, address) chain_id, address, supply
      from daily_supply where address in ${sql.raw(list)}
      order by chain_id, address, day desc`),
  ]);

  const tokenByKey = new Map(tokens.map((t) => [tokenKey(t.chainId, t.address), t]));
  const supplyBySlug = supplyTokensBySlug(tokens, supplyRows);

  const out: LargeTransfer[] = [];
  for (const r of logs) {
    const t = tokenByKey.get(tokenKey(r.chain_id, r.address));
    if (!t) continue;
    const mint = r.f === ZERO;
    if (mint && r.t === ZERO) continue;
    const supply = supplyBySlug.get(t.slug) ?? 0;
    if (!(supply > 0)) continue;
    const amount = Number(r.v) / 10 ** t.decimals;
    const usd = amount * (t.summary.tvlUsd! / supply);
    if (!Number.isFinite(usd) || usd <= 0) continue;
    out.push({
      at: new Date(r.block_time).toISOString(),
      chainId: r.chain_id,
      txHash: r.tx_hash,
      name: t.summary.name,
      slug: t.slug,
      logo: productLogo(t.summary),
      kind: mint ? 'mint' : 'redeem',
      tokens: amount,
      usd,
    });
  }

  // Top rows per size tab, biggest first, newest first on a tie.
  const rowsOut: LargeTransfer[] = [];
  for (const s of TRANSFER_SIZES) {
    rowsOut.push(
      ...out
        .filter((r) => r.usd >= s.min && r.usd < s.max)
        .toSorted((a, b) => b.usd - a.usd || b.at.localeCompare(a.at))
        .slice(0, TRANSFERS_PER_TAB),
    );
  }

  const heads = [...new Set(tokens.map((t) => t.chainId))]
    .map((c) => Date.parse(universe.heads[c]?.at ?? ''))
    .filter(Number.isFinite);
  return {
    days,
    rows: rowsOut,
    asOf: heads.length ? Math.min(...heads) : universe.now,
    products: new Set(tokens.map((t) => t.slug)).size,
    skipped: new Set(all.map((t) => t.slug)).size - new Set(tokens.map((t) => t.slug)).size,
  };
}
