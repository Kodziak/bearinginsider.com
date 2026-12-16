import { describe, expect, mock, test } from 'bun:test';
import fixture from '../../../../packages/core/src/curvance.fixture.json';
import { curvanceSnapshotSchema } from '@bearing/core';

// curvance.ts is server-only; the pure functions under test need none of it.
mock.module('server-only', () => ({}));
const { curvanceOffer, toCurvanceData } = await import('./curvance');

const snap = curvanceSnapshotSchema.parse(fixture);
const NOW = Date.parse('2026-12-16T12:00:00Z');
const data = toCurvanceData(snap, '2026-12-16T12:00:00Z', NOW);

describe('curvance headline', () => {
  test('counts lend-token deposits of markets that are not paused, once', () => {
    const open = snap.markets.filter((m) => !m.redeemPaused && !m.liquidationPaused);
    const lend = open.flatMap((m) => m.tokens).filter((t) => t.role === 'lend');
    expect(data.suppliedUsd).toBeCloseTo(
      lend.reduce((a, t) => a + (t.totalAssetsUsd ?? 0), 0),
      2,
    );
    expect(data.rows.filter((r) => !r.inPausedMarket).length).toBe(lend.length);
  });

  test('collateral-only deposits are apart and never in supplied', () => {
    const coll = snap.markets
      .filter((m) => !m.redeemPaused && !m.liquidationPaused)
      .flatMap((m) => m.tokens)
      .filter((t) => t.role === 'collateral');
    expect(data.collateralUsd).toBeCloseTo(
      coll.reduce((a, t) => a + (t.totalAssetsUsd ?? 0), 0),
      2,
    );
    // A collateral-only token has no row.
    expect(data.rows.every((r) => r.token.role === 'lend')).toBe(true);
  });

  test('the paused market is shown apart and offers nothing', () => {
    expect(data.paused.markets).toContain('eBTC | WBTC');
    const rows = data.rows.filter((r) => r.inPausedMarket);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.state).toBe('paused');
      expect(curvanceOffer(r)).toBe(false);
    }
    expect(data.paused.suppliedUsd).toBeGreaterThan(0);
  });

  test('a matured principal-token market is not offered as open', () => {
    const later = toCurvanceData(snap, '2026-12-16T12:00:00Z', Date.parse('2030-01-01T00:00:00Z'));
    const pt = later.rows.filter((r) => r.market.expiry !== null && !r.inPausedMarket);
    expect(pt.length).toBeGreaterThan(0);
    for (const r of pt) {
      expect(r.state).toBe('matured');
      expect(curvanceOffer(r)).toBe(false);
    }
  });

  test('an offer has a supply rate and open debt, never 0% for nothing', () => {
    for (const r of data.rows.filter(curvanceOffer)) {
      expect(r.token.supplyApy).not.toBeNull();
      expect(r.token.debt).toBeGreaterThan(0);
    }
  });
});
