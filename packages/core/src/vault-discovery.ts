import { z } from 'zod';

/**
 * Vault discovery from factory logs, for providers whose vault list used to come from their API
 * (Lagoon, Accountable). Written by the indexer pipelines `lagoon-discovery` and
 * `accountable-discovery` (sources LAGOON_DISCOVERY_SOURCE and ACCOUNTABLE_DISCOVERY_SOURCE, newest
 * row only); the vault pipelines take their lists from here.
 *
 * The scan is guided by the factories' account nonces: a contract's nonce goes up by one for every
 * contract it creates (EIP-161), so a block range where the summed nonce of a provider's factories
 * did not change holds no new vault and is skipped without a log request. Ranges where it changed
 * are halved until they fit one eth_getLogs window. A chain with a few hundred vaults over
 * 100 million blocks (Monad) takes a few thousand calls instead of 50,000 log windows.
 */

export interface DiscoveryEvent {
  /** Solidity event signature, as `parseAbiItem` takes it. */
  signature: string;
  /** Name of the argument that holds the new vault. */
  vaultArg: string;
}

export interface DiscoveryChain {
  /** First block to scan: the deployment block of the oldest factory below. */
  from: number;
  /** Lowercase factory addresses. */
  factories: string[];
}

export interface DiscoveryConfig {
  events: DiscoveryEvent[];
  chains: Readonly<Record<number, DiscoveryChain>>;
  /**
   * Vaults no factory event announces, by chain: [vault, creation block, why]. Checked complete
   * when stated in the provider's module.
   */
  seeds?: Readonly<Record<number, readonly (readonly [string, number, string])[]>>;
}

/**
 * Lagoon (lagoon.finance). Two factories per chain:
 * - the OptinProxyFactory listed at https://docs.lagoon.finance/resources/networks-and-addresses
 *   (read 2026-12-18), event ProxyDeployed(address proxy, address deployer);
 * - an older BeaconProxyFactory, not on that page, found as the contract that emitted
 *   BeaconProxyDeployed(address proxy, address deployer) in the creation transaction of DAMM
 *   Ethereum Fund (0x3c63…e355, Ethereum) and DAMM Stablecoin Fund (0xe5d6…5176, Arbitrum). It is
 *   also the beacon those proxies point to.
 * `from` is each chain's oldest factory deployment block (binary search on eth_getCode).
 * Checked 2026-12-18 against the 48 vaults Lagoon's app listed on these chains: 42 are instances
 * of the OptinProxyFactory (isInstance), 3 were created by the BeaconProxyFactory, and 3 are the
 * seeds below (three of six). Ink and Plume have no Lagoon factory (none is listed, and the three addresses
 * above have no code there); Monad has the OptinProxyFactory only.
 */
export const LAGOON_DISCOVERY_SOURCE = 'lagoon:discovery';
export const LAGOON_DISCOVERY: DiscoveryConfig = {
  events: [
    { signature: 'event ProxyDeployed(address proxy, address deployer)', vaultArg: 'proxy' },
    { signature: 'event BeaconProxyDeployed(address proxy, address deployer)', vaultArg: 'proxy' },
  ],
  chains: {
    1: {
      from: 22_218_451,
      factories: [
        '0x8d6f5479b14348186fae9bc7e636e947c260f9b1',
        '0x09c8803f7dc251f9faae5f56e3b91f8a6d0b70ee',
      ],
    },
    42161: {
      from: 324_144_504,
      factories: [
        '0x9de724b0efee0fba07fe21a16b9bf9bbb5204fb4',
        '0x58a7729125aca9e5e9c687018e66bfdd5b2d4490',
      ],
    },
    143: { from: 36_249_718, factories: ['0xccdc4d06ca12a29c47d5d105fed59a6d07e9cf70'] },
  },
  /**
   * Lagoon's first vaults on Ethereum were BeaconProxies deployed by an EOA (no factory), all on
   * beacon 0x707d…6a27. These are every BeaconUpgraded(beacon = 0x707d…6a27) log on Ethereum from
   * the beacon's deployment (block 21,137,089) to block 26,658,803, scanned 2026-12-18.
   */
  seeds: {
    1: [
      ['0x07ed467acd4ffd13023046968b0859781cb90d9b', 21_137_095, 'BeaconProxy on 0x707d…6a27'],
      ['0x03d1ec0d01b659b89a87eabb56e4af5cb6e14bfc', 21_137_231, 'BeaconProxy on 0x707d…6a27'],
      ['0x66dcb62da5430d800a1c807822c25be17138fda8', 21_794_620, 'BeaconProxy on 0x707d…6a27'],
      ['0xdc7312936185e126a5336ad823163f1000fc0766', 21_794_655, 'BeaconProxy on 0x707d…6a27'],
      ['0x71652d4898de9a7dd35e472a5fe4577ec69d82f2', 21_795_752, 'BeaconProxy on 0x707d…6a27'],
      ['0xb09f761cb13baca8ec087ac476647361b6314f98', 21_867_552, 'BeaconProxy on 0x707d…6a27'],
    ],
  },
};

/**
 * Accountable (accountable.capital). Each chain's Globals contract names its vault factory
 * (`vaultFactory()`); the factory emits AsyncRedeemVaultCreated(address indexed vault) for every
 * share vault (AccountableAsyncRedeemVault, verified on Sourcify) and the vault's `strategy()` is
 * its loan. Found 2026-12-18 from the loans' `globals()`: one Globals on Ethereum, two on Monad
 * (both factories are still in use). The factories are not verified; the event name is the
 * signature-database match of its topic, and every vault in Accountable's API list on these chains
 * was announced by one of them (dry run, 2026-12-18).
 */
export const ACCOUNTABLE_DISCOVERY_SOURCE = 'accountable:discovery';
export const ACCOUNTABLE_DISCOVERY: DiscoveryConfig = {
  events: [
    { signature: 'event AsyncRedeemVaultCreated(address indexed vault)', vaultArg: 'vault' },
  ],
  chains: {
    1: { from: 24_419_743, factories: ['0x859a15b7c2b4fd0641424342130f2b073a115dc4'] },
    143: {
      from: 35_322_762,
      factories: [
        '0xee004aef79cb14bf31bfbfb14346e01fb7e5a2e8',
        '0xabcce3f78a591c1c734cb16b6ea56dff3985953c',
      ],
    },
  },
};

/** [factory (lowercase, or "seed"), creation block]. */
const vaultEntry = z.tuple([z.string(), z.number().int()]);

export const discoveryChainSchema = z.object({
  /** Last block scanned, inclusive. */
  scannedTo: z.number().int(),
  /** Chain head when the scan stopped. The list is complete only when scannedTo reached it. */
  head: z.number().int(),
  /** By lowercase vault address. */
  vaults: z.record(z.string(), vaultEntry),
});
export const discoverySnapshotSchema = z.object({
  fetchedAt: z.string(),
  chains: z.record(z.string(), discoveryChainSchema),
});
export type DiscoveryChainState = z.infer<typeof discoveryChainSchema>;
export type DiscoverySnapshot = z.infer<typeof discoverySnapshotSchema>;

/**
 * Blocks a scan may trail its head and still count as complete: a run stopped by the call budget or
 * a rate limit a few minutes short of the head (Monad) or within a few hours of it (Ethereum).
 */
export const DISCOVERY_SLACK_BLOCKS = 5_000;

/**
 * A chain's scan reached its head (within `slack` blocks): its list can be used. A state whose head
 * is the block right after its cursor was never scanned (the start placeholder a failed first run
 * stored: head = the factory's first block); it is not done whatever the slack.
 */
export const discoveryDone = (c: DiscoveryChainState | undefined, slack = 0): boolean =>
  !!c && c.scannedTo >= c.head - slack && c.head !== c.scannedTo + 1;

/** Discovered vaults of one chain with the seeds, by lowercase address: creation block. */
export function discoveredVaults(
  config: DiscoveryConfig,
  chainId: number,
  state: DiscoveryChainState | undefined,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const [a, b] of config.seeds?.[chainId] ?? []) out.set(a.toLowerCase(), b);
  for (const [a, [, b]] of Object.entries(state?.vaults ?? {})) out.set(a.toLowerCase(), b);
  return out;
}

/**
 * The next block ranges to look at, left to right, given a range and the factories' summed nonce
 * at both ends: skip it when the nonce did not move, fetch its logs when it fits one window,
 * otherwise split it in two. Pure; the pipeline supplies the nonces.
 */
export function planRange(
  range: readonly [number, number],
  created: number,
  window: number,
):
  | { kind: 'skip' }
  | { kind: 'logs' }
  | { kind: 'split'; parts: [[number, number], [number, number]] } {
  const [a, b] = range;
  if (created <= 0) return { kind: 'skip' };
  if (b - a + 1 <= window) return { kind: 'logs' };
  const mid = a + Math.floor((b - a) / 2);
  return {
    kind: 'split',
    parts: [
      [a, mid],
      [mid + 1, b],
    ],
  };
}
