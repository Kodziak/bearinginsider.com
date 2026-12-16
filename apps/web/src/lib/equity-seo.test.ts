import { describe, expect, test } from 'bun:test';
import {
  DESCRIPTION_MAX,
  TITLE_MAX,
  equityStockDescription,
  equityStockTitle,
  equityTokenDescription,
  equityTokenTitle,
  shortName,
} from './equity-seo';

describe('shortName', () => {
  test.each([
    ['Applied Materials, Inc. xStock', 'Applied Materials'],
    ['NVIDIA Corporation', 'NVIDIA'],
    ['Space Exploration Technologies Corp. Class A Common Stock', 'Space Exploration Technologies'],
    ['SK hynix Inc. American Depositary Shares', 'SK hynix'],
    ['AMC Entertainment Holdings, Inc.', 'AMC Entertainment'],
    [
      'T. Rowe Price Exchange-Traded Funds, Inc. T. Rowe Price Technology ETF',
      'T. Rowe Price Technology ETF',
    ],
    ['Vanguard FTSE Europe ETF xStock', 'Vanguard FTSE Europe ETF'],
    ['AT&T', 'AT&T'],
  ])('%s -> %s', (name, short) => expect(shortName(name)).toBe(short));
});

const long = 'DeFi Development Corp. Variable Rate Series C Perpetual Preferred xStock';

describe('token pages', () => {
  test('ticker and issuer lead the title', () => {
    expect(
      equityTokenTitle({
        name: 'Applied Materials, Inc. xStock',
        symbol: 'AMATx',
        underlyingSymbol: 'AMAT',
        issuer: 'xstocks',
        issuerName: 'xStocks',
      }),
    ).toBe('AMATx: Applied Materials xStock supply, TVL and chains');
    expect(
      equityTokenTitle({
        name: 'Bloom Energy',
        symbol: 'BE',
        underlyingSymbol: 'BE',
        issuer: 'robinhood',
        issuerName: 'Robinhood',
      }),
    ).toBe('BE Robinhood token: Bloom Energy supply and chains');
  });
  test('long names still fit', () => {
    for (const issuer of ['xstocks', 'robinhood', 'ondo']) {
      const e = {
        name: long,
        symbol: 'CHADx',
        underlyingSymbol: 'CHAD',
        issuer,
        issuerName: 'Robinhood',
      };
      expect(equityTokenTitle(e).length).toBeLessThanOrEqual(TITLE_MAX);
      expect(equityTokenDescription(e).length).toBeLessThanOrEqual(DESCRIPTION_MAX);
    }
  });
  test('Ondo tokens do not promise a price', () => {
    const d = equityTokenDescription({
      name: 'ConocoPhillips',
      symbol: 'COPon',
      underlyingSymbol: 'COP',
      issuer: 'ondo',
      issuerName: 'Ondo',
    });
    expect(d).not.toContain('price');
  });
});

describe('stock pages', () => {
  const nvda = {
    name: 'NVIDIA Corporation',
    ticker: 'NVDA',
    issuers: ['xStocks', 'Robinhood', 'Coinbase', 'Ondo'],
    tokens: 4,
    chains: 14,
  };
  test('title and description', () => {
    expect(equityStockTitle(nvda)).toBe('NVIDIA (NVDA) tokenized stock: 4 tokens compared');
    expect(equityStockDescription(nvda)).toContain(
      'from xStocks, Robinhood, Coinbase and Ondo on 14 chains',
    );
  });
  test('long names still fit', () => {
    const s = { ...nvda, name: long, ticker: 'CHAD', tokens: 1, issuers: ['xStocks'] };
    expect(equityStockTitle(s).length).toBeLessThanOrEqual(TITLE_MAX);
    expect(equityStockDescription({ ...nvda, name: long }).length).toBeLessThanOrEqual(
      DESCRIPTION_MAX,
    );
  });
});
