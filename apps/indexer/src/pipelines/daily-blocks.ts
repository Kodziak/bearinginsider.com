import { readChainConfig } from '@bearing/chains';
import { blockAtOrBefore } from '@bearing/core';
import type { PublicClient } from 'viem';
import type { RpcPool } from '../rpc/pool';

/**
 * The last block at or before 00:00 UTC of each day, newest day first, through archive RPCs. Each
 * found block brackets the next (older) day from above, so a run of consecutive days costs a few
 * timestamp reads each. Calls `fn` per day; a day whose block search or `fn` throws is reported to
 * `onError` and the walk goes on. The same search onchain-vaults and concrete-vaults run inline.
 */
export async function forEachDayBlock(
  pool: Pick<RpcPool, 'call'>,
  chainId: number,
  head: { number: bigint; timestamp: bigint },
  days: number[],
  fn: (day: number, block: number, blockMs: number) => Promise<void>,
  onError: (day: number, err: unknown) => void,
): Promise<void> {
  const blockTimeSec = readChainConfig(chainId).blockTimeSec;
  const stamps = new Map<number, number>();
  const ts = async (n: number) => {
    const hit = stamps.get(n);
    if (hit !== undefined) return hit;
    const b = (await pool.call('archive', (c: PublicClient) =>
      c.getBlock({ blockNumber: BigInt(n) }),
    )) as { timestamp: bigint };
    const t = Number(b.timestamp);
    stamps.set(n, t);
    return t;
  };
  let hi = { number: Number(head.number), timestamp: Number(head.timestamp) };
  for (const day of days.toSorted((a, b) => b - a)) {
    const target = day / 1000;
    try {
      if (hi.timestamp <= target) continue; // that 00:00 is not behind the head yet
      let back = Math.ceil(((hi.timestamp - target) / blockTimeSec) * 1.2) + 10;
      let lo = { number: Math.max(1, hi.number - back), timestamp: 0 };
      lo.timestamp = await ts(lo.number);
      while (lo.timestamp > target && lo.number > 1) {
        back *= 2;
        lo = { number: Math.max(1, hi.number - back), timestamp: 0 };
        lo.timestamp = await ts(lo.number);
      }
      const { block } = await blockAtOrBefore(target, { timestampOf: ts, lo, hi, blockTimeSec });
      await fn(day, block, (await ts(block)) * 1000);
      hi = { number: block + 1, timestamp: target + 1 };
    } catch (err) {
      onError(day, err);
    }
  }
}

/** Newest finalized block; 64 below the head when finality is over an hour behind. */
export async function pinnedBlock(
  pool: Pick<RpcPool, 'call'>,
  now: number,
  note: (msg: string) => void,
): Promise<{ number: bigint; timestamp: bigint }> {
  let pinned = (await pool.call('any', (c: PublicClient) =>
    c.getBlock({ blockTag: 'finalized' }),
  )) as { number: bigint; timestamp: bigint };
  if (now - Number(pinned.timestamp) * 1000 > 3_600_000) {
    const latest = (await pool.call('any', (c: PublicClient) => c.getBlockNumber())) as bigint;
    pinned = (await pool.call('archive', (c: PublicClient) =>
      c.getBlock({ blockNumber: latest - 64n }),
    )) as { number: bigint; timestamp: bigint };
    note('finalized block older than an hour; read 64 below the head');
  }
  return pinned;
}
