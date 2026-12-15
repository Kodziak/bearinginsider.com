import { describe, expect, test } from 'bun:test';
import {
  collectXstocksActions,
  collectXstocksCatalog,
  collectXstocksFeeds,
  collectXstocksMarket,
  xstocksWaitMs,
  type XstocksCtx,
} from './xstocks-api';

const json = (body: unknown, headers: Record<string, string> = {}, status = 200) =>
  new Response(JSON.stringify(body), { status, headers });

function mkCtx(handler: (url: URL, n: number) => Response | Promise<Response>) {
  const urls: string[] = [];
  const ctx: XstocksCtx = {
    fetch: async (url) => {
      urls.push(url);
      return handler(new URL(url), urls.length);
    },
    sleep: async () => {},
    warn: () => {},
    counter: { http: 0 },
  };
  return { ctx, urls };
}

const asset = (i: number) => ({
  symbol: `S${i}x`,
  name: `Stock ${i}`,
  isin: null,
  underlyingSymbol: `S${i}`,
  underlyingIsin: null,
  underlying: null,
  isTradingHalted: false,
  allowedOperations: [],
  deployments: [{ network: 'Ethereum', chainId: 1, address: '0xABC' }],
});

describe('catalog', () => {
  test('pages 0-based until hasNextPage is false', async () => {
    const { ctx, urls } = mkCtx((u) => {
      const p = Number(u.searchParams.get('page'));
      return json({
        nodes: Array.from({ length: 100 }, (_, i) => asset(p * 100 + i)),
        page: { currentPage: p, hasNextPage: p < 10 },
      });
    });
    const snap = await collectXstocksCatalog(ctx);
    expect(snap.assets.length).toBe(1100);
    expect(urls.length).toBe(11);
    expect(urls[0]).toContain('page=0&pageSize=100');
    expect(snap.assets[0]!.evm[0]!.address).toBe('0xabc');
  });

  test('fewer than 1000 assets throws', async () => {
    const { ctx } = mkCtx(() =>
      json({ nodes: [asset(1)], page: { currentPage: 0, hasNextPage: false } }),
    );
    await expect(collectXstocksCatalog(ctx)).rejects.toThrow(/at least 1000/);
  });

  test('a 429 throws with the Retry-After wait', async () => {
    const { ctx } = mkCtx(() => json({}, { 'retry-after': '120' }, 429));
    await expect(collectXstocksCatalog(ctx)).rejects.toMatchObject({ waitMs: 120_000 });
  });
});

const por = (symbol: string, circ: string | null) => ({
  symbol,
  timestamp: '2026-12-08T00:00:00Z',
  sharesHeld: '10',
  circulatingSupply: circ,
  holdings: [{ provider: 'x', quantity: '5', symbol: 'S' }],
});

function marketHandler(quote: (sym: string) => Response) {
  return (u: URL) => {
    if (u.pathname.endsWith('/proof-of-reserves')) {
      const p = Number(u.searchParams.get('page'));
      return json({
        nodes:
          p === 0
            ? [por('AAx', '5'), por('BBx', '0'), por('CCx', null)]
            : [por('DDx', '7'), por('EEx', '9')],
        page: { currentPage: p, hasNextPage: p === 0 },
      });
    }
    return quote(u.pathname.split('/')[u.pathname.split('/').length - 2]!);
  };
}

describe('market', () => {
  test('quotes only assets with circulating supply above 0', async () => {
    const { ctx, urls } = mkCtx(marketHandler(() => json({ quote: 12.5 })));
    const r = await collectXstocksMarket(ctx);
    const quoted = urls.filter((u) => u.includes('price-data'));
    expect(quoted.length).toBe(4 - 1); // AA, DD, EE
    expect(quoted.some((u) => u.includes('BBx') || u.includes('CCx'))).toBe(false);
    expect(r.snapshot.assets.AAx!.quote).toBe(12.5);
    expect(r.snapshot.assets.BBx!.quote).toBeNull();
    expect(r.snapshot.assets.CCx!.circulating).toBeNull();
    expect(r.snapshot.quotesAt).not.toBeNull();
  });

  test('each quote is stamped, and the exchange session from the asset list is kept', async () => {
    const quote = marketHandler(() => json({ quote: 2 }));
    const { ctx } = mkCtx((u) => {
      if (!u.pathname.endsWith('/assets')) return quote(u);
      return json({
        nodes: [
          {
            ...asset(0),
            symbol: 'AAx',
            trading: {
              tradingHoursMode: 'Regular',
              currentPeriod: 'market',
              nextChangeAt: '2026-12-15T21:00:00.000Z',
            },
          },
        ],
        page: { currentPage: 0, hasNextPage: false },
      });
    });
    const r = await collectXstocksMarket(ctx);
    const a = r.snapshot.assets.AAx!;
    expect(a.period).toBe('market');
    expect(a.periodEndsAt).toBe('2026-12-15T21:00:00.000Z');
    expect(typeof a.periodAt).toBe('string');
    expect(typeof a.quoteAt).toBe('string');
    expect(r.snapshot.assets.DDx!.period).toBeUndefined();
  });

  test('a failed quote is null and the run continues', async () => {
    const { ctx } = mkCtx(
      marketHandler((s) => (s === 'DDx' ? json({}, {}, 500) : json({ quote: 3 }))),
    );
    const r = await collectXstocksMarket(ctx);
    expect(r.quotesFailed).toBe(1);
    expect(r.quotesOk).toBe(2);
    expect(r.snapshot.assets.DDx!.quote).toBeNull();
    expect(r.snapshot.assets.EEx!.quote).toBe(3);
    expect(r.rateLimited).toBe(false);
  });

  test('429 stops the quote loop and keeps what it has', async () => {
    const { ctx, urls } = mkCtx(
      marketHandler((s) =>
        s === 'DDx' ? json({}, { 'retry-after': '90' }, 429) : json({ quote: 3 }),
      ),
    );
    const r = await collectXstocksMarket(ctx);
    expect(r.rateLimited).toBe(true);
    expect(r.waitMs).toBe(90_000);
    expect(r.snapshot.assets.AAx!.quote).toBe(3);
    expect(r.snapshot.assets.EEx!.quote).toBeNull();
    expect(urls.filter((u) => u.includes('price-data')).length).toBe(2);
  });

  test('remaining 0 keeps that quote, then stops', async () => {
    const { ctx, urls } = mkCtx(
      marketHandler(() =>
        json({ quote: 4 }, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '30' }),
      ),
    );
    const r = await collectXstocksMarket(ctx);
    expect(r.rateLimited).toBe(true);
    expect(r.snapshot.assets.AAx!.quote).toBe(4);
    expect(urls.filter((u) => u.includes('price-data')).length).toBe(1);
  });
});

const action = (id: string) => ({
  eventId: id,
  version: 1,
  xstockSymbol: 'AAx',
  caType: 'Dividend',
  effectiveTimeUtc: null,
  multiplierOld: '1',
  multiplierNew: '1.01',
  grossCashflowUsd: null,
  netCashflowUsd: null,
  withholdingTaxRate: null,
  fromUnits: null,
  toUnits: null,
  redemptionPriceUsd: null,
  notes: null,
  createdTimeUtc: '2026-12-01T00:00:00Z',
  status: 'Pending',
});

describe('actions', () => {
  test('1-based paging of upcoming and history, history sorted', async () => {
    const { ctx, urls } = mkCtx((u) => {
      const p = Number(u.searchParams.get('page'));
      const hist = u.pathname.endsWith('/history');
      return json({
        nodes: [action(`${hist ? 'h' : 'u'}${p}`)],
        page: { currentPage: p, hasNextPage: p < (hist ? 3 : 2) },
      });
    });
    const snap = await collectXstocksActions(ctx);
    expect(snap.upcoming.map((a) => a.id)).toEqual(['u1', 'u2']);
    expect(snap.history.map((a) => a.id)).toEqual(['h1', 'h2', 'h3']);
    expect(urls[0]).toContain('/upcoming?page=1');
    expect(urls[2]).toContain('/history?page=1&pageSize=100&sortBy=createdTimeUtc&sortOrder=desc');
    expect(snap.upcoming[0]!.multiplierNew).toBe(1.01);
  });
});

describe('xstocksWaitMs', () => {
  test('reads Retry-After, drained windows, and nothing otherwise', () => {
    expect(xstocksWaitMs(new Headers({ 'retry-after': '5' }))).toBe(5000);
    expect(
      xstocksWaitMs(new Headers({ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '10' })),
    ).toBe(10_000);
    expect(xstocksWaitMs(new Headers({ 'x-ratelimit-remaining': '5' }))).toBe(0);
    expect(xstocksWaitMs(new Headers())).toBe(0);
  });
});

const oracleNode = (symbol: string, network: string, managedBy = 'Chainlink', extra = {}) => ({
  symbol,
  network,
  managedBy,
  feedType: 'PullBased',
  address: null,
  createdAt: '2026-12-03T00:03:00.798Z',
  metadata: { feedId: '0xfeed', verifierContract: '0xver' },
  name: 'ignored',
  ...extra,
});

const bridgeRow = (network: string, symbols: string[]) => ({
  address: `addr-${network}`,
  network,
  chainId: 1,
  managedBy: 'ChainlinkCCIP',
  sourceNetworks: ['A'],
  destinationNetworks: ['B'],
  products: symbols.map((symbol) => ({ symbol, deployments: [{ x: 1 }] })),
  chainConfig: {},
});

function feedsHandler(opts: { oracles?: number; bridges?: unknown[] } = {}) {
  const total = opts.oracles ?? 220;
  return (u: URL) => {
    if (u.pathname.endsWith('/bridges'))
      return json(
        opts.bridges ?? [
          bridgeRow('X', ['b', 'a', 'a']),
          bridgeRow('Y', []),
          bridgeRow('Z', ['c']),
        ],
      );
    const p = Number(u.searchParams.get('page'));
    const from = p * 100;
    const nodes = Array.from({ length: Math.max(0, Math.min(100, total - from)) }, (_, i) =>
      oracleNode(`S${from + i}x`, 'Solana'),
    );
    return json({ nodes, page: { currentPage: p, hasNextPage: from + 100 < total } });
  };
}

describe('feeds', () => {
  test('pages oracles 0-based, then reads bridges and trims', async () => {
    const { ctx, urls } = mkCtx(feedsHandler());
    const snap = await collectXstocksFeeds(ctx);
    expect(snap.oracles.length).toBe(220);
    expect(urls.length).toBe(4);
    expect(urls[0]).toContain('/oracles?page=0&pageSize=100');
    expect(urls[2]).toContain('/oracles?page=2&pageSize=100');
    expect(urls[3]).toEndWith('/bridges');
    expect(snap.oracles[0]).toEqual({
      symbol: 'S0x',
      network: 'Solana',
      managedBy: 'Chainlink',
      feedType: 'PullBased',
      feedId: '0xfeed',
      pythLazerId: null,
      hermesId: null,
      verifierContract: '0xver',
      address: null,
      createdAt: '2026-12-03T00:03:00.798Z',
    });
    expect(snap.bridges.map((b) => b.symbols)).toEqual([['a', 'b'], [], ['c']]);
    expect(snap.bridges[0]).not.toHaveProperty('products');
    expect(Number.isNaN(Date.parse(snap.fetchedAt))).toBe(false);
  });

  test('dedupes on symbol, network and managedBy', async () => {
    const { ctx } = mkCtx((u) => {
      if (u.pathname.endsWith('/bridges')) return feedsHandler()(u);
      return json({
        nodes: [
          ...Array.from({ length: 200 }, (_, i) => oracleNode(`S${i}x`, 'Solana')),
          oracleNode('S0x', 'Solana'),
          oracleNode('S0x', 'Solana', 'Pyth'),
          oracleNode('S0x', 'Ethereum'),
        ],
        page: { currentPage: 0, hasNextPage: false },
      });
    });
    const snap = await collectXstocksFeeds(ctx);
    expect(snap.oracles.length).toBe(202);
  });

  test('null metadata fields (real Chainlink rows) parse to null', async () => {
    const { ctx } = mkCtx((u) => {
      if (u.pathname.endsWith('/bridges')) return feedsHandler()(u);
      return json({
        nodes: Array.from({ length: 200 }, (_, i) =>
          oracleNode(`S${i}x`, 'Solana', 'Chainlink', {
            metadata: { feedId: '0xf', hermesId: null, pythLazerId: null, verifierContract: null },
          }),
        ),
        page: { currentPage: 0, hasNextPage: false },
      });
    });
    const snap = await collectXstocksFeeds(ctx);
    expect(snap.oracles[0]).toMatchObject({ feedId: '0xf', hermesId: null, pythLazerId: null });
  });

  test('fewer than 200 oracles throws', async () => {
    const { ctx } = mkCtx(feedsHandler({ oracles: 199 }));
    await expect(collectXstocksFeeds(ctx)).rejects.toThrow(/at least 200/);
  });

  test('fewer than 3 bridges throws', async () => {
    const { ctx } = mkCtx(
      feedsHandler({ bridges: [bridgeRow('X', ['a']), bridgeRow('Y', ['a'])] }),
    );
    await expect(collectXstocksFeeds(ctx)).rejects.toThrow(/at least 3/);
  });
});
