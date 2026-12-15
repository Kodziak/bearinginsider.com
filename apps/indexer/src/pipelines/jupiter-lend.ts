import {
  JUPITER_LEND_IDL_URL,
  JUPITER_LEND_PROGRAM,
  JUPITER_LEND_SOURCE,
  LENDING_DISCRIMINATOR,
  LENDING_SIZE,
  SOLANA_PUBLIC_RPC,
  base58,
  decodeLending,
  jupiterLendPool,
  jupiterLendSnapshotSchema,
  type JupiterLendSnapshot,
  type LendingAccount,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { JSON_HEADERS } from '../http';
import { Pipeline } from './base';

/** getMultipleAccounts takes at most 100 keys per call. */
const MINT_BATCH = 100;

type RpcResult<T> = { result?: T; error?: { code: number; message: string } };

async function rpc<T>(url: string, method: string, params: unknown[]): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { ...JSON_HEADERS, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`solana ${method}: HTTP ${res.status}`);
  const body = (await res.json()) as RpcResult<T>;
  if (body.error) throw new Error(`solana ${method}: ${body.error.message}`);
  return body.result as T;
}

interface MintInfo {
  supply: bigint;
  decimals: number;
}

/** Parsed SPL mint (jsonParsed encoding) to supply and decimals; null for anything else. */
export function mintInfo(account: unknown): MintInfo | null {
  const info = (
    account as { data?: { parsed?: { type?: string; info?: Record<string, unknown> } } }
  )?.data?.parsed;
  if (info?.type !== 'mint' || !info.info) return null;
  const { supply, decimals } = info.info;
  return typeof supply === 'string' && typeof decimals === 'number'
    ? { supply: BigInt(supply), decimals }
    : null;
}

/**
 * Hourly snapshot of Jupiter Lend Earn pools from the Solana chain: every `Lending` account of the
 * Earn program (getProgramAccounts filtered by the account discriminator and size), then the supply of
 * each jlToken mint (getMultipleAccounts). Two RPC calls a run. See packages/core jupiter-lend.ts for
 * why the Jupiter API is not used.
 */
export class JupiterLendPipeline extends Pipeline {
  readonly name = 'jupiter-lend';
  readonly intervalMs = 60 * 60_000;

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs(JUPITER_LEND_SOURCE)) < this.intervalMs - 60_000) return;
    const snapshot = await this.collect();
    await this.db
      .insert(apiSnapshots)
      .values({ source: JUPITER_LEND_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      { pipeline: this.name, pools: snapshot.pools.length, slot: snapshot.slot },
      'jupiter lend pools stored',
    );
  }

  /** Read the pools. Touches no database. */
  async collect(url = SOLANA_PUBLIC_RPC, nowMs = Date.now()): Promise<JupiterLendSnapshot> {
    const gpa = await rpc<{
      context: { slot: number };
      value: { pubkey: string; account: { data: [string, string] } }[];
    }>(url, 'getProgramAccounts', [
      JUPITER_LEND_PROGRAM,
      {
        encoding: 'base64',
        withContext: true,
        commitment: 'finalized',
        filters: [
          { dataSize: LENDING_SIZE },
          { memcmp: { offset: 0, bytes: base58(Uint8Array.from(LENDING_DISCRIMINATOR)) } },
        ],
      },
    ]);
    const accounts = gpa.value.flatMap((a): LendingAccount[] => {
      const decoded = decodeLending(a.pubkey, Buffer.from(a.account.data[0], 'base64'));
      return decoded ? [decoded] : [];
    });
    if (!accounts.length) throw new Error('jupiter lend: no Lending accounts decoded');

    const mints = new Map<string, MintInfo | null>();
    const keys = accounts.map((a) => a.fTokenMint);
    for (let i = 0; i < keys.length; i += MINT_BATCH) {
      const batch = keys.slice(i, i + MINT_BATCH);
      const res = await rpc<{ value: unknown[] }>(url, 'getMultipleAccounts', [
        batch,
        { encoding: 'jsonParsed', commitment: 'finalized' },
      ]);
      batch.forEach((k, j) => mints.set(k, mintInfo(res.value[j])));
    }

    const pools = accounts.map((a) => {
      const mint = mints.get(a.fTokenMint) ?? null;
      // A jlToken whose decimals differ from the pool's would make the supply maths wrong: no figure.
      return jupiterLendPool(a, mint && mint.decimals === a.decimals ? mint.supply : null);
    });
    return jupiterLendSnapshotSchema.parse({
      fetchedAt: new Date(nowMs).toISOString(),
      source: `On-chain: Jupiter Lend Earn program ${JUPITER_LEND_PROGRAM} (Lending accounts, layout from ${JUPITER_LEND_IDL_URL}) and jlToken mint supply, via ${url}`,
      slot: gpa.context.slot,
      pools: pools.toSorted((a, b) => (b.tvlUsd ?? -1) - (a.tvlUsd ?? -1)),
    });
  }
}
