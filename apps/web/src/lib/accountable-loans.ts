import 'server-only';
import {
  DERIVED_ACCOUNTABLE_LOANS_SOURCE,
  accountableLoansSnapshotSchema,
  type AccountableLoanEntry,
  type AccountableLoansSnapshot,
} from '@bearing/core';
import { sql } from 'drizzle-orm';
import { connection } from 'next/server';
import { getDb } from './db';
import { oncePerRequest } from './request-memo';

/**
 * Terms of Accountable loan contracts, decoded on chain by the indexer (pipeline
 * accountable-loans, one api_snapshots row per run). Null when the snapshot does not exist yet
 * or does not parse, so the page shows "not read yet" instead of failing.
 */
const TTL_MS = 120_000;
let cached: { at: number; value: AccountableLoansSnapshot | null } | null = null;

async function load(): Promise<AccountableLoansSnapshot | null> {
  try {
    const rows = (await getDb().execute(sql`
      select payload from api_snapshots
      where source = ${DERIVED_ACCOUNTABLE_LOANS_SOURCE}
      order by fetched_at desc limit 1`)) as unknown as { payload: unknown }[];
    const parsed = accountableLoansSnapshotSchema.safeParse(rows[0]?.payload);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Settled value memoised for 2 minutes per process (never a pending promise: Workers). */
async function snapshot(): Promise<AccountableLoansSnapshot | null> {
  await connection();
  if (cached && Date.now() - cached.at < TTL_MS) return cached.value;
  return oncePerRequest('accountable-loans', async () => {
    const value = await load();
    cached = { at: Date.now(), value };
    return value;
  });
}

export type AccountableLoanView = {
  loan: AccountableLoanEntry;
  /** Block and block time the getters were read at. */
  block: { blockNumber: number; blockTime: number } | null;
  computedAt: string;
};

/** The decoded loan of one Accountable vault (slug `accountable-<id>`), null when not read yet. */
export async function getAccountableLoan(slug: string): Promise<AccountableLoanView | null> {
  const s = await snapshot();
  const loan = s?.loans.find((l) => l.slug === slug);
  if (!s || !loan) return null;
  const chain = s.chains.find((c) => c.chainId === loan.chainId);
  return {
    loan,
    block: chain ? { blockNumber: chain.blockNumber, blockTime: chain.blockTime } : null,
    computedAt: s.computedAt,
  };
}
