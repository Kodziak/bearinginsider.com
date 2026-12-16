import { describe, expect, test } from 'bun:test';
import {
  assetOptions,
  collateralOnlyNote,
  fitOf,
  parseRouteQuery,
  quickAssets,
  routeHref,
  routesFor,
  type Family,
  type Route,
} from './asset-routes';

const route = (o: Partial<Route> & { id: string }): Route => ({
  kind: 'vault',
  asset: 'USDC',
  name: o.id,
  detail: '',
  href: `/vaults/${o.id}`,
  logo: null,
  chainId: 1,
  apy: null,
  apyLabel: null,
  apyNote: null,
  exit: null,
  tvlUsd: null,
  roomUsd: null,
  roomLabel: null,
  source: 'test',
  asOf: null,
  unranked: null,
  ...o,
});

const family = (s: string): Family =>
  /usd/i.test(s) ? 'USD' : /eth$/i.test(s) ? 'ETH' : /btc$/i.test(s) ? 'BTC' : 'OTHER';

describe('routes by asset', () => {
  const routes = [
    route({ id: 'a', tvlUsd: 5e6 }),
    route({ id: 'b', tvlUsd: 9e6, chainId: 42161 }),
    route({ id: 'c', tvlUsd: null }),
    route({ id: 'm', kind: 'supply', tvlUsd: 2e6 }),
    route({ id: 'w', asset: 'WETH', tvlUsd: 1e9 }),
    route({ id: 'u', asset: 'USDT', tvlUsd: 1e6 }),
  ];

  const q = { asset: 'USDC', chain: null, kind: null, sort: 'size' } as const;

  test('one list with the count of each kind, largest size first, no size last', () => {
    const l = routesFor(routes, q);
    expect(l.counts).toEqual({ vault: 3, supply: 1, loop: 0 });
    expect(l.routes.map((r) => r.id)).toEqual(['b', 'a', 'm', 'c']);
  });

  test('the kind switch narrows the list and leaves the counts alone', () => {
    const l = routesFor(routes, { ...q, kind: 'supply' });
    expect(l.counts.vault).toBe(3);
    expect(l.routes.map((r) => r.id)).toEqual(['m']);
  });

  test('by APY: highest first, then unranked rows, then rows with no figure', () => {
    const l = routesFor(
      [
        route({ id: 'none', tvlUsd: 9e9 }),
        route({ id: 'low', apy: 0.02 }),
        route({ id: 'dry', kind: 'loop', apy: 0.9, unranked: 'under $1,000 left to borrow' }),
        route({ id: 'high', kind: 'supply', apy: 0.08 }),
        route({ id: 'negative', apy: -0.01 }),
      ],
      { ...q, sort: 'apy' },
    );
    expect(l.routes.map((r) => r.id)).toEqual(['high', 'low', 'negative', 'dry', 'none']);
  });

  test('the chain filter keeps one chain; no asset gives nothing', () => {
    expect(routesFor(routes, { ...q, chain: 42161 }).routes.map((r) => r.id)).toEqual(['b']);
    expect(routesFor(routes, { ...q, asset: null }).routes).toEqual([]);
  });

  test('assets are grouped by family, each family biggest first', () => {
    const o = assetOptions(routes, family);
    expect(o.map((g) => g.family)).toEqual(['USD', 'ETH']);
    expect(o[0]!.assets.map((a) => [a.symbol, a.routes])).toEqual([
      ['USDC', 4],
      ['USDT', 1],
    ]);
  });

  test('an amount is set against size and room; missing figures stay unknown', () => {
    expect(fitOf({ tvlUsd: 1e6, roomUsd: 5e4 }, 1e5)).toEqual({ shareOfTvl: 0.1, fits: false });
    expect(fitOf({ tvlUsd: 1e6, roomUsd: null }, 1e5)).toEqual({ shareOfTvl: 0.1, fits: null });
    expect(fitOf({ tvlUsd: null, roomUsd: 2e5 }, 1e5)).toEqual({ shareOfTvl: null, fits: true });
    expect(fitOf({ tvlUsd: 1e6, roomUsd: 1 }, null)).toEqual({ shareOfTvl: null, fits: null });
  });

  test('the query keeps known assets only, case-insensitively, and drops bad numbers', () => {
    const known = new Set(['USDC', 'WETH']);
    expect(parseRouteQuery({ asset: 'usdc', amount: '10,000', chain: '1' }, known)).toEqual({
      asset: 'USDC',
      amount: 10000,
      chain: 1,
      kind: null,
      sort: 'apy',
    });
    expect(parseRouteQuery({ asset: 'DOGE', amount: '-5', chain: 'eth' }, known)).toEqual({
      asset: null,
      amount: null,
      chain: null,
      kind: null,
      sort: 'apy',
    });
    expect(parseRouteQuery({ asset: ['WETH', 'USDC'], amount: '1e9' }, known).amount).toBeNull();
  });

  test('the quick picks are the tokens with most routes, the chosen one always among them', () => {
    const many = [
      route({ id: 'a', asset: 'USDC' }),
      route({ id: 'b', asset: 'USDC' }),
      route({ id: 'c', asset: 'USDT', tvlUsd: 9 }),
      route({ id: 'd', asset: 'WETH', tvlUsd: 5 }),
    ];
    const picks = (selected?: string) =>
      quickAssets(assetOptions(many, family), 2, selected).map((a) => a.symbol);
    expect(picks()).toEqual(['USDC', 'USDT']);
    expect(picks('USDT')).toEqual(['USDC', 'USDT']);
    // Same number of chips, so the picker keeps its height.
    expect(picks('WETH')).toEqual(['USDC', 'WETH']);
  });

  test('links carry only the set values', () => {
    expect(routeHref({ asset: 'USDC', amount: 5000, chain: null })).toBe(
      '/routes?asset=USDC&amount=5000',
    );
    expect(routeHref({})).toBe('/routes');
  });
});

describe('collateral-only reserves', () => {
  test('kHYPE on Tydro: no base LTV, one e-mode', () => {
    expect(
      collateralOnlyNote({ ltv: 0, eMode: { ltv: 0.65, debts: ['USDG'] }, incentivesApr: null }),
    ).toBe('Collateral only: no supply rate; up to 65% in e-mode (borrows USDG)');
  });

  test('a dust LTV is not a loan, and incentives are named apart from a rate', () => {
    expect(collateralOnlyNote({ ltv: 0.0005, eMode: null, incentivesApr: 0.0475 })).toBe(
      'Collateral only: no supply rate; nothing can be borrowed against it now. Merkl incentives 4.75% APR, with the campaign’s own conditions',
    );
    expect(collateralOnlyNote({ ltv: 0.69, eMode: null, incentivesApr: null })).toBe(
      'Collateral only: no supply rate; max LTV 69%',
    );
  });

  test('they come after every row with a rate when the order is by APY', () => {
    const rows = [
      route({ id: 'kHYPE', kind: 'supply', tvlUsd: 9e9, collateralOnly: 'x' }),
      route({ id: 'lent', kind: 'supply', apy: 0.001, tvlUsd: 1 }),
    ];
    const q = { asset: 'USDC', chain: null, kind: null, sort: 'apy' } as const;
    expect(routesFor(rows, q).routes.map((r) => r.id)).toEqual(['lent', 'kHYPE']);
  });
});
