import { describe, expect, test } from 'bun:test';
import {
  INITIAL_LOOKBACK,
  LOG_RANGE,
  MAX_CALLS,
  collectMultiplierEvents,
  decodeMultiplierLog,
  ethereumTokens,
  type EventSource,
  type RawLog,
} from './xstocks-multiplier-events';

const TLT = '0xd066eaac44d53ec47304048a33cdfa58c2015cd5';
const tokens = ethereumTokens([
  {
    symbol: 'TLTx',
    evm: [{ address: TLT.toUpperCase().replace('0X', '0x'), networks: ['Ethereum'] }],
  },
  { symbol: 'ARBx', evm: [{ address: '0x02', networks: ['Arbitrum'] }] },
]);
// The log read on Ethereum for TLTx: multiplier 1.0056302509360333, effective 1797000000.
const log = (over: Partial<RawLog> = {}): RawLog => ({
  address: TLT,
  blockNumber: 26_657_240n,
  transactionHash: '0xaa',
  data:
    '0x0000000000000000000000000000000000000000000000000df4b7629a6de014' +
    '000000000000000000000000000000000000000000000000000000006b252e50',
  ...over,
});

describe('decodeMultiplierLog', () => {
  test('reads the new multiplier and the activation time', () => {
    const e = decodeMultiplierLog(log(), tokens)!;
    expect(e.symbol).toBe('TLTx');
    expect(e.multiplierNew).toBeCloseTo(1.00563025, 7);
    expect(e.activatesAt).toBe(new Date(0x6b252e50 * 1000).toISOString());
    expect(e.block).toBe(26_657_240);
  });
  test('drops logs of other contracts and short data', () => {
    expect(decodeMultiplierLog(log({ address: '0x99' }), tokens)).toBeNull();
    expect(decodeMultiplierLog(log({ data: '0x01' }), tokens)).toBeNull();
  });
});

describe('ethereumTokens', () => {
  test('keeps tokens deployed on Ethereum, lower-cased', () => {
    expect([...tokens.entries()]).toEqual([[TLT, 'TLTx']]);
  });
});

describe('collectMultiplierEvents', () => {
  const src = (head: bigint, logs: RawLog[], calls: [bigint, bigint][] = []): EventSource => ({
    head: async () => head,
    logs: async (from, to) => {
      calls.push([from, to]);
      return logs.filter((l) => l.blockNumber >= from && l.blockNumber <= to);
    },
    blockTime: async () => '2026-12-18T12:09:00.000Z',
  });

  test('first run starts a lookback window back and walks forward a bounded number of calls', async () => {
    const head = 26_700_000n;
    const start = head - BigInt(INITIAL_LOOKBACK);
    const calls: [bigint, bigint][] = [];
    const out = await collectMultiplierEvents(
      src(head, [log({ blockNumber: start + 10n })], calls),
      tokens,
      undefined,
    );
    expect(calls).toHaveLength(MAX_CALLS);
    expect(calls[0]![0]).toBe(start);
    expect(calls[0]![1] - calls[0]![0] + 1n).toBe(BigInt(LOG_RANGE));
    expect(out.fromBlock).toBe(Number(start));
    expect(out.toBlock).toBe(Number(start) + MAX_CALLS * LOG_RANGE - 1);
    expect(out.events).toHaveLength(1);
    expect(out.events[0]!.loggedAt).toBe('2026-12-18T12:09:00.000Z');
  });

  test('a later run resumes after the cursor, keeps old events and dedupes', async () => {
    const first = {
      chainId: 1,
      fromBlock: 26_600_000,
      toBlock: 26_657_300,
      events: [{ ...decodeMultiplierLog(log(), tokens)!, loggedAt: null }],
    };
    const calls: [bigint, bigint][] = [];
    const again = await collectMultiplierEvents(
      src(26_658_000n, [log(), log({ blockNumber: 26_657_900n, transactionHash: '0xbb' })], calls),
      tokens,
      first,
    );
    expect(calls[0]![0]).toBe(26_657_301n);
    expect(again.toBlock).toBe(26_658_000);
    expect(again.fromBlock).toBe(26_600_000);
    expect(again.events.map((e) => e.txHash)).toEqual(['0xbb', '0xaa']);
  });

  test('stops at the first failed call and keeps the progress', async () => {
    let n = 0;
    const s: EventSource = {
      head: async () => 26_700_000n,
      logs: async () => {
        if (++n > 2) throw new Error('429');
        return [];
      },
      blockTime: async () => null,
    };
    const prev = { chainId: 1, fromBlock: 26_600_000, toBlock: 26_600_000, events: [] };
    const out = await collectMultiplierEvents(s, tokens, prev);
    expect(out.toBlock).toBe(26_600_000 + 2 * LOG_RANGE);
  });

  test('a failure before any progress throws so the caller keeps the old snapshot', async () => {
    const s: EventSource = {
      head: async () => 26_700_000n,
      logs: async () => {
        throw new Error('429');
      },
      blockTime: async () => null,
    };
    await expect(collectMultiplierEvents(s, tokens, undefined)).rejects.toThrow();
  });
});
