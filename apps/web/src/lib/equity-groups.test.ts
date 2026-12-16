import { describe, expect, test } from 'bun:test';
import { cleanName, groupEquities, indexGroups, type GroupInput } from './equity-groups';

const t = (
  issuer: string,
  symbol: string,
  name: string,
  ticker: string,
  isin: string | null,
  mic: string | null = null,
): GroupInput => ({
  slug: issuer === 'robinhood' ? `${symbol.toLowerCase()}-robinhood` : symbol.toLowerCase(),
  issuer,
  symbol,
  name,
  underlyingSymbol: ticker,
  underlyingIsin: isin,
  exchangeMic: mic,
});

const NVDA = 'US67066G1040';
const CITI = 'US1729674242';
const CAT = 'US1491231015';

const tokens: GroupInput[] = [
  t('xstocks', 'NVDAx', 'NVIDIA xStock', 'NVDA', NVDA, 'XNAS'),
  t('robinhood', 'NVDA', 'NVIDIA', 'NVDA', NVDA),
  t('coinbase', 'NVDAc', 'NVIDIA Corporation', 'NVDA', NVDA),
  t('ondo', 'NVDAon', 'NVIDIA', 'NVDA', NVDA),
  // Ondo's list carries Citigroup's ISIN on Caterpillar.
  t('xstocks', 'Cx', 'Citigroup xStock', 'C', CITI, 'XNYS'),
  t('xstocks', 'CATx', 'Caterpillar xStock', 'CAT', CAT, 'XNYS'),
  t('ondo', 'CATon', 'Caterpillar', 'CAT', CITI),
  // Same ticker, different listing.
  t('xstocks', 'AI.FRx', 'Air Liquide xStock', 'AIP', 'FR0000120073', 'XPAR'),
  t('ondo', 'AIPon', 'Arteris', 'AIP', 'US04302A1043'),
  // A rename: one ISIN, two tickers.
  t('xstocks', 'ECHOx', 'EchoStar xStock', 'ECHO', 'US2787681061', 'XNAS'),
  t('robinhood', 'SATS', 'EchoStar', 'SATS', 'US2787681061'),
  // Ondo's SATS is a different company.
  t('ondo', 'SATSon', 'Strive SATS Preferred', 'SATS', 'US8629454096'),
];

const groups = groupEquities(tokens);
const { bySlug, byToken } = indexGroups(groups);

describe('groupEquities', () => {
  test('one stock across four issuers, tokens in issuer order', () => {
    const g = bySlug.get('nvda')!;
    expect(g.tokens).toEqual(['nvdax', 'nvda-robinhood', 'nvdac', 'nvdaon']);
    expect(g.name).toBe('NVIDIA Corporation');
    expect(g.isin).toBe(NVDA);
  });

  test('Ondo joins on the ticker, never on its ISIN', () => {
    expect(byToken.get('caton')!.slug).toBe('cat');
    expect(bySlug.get('c')!.tokens).toEqual(['cx']);
    expect(bySlug.get('cat')!.isin).toBe(CAT);
  });

  test('a listing outside the US keys on the MIC', () => {
    expect(byToken.get('ai.frx')!.slug).toBe('aip-xpar');
    expect(byToken.get('ai.frx')!.mic).toBe('XPAR');
    expect(byToken.get('aipon')!.mic).toBeNull();
    expect(byToken.get('aipon')!.slug).toBe('aip');
  });

  test('a trusted ISIN joins a renamed ticker', () => {
    const g = byToken.get('echox')!;
    expect(g.tokens).toEqual(['echox', 'sats-robinhood']);
    expect(g.slug).toBe('sats');
  });

  test('SPLIT keeps a different company apart', () => {
    expect(byToken.get('satson')!.slug).toBe('sats-ondo');
    expect(byToken.get('satson')!.isin).toBeNull();
  });

  test('every token in exactly one group, slugs unique', () => {
    expect(groups.flatMap((g) => g.tokens).length).toBe(tokens.length);
    expect(new Set(groups.map((g) => g.slug)).size).toBe(groups.length);
  });
});

test('cleanName drops wrapper words', () => {
  expect(cleanName('NVIDIA xStock')).toBe('NVIDIA');
  expect(cleanName('D-Wave Quantum Inc. Common Stock')).toBe('D-Wave Quantum Inc.');
});

describe('Backpack Securities tokens (ticker only, no ISIN on chain)', () => {
  const bp = (symbol: string, name = symbol): GroupInput => ({
    slug: `${symbol.toLowerCase()}-backpack`,
    issuer: 'backpack',
    symbol,
    name,
    underlyingSymbol: symbol,
    underlyingIsin: null,
    exchangeMic: null,
  });
  const base: GroupInput[] = [
    ...tokens,
    // Two trusted ISINs on one ticker (a ticker reused by another company).
    t('xstocks', 'DUPx', 'Dup One xStock', 'DUP', 'US0000000001', 'XNYS'),
    t('robinhood', 'DUP', 'Dup Two', 'DUP', 'US0000000002'),
    // Only Ondo lists it, and Ondo's ISIN is never trusted.
    t('ondo', 'ONLYon', 'Only Ondo', 'ONLY', 'US0000000003'),
    // Listed outside the US: not the same ticker.
    t('xstocks', 'AIP2x', 'Foreign xStock', 'FOR', 'FR0000000004', 'XPAR'),
  ];
  const all = [...base, bp('NVDA', 'NVIDIA'), bp('DUP'), bp('ONLY'), bp('NONE'), bp('FOR')];
  const g = groupEquities(all);
  const idx = indexGroups(g);

  test('joins the stock when the ticker matches exactly one trusted ISIN', () => {
    const grp = idx.byToken.get('nvda-backpack')!;
    expect(grp.slug).toBe('nvda');
    expect(grp.tokens).toEqual(['nvdax', 'nvda-robinhood', 'nvdac', 'nvdaon', 'nvda-backpack']);
    expect(grp.isin).toBe(NVDA);
  });
  test('stands alone when the ticker matches two ISINs, none, or only Ondo', () => {
    for (const s of ['dup', 'only', 'none']) {
      const grp = idx.byToken.get(`${s}-backpack`)!;
      expect(grp.tokens).toEqual([`${s}-backpack`]);
      expect(grp.slug).toBe(`${s}-backpack`);
      expect(grp.isin).toBeNull();
      expect(grp.mic).toBeNull();
    }
    // The other issuers' tokens on the conflicting ticker are not pulled together by it.
    expect(idx.byToken.get('dupx')!.tokens).toContain('dup-robinhood');
  });
  test('a ticker listed only outside the US is not joined', () => {
    expect(idx.byToken.get('for-backpack')!.tokens).toEqual(['for-backpack']);
  });
  test('every token in exactly one group, slugs unique', () => {
    expect(g.flatMap((x) => x.tokens).length).toBe(all.length);
    expect(new Set(g.map((x) => x.slug)).size).toBe(g.length);
  });
});
