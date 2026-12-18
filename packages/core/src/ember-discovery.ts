import { z } from 'zod';
import type { EmberVault } from './ember';
import { discoveryDone } from './vault-discovery';

/**
 * Ember's EVM vaults from chain logs (source EMBER_DISCOVERY_SOURCE, written by the indexer pipeline
 * `ember-discovery`). There is no factory: every vault is a proxy an Ember account deploys, and the
 * vault itself emits VaultCreated (topic below) in its initializer. The scan asks every chain we
 * read for that topic from any address, so a vault is found whoever deployed it, and then keeps
 * only real ones (emberVaultCheck):
 * - the log comes from the vault it names (VaultCreated's indexed `vault` is the emitter), and
 * - the transaction that created it was sent by one of Ember's deployer accounts, or the proxy's
 *   EIP-1967 implementation is one of Ember's EmberVault implementations.
 * Anyone can emit the topic; a contract that does so from an unknown account with its own code is
 * dropped and counted under `rejected`.
 *
 * Deployers and implementations, read on-chain 2026-12-18: the vaults Ember's API listed that day
 * on Ethereum, Monad and Base were created by 0xeed5…a3ac or 0x1160…29f2, and those are the
 * implementations behind them (Ethereum's is Sourcify-verified EmberVault; Monad's and Base's
 * answer the same getters and version string). The historical scan also found two Ethereum vaults
 * sent by a third account (0x4c50…0bdb) that pass on their implementation, and four contracts named
 * "Ember …" with other code and owners, rejected (EMBER_DISCOVERY_SEED). `from` is the block of the
 * first transaction of either account on the chain (binary search on the nonce): no vault of theirs
 * can be older. A rejected emitter is not checked again; adding a deployer or an implementation
 * here needs the seed re-run for it.
 */
export const EMBER_DISCOVERY_SOURCE = 'ember:discovery';

export const EMBER_VAULT_CREATED =
  'event VaultCreated(address indexed vault, string name, string symbol, address collateralToken, address admin, address operator, address rateProvider, address[] subAccounts, uint256 minWithdrawableShares, uint256 feePercentage, uint256 maxRateChangePerUpdate, uint256 rateUpdateInterval, uint256 rate, uint256 maxTVL, uint256 timestamp, uint256 sequenceNumber)';
/** keccak256 of the signature above, as the vaults emit it. */
export const EMBER_VAULT_CREATED_TOPIC =
  '0x7ba25c704df0b6295b7e0ea25b4a39c849d2d23e3feea925186a2bf0bafa1d50';

export interface EmberChainDiscovery {
  /** First block to scan: the first transaction of an Ember deployer on the chain. */
  from: number;
  /** Accounts that deploy Ember's vaults, lowercase. */
  deployers: string[];
  /** EmberVault implementations behind Ember's proxies, lowercase. */
  implementations: string[];
}

const EMBER_DEPLOYER = '0xeed5bd26ad1608b13577bdc5d1f6912a5d40a3ac';
const EMBER_DEPLOYER_2 = '0x116046991e3f0b0967723073a87820ef5edb29f2';

export const EMBER_DISCOVERY_CHAINS: Readonly<Record<number, EmberChainDiscovery>> = {
  1: {
    from: 24_195_952,
    deployers: [EMBER_DEPLOYER, EMBER_DEPLOYER_2],
    implementations: ['0xd0ac2cd802604702df874bc45aee88e8884b896d'],
  },
  143: {
    from: 109_685_845,
    deployers: [EMBER_DEPLOYER],
    implementations: ['0xa7be89f2c31529ef265331be317b41ff96e5016e'],
  },
  8453: {
    from: 47_754_992,
    deployers: [EMBER_DEPLOYER, EMBER_DEPLOYER_2],
    implementations: ['0xca795b263acf237f89d5830f60f5c0b57d2d2e91'],
  },
};

const addr = z.string();
/** [creation block, deployer, deposit coin, symbol, name], lowercase addresses. */
const vaultEntry = z.tuple([z.number().int(), addr, addr, z.string(), z.string()]);

export const emberDiscoveryChainSchema = z.object({
  /** Last block scanned, inclusive. */
  scannedTo: z.number().int(),
  /** Chain head when the scan stopped. The list is complete only when scannedTo reached it. */
  head: z.number().int(),
  /** Accepted vaults by lowercase address. */
  vaults: z.record(z.string(), vaultEntry),
  /** Emitters of the topic that were not accepted, by lowercase address, with why. */
  rejected: z.record(z.string(), z.string()),
});
export type EmberDiscoveryChain = z.infer<typeof emberDiscoveryChainSchema>;

export const emberDiscoverySnapshotSchema = z.object({
  fetchedAt: z.string(),
  chains: z.record(z.string(), emberDiscoveryChainSchema),
});
export type EmberDiscoverySnapshot = z.infer<typeof emberDiscoverySnapshotSchema>;

/** One VaultCreated log with what was read about its emitter. */
export interface EmberCreatedLog {
  /** Contract that emitted the log. */
  emitter: string;
  /** The event's indexed `vault`. */
  vault: string;
  /** Sender of the transaction that emitted it; undefined when not read. */
  txFrom?: string;
  /** EIP-1967 implementation of the emitter; undefined when not read. */
  implementation?: string | null;
}

/** Null when the log is a vault of Ember's, else why it is not. */
export function emberVaultCheck(chainId: number, l: EmberCreatedLog): string | null {
  const c = EMBER_DISCOVERY_CHAINS[chainId];
  if (!c) return `chain ${chainId} not configured`;
  if (l.emitter.toLowerCase() !== l.vault.toLowerCase()) return 'emitter is not the vault it names';
  if (l.txFrom && c.deployers.includes(l.txFrom.toLowerCase())) return null;
  if (l.implementation && c.implementations.includes(l.implementation.toLowerCase())) return null;
  if (l.txFrom === undefined && l.implementation === undefined) return 'creator not read';
  return 'not deployed by an Ember account and not an EmberVault implementation';
}

/**
 * A chain's scan reached its head: its list can replace the API's. The rule of discoveryDone
 * (vault-discovery.ts) with no slack: a start placeholder (head = scannedTo + 1) never counts.
 */
export const emberDiscoveryComplete = (c: EmberDiscoveryChain | undefined): boolean =>
  discoveryDone(c && { scannedTo: c.scannedTo, head: c.head, vaults: {} });

/** What our registry (@bearing/registry EMBER_VAULTS) says about one deployment. */
export interface EmberListingRef {
  symbol: string;
  name: string;
  managers: string[];
}

export interface EmberCatalogue {
  /** The API's vaults with their EVM deployments cut to those found on chain, named. */
  vaults: EmberVault[];
  /** API deployments on a scanned chain that the scan did not find. */
  notOnChain: { chainId: number; address: string; symbol: string }[];
  /** Vaults found on chain that no row of Ember's API has, with what their VaultCreated said. */
  notInApi: { chainId: number; address: string; symbol: string; name: string }[];
}

const key = (chainId: number, address: string) => `${chainId}:${address.toLowerCase()}`;

/**
 * Which vaults exist, from chain logs on the chains the scan covers; the API's list only where it
 * does not (Sui, which has its own check in ember-sui, and Pharos) and on a chain whose scan has
 * not reached its head (rate-limited). An API deployment of a vault created after the scan ran is
 * kept until the next scan can see it. `vaults`: the API's vaults in
 * scope; `apiAddresses`: `${chainId}:${address}` of every deployment of every API row, in scope or
 * not (Atomic pools, beta and retired vaults are on chain too and are not "unknown").
 * Name: our registry's, else the contract's name() as VaultCreated gave it, else the API's.
 */
export function emberCatalogue(o: {
  vaults: readonly EmberVault[];
  apiAddresses: ReadonlySet<string>;
  discovery: EmberDiscoverySnapshot;
  listings: Readonly<Record<string, EmberListingRef>>;
}): EmberCatalogue {
  const scanned = new Set(
    Object.entries(o.discovery.chains)
      .filter(([, c]) => emberDiscoveryComplete(c))
      .map(([id]) => Number(id)),
  );
  const scannedAt = Date.parse(o.discovery.fetchedAt);
  const found = new Map<string, z.infer<typeof vaultEntry>>();
  for (const [id, c] of Object.entries(o.discovery.chains))
    for (const [a, v] of Object.entries(c.vaults)) found.set(key(Number(id), a), v);
  const notOnChain: EmberCatalogue['notOnChain'] = [];
  const vaults: EmberVault[] = [];
  for (const v of o.vaults) {
    const newer = v.createdAt !== null && Date.parse(v.createdAt) > scannedAt;
    const chains = v.chains.filter((c) => {
      const keep = !scanned.has(c.chainId) || newer || found.has(key(c.chainId, c.address));
      if (!keep) notOnChain.push({ chainId: c.chainId, address: c.address, symbol: v.symbol });
      return keep;
    });
    if (chains.length === 0) continue;
    const listing = v.chains
      .map((c) => o.listings[key(c.chainId, c.address)] ?? o.listings[`${c.chainId}:${c.address}`])
      .find((l) => l !== undefined);
    const onchainName = chains
      .map((c) => found.get(key(c.chainId, c.address))?.[4]?.trim())
      .find((n) => !!n);
    vaults.push({
      ...v,
      name: listing?.name ?? onchainName ?? v.name,
      managers: listing?.managers ?? v.managers,
      chains,
    });
  }
  const notInApi: EmberCatalogue['notInApi'] = [];
  for (const [k, v] of found)
    if (!o.apiAddresses.has(k)) {
      const [chainId, address] = k.split(':') as [string, string];
      notInApi.push({ chainId: Number(chainId), address, symbol: v[3], name: v[4] });
    }
  return { vaults, notOnChain, notInApi };
}
