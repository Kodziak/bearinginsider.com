import { describe, expect, test } from 'bun:test';
import type { XstockAsset, XstocksCatalogSnapshot } from '@bearing/core';
import { xstocksSupplySnapshotSchema } from '@bearing/core';
import {
  assetsByChain,
  buildCalls,
  buildPayload,
  callsPerToken,
  chunk,
  evmWallets,
  parsePaused,
  parseResults,
  type CallResult,
  type ChainRead,
  type SupplyToken,
} from './xstocks-supply';

const asset = (symbol: string, evm: XstockAsset['evm']): XstockAsset => ({
  symbol,
  name: symbol,
  isin: null,
  underlying: { symbol: null, isin: null, currency: null, exchange: null },
  halted: false,
  allowedOperations: [],
  tradingHoursMode: null,
  evm,
  other: {},
});
const A = '0x8ad3c73f833d3f9a523ab01476625f269aeb7cf0';
const B = '0x1111111111111111111111111111111111111111';
const catalog: XstocksCatalogSnapshot = {
  fetchedAt: '2026-12-08T00:00:00.000Z',
  assets: [
    asset('TSLAx', [
      { address: A.toUpperCase().replace('0X', '0x'), networks: ['Ethereum', 'Ink', 'XLayer'] },
    ]),
    asset('SPYx', [{ address: B, networks: ['Ethereum', 'BinanceSmartChain'] }]),
    asset('NOEVMx', []),
  ],
};
const W1 = '0x5f7a4c11bde4f218f0025ef444c369d838ffa2ad';
const W2 = '0x2222222222222222222222222222222222222222';
const ok = (v: bigint): CallResult => ({ status: 'success', result: v });
const bad: CallResult = { status: 'failure', error: new Error('revert') };
const E18 = 10n ** 18n;

describe('assetsByChain', () => {
  test('groups by Backed network name, lower-cases addresses, skips chains with none', () => {
    const m = assetsByChain(catalog, [1, 57073, 56, 196, 10]);
    expect(m.get(1)!.map((t) => t.symbol)).toEqual(['TSLAx', 'SPYx']);
    expect(m.get(1)![0]!.address).toBe(A);
    expect(m.get(57073)!.map((t) => t.symbol)).toEqual(['TSLAx']);
    expect(m.get(56)!.map((t) => t.symbol)).toEqual(['SPYx']);
    expect(m.get(196)!.map((t) => t.symbol)).toEqual(['TSLAx']);
    expect(m.get(10)).toEqual([]);
  });
});

describe('chunk', () => {
  test('splits into sizes, last one short, empty stays empty', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 3)).toEqual([]);
    expect(chunk([1, 2], 5)).toEqual([[1, 2]]);
    expect(() => chunk([1], 0)).toThrow();
  });
});

describe('evmWallets', () => {
  test('keeps only Evm, lower-cases and dedupes', () => {
    const out = evmWallets([
      { address: W1.toUpperCase().replace('0X', '0x'), networkType: 'Evm' },
      { address: W1, networkType: 'Evm' },
      { address: 'S7vYFF', networkType: 'Solana' },
      { address: W2, networkType: 'Evm' },
    ]);
    expect(out).toEqual([W1, W2]);
  });
});

describe('calls and parsing', () => {
  const tokens: SupplyToken[] = [
    { symbol: 'TSLAx', address: A as `0x${string}` },
    { symbol: 'SPYx', address: B as `0x${string}` },
  ];
  const wallets = [W1, W2] as `0x${string}`[];

  test('builds a fixed stride per token', () => {
    const calls = buildCalls(tokens, wallets, true);
    expect(calls.length).toBe(2 * callsPerToken(2, true));
    expect(calls.map((c) => c.functionName).slice(0, 4)).toEqual([
      'totalSupply',
      'balanceOf',
      'balanceOf',
      'multiplier',
    ]);
    expect(buildCalls(tokens, wallets, false).length).toBe(6);
  });

  test('sums wallet balances and reads the multiplier', () => {
    const { reads, failed } = parseResults(tokens, 2, true, [
      ok(45_000n * E18),
      ok(40_000n * E18),
      ok(1_468n * E18),
      ok(E18),
      ok(10n * E18),
      ok(0n),
      ok(0n),
      ok(1_007_474n * 10n ** 12n),
    ]);
    expect(failed).toEqual([]);
    expect(reads[0]).toEqual({
      symbol: 'TSLAx',
      total: 45_000n * E18,
      held: 41_468n * E18,
      multiplier: E18,
    });
    expect(reads[1]!.multiplier).toBe(1_007_474n * 10n ** 12n);
  });

  test('leaves out tokens whose supply or any balance failed, keeps the rest', () => {
    const { reads, failed } = parseResults(tokens, 2, false, [
      bad,
      ok(1n),
      ok(1n),
      ok(5n * E18),
      ok(E18),
      ok(E18),
    ]);
    expect(failed).toEqual(['TSLAx']);
    expect(reads.map((r) => r.symbol)).toEqual(['SPYx']);
    const second = parseResults(tokens, 2, false, [
      ok(9n),
      ok(1n),
      bad,
      ok(5n * E18),
      ok(E18),
      ok(E18),
    ]);
    expect(second.failed).toEqual(['TSLAx']);
  });

  test('a failed multiplier only blanks the multiplier', () => {
    const { reads } = parseResults([tokens[0]!], 1, true, [ok(7n), ok(1n), bad]);
    expect(reads).toEqual([{ symbol: 'TSLAx', total: 7n, held: 1n, multiplier: null }]);
  });

  test('rejects a result list of the wrong length', () => {
    expect(() => parseResults(tokens, 2, false, [ok(1n)])).toThrow();
  });
});

describe('buildPayload', () => {
  const read = (symbol: string, total: bigint, held: bigint, multiplier: bigint | null) => ({
    symbol,
    total,
    held,
    multiplier,
  });
  const eth: ChainRead = {
    block: 100,
    blockTime: '2026-12-08T10:00:00.000Z',
    reads: [
      read('TSLAx', 45_000n * E18, 41_468_660n * 10n ** 15n, E18),
      read('SPYx', 0n, 0n, 1_007_474n * 10n ** 12n),
    ],
    failedTokens: [],
  };
  const ink: ChainRead = {
    block: 200,
    blockTime: '2026-12-08T10:00:01.000Z',
    reads: [read('TSLAx', 46_467n * E18, 43_598n * E18, null)],
    failedTokens: [],
  };

  test('keeps only supply above zero, multiplier from Ethereum, failed chains listed', () => {
    const p = buildPayload(
      new Date('2026-12-08T10:00:05Z'),
      [W1],
      new Map([
        [1, eth],
        [57073, ink],
      ]),
      [56],
    );
    expect(() => xstocksSupplySnapshotSchema.parse(p)).not.toThrow();
    expect(p.failed).toEqual([56]);
    expect(p.chains['1']).toEqual({ block: 100, blockTime: eth.blockTime });
    expect(Object.keys(p.assets)).toEqual(['TSLAx']);
    expect(p.assets.TSLAx!.multiplier).toBe(1);
    expect(p.assets.TSLAx!.chains['1']).toEqual([45_000, 41_468.66]);
    expect(p.assets.TSLAx!.chains['57073']).toEqual([46_467, 43_598]);
    expect(p.systemWallets).toEqual([W1]);
  });

  test('no multiplier when Ethereum was not read', () => {
    const p = buildPayload(new Date(), [W1], new Map([[57073, ink]]), [1]);
    expect(p.assets.TSLAx!.multiplier).toBeNull();
  });
});

describe('pause state', () => {
  const t = [
    { symbol: 'TSLAx', address: '0x01' as const },
    { symbol: 'SPYx', address: '0x02' as const },
    { symbol: 'AAPLx', address: '0x03' as const },
  ];
  const ok = (result: unknown) => ({ status: 'success' as const, result });
  const bad = { status: 'failure' as const };

  test('lists the paused symbols and ignores failed answers', () => {
    expect(parsePaused(t, [ok(true), ok(false), bad])).toEqual({ read: true, symbols: ['TSLAx'] });
  });

  test('nothing answered is not read', () => {
    expect(parsePaused(t, [bad, bad, bad])).toEqual({ read: false, symbols: [] });
  });

  test('rejects a result list of the wrong length', () => {
    expect(() => parsePaused(t, [ok(true)])).toThrow();
  });

  test('buildPayload records the paused chains and which chains were read', () => {
    const eth: ChainRead = {
      block: 1,
      blockTime: '2026-12-08T10:00:00.000Z',
      reads: [{ symbol: 'TSLAx', total: 5n * E18, held: 0n, multiplier: E18 }],
      failedTokens: [],
      paused: { read: true, symbols: ['TSLAx', 'GONEx'] },
    };
    const p = buildPayload(new Date(), [], new Map([[1, eth]]), []);
    expect(p.pauseRead).toEqual([1]);
    expect(p.assets.TSLAx!.pausedOn).toEqual(['1']);
    expect(p.assets.GONEx).toBeUndefined();
  });
});
