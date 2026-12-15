/**
 * Multicall3 aggregate3 over plain JSON-RPC, no client library: encoding of the calls and decoding
 * of the first return word of each. Pure, so it is tested without a chain.
 */

export const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';

const word = (hex: string) => hex.padStart(64, '0');

/** Calldata of the reads the address page makes. */
export const CALLDATA = {
  balanceOf: (holder: string) => `0x70a08231${word(holder.slice(2).toLowerCase())}`,
  totalSupply: () => '0x18160ddd',
  decimals: () => '0x313ce567',
} as const;

/** aggregate3((address,bool,bytes)[]) with allowFailure = true on every call. */
export function encodeAggregate3(calls: { target: string; data: string }[]): string {
  const elements = calls.map(({ target, data }) => {
    const body = data.startsWith('0x') ? data.slice(2) : data;
    const len = body.length / 2;
    const padded = body.padEnd(Math.ceil(len / 32) * 64, '0');
    return `${word(target.slice(2).toLowerCase())}${word('1')}${word('60')}${word(len.toString(16))}${padded}`;
  });
  const offsets: string[] = [];
  let at = calls.length * 32;
  for (const el of elements) {
    offsets.push(word(at.toString(16)));
    at += el.length / 2;
  }
  return `0x82ad56cb${word('20')}${word(calls.length.toString(16))}${offsets.join('')}${elements.join('')}`;
}

/** First return word of each call as a bigint; null when the call failed or returned under 32 bytes. */
export function decodeAggregate3(hex: string, count: number): (bigint | null)[] {
  const data = hex.startsWith('0x') ? hex.slice(2) : hex;
  const at = (byte: number) => BigInt(`0x${data.slice(byte * 2, byte * 2 + 64) || '0'}`);
  const arrayStart = Number(at(0));
  const base = arrayStart + 32;
  const out: (bigint | null)[] = [];
  for (let i = 0; i < count; i++) {
    const el = base + Number(at(arrayStart + 32 + i * 32));
    const ok = at(el) === 1n;
    const bytesAt = el + Number(at(el + 32));
    const len = Number(at(bytesAt));
    out.push(ok && len >= 32 ? at(bytesAt + 32) : null);
  }
  return out;
}
