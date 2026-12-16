import { describe, expect, test } from 'bun:test';
import {
  countStocksWithSupply,
  equitiesHref,
  leadToken,
  packEquities,
  pickEquityParams,
  queryEquities,
  unpackEquities,
  type EquityRow,
} from './equities-list';

const row = (slug: string, circulating: number | null, maxChainSupply?: number): EquityRow =>
  ({ slug, circulating, ...(maxChainSupply === undefined ? {} : { maxChainSupply }) }) as EquityRow;

describe('countStocksWithSupply', () => {
  test('counts a stock once when any of its tokens has supply', () => {
    const groups = [
      { tokens: ['tslax', 'tsla-robinhood'] },
      { tokens: ['nflxx', 'nflxc'] },
      { tokens: ['spyon'] },
    ];
    const rows = [
      row('tslax', 0),
      row('tsla-robinhood', 12),
      row('nflxx', null),
      row('nflxc', 0),
      row('spyon', null, 5),
    ];
    // TSLA has one token with supply, NFLX none, SPY on-chain supply only.
    expect(countStocksWithSupply(groups, rows)).toBe(2);
  });

  test('a token missing from the rows counts as no supply', () => {
    expect(countStocksWithSupply([{ tokens: ['gone'] }], [])).toBe(0);
  });
});

const tok = (slug: string, extra: Partial<EquityRow>): EquityRow =>
  ({
    slug,
    issuer: 'xstocks',
    networks: [],
    symbol: slug.toUpperCase(),
    name: slug,
    tokenIsin: null,
    underlyingSymbol: null,
    underlyingIsin: null,
    exchangeName: null,
    country: null,
    halted: false,
    redemptionOnly: false,
    circulating: 1,
    tvl: null,
    outsideTotal: null,
    chainsDeployed: 1,
    ...extra,
  }) as EquityRow;

describe('prices and DeFi use on the list', () => {
  test('lead token: deepest DEX pool first, else the largest priced TVL', () => {
    const a = tok('a', { refPrice: 10, tvl: 500 });
    const b = tok('b', { refPrice: 11, tvl: 100, dexPrice: 11.1, dexDepth: 20_000 });
    const c = tok('c', { dexPrice: 11.2, dexDepth: 90_000 });
    expect(leadToken([a, b, c])?.slug).toBe('c');
    expect(leadToken([a, tok('d', { refPrice: 9, tvl: 900 })])?.slug).toBe('d');
    expect(leadToken([tok('e', {})])).toBeNull();
  });

  test('a tiny supply is still a supply after packing', () => {
    const rows = [tok('dust', { circulating: 0.00487 })];
    const packed = packEquities(rows, () => null, [
      { slug: 's', name: 'S', ticker: 'S', isin: null, tokens: ['dust'] },
    ]);
    expect(unpackEquities(packed)[0]!.tokens[0]!.circulating).toBe(0.00487);
  });

  test('pack and unpack keep prices and DeFi counts; the DeFi filter and sort use them', () => {
    const rows = [
      tok('used', { refPrice: 5, dexPrice: 5.1, dexDepth: 12_000, premium: 0.02, defi: 2 }),
      tok('plain', { refPrice: 7 }),
    ];
    const packed = packEquities(rows, () => null, [
      { slug: 'one', name: 'One', ticker: 'ONE', isin: null, tokens: ['used'] },
      { slug: 'two', name: 'Two', ticker: 'TWO', isin: null, tokens: ['plain'] },
    ]);
    const stocks = unpackEquities(packed);
    const used = stocks[0]!.tokens[0]!;
    expect([used.refPrice, used.dexPrice, used.premium, used.defi]).toEqual([5, 5.1, 0.02, 2]);
    const p = pickEquityParams({ defi: '1', sort: 'defi' });
    const r = queryEquities(stocks, p);
    expect(r.rows.map((v) => v.stock.slug)).toEqual(['one']);
    expect(r.rows[0]!.defi).toBe(2);
    expect(equitiesHref(p)).toBe('/equities?defi=1&sort=defi');
  });
});
