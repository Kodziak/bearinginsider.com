import {
  XSTOCK_MULTIPLIER_TOPIC,
  type XstockMultiplierEvent,
  type XstocksActionsSnapshot,
} from '@bearing/core';
import { formatUnits } from 'viem';

/**
 * Multiplier changes of the xStocks tokens, read from the token contracts on Ethereum. A token
 * emits one log whenever Backed sets a new multiplier (a dividend reinvested, a split): the new
 * multiplier and the time it takes effect. The scan walks forward from the block the last snapshot
 * stopped at, a bounded number of getLogs calls per run, one call for all tokens at once. The call filters on the topic only (a long address list is refused
 * by the public endpoints); logs of any other contract are dropped by address.
 */
export const MULTIPLIER_CHAIN = 1;
/** Blocks per getLogs call: Ethereum's public endpoints refuse more than 1,500 without a key. */
export const LOG_RANGE = 1_400;
/** First run looks back about 14 days (7,200 blocks a day); Backed's API lists older actions. */
export const INITIAL_LOOKBACK = 100_800;
/**
 * getLogs calls per run. The public endpoint allows about 20 a window, so a first run (72 calls)
 * takes a few runs; the scan stops on the first failed call and resumes from there next time.
 */
export const MAX_CALLS = 18;
/** Events kept in the snapshot. */
const KEEP = 3_000;

export interface RawLog {
  address: string;
  blockNumber: bigint;
  transactionHash: string;
  data: string;
}

export interface EventSource {
  head(): Promise<bigint>;
  logs(from: bigint, to: bigint): Promise<RawLog[]>;
  blockTime(block: bigint): Promise<string | null>;
}

export function decodeMultiplierLog(
  log: RawLog,
  symbolOf: ReadonlyMap<string, string>,
): Omit<XstockMultiplierEvent, 'loggedAt'> | null {
  const symbol = symbolOf.get(log.address.toLowerCase());
  const hex = log.data.replace(/^0x/, '');
  if (!symbol || hex.length < 128) return null;
  const mult = BigInt('0x' + hex.slice(0, 64));
  const at = Number(BigInt('0x' + hex.slice(64, 128)));
  if (!Number.isFinite(at) || at <= 0) return null;
  return {
    symbol,
    address: log.address.toLowerCase(),
    block: Number(log.blockNumber),
    txHash: log.transactionHash,
    multiplierNew: Number(formatUnits(mult, 18)),
    activatesAt: new Date(at * 1000).toISOString(),
  };
}

/** Tokens to watch on Ethereum: lower-case address -> symbol. */
export function ethereumTokens(
  assets: { symbol: string; evm: { address: string; networks: string[] }[] }[],
): Map<string, string> {
  const out = new Map<string, string>();
  for (const a of assets) {
    const dep = a.evm.find((e) => e.networks.includes('Ethereum'));
    if (dep) out.set(dep.address.toLowerCase(), a.symbol);
  }
  return out;
}

export async function collectMultiplierEvents(
  src: EventSource,
  tokens: ReadonlyMap<string, string>,
  prev: XstocksActionsSnapshot['onchain'] | undefined,
): Promise<NonNullable<XstocksActionsSnapshot['onchain']>> {
  const head = await src.head();
  const start = prev ? BigInt(prev.toBlock) + 1n : head - BigInt(INITIAL_LOOKBACK);
  let from = start;
  let scannedTo = BigInt(prev?.toBlock ?? Number(start) - 1);
  const found: XstockMultiplierEvent[] = [];
  for (let call = 0; call < MAX_CALLS && from <= head; call++) {
    const to = from + BigInt(LOG_RANGE) - 1n > head ? head : from + BigInt(LOG_RANGE) - 1n;
    let logs: RawLog[];
    try {
      logs = await src.logs(from, to);
    } catch (err) {
      // Rate limited or a node without the range: keep what was read and resume from here next run.
      if (scannedTo < start) throw err;
      break;
    }
    for (const log of logs) {
      const e = decodeMultiplierLog(log, tokens);
      if (e) found.push({ ...e, loggedAt: null });
    }
    scannedTo = to;
    from = to + 1n;
  }
  const times = new Map<number, string | null>();
  for (const e of found) {
    if (!times.has(e.block))
      times.set(e.block, await src.blockTime(BigInt(e.block)).catch(() => null));
    e.loggedAt = times.get(e.block) ?? null;
  }
  const seen = new Set<string>();
  const events: XstockMultiplierEvent[] = [];
  for (const e of [...found, ...(prev?.events ?? [])]) {
    const key = `${e.txHash}|${e.address}`;
    if (seen.has(key) || !tokens.has(e.address)) continue;
    seen.add(key);
    events.push(e);
  }
  events.sort((a, b) => b.block - a.block);
  return {
    chainId: MULTIPLIER_CHAIN,
    fromBlock: prev?.fromBlock ?? Number(start),
    toBlock: Number(scannedTo),
    events: events.slice(0, KEEP),
  };
}

export { XSTOCK_MULTIPLIER_TOPIC };
