import { describe, expect, test } from 'bun:test';
import {
  applyLicence,
  attributionFor,
  BASE_ATTRIBUTION,
  LICENCE,
  licenceMeta,
  withPolicy,
  type FieldRule,
} from './licence';

const rules: FieldRule[] = [
  { path: 'tvlUsd', sources: ['upshift-api'] },
  { path: 'netApy', sources: ['on-chain'] },
  { path: 'incentives', sources: ['merkl'], blank: [] },
  { path: 'nested.value', sources: ['morpho-api'] },
  { path: 'mixed', sources: ['on-chain', 'coingecko'] },
];
const row: Record<string, unknown> = {
  tvlUsd: 5,
  netApy: 0.05,
  incentives: [1],
  nested: { value: 3, keep: 1 },
  mixed: 9,
};

describe('licence policy', () => {
  test('defaults: only the sources marked not public are withheld', () => {
    for (const k of [
      'upshift-api',
      'morpho-api',
      'coingecko',
      'euler-api',
      'lagoon-api',
      'accountable-api',
      'ember-api',
    ] as const)
      expect(LICENCE[k].public).toBe(false);
    for (const k of [
      'on-chain',
      'us-treasury',
      'ny-fed-sofr',
      'merkl',
      'kamino-api',
      'atoma-api',
      'nest-api',
      'wildcat-onchain',
    ] as const)
      expect(LICENCE[k].public).toBe(true);
    for (const k of [
      'accountable-api',
      'euler-api',
      'kamino-api',
      'lagoon-api',
      'nest-api',
    ] as const)
      expect(LICENCE[k].attribution).toBeTruthy();
    expect(LICENCE.merkl.attribution).toContain('Merkl');
    expect(LICENCE['ny-fed-sofr'].attribution).toContain('Federal Reserve Bank of New York');
  });

  test('a gated source becomes null and is listed in withheld', () => {
    const r = applyLicence(row, rules);
    expect(r.row.tvlUsd).toBeNull();
    expect(r.row.nested).toEqual({ value: null, keep: 1 });
    expect(r.row.mixed).toBeNull(); // one gated source is enough
    expect(r.row.netApy).toBe(0.05);
    expect(r.row.incentives).toEqual([1]);
    expect(r.withheld).toEqual(['tvlUsd', 'nested.value', 'mixed']);
    expect(r.gated.toSorted()).toEqual(['coingecko', 'morpho-api', 'upshift-api']);
    expect(r.sources).toContainEqual({ field: 'netApy', source: 'on-chain' });
    expect(r.sources.some((s) => s.field === 'tvlUsd')).toBe(false);
    expect(row.tvlUsd).toBe(5); // input untouched
  });

  test('flipping a source to public restores the field', () => {
    const r = applyLicence(row, rules, withPolicy({ 'upshift-api': true }));
    expect(r.row.tvlUsd).toBe(5);
    expect(r.withheld).not.toContain('tvlUsd');
    expect(r.sources).toContainEqual({ field: 'tvlUsd', source: 'upshift-api' });
  });

  test('flipping a public source to gated withholds it, with an empty array as blank', () => {
    const r = applyLicence(row, rules, withPolicy({ merkl: false }));
    expect(r.row.incentives).toEqual([]);
    expect(r.withheld).toContain('incentives');
  });

  test('a value that is already blank is not reported as withheld', () => {
    const r = applyLicence({ ...row, tvlUsd: null }, rules);
    expect(r.withheld).not.toContain('tvlUsd');
  });

  test('attribution: base line always, third-party lines only for public sources present', () => {
    expect(attributionFor([])).toEqual([BASE_ATTRIBUTION]);
    const a = attributionFor(['merkl', 'on-chain', 'ny-fed-sofr', 'merkl']);
    expect(a).toHaveLength(3);
    expect(a[0]).toBe(BASE_ATTRIBUTION);
    expect(attributionFor(['merkl'], withPolicy({ merkl: false }))).toEqual([BASE_ATTRIBUTION]);
    expect(licenceMeta(['merkl'], ['morpho-api', 'morpho-api']).withheld).toEqual(['morpho-api']);
  });
});
