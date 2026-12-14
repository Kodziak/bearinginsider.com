import { describe, expect, test } from 'bun:test';
import {
  EIP1822_PROXIABLE_SLOT,
  INTERFACE_IDS,
  REQUEST_SELECTORS,
  adminFactsSchema,
  capOracles,
  classifyAdmin,
  classifyErc4626,
  classifyErc7540,
  classifyMorphoOracle,
  classifyProxy,
  codeHasConstant,
  codeHasSelector,
  contractFactsSchema,
  delegationTarget,
  factsAreFresh,
  feedAgeSeconds,
  feedProvider,
  minimalProxyTarget,
  morphoOracleFactsSchema,
  runFailed,
  slotToAddress,
  sourcifyFromResponse,
  controllersOf,
} from './contract-facts';

const A = '0x1111111111111111111111111111111111111111';
const B = '0x2222222222222222222222222222222222222222';
const ZERO = '0x0000000000000000000000000000000000000000';
const word = (a: string) => `0x${'0'.repeat(24)}${a.slice(2)}`;
const ZERO_WORD = `0x${'0'.repeat(64)}`;

describe('constants (derivations are re-checked with viem in the indexer tests)', () => {
  test('ERC-165 ids from EIP-7540 / 7575 / 165', () => {
    expect(INTERFACE_IDS.erc7540Operators).toBe('0xe3bc4e65');
    expect(INTERFACE_IDS.erc7540AsyncDeposit).toBe('0xce3bbe50');
    expect(INTERFACE_IDS.erc7540AsyncRedeem).toBe('0x620ee8e4');
    expect(INTERFACE_IDS.erc7575).toBe('0x2f0a18c5');
    expect(INTERFACE_IDS.erc165).toBe('0x01ffc9a7');
  });
});

describe('slot and code helpers', () => {
  test('slotToAddress', () => {
    expect(slotToAddress(word(A))).toBe(A);
    expect(slotToAddress(ZERO_WORD)).toBeNull();
    expect(slotToAddress(`0x${'f'.repeat(64)}`)).toBeNull();
    expect(slotToAddress(null)).toBeNull();
    expect(slotToAddress('0x')).toBeNull();
  });
  test('minimal proxy and 7702 delegation', () => {
    const clone = `0x363d3d373d3d3d363d73${A.slice(2)}5af43d82803e903d91602b57fd5bf3`;
    expect(minimalProxyTarget(clone)).toBe(A);
    expect(minimalProxyTarget('0x6080')).toBeNull();
    expect(delegationTarget(`0xef0100${B.slice(2)}`)).toBe(B);
    expect(delegationTarget(`0xef0100${B.slice(2)}00`)).toBeNull();
  });
  test('selector and constant scans', () => {
    expect(codeHasSelector('0x6000637d41c86e14', REQUEST_SELECTORS.requestRedeem)).toBe(true);
    expect(codeHasSelector('0x6000637d41c86f14', REQUEST_SELECTORS.requestRedeem)).toBe(false);
    expect(codeHasSelector(null, REQUEST_SELECTORS.requestRedeem)).toBe(false);
    expect(
      codeHasConstant(`0x7f${EIP1822_PROXIABLE_SLOT.slice(2)}54`, EIP1822_PROXIABLE_SLOT),
    ).toBe(true);
  });
});

describe('classifyProxy', () => {
  const base = {
    code: '0x60',
    implementationSlot: ZERO_WORD,
    beaconSlot: ZERO_WORD,
    adminSlot: ZERO_WORD,
    eip1822Slot: null,
    beaconImplementation: null,
  };
  test('eip1967 with admin', () => {
    expect(classifyProxy({ ...base, implementationSlot: word(A), adminSlot: word(B) })).toEqual({
      pattern: 'eip1967',
      implementation: A,
      admin: B,
      beacon: null,
    });
  });
  test('beacon', () => {
    const r = classifyProxy({
      ...base,
      beaconSlot: word(A),
      beaconImplementation: B.toUpperCase().replace('0X', '0x'),
    });
    expect(r.pattern).toBe('eip1967-beacon');
    expect(r.implementation).toBe(B);
  });
  test('eip1822', () => {
    expect(classifyProxy({ ...base, eip1822Slot: word(A) }).pattern).toBe('eip1822');
  });
  test('eip1167 clone', () => {
    const code = `0x363d3d373d3d3d363d73${A.slice(2)}5af43d82803e903d91602b57fd5bf3`;
    expect(classifyProxy({ ...base, code })).toMatchObject({
      pattern: 'eip1167',
      implementation: A,
    });
  });
  test('none', () => {
    expect(classifyProxy(base)).toEqual({
      pattern: 'none',
      implementation: null,
      admin: null,
      beacon: null,
    });
  });
});

describe('standards', () => {
  test('erc4626 needs a real asset and a conversion', () => {
    expect(classifyErc4626(A, 1_000_000n)).toEqual({ asset: A, convertToAssetsOneUnit: '1000000' });
    expect(classifyErc4626(A, null)).toBeNull();
    expect(classifyErc4626(null, 1n)).toBeNull();
    expect(classifyErc4626(ZERO, 1n)).toBeNull();
  });
  const none = {
    operators: null,
    asyncDeposit: null,
    asyncRedeem: null,
    erc7575: null,
    requestDepositInCode: null,
    requestRedeemInCode: null,
  };
  test('erc7540 by interface id', () => {
    expect(classifyErc7540({ ...none, asyncRedeem: true }, false)).not.toBeNull();
  });
  test('erc7540 by bytecode needs 4626', () => {
    expect(classifyErc7540({ ...none, requestRedeemInCode: true }, true)).not.toBeNull();
    expect(classifyErc7540({ ...none, requestRedeemInCode: true }, false)).toBeNull();
  });
  test('erc7540 absent', () => {
    expect(
      classifyErc7540({ ...none, operators: false, requestRedeemInCode: false }, true),
    ).toBeNull();
  });
});

describe('sourcify', () => {
  test('maps v2 responses', () => {
    expect(sourcifyFromResponse(200, { match: 'exact_match', verifiedAt: 'x' })).toEqual({
      match: 'full',
      verifiedAt: 'x',
    });
    expect(sourcifyFromResponse(200, { match: 'match' }).match).toBe('partial');
    expect(sourcifyFromResponse(404, null).match).toBe('none');
    expect(sourcifyFromResponse(500, null).match).toBe('unknown');
    expect(sourcifyFromResponse(429, null).match).toBe('unknown');
    expect(sourcifyFromResponse(200, {}).match).toBe('unknown');
  });
});

describe('classifyAdmin', () => {
  const base = {
    code: '0x6080',
    safeThreshold: null,
    safeOwnerCount: null,
    safeVersion: null,
    minDelay: null,
    owner: null,
  };
  test('eoa', () => {
    expect(classifyAdmin({ ...base, code: '0x' }).type).toBe('eoa');
    expect(classifyAdmin({ ...base, code: null }).type).toBe('eoa');
  });
  test('7702 delegated stays eoa', () => {
    const r = classifyAdmin({ ...base, code: `0xef0100${A.slice(2)}` });
    expect(r.type).toBe('eoa');
    expect(r.delegatedTo).toBe(A);
  });
  test('safe 3 of 5', () => {
    const r = classifyAdmin({
      ...base,
      safeThreshold: 3n,
      safeOwnerCount: 5,
      safeVersion: '1.4.1',
    });
    expect(r.type).toBe('safe');
    expect(r.safe?.summary).toBe('3 of 5');
  });
  test('safe signers are stored lowercase and optional for old rows', () => {
    const owners = [A, A.replace(/a/g, 'b')];
    const r = classifyAdmin({
      ...base,
      safeThreshold: 1n,
      safeOwnerCount: 2,
      safeOwners: owners.map((o) => o.toUpperCase().replace('0X', '0x')),
    });
    expect(r.safe?.owners).toEqual(owners);
    const wrap = (safe: unknown) =>
      adminFactsSchema.safeParse({
        kind: 'admin',
        version: 1,
        ...r,
        safe,
        referencedBy: [],
        unknown: [],
        evidence: {},
      });
    expect(wrap(r.safe).success).toBe(true);
    // a row written before signers were tracked still parses
    expect(wrap({ threshold: 1, ownerCount: 2, summary: '1 of 2', version: null }).success).toBe(
      true,
    );
    expect(
      wrap({ threshold: 1, ownerCount: 2, summary: '1 of 2', version: null, owners: ['nope'] })
        .success,
    ).toBe(false);
    expect(
      classifyAdmin({ ...base, safeThreshold: 1n, safeOwnerCount: 2 }).safe?.owners,
    ).toBeUndefined();
  });
  test('half a safe is not a safe', () => {
    expect(classifyAdmin({ ...base, safeThreshold: 3n }).type).toBe('contract');
  });
  test('timelock', () => {
    const r = classifyAdmin({ ...base, minDelay: 172800n });
    expect(r.type).toBe('timelock');
    expect(r.timelock?.minDelaySeconds).toBe(172800);
  });
  test('contract with owner', () => {
    expect(classifyAdmin({ ...base, owner: A.toUpperCase().replace('0X', '0x') }).owner).toBe(A);
  });
  test('result validates', () => {
    const r = classifyAdmin({ ...base, safeThreshold: 2n, safeOwnerCount: 3, safeVersion: null });
    expect(
      adminFactsSchema.safeParse({
        kind: 'admin',
        version: 1,
        ...r,
        referencedBy: [],
        unknown: [],
        evidence: {},
      }).success,
    ).toBe(true);
  });
});

describe('classifyMorphoOracle', () => {
  const o = {
    baseFeed1: ZERO,
    baseFeed2: ZERO,
    quoteFeed1: ZERO,
    quoteFeed2: ZERO,
    baseVault: ZERO,
    quoteVault: ZERO,
    scaleFactor: 10n ** 36n,
  };
  test('fixed price', () => {
    expect(classifyMorphoOracle(o)).toEqual({
      classification: 'fixed-price',
      usesVault: false,
      chainlinkOracleV2: true,
    });
  });
  test('feeds', () => {
    expect(classifyMorphoOracle({ ...o, baseFeed1: A }).classification).toBe('feeds');
  });
  test('vault rate', () => {
    expect(classifyMorphoOracle({ ...o, baseVault: A })).toMatchObject({
      classification: 'vault-rate',
      usesVault: true,
    });
  });
  test('feed plus vault is feeds with usesVault', () => {
    expect(classifyMorphoOracle({ ...o, baseFeed1: A, quoteVault: B })).toMatchObject({
      classification: 'feeds',
      usesVault: true,
    });
  });
  test('missing getter is unknown, not fixed-price', () => {
    expect(classifyMorphoOracle({ ...o, baseVault: null }).classification).toBe('unknown');
    expect(classifyMorphoOracle({ ...o, scaleFactor: null }).classification).toBe('unknown');
  });
  test('schema accepts a classified oracle', () => {
    const r = morphoOracleFactsSchema.safeParse({
      kind: 'morpho-oracle',
      version: 1,
      hasCode: true,
      chainlinkOracleV2: true,
      classification: 'feeds',
      usesVault: false,
      baseFeed1: A,
      baseFeed2: null,
      quoteFeed1: null,
      quoteFeed2: null,
      baseVault: ZERO,
      quoteVault: ZERO,
      baseVaultConversionSample: null,
      quoteVaultConversionSample: null,
      scaleFactor: '1',
      feeds: [A],
      price: '5',
      marketIds: [],
      marketCount: 0,
      unknown: [],
      evidence: {},
    });
    expect(r.success).toBe(true);
    expect(contractFactsSchema.safeParse({ kind: 'nope' }).success).toBe(false);
  });
});

describe('misc helpers', () => {
  test('feedAgeSeconds', () => {
    expect(feedAgeSeconds(1000, 1600)).toBe(600);
    expect(feedAgeSeconds(2000, 1600)).toBe(0);
    expect(feedAgeSeconds(null, 1600)).toBeNull();
    expect(feedAgeSeconds(0, 1600)).toBeNull();
  });
  test('feedProvider only trusts the registry', () => {
    expect(feedProvider('midas.feed')).toBe('midas');
    expect(feedProvider(null)).toBeNull();
  });
  test('controllersOf drops zero and dupes the relation list', () => {
    expect(
      controllersOf({ owner: A, pendingOwner: ZERO, proxyAdmin: B, guardian: null, curator: null }),
    ).toEqual([
      { address: A, relation: 'owner' },
      { address: B, relation: 'proxyAdmin' },
    ]);
  });
  test('capOracles keeps the busiest first', () => {
    const r = capOracles(
      [
        { address: A, markets: 1 },
        { address: B, markets: 5 },
        { address: '0x3', markets: 1 },
      ],
      2,
    );
    expect(r.kept.map((x) => x.address)).toEqual([B, A]);
    expect(r.dropped).toBe(1);
  });
  test('runFailed above half', () => {
    expect(runFailed(10, 5)).toBe(false);
    expect(runFailed(10, 6)).toBe(true);
    expect(runFailed(0, 0)).toBe(false);
  });
  test('factsAreFresh', () => {
    const now = new Date('2026-12-04T12:00:00Z');
    expect(factsAreFresh(null, now)).toBe(false);
    expect(factsAreFresh(new Date('2026-12-04T07:00:00Z'), now)).toBe(true);
    expect(factsAreFresh(new Date('2026-12-04T05:59:00Z'), now)).toBe(false);
  });
});
