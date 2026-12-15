import { describe, expect, test } from 'bun:test';
import {
  LENDING_DISCRIMINATOR,
  LENDING_SIZE,
  base58,
  decodeLending,
  jupiterLendPool,
  realisedApy,
} from './jupiter-lend';

/** A Lending account with the given fields, laid out as the IDL says (borsh, little endian). */
function lending(o: { mintByte: number; decimals: number; tep: bigint; lep: bigint; ts: bigint }) {
  const data = new Uint8Array(LENDING_SIZE);
  data.set(LENDING_DISCRIMINATOR, 0);
  data.fill(o.mintByte, 8, 40);
  data.fill(7, 40, 72);
  const v = new DataView(data.buffer);
  v.setUint16(72, 3, true);
  data[74] = o.decimals;
  v.setBigUint64(107, o.lep, true);
  v.setBigUint64(115, o.tep, true);
  v.setBigUint64(123, o.ts, true);
  return data;
}

describe('base58', () => {
  test('leading zero bytes become 1s; the system program is all ones', () => {
    expect(base58(new Uint8Array(32))).toBe('1'.repeat(32));
    expect(base58(Uint8Array.from([0, 0, 1]))).toBe('112');
    // The discriminator as it is sent in the memcmp filter.
    expect(base58(Uint8Array.from([135, 199, 82, 16, 249, 131, 182, 241]))).toHaveLength(11);
  });
});

describe('decodeLending', () => {
  const data = lending({
    mintByte: 1,
    decimals: 6,
    tep: 1_073_166_787_390n,
    lep: 1_052_292_036_029n,
    ts: 1_797_347_891n,
  });

  test('fields at the IDL offsets, prices over 1e12', () => {
    const a = decodeLending('pool', data)!;
    expect(a.lendingId).toBe(3);
    expect(a.decimals).toBe(6);
    expect(a.tokenExchangePrice).toBeCloseTo(1.07316678739, 11);
    expect(a.liquidityExchangePrice).toBeCloseTo(1.052292036029, 11);
    expect(a.lastUpdate).toBe(1_797_347_891);
    expect(a.mint).toBe(base58(new Uint8Array(32).fill(1)));
  });

  test('wrong size or discriminator: null', () => {
    expect(decodeLending('x', data.subarray(0, 100))).toBeNull();
    const other = data.slice();
    other[0] = 0;
    expect(decodeLending('x', other)).toBeNull();
  });
});

describe('jupiterLendPool', () => {
  const usdc = {
    address: 'pool',
    mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    fTokenMint: 'jl',
    lendingId: 1,
    decimals: 6,
    tokenExchangePrice: 1.1,
    liquidityExchangePrice: 1.05,
    lastUpdate: 1_797_347_891,
  };

  test('assets = jlToken supply × exchange price; USD only for USD mints', () => {
    const p = jupiterLendPool(usdc, 1_000_000_000n);
    expect(p.fTokenSupply).toBe(1000);
    expect(p.totalAssets).toBeCloseTo(1100, 9);
    expect(p.tvlUsd).toBeCloseTo(1100, 9);
    expect(p.usdSymbol).toBe('USDC');
    expect(
      jupiterLendPool({ ...usdc, mint: 'So11111111111111111111111111111111111111112' }, 1n).tvlUsd,
    ).toBeNull();
  });

  test('no supply read: no size', () => {
    const p = jupiterLendPool(usdc, null);
    expect(p.totalAssets).toBeNull();
    expect(p.tvlUsd).toBeNull();
  });
});

describe('realisedApy', () => {
  test('compounded to a year, null for bad inputs', () => {
    expect(realisedApy(1, 1.01, 365)).toBeCloseTo(0.01, 12);
    expect(realisedApy(1, 1.005, 30)).toBeCloseTo(Math.pow(1.005, 365 / 30) - 1, 12);
    expect(realisedApy(0, 1, 30)).toBeNull();
  });
});
