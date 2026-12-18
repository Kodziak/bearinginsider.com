import { z } from 'zod';

/**
 * Morpho discovery from chain logs (source MORPHO_DISCOVERY_SOURCE, written by the indexer pipeline
 * `morpho-discovery`): every Morpho Blue market (CreateMarket), every MetaMorpho V1 and Vault V2
 * (their factories' Create events), each with its block. The market and vault pipelines take their lists, market
 * parameters and creation dates from here, so none of it depends on the Morpho Read API.
 *
 * Addresses from https://docs.morpho.org/developers/contracts/addresses.md (read 2026-12-18) and
 * checked on-chain the same day: every vault of the last Read API vault list answers true to
 * isMetaMorpho / isVaultV2 on exactly one factory below, and `from` is the block where each chain's first contract below has code (binary
 * search on eth_getCode). Monad's MetaMorpho factory is not on that page: it is the contract that
 * emitted CreateMetaMorpho for 0x3284…476d at its creation block, and isMetaMorpho confirms it.
 */
export const MORPHO_DISCOVERY_SOURCE = 'morpho:discovery';

export interface MorphoChainContracts {
  /** First block to scan: Morpho Blue's deployment block. */
  from: number;
  blue: `0x${string}`;
  metaMorphoFactories: `0x${string}`[];
  vaultV2Factories: `0x${string}`[];
}

export const MORPHO_CONTRACTS: Readonly<Record<number, MorphoChainContracts>> = {
  1: {
    from: 18_883_124,
    blue: '0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb',
    // v1.0 (block 18,925,584) and v1.1 (block 21,439,510)
    metaMorphoFactories: [
      '0xA9c3D3a366466Fa809d1Ae982Fb2c46E5fC41101',
      '0x1897A8997241C1cD4bD0698647e4EB7213535c24',
    ],
    vaultV2Factories: ['0xA1D94F746dEfa1928926b84fB2596c06926C0405'],
  },
  42161: {
    from: 296_446_593,
    blue: '0x6c247b1F6182318877311737BaC0844bAa518F5e',
    metaMorphoFactories: ['0x878988f5f561081deEa117717052164ea1Ef0c82'],
    vaultV2Factories: ['0x6b46fa3cc9EBF8aB230aBAc664E37F2966Bf7971'],
  },
  143: {
    from: 31_907_457,
    blue: '0xD5D960E8C380B724a48AC59E2DfF1b2CB4a1eAee',
    metaMorphoFactories: ['0x33f20973275b2f574488b18929cd7dcbf1abf275'],
    vaultV2Factories: ['0x8B2F922162FBb60A6a072cC784A2E4168fB0bb0c'],
  },
};

/** Event signatures, as the contracts declare them (topic0 checked against live logs). */
export const MORPHO_EVENTS = {
  createMarket:
    'event CreateMarket(bytes32 indexed id, (address loanToken, address collateralToken, address oracle, address irm, uint256 lltv) marketParams)',
  createMetaMorpho:
    'event CreateMetaMorpho(address indexed metaMorpho, address indexed caller, address initialOwner, uint256 initialTimelock, address indexed asset, string name, string symbol, bytes32 salt)',
  createVaultV2:
    'event CreateVaultV2(address indexed owner, address indexed asset, bytes32 salt, address indexed newVaultV2)',
} as const;

const addr = z.string();
/** [loanToken, collateralToken, oracle, irm, lltv (WAD string), creation block]. Lowercase. */
const marketEntry = z.tuple([addr, addr, addr, addr, z.string(), z.number().int()]);
/** [version, factory, asset, creation block]. Lowercase. */
const vaultEntry = z.tuple([z.enum(['v1', 'v2']), addr, addr, z.number().int()]);

export const morphoDiscoveryChainSchema = z.object({
  /** Last block scanned, inclusive. */
  scannedTo: z.number().int(),
  /** Chain head when the scan stopped. The list is complete only when scannedTo reached it. */
  head: z.number().int(),
  /** By lowercase market id. */
  markets: z.record(z.string(), marketEntry),
  /** By lowercase vault address. */
  vaults: z.record(z.string(), vaultEntry),
});

export const morphoDiscoverySnapshotSchema = z.object({
  fetchedAt: z.string(),
  chains: z.record(z.string(), morphoDiscoveryChainSchema),
});
export type MorphoDiscoveryChain = z.infer<typeof morphoDiscoveryChainSchema>;
export type MorphoDiscoverySnapshot = z.infer<typeof morphoDiscoverySnapshotSchema>;

/**
 * A chain's scan reached its head (within one log window of it): its lists can be published. A
 * state whose head is the block right after its cursor is the start placeholder a failed first run
 * stores, never scanned: not complete whatever the slack.
 */
export const discoveryComplete = (c: MorphoDiscoveryChain | undefined, slack = 0): boolean =>
  !!c && c.scannedTo >= c.head - slack && c.head !== c.scannedTo + 1;

/**
 * The market listing rule, unchanged from the Read API pipeline: a market is listed when a tracked
 * token (registry Midas and Accountable tokens, Nest and Ember share tokens) is its collateral or
 * its loan token, plus the reviewed MORPHO_SEED_MARKETS. Returns lowercase ids.
 */
export function listedMarketIds(
  chain: MorphoDiscoveryChain,
  tracked: ReadonlySet<string>,
  seeds: readonly string[] = [],
): string[] {
  const out = new Set<string>();
  for (const [id, [loan, coll]] of Object.entries(chain.markets))
    if (tracked.has(loan.toLowerCase()) || tracked.has(coll.toLowerCase())) out.add(id);
  for (const s of seeds) if (chain.markets[s.toLowerCase()]) out.add(s.toLowerCase());
  return [...out].sort();
}

/**
 * Vault V2 timelocked functions. A V2 vault has one timelock per function; the Read API's
 * timelock_seconds is the longest of them (matched on all 141 V2 vaults read on 2026-12-18), so
 * timelockSeconds is that maximum.
 */
export const VAULT_V2_TIMELOCKED = [
  'setIsAllocator(address,bool)',
  'setReceiveSharesGate(address)',
  'setSendSharesGate(address)',
  'setReceiveAssetsGate(address)',
  'setSendAssetsGate(address)',
  'setAdapterRegistry(address)',
  'addAdapter(address)',
  'removeAdapter(address)',
  'increaseTimelock(bytes4,uint256)',
  'decreaseTimelock(bytes4,uint256)',
  'abdicate(bytes4)',
  'setPerformanceFee(uint256)',
  'setManagementFee(uint256)',
  'setPerformanceFeeRecipient(address)',
  'setManagementFeeRecipient(address)',
  'increaseAbsoluteCap(bytes,uint256)',
  'increaseRelativeCap(bytes,uint256)',
  'setForceDeallocatePenalty(address,uint256)',
] as const;

/** What would have to be borrowed to bring utilization to 90%; never negative. */
export function borrowToTarget(supply: bigint, borrow: bigint): bigint {
  const v = (supply * 9n) / 10n - borrow;
  return v > 0n ? v : 0n;
}
