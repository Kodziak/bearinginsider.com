import { describe, expect, test } from 'bun:test';
import {
  buildAtomaVaultHistory,
  buildDepositWindow,
  medianOf,
  observedCadence,
  pairRedemptions,
  percentile,
  summarizeRedemptions,
} from './derived-facts';

const H = 3_600_000;
const V = '1:0xabc';

describe('percentile', () => {
  test('interpolates and handles edges', () => {
    expect(percentile([], 0.5)).toBeNull();
    expect(percentile([5], 0.9)).toBe(5);
    expect(percentile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(percentile([0, 10], 0.9)).toBe(9);
    expect(medianOf([3, 1, 2])).toBe(2);
  });
});

describe('pairRedemptions', () => {
  const req = (id: string, at: number, tokenOut: string | null = '0xusdc') => ({
    vault: V,
    requestId: id,
    at,
    tokenOut,
  });

  test('pairs per vault and request id, first decision wins', () => {
    const r = pairRedemptions(
      [req('0', 0), req('1', 0), req('2', 0), req('0', 0)],
      [
        { vault: V, requestId: '0', at: 2 * H, kind: 'approve' },
        { vault: V, requestId: '0', at: 1 * H, kind: 'approve' },
        { vault: V, requestId: '1', at: 5 * H, kind: 'reject' },
        { vault: '1:0xother', requestId: '2', at: 9 * H, kind: 'approve' },
      ],
    );
    expect(r.paired.map((p) => [p.requestId, p.status, p.hours])).toEqual([
      ['0', 'approved', 1],
      ['1', 'rejected', null],
      ['2', 'open', null],
    ]);
    expect(r.decisionsWithoutRequest).toBe(1);
  });

  test('drops decisions dated before the request and flags fiat', () => {
    const r = pairRedemptions(
      [req('0', 10 * H), req('1', 0, '0x0000000000000000000000000000000000000000')],
      [{ vault: V, requestId: '0', at: 5 * H, kind: 'approve' }],
    );
    expect(r.decisionsBeforeRequest).toBe(1);
    expect(r.paired).toHaveLength(1);
    expect(r.paired[0]!.fiat).toBe(true);
  });
});

describe('summarizeRedemptions', () => {
  test('window by request time, stats over approved only', () => {
    const now = 100 * H;
    const { paired } = pairRedemptions(
      [
        { vault: V, requestId: '0', at: 0, tokenOut: 'x' },
        { vault: V, requestId: '1', at: 60 * H, tokenOut: 'x' },
        { vault: V, requestId: '2', at: 70 * H, tokenOut: 'x' },
        { vault: V, requestId: '3', at: 80 * H, tokenOut: 'x' },
      ],
      [
        { vault: V, requestId: '0', at: 1 * H, kind: 'approve' },
        { vault: V, requestId: '1', at: 62 * H, kind: 'approve' },
        { vault: V, requestId: '2', at: 74 * H, kind: 'reject' },
      ],
    );
    const recent = summarizeRedemptions(paired, now, 50 * H, 7);
    expect(recent).toMatchObject({
      requests: 3,
      approved: 1,
      rejected: 1,
      open: 1,
      medianHours: 2,
      p90Hours: 2,
      oldestOpenHours: 20,
      instant: 7,
    });
    const all = summarizeRedemptions(paired, now, null, 0);
    expect(all.requests).toBe(4);
    expect(all.medianHours).toBe(1.5);
  });
});

describe('observedCadence', () => {
  test('median interval, longest gap and window', () => {
    const t = [0, 1, 3, 10, 11].map((h) => h * H);
    const all = observedCadence(t, null);
    expect(all).toMatchObject({ updates: 5, medianIntervalHours: 1.5, longestGapHours: 7 });
    const recent = observedCadence(t, 5 * H);
    expect(recent.updates).toBe(2);
    expect(recent.longestGapHours).toBe(7);
    expect(recent.medianIntervalHours).toBe(4);
  });
  test('fewer than two updates', () => {
    expect(observedCadence([H], null).medianIntervalHours).toBeNull();
    expect(observedCadence([], null).updates).toBe(0);
  });
});

describe('buildDepositWindow', () => {
  test('splits routes, sums stable fees only', () => {
    const symbols = new Map([['1:0xusdc', 'USDC']]);
    const w = buildDepositWindow(
      [
        {
          slug: 'a',
          chainId: 1,
          tokenIn: '0xUSDC',
          kind: 'instant',
          recent: true,
          deposits: 3,
          amount: 30,
          fee: 0.3,
          feeDeposits: 1,
        },
        {
          slug: 'a',
          chainId: 1,
          tokenIn: '0xusdc',
          kind: 'request',
          recent: true,
          deposits: 1,
          amount: 5,
          fee: 0,
          feeDeposits: 0,
        },
        {
          slug: 'a',
          chainId: 1,
          tokenIn: '0xwbtc',
          kind: 'instant',
          recent: true,
          deposits: 2,
          amount: 1,
          fee: 0.01,
          feeDeposits: 2,
        },
      ],
      4,
      symbols,
    );
    expect(w).toMatchObject({
      deposits: 6,
      instant: 5,
      request: 1,
      depositors: 4,
      withFee: 3,
      feeUsdStable: 0.3,
    });
    expect(w.tokens[0]).toMatchObject({ symbol: 'USDC', deposits: 4, amount: 35 });
  });
});

describe('buildAtomaVaultHistory', () => {
  const log = (at: number, args: Record<string, unknown>, i = 0) => ({
    slug: 's',
    at,
    txHash: `0x${at}`,
    logIndex: i,
    args,
  });
  test('fees valued at hwm, caps with old value, epochs joined', () => {
    const h = buildAtomaVaultHistory({
      fees: [log(1, { feeShares: '2000000000000', newHwm: '1500000000000' })],
      caps: [log(1, { newCap: '10000000000' }), log(2, { newCap: '50000000000' })],
      upgrades: [log(1, { implementation: '0xABC' })],
      withdrawals: [
        log(1, { shares: '1000000000000', requestEpoch: '1', settlementEpoch: '2' }),
        log(2, { shares: '500000000000', requestEpoch: '1', settlementEpoch: '2' }),
      ],
      settled: [
        log(3, { epochId: '2', totalShares: '1500000000000', settlementNav: '1100000000000' }),
      ],
    });
    expect(h.fees.totalValueUsdc).toBeCloseTo(3);
    expect(h.caps.map((c) => [c.oldCap, c.newCap])).toEqual([
      [10000, 50000],
      [null, 10000],
    ]);
    expect(h.upgrades[0]!.implementation).toBe('0xabc');
    expect(h.epochs[0]).toMatchObject({
      epoch: 2,
      requests: 2,
      requestedShares: 1.5,
      settledShares: 1.5,
      settlementNav: 1.1,
    });
  });
});
