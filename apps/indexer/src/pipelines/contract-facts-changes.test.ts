import { describe, expect, test } from 'bun:test';
import { factsChangeEvents, type FactsRow, type PreviousFacts } from './contract-facts';

const A = (n: string) => `0x${n.repeat(40)}`;
const P0 = new Date('2026-12-05T06:00:00Z');
const P1 = new Date('2026-12-05T12:00:00Z');

const vault = (implementation: string) =>
  ({
    kind: 'vault',
    version: 1,
    role: 'midas.token',
    hasCode: true,
    standards: { erc20: null, erc4626: null, erc7540: null, erc165: null },
    proxy: { pattern: 'eip1967', implementation, admin: null, beacon: null },
    owner: null,
    pendingOwner: null,
    accessControl: null,
    paused: null,
    morpho: null,
    sourcify: { contract: { match: 'full', verifiedAt: null }, implementation: null },
    controllers: [],
    unknown: [],
    evidence: {},
  }) as never;

const safe = (threshold: number, ownerCount: number, owners?: string[]) =>
  ({
    kind: 'admin',
    version: 1,
    type: 'safe',
    hasCode: true,
    delegatedTo: null,
    safe: {
      threshold,
      ownerCount,
      summary: `${threshold} of ${ownerCount}`,
      version: null,
      ...(owners ? { owners } : {}),
    },
    timelock: null,
    owner: null,
    referencedBy: [{ chainId: 1, address: A('1'), relation: 'owner' }],
    unknown: [],
    evidence: {},
  }) as never;

const row = (address: string, facts: unknown, productSlug: string | null): FactsRow => ({
  chainId: 1,
  address,
  kind: (facts as { kind: FactsRow['kind'] }).kind,
  productSlug,
  facts: facts as never,
  blockNumber: 500,
  checkedAt: P1,
});
const prev = (rows: [string, unknown][]) =>
  new Map<string, PreviousFacts>(
    rows.map(([a, f]) => [`1:${a}`, { facts: f as never, checkedAt: P0 }]),
  );

describe('factsChangeEvents', () => {
  test('implementation upgrade and Safe threshold, with the admin written to the referencing product', () => {
    const rows = [row(A('1'), vault(A('6')), 'midas-token'), row(A('2'), safe(3, 5), null)];
    const events = factsChangeEvents(
      rows,
      prev([
        [A('1'), vault(A('5'))],
        [A('2'), safe(2, 4)],
      ]),
    );
    expect(events.map((e) => [e.productSlug, e.title])).toEqual([
      ['midas-token', 'Implementation upgraded from 0x5555…5555 to 0x6666…6666'],
      ['midas-token', 'Safe threshold changed from 2/4 to 3/5'],
    ]);
    expect(events.every((e) => e.source === 'contract-facts' && e.category === 'change')).toBe(
      true,
    );
  });

  test('first sight of a contract, and unchanged contracts, give nothing', () => {
    expect(factsChangeEvents([row(A('1'), vault(A('5')), 'midas-token')], new Map())).toEqual([]);
    const same = prev([[A('1'), vault(A('5'))]]);
    expect(factsChangeEvents([row(A('1'), vault(A('5')), 'midas-token')], same)).toEqual([]);
  });

  test('is idempotent: the same old row gives the same keys', () => {
    const run = () =>
      factsChangeEvents(
        [row(A('1'), vault(A('6')), 'midas-token')],
        prev([[A('1'), vault(A('5'))]]),
      ).map((e) => e.dedupeKey);
    expect(run()).toEqual(run());
  });

  test('a Safe referenced by a contract that is not in this run uses the slug of its previous row', () => {
    const events = factsChangeEvents(
      [row(A('2'), safe(3, 5), null)],
      prev([[A('2'), safe(2, 4)]]),
      new Map([[`1:${A('1')}`, 'accountable-7']]),
    );
    expect(events.map((e) => e.productSlug)).toEqual(['accountable-7']);
  });

  describe('Safe signers', () => {
    const [s1, s2, s3, s4] = [A('a'), A('b'), A('c'), A('d')];
    const run = (before: unknown, after: unknown) =>
      factsChangeEvents(
        [row(A('2'), after, null)],
        prev([[A('2'), before]]),
        new Map([[`1:${A('1')}`, 'p']]),
      );

    test('an added and a removed signer, with the count change told once', () => {
      const events = run(safe(2, 3, [s1, s2, s3]), safe(2, 3, [s1, s2, s4]));
      expect(events.map((e) => e.title)).toEqual([
        'Signer 0xdddd…dddd added to the 2-of-3 Safe at 0x2222…2222',
        'Signer 0xcccc…cccc removed from the 2-of-3 Safe at 0x2222…2222',
      ]);
      expect(events.every((e) => e.kind === 'safe-change' && e.productSlug === 'p')).toBe(true);
      const grown = run(safe(2, 3, [s1, s2, s3]), safe(2, 4, [s1, s2, s3, s4]));
      expect(grown.map((e) => e.title)).toEqual([
        'Signer 0xdddd…dddd added to the 2-of-4 Safe at 0x2222…2222',
      ]);
    });

    test('a threshold change keeps its event next to the signer events', () => {
      const events = run(safe(2, 3, [s1, s2, s3]), safe(3, 4, [s1, s2, s3, s4]));
      expect(events.map((e) => e.title)).toEqual([
        'Safe threshold changed from 2/3 to 3/4',
        'Signer 0xdddd…dddd added to the 3-of-4 Safe at 0x2222…2222',
      ]);
    });

    test('an old row without owners is a first observation: no per-signer events', () => {
      const events = run(safe(2, 3), safe(2, 3, [s1, s2, s3]));
      expect(events).toEqual([]);
      expect(run(safe(2, 3), safe(2, 4, [s1, s2, s3, s4])).map((e) => e.title)).toEqual([
        'Safe signer count changed from 2/3 to 2/4',
      ]);
    });

    test('same owners give nothing, and keys are stable', () => {
      expect(run(safe(2, 3, [s1, s2, s3]), safe(2, 3, [s3, s2, s1]))).toEqual([]);
      const keys = () =>
        run(safe(2, 3, [s1, s2, s3]), safe(2, 3, [s1, s2, s4])).map((e) => e.dedupeKey);
      expect(keys()).toEqual(keys());
      expect(new Set(keys()).size).toBe(2);
    });
  });
});
