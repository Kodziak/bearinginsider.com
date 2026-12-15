import { describe, expect, test } from 'bun:test';
import { CALLDATA, decodeAggregate3, encodeAggregate3 } from './multicall';

const word = (hex: string) => hex.padStart(64, '0');
const HOLDER = '0x593ccca4c4bf58b7526a4c164ceef4003c6388db';
const A = '0x119dd7daff816f29d7ee47596ae5e4bdc4299165';
const B = '0x80e1048ede66ec4c364b4f22c8768fc657ff6a42';

/** The balanceOf-only encoder the page used before, kept as the reference. */
function legacy(targets: string[], holder: string) {
  const callData = `70a08231${word(holder.slice(2))}`.padEnd(128, '0');
  const size = 32 * 4 + 64;
  const offsets = targets.map((_, i) => word((targets.length * 32 + i * size).toString(16)));
  const els = targets.map(
    (t) => `${word(t.slice(2))}${word('1')}${word('60')}${word('24')}${callData}`,
  );
  return `0x82ad56cb${word('20')}${word(targets.length.toString(16))}${offsets.join('')}${els.join('')}`;
}

/** An aggregate3 return of (bool success, bytes returnData)[] with one word or empty data each. */
function result(items: ({ ok: boolean; value: bigint } | { ok: boolean; empty: true })[]) {
  const els = items.map((it) =>
    'empty' in it
      ? `${word(it.ok ? '1' : '0')}${word('40')}${word('0')}`
      : `${word(it.ok ? '1' : '0')}${word('40')}${word('20')}${word(it.value.toString(16))}`,
  );
  const offsets: string[] = [];
  let at = items.length * 32;
  for (const e of els) {
    offsets.push(word(at.toString(16)));
    at += e.length / 2;
  }
  return `0x${word('20')}${word(items.length.toString(16))}${offsets.join('')}${els.join('')}`;
}

describe('multicall3 aggregate3', () => {
  test('balanceOf calls encode exactly as before', () => {
    const calls = [A, B].map((target) => ({ target, data: CALLDATA.balanceOf(HOLDER) }));
    expect(encodeAggregate3(calls)).toBe(legacy([A, B], HOLDER));
  });

  test('4-byte calls sit between 36-byte ones with the right offsets', () => {
    const hex = encodeAggregate3([
      { target: A, data: CALLDATA.balanceOf(HOLDER) },
      { target: A, data: CALLDATA.decimals() },
      { target: B, data: CALLDATA.totalSupply() },
    ]).slice(10);
    const at = (byte: number) => Number(BigInt(`0x${hex.slice(byte * 2, byte * 2 + 64)}`));
    // Offsets of the three elements, relative to the start of the offsets area (byte 64).
    expect([at(64), at(96), at(128)]).toEqual([96, 96 + 192, 96 + 192 + 160]);
    // Second element: length 4, then the selector padded to one word.
    expect(at(64 + 288 + 96)).toBe(4);
    expect(hex.slice((64 + 288 + 128) * 2, (64 + 288 + 128) * 2 + 8)).toBe('313ce567');
  });

  test('decodes values, failed calls and empty return data', () => {
    const out = decodeAggregate3(
      result([
        { ok: true, value: 6n },
        { ok: false, value: 1n },
        { ok: true, empty: true },
        { ok: true, value: 10n ** 24n },
      ]),
      4,
    );
    expect(out).toEqual([6n, null, null, 10n ** 24n]);
  });
});
