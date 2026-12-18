import { describe, expect, test } from 'bun:test';
import fixture from './kamino-farms.fixture.json';
import {
  countHolders,
  currentRate,
  decodeFarmState,
  farmApy,
  FARM_STATE_SIZE,
  issuingMints,
  tokenSlice,
  userStateSlice,
  USER_STATE_SLICE,
  type FarmState,
} from './kamino-farms';

const unzip = (b64: string) => new Uint8Array(Bun.zstdDecompressSync(Buffer.from(b64, 'base64')));
const [sentora, plume] = fixture.farms.map((f) => decodeFarmState(f.address, unzip(f.data))!) as [
  FarmState,
  FarmState,
];
const PYUSD = '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const price = (usd: number) => ({ usd, reserve: 'R', asOf: fixture.blockTime });

describe('kamino farm decode (read 2026-12-18)', () => {
  test('Sentora PYUSD vault farm: one PYUSD reward, shares staked', () => {
    expect(sentora.stakeMint).toBe('DCqyVY1SFCwq8unnexv9pjujVAC7jsmjfoUWBrNLvbY');
    expect(sentora.vaultId).toBe('A2wsxhA7pF4B2UKVfXocb6TAAP9ipfPJam6oMKgDE5BK');
    expect(sentora.delegateAuthority).toBeNull();
    expect(sentora.timeUnit).toBe(0);
    expect(sentora.rewards).toHaveLength(1);
    expect(sentora.rewards[0]!.mint).toBe(PYUSD);
    expect(sentora.rewards[0]!.decimals).toBe(6);
    expect(sentora.rewards[0]!.curve).toEqual([{ tsStart: 0n, rate: 138_887n }]);
    // Active stake is 10^18-scaled and tracks the staked amount.
    expect(Number(sentora.activeStakeScaled) / 1e18 / Number(sentora.totalStaked)).toBeCloseTo(
      1,
      6,
    );
  });

  test('rejects other accounts', () => {
    expect(decodeFarmState('x', new Uint8Array(FARM_STATE_SIZE))).toBeNull();
    expect(decodeFarmState('x', unzip(fixture.farms[0]!.data).subarray(0, 100))).toBeNull();
  });

  test('farm APY: reward a year in USD over the staked shares in USD', () => {
    const a = farmApy(sentora, 6, 1.03, new Map([[PYUSD, price(1)]]), fixture.blockTime);
    if (!a.ok) throw new Error('unsupported');
    const perYear = (138_887 / 1e6) * 365 * 86_400;
    expect(a.rewards[0]!.perYear).toBeCloseTo(perYear, 6);
    expect(a.staked).toBeCloseTo(Number(sentora.activeStakeScaled) / 1e18 / 1e6, 6);
    expect(a.apy).toBeCloseTo(perYear / (a.staked * 1.03), 12);
    // Kamino's API stated 4.33% at a smaller stake earlier that day; this read gives about 4.2%.
    expect(a.apy!).toBeGreaterThan(0.04);
    expect(a.apy!).toBeLessThan(0.045);
  });

  test('a reward with nothing left to issue adds 0 and needs no price', () => {
    expect(issuingMints(plume, fixture.blockTime)).toEqual([USDC]);
    const a = farmApy(plume, 6, 1, new Map([[USDC, price(1)]]), fixture.blockTime);
    if (!a.ok) throw new Error('unsupported');
    expect(a.rewards[0]).toMatchObject({ perYear: 0, apy: 0, usd: null });
    expect(a.apy).toBeCloseTo(((14_054 / 1e6) * 365 * 86_400) / a.stakedUsd, 12);
  });

  test('an issuing reward without a price leaves the APY unknown', () => {
    const a = farmApy(plume, 6, 1, new Map(), fixture.blockTime);
    expect(a.ok && a.apy).toBeNull();
  });

  test('farms issuing in another way are not computed', () => {
    const p = new Map([[PYUSD, price(1)]]);
    const t = fixture.blockTime;
    expect(farmApy({ ...sentora, timeUnit: 1 }, 6, 1, p, t)).toEqual({
      ok: false,
      unsupported: 'issues per slot',
    });
    expect(farmApy({ ...sentora, scopePriceId: 3n }, 6, 1, p, t).ok).toBe(false);
    expect(farmApy({ ...sentora, delegateAuthority: 'D' }, 6, 1, p, t).ok).toBe(false);
    const constant = { ...sentora, rewards: [{ ...sentora.rewards[0]!, rewardType: 1 }] };
    expect(farmApy(constant, 6, 1, p, t)).toEqual({ ok: false, unsupported: 'constant reward' });
  });

  test('current rate is the last curve point that has started', () => {
    const r = {
      ...sentora.rewards[0]!,
      curve: [
        { tsStart: 100n, rate: 5n },
        { tsStart: 200n, rate: 7n },
      ],
    };
    expect(currentRate(r, 150)).toBe(5n);
    expect(currentRate(r, 200)).toBe(7n);
    expect(currentRate(r, 50)).toBe(0n);
  });
});

describe('holders', () => {
  const owner = (n: number) => Buffer.alloc(32, n);
  test('token and user-state slices decode owner and amounts', () => {
    const t = Buffer.alloc(40);
    owner(7).copy(t, 0);
    t.writeBigUInt64LE(123n, 32);
    expect(tokenSlice(t)?.amount).toBe(123n);
    const u = Buffer.alloc(USER_STATE_SLICE.length);
    owner(9).copy(u, 0);
    u.writeBigUInt64LE(5n, 360 + 8); // high half of active stake
    u.writeBigUInt64LE(2n, 376);
    const s = userStateSlice(u)!;
    expect(s.active).toBe(5n << 64n);
    expect(s.pending).toBe(2n);
    expect(tokenSlice(t)!.owner).not.toBe(s.owner);
  });

  test('counts each owner once, non-zero only, without the farm custody', () => {
    const n = countHolders(
      [
        { owner: 'a', amount: 1n },
        { owner: 'a', amount: 2n },
        { owner: 'b', amount: 0n },
        { owner: 'farm', amount: 99n },
      ],
      [
        { owner: 'a', active: 1n, pending: 0n },
        { owner: 'c', active: 0n, pending: 1n },
        { owner: 'd', active: 0n, pending: 0n },
      ],
      new Set(['farm']),
    );
    expect(n).toBe(2); // a and c
  });
});
