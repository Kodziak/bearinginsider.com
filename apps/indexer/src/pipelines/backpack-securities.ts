import {
  BACKPACK_SOURCE,
  BACKPACK_WALLET,
  SOLANA_PUBLIC_RPC,
  TOKEN_2022_PROGRAM,
  backpackMintFromAccount,
  backpackSnapshotSchema,
  type BackpackMint,
  type BackpackSnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq } from 'drizzle-orm';
import { USER_AGENT } from '../http';
import { XstocksPipeline, type XstocksCtx } from './xstocks-api';

/**
 * Backpack Securities tokens (Trek Nexus Markets Ltd), read from Solana only: nothing at Backpack
 * is fetched (its User Agreement limits its API data to trading). See
 * packages/core/src/backpack-securities.ts for the rules.
 *
 * Each hour: list the Token-2022 accounts of the wallet that holds every mint (one
 * getTokenAccountsByOwner call), add the mints of the last snapshot, and read them all with
 * getMultipleAccounts (supply, decimals, multiplier). Three or four calls in all.
 */
const HOUR = 3_600_000;
const ACCOUNTS_CHUNK = 100;
const RPC_ATTEMPTS = 6;

export interface RpcCtx {
  call: (method: string, params: unknown[]) => Promise<unknown>;
  sleep: (ms: number) => Promise<void>;
  warn: (msg: string) => void;
}

/** The public RPC: JSON-RPC over POST, 429 answered with a longer wait each time. */
export function publicRpc(sleep: (ms: number) => Promise<void>, warn: (m: string) => void): RpcCtx {
  return {
    sleep,
    warn,
    call: async (method, params) => {
      for (let attempt = 1; ; attempt++) {
        const res = await fetch(SOLANA_PUBLIC_RPC, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'user-agent': USER_AGENT },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
          signal: AbortSignal.timeout(60_000),
        });
        if (res.status === 429 || res.status === 503 || res.status === 502) {
          if (attempt >= RPC_ATTEMPTS) throw new Error(`solana rpc ${method}: ${res.status}`);
          warn(`solana rpc ${method}: ${res.status}, waiting ${2 * attempt}s`);
          await sleep(2_000 * attempt);
          continue;
        }
        if (!res.ok) throw new Error(`solana rpc ${method}: ${res.status}`);
        const body = (await res.json()) as { result?: unknown; error?: { message?: string } };
        if (body.error) {
          // "Failed to query long-term storage" and similar: retry a few times, then give up.
          if (attempt >= RPC_ATTEMPTS)
            throw new Error(`solana rpc ${method}: ${body.error.message}`);
          await sleep(2_000 * attempt);
          continue;
        }
        return body.result;
      }
    },
  };
}

/** Mints the wallet has a Token-2022 account for, whatever the balance. */
export async function walletMints(rpc: RpcCtx): Promise<string[]> {
  const res = (await rpc.call('getTokenAccountsByOwner', [
    BACKPACK_WALLET,
    { programId: TOKEN_2022_PROGRAM },
    { encoding: 'jsonParsed' },
  ])) as { value: { account: { data: { parsed: { info: { mint: string } } } } }[] };
  return [...new Set(res.value.map((v) => v.account.data.parsed.info.mint))];
}

/** getMultipleAccounts in chunks, confirming each address as a Backpack Securities mint. */
export async function readMints(
  rpc: RpcCtx,
  addrs: readonly string[],
): Promise<{ mints: BackpackMint[]; slot: number }> {
  const mints: BackpackMint[] = [];
  let slot = 0;
  for (let i = 0; i < addrs.length; i += ACCOUNTS_CHUNK) {
    if (i > 0) await rpc.sleep(300);
    const part = addrs.slice(i, i + ACCOUNTS_CHUNK);
    const res = (await rpc.call('getMultipleAccounts', [part, { encoding: 'jsonParsed' }])) as {
      context: { slot: number };
      value: unknown[];
    };
    slot = Math.max(slot, res.context.slot);
    part.forEach((addr, j) => {
      const m = backpackMintFromAccount(addr, res.value[j]);
      if (m) mints.push(m);
    });
  }
  return { mints, slot };
}

export async function collectBackpack(
  rpc: RpcCtx,
  prev: Pick<BackpackSnapshot, 'tokens'> | null,
): Promise<BackpackSnapshot> {
  const held = await walletMints(rpc);
  const { mints, slot } = await readMints(rpc, [
    ...new Set([...held, ...(prev?.tokens ?? []).map((t) => t.mint)]),
  ]);
  // An empty answer is a failed read or a wallet that moved: keep the last snapshot.
  if (held.length === 0 || mints.length === 0)
    throw new Error('backpack: no mint found in the wallet');
  const block = (await rpc.call('getBlockTime', [slot]).catch(() => null)) as number | null;
  return backpackSnapshotSchema.parse({
    fetchedAt: new Date().toISOString(),
    slot,
    blockTime: block ? new Date(block * 1000).toISOString() : null,
    tokens: mints,
    discovery: { wallet: BACKPACK_WALLET, accounts: held.length },
  } satisfies BackpackSnapshot);
}

export class BackpackSecuritiesPipeline extends XstocksPipeline {
  readonly name = 'backpack-securities';
  protected readonly source = BACKPACK_SOURCE;
  protected override readonly keepMs = 2 * 86_400_000;
  protected readonly everyMs = HOUR;

  protected async collect(ctx: XstocksCtx) {
    const [last] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, BACKPACK_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const parsed = backpackSnapshotSchema.safeParse(last?.payload);
    const rpc = publicRpc(ctx.sleep, ctx.warn);
    const payload = await collectBackpack(rpc, parsed.success ? parsed.data : null);
    return {
      payload,
      summary: {
        mints: payload.tokens.length,
        live: payload.tokens.filter((t) => t.supply > 0).length,
      },
    };
  }
}

if (import.meta.main) {
  // Dry run: reads the chain, writes no database. `bun src/pipelines/backpack-securities.ts <out.json>`
  const rpc = publicRpc(
    (ms) => Bun.sleep(ms),
    (m) => console.error(m),
  );
  const snapshot = await collectBackpack(rpc, null);
  await Bun.write(process.argv[2] ?? '/tmp/backpack.json', JSON.stringify(snapshot, null, 2));
}
