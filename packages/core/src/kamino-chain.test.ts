import { describe, expect, test } from 'bun:test';
import fixture from './kamino-chain.fixture.json';
import {
  capTokens,
  ctokenRate,
  curveRate,
  decodeKlendReserve,
  decodeKvault,
  decodeMarketName,
  kvaultHoldings,
  mintPrices,
  reserveSupplyAt,
  type KlendReserve,
} from './kamino-chain';

const unzip = (b64: string) => new Uint8Array(Bun.zstdDecompressSync(Buffer.from(b64, 'base64')));
const vault = decodeKvault(fixture.vault.address, unzip(fixture.vault.data))!;
const reserves = new Map(
  fixture.reserves.map((r) => [r.address, decodeKlendReserve(r.address, unzip(r.data))!] as const),
);
const at = { slot: fixture.slot, unix: fixture.blockTime };

describe('kamino chain decode (Galaxy USDT, read 2026-12-18)', () => {
  test('vault state matches the values Kamino’s API listed', () => {
    expect(vault).not.toBeNull();
    expect(vault.name).toBe('Galaxy USDT');
    expect(vault.admin).toBe('FBDoY5b8euhZXRrgrQLPsTtep5V2z6v7J9pF2GzB4yJT');
    expect(vault.allocationAdmin).toBe('FBDoY5b8euhZXRrgrQLPsTtep5V2z6v7J9pF2GzB4yJT');
    expect(vault.sharesMint).toBe('CHwmd7u8SEVcnTnmhbwJd3aiSTkKbxMgWTYataVt6TCN');
    expect(vault.tokenMint).toBe('Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB');
    expect(vault.tokenDecimals).toBe(6);
    expect(vault.performanceFeeBps).toBe(0);
    expect(vault.managementFeeBps).toBe(25);
    expect(new Date(vault.creationTs * 1000).toISOString()).toBe('2026-04-28T22:20:22.000Z');
    expect(vault.allocations.map((a) => a.reserve).toSorted()).toEqual(
      [...reserves.keys()].toSorted(),
    );
  });

  test('reserves decode their market, token, LTV and curve', () => {
    const sol = reserves.get('H3t6qZ1JkguCNTi9uzVKqQ7dvt2cum4XiXWom6Gn5e5S')!;
    expect(sol.symbol).toBe('USDT');
    expect(sol.mint).toBe(vault.tokenMint);
    expect(sol.loanToValuePct).toBe(80);
    expect(sol.curve.at(-1)![0]).toBe(1);
    expect(sol.marketPrice).toBeGreaterThan(0.99);
    expect(sol.marketPrice).toBeLessThan(1.01);
  });

  test('tokens per share and AUM match the API read right after, within 0.1 bp', () => {
    const h = kvaultHoldings(vault, reserves, at)!;
    const api = Number(fixture.api.tokensPerShare);
    expect(Math.abs(h.tokensPerShare! / api - 1)).toBeLessThan(1e-5);
    const apiAum = Number(fixture.api.tokensAvailable) + Number(fixture.api.tokensInvested);
    expect(Math.abs(h.aum / apiAum - 1)).toBeLessThan(1e-5);
    expect(h.available).toBeCloseTo(Number(fixture.api.tokensAvailable), 2);
  });

  test('a missing reserve with cTokens held gives no holdings', () => {
    const held = vault.allocations.find((a) => a.ctokens > 0n)!;
    const partial = new Map(reserves);
    partial.delete(held.reserve);
    expect(kvaultHoldings(vault, partial, at)).toBeNull();
  });

  test('wrong size or discriminator does not decode', () => {
    expect(decodeKvault('x', new Uint8Array(10))).toBeNull();
    const bytes = unzip(fixture.vault.data);
    bytes[0] = 0;
    expect(decodeKvault('x', bytes)).toBeNull();
    expect(decodeKlendReserve('x', new Uint8Array(8624))).toBeNull();
  });
});

describe('kamino chain arithmetic', () => {
  const base = reserves.get('H3t6qZ1JkguCNTi9uzVKqQ7dvt2cum4XiXWom6Gn5e5S')!;

  test('curve interpolates linearly and clamps at 100%', () => {
    const curve: [number, number][] = [
      [0, 0],
      [0.8, 0.08],
      [1, 0.5],
    ];
    expect(curveRate(curve, 0.4)).toBeCloseTo(0.04);
    expect(curveRate(curve, 0.9)).toBeCloseTo(0.29);
    expect(curveRate(curve, 1.2)).toBe(0.5);
    expect(curveRate([[0, 0]], 0.5)).toBeNull();
  });

  test('interest since the last refresh grows the supply; none without elapsed time', () => {
    const r: KlendReserve = { ...base, interestRateBasis: 1, lastUpdateTs: 1_000 };
    const s0 = reserveSupplyAt(r, { slot: 0, unix: 1_000 });
    const s1 = reserveSupplyAt(r, { slot: 0, unix: 1_000 + 86_400 });
    expect(s1).toBeGreaterThan(s0);
    // A day at a few percent: well under 0.1% of supply.
    expect(s1 / s0 - 1).toBeLessThan(0.001);
    expect(ctokenRate({ ...r, ctokenSupply: 0n }, { slot: 0, unix: 2_000 })).toBe(1);
  });

  test('u64::MAX is no cap', () => {
    expect(capTokens(2n ** 64n - 1n, 6)).toBeNull();
    expect(capTokens(1_500_000n, 6)).toBe(1.5);
  });

  test('mint price comes from the reserve refreshed last', () => {
    const a = { ...base, address: 'A', marketPrice: 0.999, marketPriceTs: 10 };
    const b = { ...base, address: 'B', marketPrice: 1.001, marketPriceTs: 20 };
    expect(mintPrices([a, b], 100).get(base.mint)).toEqual({ usd: 1.001, reserve: 'B', asOf: 20 });
    expect(mintPrices([{ ...a, marketPrice: 0 }], 100).size).toBe(0);
    // A stored price over 7 days old is not used.
    expect(mintPrices([b], 20 + 8 * 86_400).size).toBe(0);
  });

  test('market name trims the zero padding', () => {
    const slice = new Uint8Array(32);
    slice.set(new TextEncoder().encode('Main Market'));
    expect(decodeMarketName(slice)).toBe('Main Market');
    expect(decodeMarketName(new Uint8Array(32))).toBeNull();
  });
});
