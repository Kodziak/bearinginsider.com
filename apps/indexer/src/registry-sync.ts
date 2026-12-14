import { sources, type Database } from '@bearing/db';
import { registryContracts, type RegistryContract } from '@bearing/registry';
import { and, eq, notInArray, sql } from 'drizzle-orm';
import type { Logger } from './logger';
import { rpcPool } from './rpc/pool';

/**
 * Mirrors packages/registry into the sources table. New contracts start at
 * start_block - 1, so the backfill lane picks them up with no manual step.
 * Lowering a start_block in the registry rewinds that cursor; raising it never does.
 * Contracts removed from the registry are deactivated, never deleted.
 */
export async function syncRegistry(db: Database, logger: Logger): Promise<void> {
  const contracts = registryContracts();
  const ready = contracts.filter((c) => c.startBlock !== undefined);
  for (const c of contracts.filter((rc) => rc.startBlock === undefined)) {
    logger.warn(
      { chainId: c.chainId, address: c.address, product: c.productSlug },
      'registry contract has no startBlock, skipped (run: cli registry:resolve)',
    );
  }

  for (const c of ready) {
    const start = c.startBlock!;
    await db
      .insert(sources)
      .values({
        chainId: c.chainId,
        address: c.address,
        role: c.role,
        productSlug: c.productSlug,
        startBlock: start,
        syncedTo: start - 1,
      })
      .onConflictDoUpdate({
        target: [sources.chainId, sources.address],
        set: {
          role: c.role,
          productSlug: c.productSlug,
          active: 1,
          startBlock: start,
          syncedTo: sql`case when ${start} < ${sources.startBlock} then ${start - 1} else ${sources.syncedTo} end`,
        },
      });
  }

  for (const chainId of new Set(ready.map((c) => c.chainId))) {
    const keep = ready.filter((c) => c.chainId === chainId).map((c) => c.address);
    await db
      .update(sources)
      .set({ active: 0 })
      .where(and(eq(sources.chainId, chainId), notInArray(sources.address, keep)));
  }
  logger.info(
    { active: ready.length, skipped: contracts.length - ready.length },
    'registry synced',
  );
}

/** Deployment block: Blockscout creation tx when available (2 calls), else binary search on eth_getCode. */
export async function resolveStartBlock(c: RegistryContract, logger: Logger): Promise<number> {
  const host = BLOCKSCOUT[c.chainId];
  if (host) {
    try {
      return await blockscoutCreationBlock(host, c.address);
    } catch (err) {
      logger.debug(
        { address: c.address, err: String(err) },
        'blockscout lookup failed, using archive',
      );
    }
  }
  const pool = rpcPool(c.chainId, logger);
  if (pool.hasArchive) {
    const has = async (block: number) =>
      ((await pool.call('archive', (cl) =>
        cl.getCode({ address: c.address, blockNumber: BigInt(block) }),
      )) ?? '0x') !== '0x';
    let lo = 0;
    let hi = await pool.finalizedBlock();
    if (!(await has(hi))) throw new Error(`${c.address} has no code on chain ${c.chainId}`);
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (await has(mid)) hi = mid;
      else lo = mid;
    }
    return hi;
  }
  throw new Error(`chain ${c.chainId}: no archive RPC and no Blockscout; set startBlock by hand`);
}

async function blockscoutCreationBlock(host: string, address: string): Promise<number> {
  const info = (await (await fetch(`https://${host}/api/v2/addresses/${address}`)).json()) as {
    creation_transaction_hash?: string;
  };
  if (!info.creation_transaction_hash) throw new Error(`${address}: no creation tx on ${host}`);
  const tx = (await (
    await fetch(`https://${host}/api/v2/transactions/${info.creation_transaction_hash}`)
  ).json()) as { block_number?: number };
  if (!tx.block_number) throw new Error(`${address}: creation tx without block`);
  return tx.block_number;
}

const BLOCKSCOUT: Record<number, string> = {
  1: 'eth.blockscout.com',
  57073: 'explorer.inkonchain.com',
};
