import { describe, expect, test } from 'bun:test';
import type { AdminFacts, ContractFacts, CuratedIncident } from '@bearing/core';
import { applyFilters } from './filters';
import type { VaultSummary } from './data';
import {
  controlMatches,
  riskCoverage,
  riskFactsOf,
  top10Bucket,
  type FactRowLike,
  type RiskInput,
} from './risk-facts';
import { packRisk, unpackRisk } from './table-rows';

const A = (n: number) => `0x${String(n).padStart(40, '0')}`;
const AT = '2026-12-15T10:00:00.000Z';

const vault = (over: Partial<Record<string, unknown>> = {}): FactRowLike =>
  ({
    chainId: 1,
    address: A(1),
    blockNumber: 1,
    checkedAt: AT,
    facts: {
      kind: 'vault',
      version: 1,
      role: 'morpho.v1',
      hasCode: true,
      standards: {
        erc20: null,
        erc4626: { asset: A(9), convertToAssetsOneUnit: '1' },
        erc7540: null,
        erc165: null,
      },
      proxy: { pattern: 'none', implementation: null, admin: null, beacon: null },
      owner: A(2),
      pendingOwner: null,
      accessControl: null,
      paused: null,
      morpho: {
        version: 'v1',
        timelockSeconds: 259_200,
        guardian: null,
        curator: null,
        skimRecipient: null,
      },
      sourcify: { contract: { match: 'full', verifiedAt: null }, implementation: null },
      controllers: [{ address: A(2), relation: 'owner' }],
      unknown: [],
      evidence: {},
      ...over,
    } as unknown as ContractFacts,
  }) as FactRowLike;

const safe = (address: string, summary = '3 of 5'): FactRowLike<AdminFacts> => ({
  chainId: 1,
  address,
  blockNumber: 1,
  checkedAt: AT,
  facts: {
    kind: 'admin',
    version: 1,
    type: 'safe',
    hasCode: true,
    delegatedTo: null,
    safe: { threshold: 3, ownerCount: 5, summary, version: null },
    timelock: null,
    owner: null,
    referencedBy: [],
    unknown: [],
    evidence: {},
  },
});

const input = (over: Partial<RiskInput> = {}): RiskInput => ({
  slug: 'morpho-1-x',
  provider: 'morpho',
  providerName: 'Morpho',
  asOf: AT,
  holdersIndexed: false,
  contracts: [vault()],
  admins: new Map([[`1:${A(2)}`, safe(A(2))]]),
  priceStorage: false,
  sharePriceOnchain: false,
  holders: null,
  terms: {
    exit: 'instant',
    exitBasis: 'ERC-4626 withdrawal',
    access: 'permissionless',
    accessBasis: null,
    status: 'open',
    statusBasis: null,
  },
  audits: {
    note: '',
    checkedAt: '2026-12-15',
    reports: [
      { scope: 'x', auditor: 'A', date: '2025-01', reportUrl: 'u1', listedAt: 'l' },
      { scope: 'y', auditor: 'B', date: '2025-09-15', reportUrl: 'u2', listedAt: 'l' },
    ],
  },
  auditsCheckedAt: '2026-12-15',
  incidents: [],
  incidentsCheckedAt: '2026-12-14',
  ...over,
});

describe('riskFactsOf', () => {
  test('Morpho V1 vault owned by a Safe, with the vault timelock', () => {
    const r = riskFactsOf(input());
    expect(r.audits).toMatchObject({ known: true, count: 2, newest: '2025-09-15' });
    expect(r.audits.text).toBe('2 on our list, newest Sep 15, 2025');
    expect(r.control.text).toBe('Safe 3 of 5, vault timelock 3 days');
    expect(r.control.kinds).toEqual(['safe', 'timelock']);
    expect(r.control.timelockSeconds).toBe(259_200);
    expect(r.price.kind).toBe('erc4626');
    expect(r.exit).toMatchObject({ known: true, text: 'Instant' });
    expect(r.incidents).toMatchObject({ known: true, count: 0, text: 'None documented' });
  });

  test('unknown facts say Not recorded with a reason, never a zero', () => {
    const r = riskFactsOf(
      input({
        provider: 'lagoon',
        providerName: 'Lagoon',
        contracts: [],
        audits: null,
        terms: {
          exit: 'unknown',
          exitBasis: null,
          access: 'unknown',
          accessBasis: null,
          status: 'unknown',
          statusBasis: null,
        },
      }),
    );
    for (const k of ['audits', 'control', 'holders', 'exit'] as const) {
      expect(r[k].known).toBe(false);
      expect(r[k].text).toBe('Not recorded');
      expect(r[k].detail.length).toBeGreaterThan(20);
    }
    expect(r.audits.count).toBeNull();
    expect(r.holders.top10Share).toBeNull();
    expect(r.price).toMatchObject({ known: false, kind: 'provider-api', text: 'Not recorded' });
    expect(r.price.detail).toContain('Lagoon API');
  });

  test('a proxy admin contract is followed to the Safe that owns it', () => {
    const proxyAdmin: FactRowLike<AdminFacts> = {
      ...safe(A(3)),
      facts: { ...safe(A(3)).facts, type: 'contract', safe: null, owner: A(4) },
    };
    const r = riskFactsOf(
      input({
        provider: 'midas',
        providerName: 'Midas',
        contracts: [
          vault({
            morpho: null,
            owner: null,
            controllers: [{ address: A(3), relation: 'proxyAdmin' }],
            proxy: { pattern: 'eip1967', implementation: A(7), admin: A(3), beacon: null },
          }),
        ],
        admins: new Map([
          [`1:${A(3)}`, proxyAdmin],
          [`1:${A(4)}`, safe(A(4), '2 of 3')],
        ]),
      }),
    );
    expect(r.control.text).toBe('Safe 2 of 3, no timelock read');
    expect(r.control.detail).toContain('upgradeable');
    expect(r.price.kind).toBe('nav-feed');
  });

  test('holders: the top-10 share when indexed, a reason otherwise', () => {
    const on = riskFactsOf(
      input({
        provider: 'midas',
        providerName: 'Midas',
        holdersIndexed: true,
        holders: { count: 893, top10Share: 0.8312 },
      }),
    );
    expect(on.holders).toMatchObject({ known: true, text: '83% of supply', top10Share: 0.8312 });
    const backfill = riskFactsOf(input({ provider: 'midas', providerName: 'Midas' }));
    expect(backfill.holders.detail).toContain('backfilling');
    // A failed read is not a statement that nobody holds the token.
    const failed = riskFactsOf(
      input({
        provider: 'midas',
        providerName: 'Midas',
        holdersIndexed: true,
        holdersFailed: true,
      }),
    );
    expect(failed.holders).toMatchObject({ known: false, text: 'Not recorded', top10Share: null });
    expect(failed.holders.detail).not.toContain('No address');
  });

  test('a Morpho vault read on-chain without an ERC-4626 record says so', () => {
    const r = riskFactsOf(
      input({
        contracts: [
          vault({ standards: { erc20: null, erc4626: null, erc7540: null, erc165: null } }),
        ],
        sharePriceOnchain: true,
      }),
    );
    expect(r.price).toMatchObject({ known: true, kind: 'onchain-reads' });
  });

  test('incident count from the curated record', () => {
    const r = riskFactsOf(input({ incidents: [{ date: '2025-11-04' } as CuratedIncident] }));
    expect(r.incidents).toMatchObject({ count: 1, text: '1 documented' });
    expect(r.incidents.detail).toContain('Nov 4, 2025');
  });
});

const v = (slug: string) =>
  ({ slug, name: slug, provider: 'morpho', chains: [1], tvlUsd: 1e9 }) as unknown as VaultSummary;

describe('filters and packing', () => {
  const a = riskFactsOf(input());
  const b = riskFactsOf(
    input({ provider: 'lagoon', providerName: 'Lagoon', contracts: [], audits: null }),
  );

  test('risk filters narrow the list and need the facts', () => {
    const risk = { a, b };
    const all = [v('a'), v('b')];
    expect(
      applyFilters(all, { audits: 'listed' }, undefined, null, risk).map((x) => x.slug),
    ).toEqual(['a']);
    expect(applyFilters(all, { admin: 'none' }, undefined, null, risk).map((x) => x.slug)).toEqual([
      'b',
    ]);
    expect(
      applyFilters(all, { price: 'erc4626' }, undefined, null, risk).map((x) => x.slug),
    ).toEqual(['a']);
    expect(applyFilters(all, { top10: 'none' }, undefined, null, risk)).toHaveLength(2);
    // Without the facts the risk filters are ignored, like the term filters without terms.
    expect(applyFilters(all, { audits: 'listed' })).toHaveLength(2);
    expect(controlMatches(a, 'safe')).toBe(true);
    expect(top10Bucket(a)).toBe('none');
    expect(riskCoverage([a, b])).toMatchObject({ audits: 1, control: 1, price: 1, incidents: 2 });
  });

  test('pack and unpack keep what the table reads', () => {
    const back = unpackRisk(packRisk({ a, b }));
    expect(back.a!.control.text).toBe(a.control.text);
    expect(back.a!.control.timelockSeconds).toBe(259_200);
    expect(back.b!.audits).toMatchObject({ known: false, text: 'Not recorded', count: null });
    expect(back.a!.audits.asOf).toBe(a.audits.asOf);
  });
});
