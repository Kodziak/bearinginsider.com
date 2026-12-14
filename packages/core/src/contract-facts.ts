import { z } from 'zod';

/**
 * Contract facts: things we read from the chain (or Sourcify) about a contract, each with the block
 * it was read at. NOT a rating or a score. Stored in `contract_facts.facts` (jsonb), one row per
 * (chain_id, address), `kind` and `block_number` are columns.
 *
 * Reading the values:
 * - `null` on a field = the call reverted or returned nothing: the contract does not have it.
 * - A field name listed in `unknown` = we could not find out (RPC or Sourcify failed). Never read
 *   a field in `unknown` as "absent".
 * - Addresses are lowercase. The zero address is kept as is (an owner of 0x0 means renounced).
 * - `evidence` maps a field to the call that produced it, so every fact can be re-checked by hand.
 *
 * The pure helpers below do the classification; the indexer pipeline only does the I/O.
 */

export const CONTRACT_FACTS_VERSION = 1;
export const ZERO = '0x0000000000000000000000000000000000000000';

/* -------------------------------------------------------------------------------------------- */
/* Constants (each verified against its spec, see contract-facts.test.ts)                        */
/* -------------------------------------------------------------------------------------------- */

/** EIP-1967 storage slots: keccak256(label) - 1. */
export const EIP1967_IMPLEMENTATION_SLOT =
  '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
export const EIP1967_ADMIN_SLOT =
  '0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103';
export const EIP1967_BEACON_SLOT =
  '0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50';
/** EIP-1822 (UUPS): keccak256("PROXIABLE"), the slot holding the logic address. */
export const EIP1822_PROXIABLE_SLOT =
  '0xc5f16f0fcc639fa48a6947836d9850f504798523bf8c9a3a87d5876cf622bcf7';

/**
 * ERC-165 interface ids, from https://eips.ethereum.org/EIPS/eip-7540 (checked 2026-12-04):
 * operators 0xe3bc4e65, async deposit 0xce3bbe50, async redeem 0x620ee8e4; ERC-7575 0x2f0a18c5.
 */
export const INTERFACE_IDS = {
  erc165: '0x01ffc9a7',
  erc7540Operators: '0xe3bc4e65',
  erc7540AsyncDeposit: '0xce3bbe50',
  erc7540AsyncRedeem: '0x620ee8e4',
  erc7575: '0x2f0a18c5',
} as const;

/** Function selectors scanned for in bytecode (ERC-7540 request functions). */
export const REQUEST_SELECTORS = {
  requestDeposit: '0x85b77f45', // requestDeposit(uint256,address,address)
  requestRedeem: '0x7d41c86e', // requestRedeem(uint256,address,address)
} as const;

/** What an address holding power is, see classifyAdmin. */
export const ADMIN_TYPES = ['eoa', 'safe', 'timelock', 'proxy-admin', 'contract'] as const;
export type AdminType = (typeof ADMIN_TYPES)[number];

/* -------------------------------------------------------------------------------------------- */
/* Schemas                                                                                       */
/* -------------------------------------------------------------------------------------------- */

const address = z.string().regex(/^0x[0-9a-f]{40}$/);
const nullableAddress = address.nullable();
const unknownList = z.array(z.string());
const evidence = z.record(z.string(), z.string());

export const sourcifyMatchSchema = z.enum(['full', 'partial', 'none']);
export type SourcifyMatch = z.infer<typeof sourcifyMatchSchema>;
/** Sourcify answer for one address. `unknown` = the request failed (no statement either way). */
export const sourcifyStatusSchema = z.object({
  match: z.union([sourcifyMatchSchema, z.literal('unknown')]),
  verifiedAt: z.string().nullable(),
});
export type SourcifyStatus = z.infer<typeof sourcifyStatusSchema>;

export const proxyFactsSchema = z.object({
  /** none = every standard slot read zero and the code is not a minimal proxy. */
  pattern: z.enum(['none', 'eip1967', 'eip1967-beacon', 'eip1822', 'eip1167', 'unknown']),
  implementation: nullableAddress,
  admin: nullableAddress,
  beacon: nullableAddress,
});
export type ProxyFacts = z.infer<typeof proxyFactsSchema>;

export const standardsSchema = z.object({
  erc20: z
    .object({
      decimals: z.number().int(),
      symbol: z.string().nullable(),
      name: z.string().nullable(),
    })
    .nullable(),
  erc4626: z.object({ asset: address, convertToAssetsOneUnit: z.string().nullable() }).nullable(),
  /** Detected via ERC-165 ids and/or request function selectors present in the bytecode. */
  erc7540: z
    .object({
      operators: z.boolean().nullable(),
      asyncDeposit: z.boolean().nullable(),
      asyncRedeem: z.boolean().nullable(),
      erc7575: z.boolean().nullable(),
      requestDepositInCode: z.boolean().nullable(),
      requestRedeemInCode: z.boolean().nullable(),
    })
    .nullable(),
  /** supportsInterface(0x01ffc9a7) answered true. */
  erc165: z.boolean().nullable(),
});
export type Standards = z.infer<typeof standardsSchema>;

export const morphoVaultFactsSchema = z.object({
  version: z.enum(['v1', 'v2']),
  /** V1 only: timelock() in seconds. */
  timelockSeconds: z.number().nullable(),
  guardian: nullableAddress,
  curator: nullableAddress,
  skimRecipient: nullableAddress,
});

const vaultTokenBase = {
  version: z.literal(CONTRACT_FACTS_VERSION),
  /** Registry role (midas.token...) or morpho.v1 / morpho.v2. */
  role: z.string().nullable(),
  hasCode: z.boolean(),
  standards: standardsSchema,
  proxy: proxyFactsSchema,
  owner: nullableAddress,
  pendingOwner: nullableAddress,
  /** Midas: the shared MidasAccessControl contract. */
  accessControl: nullableAddress,
  paused: z.boolean().nullable(),
  morpho: morphoVaultFactsSchema.nullable(),
  sourcify: z.object({
    contract: sourcifyStatusSchema,
    /** Present when the contract is an EIP-1967/1822/1167 proxy. */
    implementation: sourcifyStatusSchema.nullable(),
  }),
  /** Non-zero addresses holding power here (owner, proxy admin, guardian, curator, pendingOwner). */
  controllers: z.array(z.object({ address, relation: z.string() })),
  unknown: unknownList,
  evidence,
};
export const vaultFactsSchema = z.object({ kind: z.literal('vault'), ...vaultTokenBase });
export const tokenFactsSchema = z.object({ kind: z.literal('token'), ...vaultTokenBase });
export type VaultFacts = z.infer<typeof vaultFactsSchema>;
export type TokenFacts = z.infer<typeof tokenFactsSchema>;

export const adminFactsSchema = z.object({
  kind: z.literal('admin'),
  version: z.literal(CONTRACT_FACTS_VERSION),
  type: z.enum(ADMIN_TYPES),
  hasCode: z.boolean(),
  /** EIP-7702: an EOA whose code is 0xef0100 + delegate address. */
  delegatedTo: nullableAddress,
  safe: z
    .object({
      threshold: z.number().int(),
      ownerCount: z.number().int(),
      /** "3 of 5". */
      summary: z.string(),
      version: z.string().nullable(),
      /** getOwners(), in contract order. Absent on rows written before signers were tracked. */
      owners: z.array(address).optional(),
    })
    .nullable(),
  timelock: z.object({ minDelaySeconds: z.number() }).nullable(),
  /** owner() of a contract admin (a ProxyAdmin's owner, a Timelock-less Ownable...). */
  owner: nullableAddress,
  /** Up to 20 contracts that point at this address. */
  referencedBy: z.array(z.object({ chainId: z.number().int(), address, relation: z.string() })),
  unknown: unknownList,
  evidence,
});
export type AdminFacts = z.infer<typeof adminFactsSchema>;

export const oracleClassificationSchema = z.enum(['feeds', 'fixed-price', 'vault-rate', 'unknown']);
export type OracleClassification = z.infer<typeof oracleClassificationSchema>;

export const morphoOracleFactsSchema = z.object({
  kind: z.literal('morpho-oracle'),
  version: z.literal(CONTRACT_FACTS_VERSION),
  hasCode: z.boolean(),
  /** MorphoChainlinkOracleV2 getters answered. false = some other oracle, or not an oracle. */
  chainlinkOracleV2: z.boolean(),
  /**
   * feeds = at least one non-zero feed; vault-rate = a vault and no feed; fixed-price = no feed,
   * no vault; unknown = the V2 getters did not answer. A mixed feed+vault oracle is `feeds` with
   * usesVault true.
   */
  classification: oracleClassificationSchema,
  usesVault: z.boolean().nullable(),
  baseFeed1: nullableAddress,
  baseFeed2: nullableAddress,
  quoteFeed1: nullableAddress,
  quoteFeed2: nullableAddress,
  baseVault: nullableAddress,
  quoteVault: nullableAddress,
  baseVaultConversionSample: z.string().nullable(),
  quoteVaultConversionSample: z.string().nullable(),
  scaleFactor: z.string().nullable(),
  /** Non-zero feeds, in order. These get their own `feed` rows. */
  feeds: z.array(address),
  /** price() raw (36 decimals of loan per collateral, adjusted for token decimals). */
  price: z.string().nullable(),
  /** Up to 10 market ids that use this oracle, and how many there are in total. */
  marketIds: z.array(z.string()),
  marketCount: z.number().int(),
  unknown: unknownList,
  evidence,
});
export type MorphoOracleFacts = z.infer<typeof morphoOracleFactsSchema>;

export const feedFactsSchema = z.object({
  kind: z.literal('feed'),
  version: z.literal(CONTRACT_FACTS_VERSION),
  hasCode: z.boolean(),
  description: z.string().nullable(),
  decimals: z.number().int().nullable(),
  roundId: z.string().nullable(),
  /** latestRoundData().answer, raw integer string. */
  answer: z.string().nullable(),
  /** answer / 10^decimals. */
  answerDecimal: z.number().nullable(),
  /** Unix seconds from latestRoundData().updatedAt. */
  updatedAt: z.number().nullable(),
  /** Seconds between updatedAt and the block timestamp we read at. Not a staleness verdict. */
  ageSeconds: z.number().nullable(),
  /** Known registry provider ('midas'), else null. */
  provider: z.string().nullable(),
  unknown: unknownList,
  evidence,
});
export type FeedFacts = z.infer<typeof feedFactsSchema>;

export const contractFactsSchema = z.discriminatedUnion('kind', [
  vaultFactsSchema,
  tokenFactsSchema,
  adminFactsSchema,
  morphoOracleFactsSchema,
  feedFactsSchema,
]);
export type ContractFacts = z.infer<typeof contractFactsSchema>;
export type ContractFactsKind = ContractFacts['kind'];

/* -------------------------------------------------------------------------------------------- */
/* Pure helpers                                                                                  */
/* -------------------------------------------------------------------------------------------- */

const isHex = (v: string) => /^0x[0-9a-fA-F]*$/.test(v);

/** Is this the zero address (any case)? */
export const isZeroAddress = (a: string | null | undefined) =>
  !!a && /^0x0{40}$/.test(a.toLowerCase());

/** Lowercase an address, null for anything that is not one. */
export function normalizeAddress(a: string | null | undefined): string | null {
  return a && /^0x[0-9a-fA-F]{40}$/.test(a) ? a.toLowerCase() : null;
}

/**
 * A 32-byte storage word to an address. Zero word -> null (slot empty). A word whose top 12 bytes
 * are not zero is not an address (a non-proxy contract using that slot for something else) -> null.
 */
export function slotToAddress(word: string | null | undefined): string | null {
  if (!word || !isHex(word)) return null;
  const hex = word.slice(2).padStart(64, '0').toLowerCase();
  if (hex.length !== 64 || !/^0{24}/.test(hex)) return null;
  const a = `0x${hex.slice(24)}`;
  return isZeroAddress(a) ? null : a;
}

/**
 * EIP-1167 minimal proxy: 363d3d373d3d3d363d73 <20 bytes> 5af43d82803e903d91602b57fd5bf3.
 * Returns the implementation, null when the code is not a clone.
 */
export function minimalProxyTarget(code: string | null | undefined): string | null {
  if (!code) return null;
  const m = /^0x363d3d373d3d3d363d73([0-9a-fA-F]{40})5af43d82803e903d91602b57fd5bf3/i.exec(code);
  return m ? `0x${m[1]!.toLowerCase()}` : null;
}

/** EIP-7702 delegated account: code is exactly 0xef0100 + 20 byte address. */
export function delegationTarget(code: string | null | undefined): string | null {
  if (!code) return null;
  const m = /^0xef0100([0-9a-fA-F]{40})$/i.exec(code);
  return m ? `0x${m[1]!.toLowerCase()}` : null;
}

/** Does the runtime code contain this 4-byte selector as a PUSH4 operand? */
export function codeHasSelector(code: string | null | undefined, selector: string): boolean {
  if (!code) return false;
  return code.toLowerCase().includes(`63${selector.toLowerCase().replace(/^0x/, '')}`);
}

/** Does the runtime code contain this 32-byte constant (e.g. the EIP-1822 PROXIABLE slot)? */
export function codeHasConstant(code: string | null | undefined, word: string): boolean {
  return !!code && code.toLowerCase().includes(word.toLowerCase().replace(/^0x/, ''));
}

export interface ProxyReads {
  /** Runtime code of the contract. */
  code: string | null;
  implementationSlot: string | null;
  beaconSlot: string | null;
  adminSlot: string | null;
  /** Only read when the code contains the PROXIABLE constant. */
  eip1822Slot: string | null;
  /** beacon.implementation() when a beacon is set. */
  beaconImplementation: string | null;
}

/**
 * Proxy pattern from raw reads. Order: EIP-1967 implementation, then beacon, then EIP-1822, then
 * EIP-1167 clone code, else none. `null` slot reads (failed) the caller maps to `unknown` upstream.
 */
export function classifyProxy(r: ProxyReads): ProxyFacts {
  const implementation = slotToAddress(r.implementationSlot);
  const beacon = slotToAddress(r.beaconSlot);
  const admin = slotToAddress(r.adminSlot);
  if (implementation) return { pattern: 'eip1967', implementation, admin, beacon };
  if (beacon) {
    return {
      pattern: 'eip1967-beacon',
      implementation: normalizeAddress(r.beaconImplementation),
      admin,
      beacon,
    };
  }
  const uups = slotToAddress(r.eip1822Slot);
  if (uups) return { pattern: 'eip1822', implementation: uups, admin: null, beacon: null };
  const clone = minimalProxyTarget(r.code);
  if (clone) return { pattern: 'eip1167', implementation: clone, admin: null, beacon: null };
  return { pattern: 'none', implementation: null, admin: null, beacon: null };
}

export interface Erc7540Reads {
  operators: boolean | null;
  asyncDeposit: boolean | null;
  asyncRedeem: boolean | null;
  erc7575: boolean | null;
  requestDepositInCode: boolean | null;
  requestRedeemInCode: boolean | null;
}

/**
 * ERC-7540 is "detected" when a 7540 interface id answers true, or an async request function is
 * present in the bytecode together with an ERC-4626 `asset()`. Returns null when nothing points
 * to it (not the same as "unknown": the caller lists failed reads in `unknown`).
 */
export function classifyErc7540(r: Erc7540Reads, isErc4626: boolean): Erc7540Reads | null {
  const viaInterface = r.operators === true || r.asyncDeposit === true || r.asyncRedeem === true;
  const viaCode = isErc4626 && (r.requestDepositInCode === true || r.requestRedeemInCode === true);
  return viaInterface || viaCode ? r : null;
}

/** ERC-4626 = asset() returns an address and convertToAssets(one unit) answers. */
export function classifyErc4626(
  asset: string | null,
  convertOneUnit: bigint | null,
): Standards['erc4626'] {
  const a = normalizeAddress(asset);
  if (!a || isZeroAddress(a) || convertOneUnit === null) return null;
  return { asset: a, convertToAssetsOneUnit: convertOneUnit.toString() };
}

/** Sourcify v2 `match` string (or a 404) to our three-way status. */
export function sourcifyFromResponse(
  httpStatus: number,
  body: { match?: string | null; verifiedAt?: string | null } | null,
): SourcifyStatus {
  if (httpStatus === 404) return { match: 'none', verifiedAt: null };
  if (httpStatus !== 200 || !body) return { match: 'unknown', verifiedAt: null };
  if (body.match === 'exact_match') return { match: 'full', verifiedAt: body.verifiedAt ?? null };
  if (body.match === 'match') return { match: 'partial', verifiedAt: body.verifiedAt ?? null };
  // A 200 with no match field: we cannot say.
  return { match: 'unknown', verifiedAt: null };
}

/** The addresses that hold power over a vault/token, deduped, zero address dropped. */
export function controllersOf(parts: {
  owner: string | null;
  pendingOwner: string | null;
  proxyAdmin: string | null;
  guardian: string | null;
  curator: string | null;
}): { address: string; relation: string }[] {
  const out: { address: string; relation: string }[] = [];
  const add = (a: string | null, relation: string) => {
    const n = normalizeAddress(a);
    if (n && !isZeroAddress(n)) out.push({ address: n, relation });
  };
  add(parts.owner, 'owner');
  add(parts.pendingOwner, 'pendingOwner');
  add(parts.proxyAdmin, 'proxyAdmin');
  add(parts.guardian, 'guardian');
  add(parts.curator, 'curator');
  return out;
}

export interface AdminReads {
  code: string | null;
  safeThreshold: bigint | null;
  safeOwnerCount: number | null;
  /** getOwners() addresses; leave out when not read. */
  safeOwners?: string[] | null;
  safeVersion: string | null;
  minDelay: bigint | null;
  owner: string | null;
}

/**
 * Classify an address that holds power. No code = EOA (or a 7702-delegated EOA). Safe needs both
 * getThreshold() and getOwners(); a timelock answers getMinDelay(); a contract with owner() and
 * neither of those is reported as `proxy-admin` only when it also answers like OZ ProxyAdmin, which
 * we cannot tell from owner() alone, so it stays `contract` with `owner` filled in.
 */
export function classifyAdmin(
  r: AdminReads,
): Pick<AdminFacts, 'type' | 'hasCode' | 'delegatedTo' | 'safe' | 'timelock' | 'owner'> {
  const delegatedTo = delegationTarget(r.code);
  const hasCode = !!r.code && r.code !== '0x';
  if (!hasCode || delegatedTo) {
    return {
      type: 'eoa',
      hasCode,
      delegatedTo,
      safe: null,
      timelock: null,
      owner: null,
    };
  }
  if (r.safeThreshold !== null && r.safeOwnerCount !== null) {
    const threshold = Number(r.safeThreshold);
    return {
      type: 'safe',
      hasCode,
      delegatedTo: null,
      safe: {
        threshold,
        ownerCount: r.safeOwnerCount,
        summary: `${threshold} of ${r.safeOwnerCount}`,
        version: r.safeVersion,
        ...(r.safeOwners ? { owners: r.safeOwners.map((o) => o.toLowerCase()) } : {}),
      },
      timelock: null,
      owner: null,
    };
  }
  if (r.minDelay !== null) {
    return {
      type: 'timelock',
      hasCode,
      delegatedTo: null,
      safe: null,
      timelock: { minDelaySeconds: Number(r.minDelay) },
      owner: normalizeAddress(r.owner),
    };
  }
  return {
    type: 'contract',
    hasCode,
    delegatedTo: null,
    safe: null,
    timelock: null,
    owner: normalizeAddress(r.owner),
  };
}

export interface OracleReads {
  baseFeed1: string | null;
  baseFeed2: string | null;
  quoteFeed1: string | null;
  quoteFeed2: string | null;
  baseVault: string | null;
  quoteVault: string | null;
  scaleFactor: bigint | null;
}

/** Non-zero feeds of a MorphoChainlinkOracleV2, in BASE1, BASE2, QUOTE1, QUOTE2 order. */
export function oracleFeeds(r: OracleReads): string[] {
  return [r.baseFeed1, r.baseFeed2, r.quoteFeed1, r.quoteFeed2]
    .map(normalizeAddress)
    .filter((a): a is string => !!a && !isZeroAddress(a));
}

/**
 * Classify a MorphoChainlinkOracleV2 from its immutables. All six address getters and
 * SCALE_FACTOR must have answered, otherwise `unknown` (not that oracle, or reads failed).
 */
export function classifyMorphoOracle(r: OracleReads): {
  classification: OracleClassification;
  usesVault: boolean | null;
  chainlinkOracleV2: boolean;
} {
  const all = [r.baseFeed1, r.baseFeed2, r.quoteFeed1, r.quoteFeed2, r.baseVault, r.quoteVault];
  if (all.some((a) => normalizeAddress(a) === null) || r.scaleFactor === null) {
    return { classification: 'unknown', usesVault: null, chainlinkOracleV2: false };
  }
  const feeds = oracleFeeds(r);
  const usesVault = [r.baseVault, r.quoteVault].some((a) => !isZeroAddress(a));
  const classification: OracleClassification =
    feeds.length > 0 ? 'feeds' : usesVault ? 'vault-rate' : 'fixed-price';
  return { classification, usesVault, chainlinkOracleV2: true };
}

/** Seconds from a feed's updatedAt to the time we read it. Never negative. */
export function feedAgeSeconds(updatedAt: number | null, readAtSeconds: number): number | null {
  if (updatedAt === null || !Number.isFinite(updatedAt) || updatedAt <= 0) return null;
  return Math.max(0, Math.round(readAtSeconds - updatedAt));
}

/** Raw integer answer to a decimal number (precision loss is fine, the raw string is kept). */
export function answerToDecimal(answer: bigint | null, decimals: number | null): number | null {
  if (answer === null || decimals === null) return null;
  return Number(answer) / 10 ** decimals;
}

/** Known registry providers by feed role. Everything else stays null: no guessing from text. */
export function feedProvider(registryRole: string | null): string | null {
  return registryRole === 'midas.feed' ? 'midas' : null;
}

/**
 * Pick oracle addresses to check under a cap. Oracles used by more markets first (they carry more
 * money), then by address for a stable order. Returns the kept list and how many were dropped.
 */
export function capOracles<T extends { markets: number; address: string }>(
  items: T[],
  cap: number,
): { kept: T[]; dropped: number } {
  const sorted = items.toSorted(
    (a, b) => b.markets - a.markets || a.address.localeCompare(b.address),
  );
  return { kept: sorted.slice(0, cap), dropped: Math.max(0, sorted.length - cap) };
}

/** Sentence for evidence strings. */
export const evidenceCall = (sig: string, at: number) => `${sig} @ block ${at}`;

/** Share of failed reads in a run; used by the pipeline to decide if the whole run failed. */
export function failureRatio(total: number, failed: number): number {
  return total === 0 ? 0 : failed / total;
}

/** A run is failed when more than half of its logical reads failed. */
export const runFailed = (total: number, failed: number) => failureRatio(total, failed) > 0.5;

/** Is a previous check still fresh enough to skip the run (6h cadence, 5 min slack)? */
export function factsAreFresh(
  lastCheckedAt: Date | null,
  now: Date,
  everyMs = 6 * 3_600_000,
): boolean {
  return !!lastCheckedAt && now.getTime() - lastCheckedAt.getTime() < everyMs - 5 * 60_000;
}
