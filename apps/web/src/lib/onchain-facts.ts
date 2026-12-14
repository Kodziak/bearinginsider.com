import 'server-only';
import {
  DERIVED_ATOMA_HISTORY_SOURCE,
  DERIVED_MIDAS_DEPOSITS_SOURCE,
  DERIVED_MIDAS_REDEMPTIONS_SOURCE,
  DERIVED_NAV_CADENCE_SOURCE,
  atomaHistorySnapshotSchema,
  midasDepositsSnapshotSchema,
  midasRedemptionsSnapshotSchema,
  navCadenceSnapshotSchema,
  type AtomaHistorySnapshot,
  type MidasDepositsSnapshot,
  type MidasRedemptionsSnapshot,
  type NavCadenceSnapshot,
} from '@bearing/core';
import { sql } from 'drizzle-orm';
import { connection } from 'next/server';
import { getDb } from './db';
import { oncePerRequest } from './request-memo';

/**
 * Facts the indexer derives from on-chain logs (pipeline `derived-facts`), one api_snapshots row
 * per kind. Every getter returns null when the snapshot does not exist yet (the indexer has not
 * deployed or run) or does not parse, so pages render nothing or "not computed yet", never crash.
 */
interface Facts {
  redemptions: MidasRedemptionsSnapshot | null;
  deposits: MidasDepositsSnapshot | null;
  cadence: NavCadenceSnapshot | null;
  atoma: AtomaHistorySnapshot | null;
}

const TTL_MS = 120_000;
let cached: { at: number; value: Facts } | null = null;

const ok = <T>(r: { success: boolean; data?: T }) => (r.success ? (r.data as T) : null);

async function load(): Promise<Facts> {
  const empty: Facts = { redemptions: null, deposits: null, cadence: null, atoma: null };
  try {
    const rows = (await getDb().execute(sql`
      select distinct on (source) source, payload
      from api_snapshots
      where source in (${DERIVED_MIDAS_REDEMPTIONS_SOURCE}, ${DERIVED_MIDAS_DEPOSITS_SOURCE},
                       ${DERIVED_NAV_CADENCE_SOURCE}, ${DERIVED_ATOMA_HISTORY_SOURCE})
      order by source, fetched_at desc`)) as unknown as { source: string; payload: unknown }[];
    const get = (s: string) => rows.find((r) => r.source === s)?.payload;
    return {
      redemptions: ok(
        midasRedemptionsSnapshotSchema.safeParse(get(DERIVED_MIDAS_REDEMPTIONS_SOURCE)),
      ),
      deposits: ok(midasDepositsSnapshotSchema.safeParse(get(DERIVED_MIDAS_DEPOSITS_SOURCE))),
      cadence: ok(navCadenceSnapshotSchema.safeParse(get(DERIVED_NAV_CADENCE_SOURCE))),
      atoma: ok(atomaHistorySnapshotSchema.safeParse(get(DERIVED_ATOMA_HISTORY_SOURCE))),
    };
  } catch {
    return empty;
  }
}

/** Memoises the settled value for 2 minutes per process (never a pending promise: Workers). */
async function facts(): Promise<Facts> {
  await connection();
  if (cached && Date.now() - cached.at < TTL_MS) return cached.value;
  return oncePerRequest('onchain-facts', async () => {
    const value = await load();
    cached = { at: Date.now(), value };
    return value;
  });
}

export type RedemptionView = {
  product: MidasRedemptionsSnapshot['products'][number];
  overall: MidasRedemptionsSnapshot['overall'];
  computedAt: string;
  windowDays: number;
  decisionsWithoutRequest: number;
};

export async function getMidasRedemptions(slug: string): Promise<RedemptionView | null> {
  const s = (await facts()).redemptions;
  const product = s?.products.find((p) => p.slug === slug);
  if (!s || !product) return null;
  return {
    product,
    overall: s.overall,
    computedAt: s.computedAt,
    windowDays: s.windowDays,
    decisionsWithoutRequest: s.decisionsWithoutRequest,
  };
}

export type DepositView = {
  product: MidasDepositsSnapshot['products'][number];
  computedAt: string;
  windowDays: number;
};

export async function getMidasDeposits(slug: string): Promise<DepositView | null> {
  const s = (await facts()).deposits;
  const product = s?.products.find((p) => p.slug === slug);
  return s && product ? { product, computedAt: s.computedAt, windowDays: s.windowDays } : null;
}

export type CadenceView = {
  feeds: NavCadenceSnapshot['feeds'];
  computedAt: string;
  windowDays: number;
};

export async function getNavCadence(slug: string): Promise<CadenceView | null> {
  const s = (await facts()).cadence;
  const feeds = s?.feeds.filter((f) => f.slug === slug) ?? [];
  return s && feeds.length ? { feeds, computedAt: s.computedAt, windowDays: s.windowDays } : null;
}

export type AtomaView = {
  vault: AtomaHistorySnapshot['vaults'][number];
  computedAt: string;
};

export async function getAtomaHistory(slug: string): Promise<AtomaView | null> {
  const s = (await facts()).atoma;
  const vault = s?.vaults.find((v) => v.slug === slug);
  return s && vault ? { vault, computedAt: s.computedAt } : null;
}
