import { z } from 'zod';
import { toUnits } from './onchain-vaults';

/**
 * Concrete (concrete.xyz, Blueprint Finance): ERC-4626 vaults ("Earn V2") that a curator fills with
 * one asset and allocates to strategies. Written by the indexer pipeline `concrete-vaults` into
 * api_snapshots (source CONCRETE_VAULTS_SOURCE).
 *
 * Source: contract reads only, no Concrete API, app or subgraph (its terms restrict automated
 * reading of the app, and the API host is not published). The vault list is config: Concrete's
 * factories register every vault, but a vault list that includes test vaults and empty shells is
 * not something to publish, so the vaults listed here are the Earn V2 vaults that held at least
 * FLOOR_USD at the review (CONCRETE_CHECKED_AT), found from the factories' `Deployed` events and
 * read at the chain. A vault created after the review is not seen until it is added here.
 *
 * Contracts (Sourcify exact matches, checked 2026-12-16): `ConcreteAsyncVaultImpl` (v1 to v6, the
 * implementation behind most vaults, e.g. 0x7a9b…d9b8) and `ConcreteInitMintableAsyncVaultImpl`
 * (0xfb65…1527, behind Delta weETH), both from the `earn-v2-core` package. Per vault, at one
 * pinned block:
 * - `totalAssets()` is the cached total plus yield the strategies report now, before fees; it
 *   reverts with `AccountingValidityPeriodExpired` (0x9cb9a655) when a strategy's off-chain
 *   accounting is older than its validity period. Such a vault has no TVL here.
 * - `convertToAssets(1 share)` is the share price, after the management and performance fee,
 *   which are paid by minting shares (basis points, 10,000 is 100%; `getFeeConfig()`).
 * - `getDepositLimits()` returns (maximum total assets, minimum deposit); a maximum of 0 stops all
 *   deposits and uint256 max is no cap. `getWithdrawLimits()` returns (maximum, minimum) per
 *   transaction.
 * - `getHooks()` returns (hook contract, flags). Flag bit n is set when the hook runs at step n
 *   (1 preDeposit, 2 postDeposit, 3 preMint, 4 postMint, 5 preWithdraw, 6 postWithdraw,
 *   7 preRedeem, 8 postRedeem, 11 preTransfer, 12 postTransfer; `HooksLibV2`). The v4 and v5
 *   implementations have no hooks getter.
 * - Withdrawals queue by epoch (`isQueueActive`, `latestEpochID`, `getEpochState`): requests join
 *   the active epoch, an operator closes and processes it at the share price then, and users claim.
 *   Nothing on-chain sets how often an epoch closes.
 * - A strategy with off-chain accounting answers `getLastUpdatedTimestamp`,
 *   `getAccountingValidityPeriod`, `getMaxAccountingChangeThreshold` (basis points of the position
 *   per adjustment) and `getCooldownPeriod` (`IAsyncAccounting`, in the verified vault sources).
 *
 * Access (`concreteAccess`) is read from the chain: the pause flag, the deposit limits, and a dry
 * run of the vault's deposit hook for an address on no list (an `eth_call` of `preDeposit` as the
 * vault, which only reads). A hook that reverts with `NotWhitelisted(address)` or
 * `AccessControlUnauthorizedAccount(address,bytes32)` settles that an address on no list cannot
 * deposit. Where the contract version has no hook getter and its deposit limit is not 0, the chain
 * does not settle it: access is "not established", never "open".
 */

export const CONCRETE_VAULTS_SOURCE = 'concrete:vaults';
export const CONCRETE_CHECKED_AT = '2026-12-16';
export const CONCRETE_FLOOR_USD = 100_000;
export const concreteVaultSlug = (key: string) => `concrete-${key}`;
export const CONCRETE_DOCS = 'https://docs.concrete.xyz';
export const CONCRETE_APP = 'https://app.concrete.xyz/earn';
export const CONCRETE_FEES_DOC = `${CONCRETE_DOCS}/Using-Concrete-Vaults/fees`;
export const CONCRETE_WITHDRAW_DOC = `${CONCRETE_DOCS}/Using-Concrete-Vaults/withdraw`;
export const CONCRETE_AUDITS = `${CONCRETE_DOCS}/Audits/`;
/** Verified source of the implementation behind most vaults (Sourcify exact match). */
export const CONCRETE_IMPLEMENTATION_SOURCE =
  'https://repo.sourcify.dev/contracts/full_match/1/0x7a9b29d90286387F6Bb73472468d7Ff53ebAD9B8/';
export const CONCRETE_INITMINTABLE_SOURCE =
  'https://repo.sourcify.dev/contracts/full_match/1/0xfB65336D4323bA79d07F7024c81B8b69E1781527/';

export const STABLE_CHAIN_ID = 988;
/** Stable's own documentation: chain id 988, public RPC https://rpc.stable.xyz, not archive. */
export const STABLE_DOCS = 'https://docs.stable.xyz/en/reference/mainnet-information';
export const CONCRETE_CHAIN_NAME: Record<number, string> = {
  1: 'Ethereum',
  42161: 'Arbitrum',
  [STABLE_CHAIN_ID]: 'Stable',
};

/** Chainlink USD feeds on Ethereum, read in the same multicall as the vaults. */
export const CONCRETE_USD_FEEDS = {
  USDC: { feed: '0x8fFfFfd4AfB6115b954Bd326cbe7B4BA576818f6', description: 'USDC / USD' },
  USDT: { feed: '0x3E7d1eAB13ad0104d2750B8863b489D65364e32D', description: 'USDT / USD' },
  BTC: { feed: '0xF4030086522a5bEEa4988F8cA5B36dbC97BeE88c', description: 'BTC / USD' },
} as const;

/**
 * Aave v3's price oracle on Ethereum (8 decimals USD), for the staked ETH tokens: the oracle the
 * Aave market pages already show, asked at the same block as the vaults.
 */
export const CONCRETE_AAVE_ORACLE = '0x54586bE62E3c3580375aE3723C145253060Ca0C2';

type Hex = `0x${string}`;

/** How the deposit asset is priced in USD, from sources the site already reads. */
export type ConcreteAssetUsd =
  | { kind: 'chainlink'; feed: keyof typeof CONCRETE_USD_FEEDS }
  | { kind: 'aave' }
  /** The indexer's fallback prices (coingecko:pegs by contract address). */
  | { kind: 'peg' }
  | { kind: 'none'; why: string };

export interface ConcreteVaultConfig {
  /** Slug suffix; the page is /vaults/concrete-<key>. */
  key: string;
  chainId: number;
  /** The vault, which is also the share token. */
  address: Hex;
  asset: { symbol: string; address: Hex; decimals: number; usd: ConcreteAssetUsd };
}

const NO_USD = (symbol: string) =>
  ({
    kind: 'none',
    why: `No ${symbol}/USD price is read by Bearing, so this vault is stated in ${symbol}, not in dollars.`,
  }) as const;
const USDC = (address: Hex): ConcreteVaultConfig['asset'] => ({
  symbol: 'USDC',
  address,
  decimals: 6,
  usd: { kind: 'chainlink', feed: 'USDC' },
});
const ETH_USDC = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const ETH_USD1 = '0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d';
const USD1: ConcreteVaultConfig['asset'] = {
  symbol: 'USD1',
  address: ETH_USD1,
  decimals: 18,
  usd: { kind: 'peg' },
};
const WLFICX: ConcreteVaultConfig['asset'] = {
  symbol: 'WLFIcx',
  address: '0x8af3b9d0e53186ae13b32fd783f42663bf48d389',
  decimals: 18,
  usd: NO_USD('WLFIcx'),
};
const THBILL: ConcreteVaultConfig['asset'] = {
  symbol: 'thBILL',
  address: '0xfdd22ce6d1f66bc0ec89b20bf16ccb6670f55a5a',
  decimals: 6,
  usd: NO_USD('thBILL'),
};

/**
 * The 19 Earn V2 vaults that held at least $100,000 on 2026-12-16 (amounts at DefiLlama prices at
 * the review, only to decide the list; no DefiLlama number is on the site). Every address is a
 * factory-registered vault (`Deployed` events of the Ethereum factories 0x0265…844c and
 * 0x6d16…1a18, the Arbitrum factory 0xe613…f27fe and the Stable factory 0x7a9b…dbd0) and was read
 * on-chain (`asset()`, `decimals()`, `totalAssets()`).
 */
export const CONCRETE_VAULTS: ConcreteVaultConfig[] = [
  {
    key: 'delta-weeth',
    chainId: 1,
    address: '0xb9dc54c8261745cb97070cefbe3d3d815aee8f20',
    asset: {
      symbol: 'weETH',
      address: '0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee',
      decimals: 18,
      usd: { kind: 'aave' },
    },
  },
  {
    key: 'btcx-prime',
    chainId: 1,
    address: '0xe0233ad35ab557979aa6394a34c5805eba7cf858',
    asset: {
      symbol: 'BTCcx',
      address: '0x852724426b2851487b278a3377449bf26b06c1ba',
      decimals: 18,
      usd: NO_USD('BTCcx'),
    },
  },
  {
    key: 'thusd-thbill-stable',
    chainId: STABLE_CHAIN_ID,
    address: '0x9e28108e60d6ad397d5517d36743304bdd001a3d',
    asset: THBILL,
  },
  {
    key: 'wsteth-plus',
    chainId: 1,
    address: '0xd57588c73715b65e0ead36ae06c15644169501b7',
    asset: {
      symbol: 'wstETH',
      address: '0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0',
      decimals: 18,
      usd: { kind: 'aave' },
    },
  },
  { key: 'epoch', chainId: 1, address: '0xf84c687ddb43938984016ab3d4b740ab3f10f0ef', asset: USD1 },
  {
    key: 'wlfi-prime',
    chainId: 1,
    address: '0xf9256a7fbdc3266bbebe6d757b922df5460886d0',
    asset: WLFICX,
  },
  {
    key: 'rwa-usd1',
    chainId: 1,
    address: '0x86a95dc16d05c62a6c22fa1697ca933ecca380b7',
    asset: USD1,
  },
  {
    key: 'thusd-usdc-eth',
    chainId: 1,
    address: '0x24b469be4021ad046f43cbc7e19d8d42786d3021',
    asset: USDC(ETH_USDC),
  },
  {
    key: 'colb-usd1',
    chainId: 1,
    address: '0x7e7573e8ce6eeb7af207a4569733c49f87dcd9b6',
    asset: USD1,
  },
  {
    key: 'zig-usd1',
    chainId: 1,
    address: '0x843033cfd7bc2b7573c67070991e87f97822759f',
    asset: USD1,
  },
  {
    key: 'fypher-usd',
    chainId: 1,
    address: '0x978c5a1840278ef6ae8ddacb46e51ec647ef764d',
    asset: USDC(ETH_USDC),
  },
  {
    key: 'thusd-usdc-arb',
    chainId: 42161,
    address: '0xc9ff325c09a20cf562ae5befefcbe1bce22d01b1',
    asset: USDC('0xaf88d065e77c8cc2239327c5edb3a432268e5831'),
  },
  {
    key: 'data-center-usd1',
    chainId: 1,
    address: '0x3bd52409c83d4d3a9b8e33915327cb592175fdec',
    asset: USD1,
  },
  {
    key: 'thusd-thbill-arb',
    chainId: 42161,
    address: '0x5865f90c6c2a91117bedfe2fd20276305317a255',
    asset: THBILL,
  },
  {
    key: 'wlfi-core',
    chainId: 1,
    address: '0x26445aaf1c0c610766cea86d8a290f06f4763583',
    asset: WLFICX,
  },
  {
    key: 'defi-usdt',
    chainId: 1,
    address: '0x0e609b710da5e0aa476224b6c0e5445ccc21251e',
    asset: {
      symbol: 'USDT',
      address: '0xdac17f958d2ee523a2206206994597c13d831ec7',
      decimals: 6,
      usd: { kind: 'chainlink', feed: 'USDT' },
    },
  },
  {
    key: 'sbyte',
    chainId: 1,
    address: '0x2a6fa0eef8755ba685e199ca7508383f7de17249',
    asset: USDC(ETH_USDC),
  },
  {
    key: 'wbtc',
    chainId: 1,
    address: '0xf72bd5a56de97840f1fdd3641b556126c10aa1c4',
    asset: {
      symbol: 'WBTC',
      address: '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599',
      decimals: 8,
      usd: { kind: 'chainlink', feed: 'BTC' },
    },
  },
  {
    key: 'staked-ct',
    chainId: 1,
    address: '0x27a7ee42c398cd6d939d9776062d92b28b329079',
    asset: {
      symbol: 'CT',
      address: '0x0a092e544da31150b439a1aaa1a3a2214a867f46',
      decimals: 18,
      usd: NO_USD('CT'),
    },
  },
];

export const concreteConfig = (key: string) => CONCRETE_VAULTS.find((v) => v.key === key);

/**
 * What the list leaves out, as found at the review (2026-12-16, chain reads). Stated on the
 * methodology and provider pages.
 */
export const CONCRETE_NOT_READ = {
  checkedAt: CONCRETE_CHECKED_AT,
  /**
   * Earn V2 vaults registered by the factories that are not listed: below the floor, empty,
   * test vaults, or with expired accounting (17 vaults whose `totalAssets()` reverts with
   * `AccountingValidityPeriodExpired`; their cached totals are under $3,000 together).
   */
  v2Note:
    'Earn V2 vaults under $100,000, empty or named as tests, and 17 vaults whose accounting has expired, are not listed. Together they hold under $0.3 million at DefiLlama prices.',
  /**
   * Earn V1, the older contracts: not read. On Ethereum and Arbitrum the vaults the V1 subgraph
   * lists (100 and 78; its query returns at most 100 per chain) were read on-chain: 46 hold
   * anything, about $11,000 at Chainlink and DefiLlama prices plus unpriced amounts of other
   * tokens (for example 83 million and 129 million units of two Pendle yield tokens on Arbitrum).
   * Berachain (49 vaults) is on no chain we read; its subgraph-derived total, about $8 million, is
   * not checked by us.
   */
  v1Note:
    'Earn V1 (the older contracts, 227 vaults on Concrete’s own index, many paused) is not read. The 178 vaults on Ethereum and Arbitrum hold about $11,000 in priced assets; the 49 on Berachain are on a chain we do not read and may hold about $8 million (not checked by us).',
} as const;

// --- flags, selectors ----------------------------------------------------------------------

export const CONCRETE_HOOK_STEPS: Record<number, string> = {
  1: 'preDeposit',
  2: 'postDeposit',
  3: 'preMint',
  4: 'postMint',
  5: 'preWithdraw',
  6: 'postWithdraw',
  7: 'preRedeem',
  8: 'postRedeem',
  11: 'preTransfer',
  12: 'postTransfer',
};
export const hookSteps = (flags: bigint | number): string[] => {
  const f = BigInt(flags);
  return Object.entries(CONCRETE_HOOK_STEPS)
    .filter(([bit]) => (f >> BigInt(bit)) & 1n)
    .map(([, name]) => name);
};
export const hasHookStep = (flags: bigint | number, step: string) =>
  hookSteps(flags).includes(step);

/** Revert selectors the access check recognises (keccak of the error signature). */
export const CONCRETE_REVERTS = {
  '0xdf17e316': 'NotWhitelisted(address)',
  '0x5cdd750a': 'UserNotWhitelisted(address)',
  '0xe2517d3f': 'AccessControlUnauthorizedAccount(address,bytes32)',
  '0x668a3e48': 'AssetAmountOutOfBounds(address,uint256,uint256,uint256)',
  '0x28454dbd': 'MinimumDepositAmountNotMet(address,uint256,uint256)',
  '0x79012fb2': 'ERC4626ExceededMaxDeposit(address,uint256,uint256)',
  '0xfb8f41b2': 'ERC20InsufficientAllowance(address,uint256,uint256)',
  '0xe450d38c': 'ERC20InsufficientBalance(address,uint256,uint256)',
  '0x9cb9a655': 'AccountingValidityPeriodExpired()',
} as const;

export const MAX_UINT256 = (1n << 256n) - 1n;

// --- access --------------------------------------------------------------------------------

export type ConcreteAccessState =
  /** Paused: no deposit or withdrawal. */
  | 'paused'
  /** The deposit limit is 0: no deposit by anyone. */
  | 'closed'
  /** An address on no list is refused by the deposit hook (whitelist). */
  | 'whitelist'
  /** The deposit hook wants a role an address on no list does not hold. */
  | 'role'
  /** The deposit limit is reached, or less than the minimum deposit is left. */
  | 'full'
  /** No gate in the vault: not paused, no deposit hook that refuses, room left. */
  | 'open'
  /** The chain does not settle it. */
  | 'unknown';

export interface ConcreteAccess {
  state: ConcreteAccessState;
  /** One sentence of what was read. */
  basis: string;
  /** The hook's revert for an address on no list, as a decoded error name; null when it passed or no hook ran. */
  hookRevert: string | null;
  /** The revert of a whole-deposit dry run (no balance, no allowance), decoded; null when it did not revert. */
  depositRevert: string | null;
}

export interface AccessInput {
  paused: boolean | null;
  /** (maximum total assets, minimum deposit); null when the getter reverts (contract v4 and v5 has it; others do not). */
  depositLimits: { max: bigint; min: bigint } | null;
  totalAssets: bigint | null;
  /** Null: no `getHooks()` on this version. */
  hooks: { target: string; flags: bigint } | null;
  /** Revert selector of `preDeposit` called on the hook as the vault; null when it passed; undefined when it was not run. */
  hookRevert: string | null | undefined;
  /** Revert selector of the dry-run deposit; null when it did not revert; undefined when not run. */
  depositRevert: string | null | undefined;
}

const name = (sel: string | null | undefined) =>
  sel ? ((CONCRETE_REVERTS as Record<string, string>)[sel.slice(0, 10)] ?? sel.slice(0, 10)) : null;
const ZERO = '0x0000000000000000000000000000000000000000';
/** Reverts that mean the deposit got as far as moving tokens: nothing in the vault stopped it. */
const TOKEN_STAGE = new Set(['0xfb8f41b2', '0xe450d38c']);

export function concreteAccess(i: AccessInput): ConcreteAccess {
  const hookRevert = name(i.hookRevert);
  const depositRevert = name(i.depositRevert);
  const done = (state: ConcreteAccessState, basis: string): ConcreteAccess => ({
    state,
    basis,
    hookRevert,
    depositRevert,
  });
  if (i.paused === true) return done('paused', 'The vault’s pause flag is set.');
  const lim = i.depositLimits;
  if (lim && lim.max === 0n)
    return done(
      'closed',
      'The vault’s maximum deposit is 0: a deposit of any size reverts, for every address.',
    );
  const gated =
    i.hooks && i.hooks.target.toLowerCase() !== ZERO && hasHookStep(i.hooks.flags, 'preDeposit');
  if (gated && typeof i.hookRevert === 'string') {
    const sel = i.hookRevert.slice(0, 10);
    if (sel === '0xdf17e316' || sel === '0x5cdd750a')
      return done(
        'whitelist',
        `The deposit hook reverts with ${name(sel)} for an address on no list.`,
      );
    if (sel === '0xe2517d3f')
      return done(
        'role',
        'The deposit hook reverts with AccessControlUnauthorizedAccount for an address that holds no role.',
      );
    return done('unknown', `The deposit hook reverts for an address on no list (${name(sel)}).`);
  }
  if (gated && i.hookRevert === undefined)
    return done('unknown', 'The deposit hook was not called.');
  if (lim && i.totalAssets !== null && lim.max !== MAX_UINT256) {
    const room = lim.max > i.totalAssets ? lim.max - i.totalAssets : 0n;
    if (room === 0n || room < lim.min)
      return done(
        'full',
        'The vault’s total is at its deposit limit, or less than the minimum deposit is left.',
      );
  }
  if (
    i.hooks === null &&
    !(
      lim &&
      lim.max > 0n &&
      typeof i.depositRevert === 'string' &&
      TOKEN_STAGE.has(i.depositRevert.slice(0, 10))
    )
  )
    return done(
      'unknown',
      lim === null
        ? 'This contract version has no hook or limit getter that settles who may deposit.'
        : 'This contract version has no hook getter and its deposit dry run does not reach the token transfer.',
    );
  if (typeof i.depositRevert === 'string') {
    const sel = i.depositRevert.slice(0, 10);
    if (sel === '0xdf17e316' || sel === '0xe2517d3f' || sel === '0x668a3e48')
      return done(
        'unknown',
        `A deposit dry run reverts with ${name(sel)}; the vault’s getters do not say why.`,
      );
  }
  return done(
    'open',
    gated
      ? 'The deposit hook passes an address on no list, the vault is not paused and its limit leaves room.'
      : 'The vault has no deposit hook that refuses, is not paused and its limit leaves room. Moving the asset is still subject to the asset’s own rules.',
  );
}

// --- snapshot ------------------------------------------------------------------------------

const point = z.tuple([z.number(), z.number()]);
const dated = z.object({ price: z.number(), source: z.string(), at: z.string() });
const accessSchema = z.object({
  state: z.enum(['paused', 'closed', 'whitelist', 'role', 'full', 'open', 'unknown']),
  basis: z.string(),
  hookRevert: z.string().nullable(),
  depositRevert: z.string().nullable(),
});

export const concreteVaultSchema = z.object({
  key: z.string(),
  slug: z.string(),
  /** `name()` and `symbol()` of the share token. */
  name: z.string(),
  symbol: z.string(),
  chainId: z.number(),
  /** The vault and its share token, lowercased. */
  address: z.string(),
  asset: z.object({ symbol: z.string(), address: z.string(), decimals: z.number() }),
  /** Contract version (`version()`); null where unread. */
  version: z.number().nullable(),
  implementation: z.string().nullable(),
  block: z.number(),
  blockAt: z.string(),
  /** `totalAssets()` in the deposit asset; null when it reverts (see accountingExpired). */
  totalAssets: z.number().nullable(),
  /** `totalAssets()` reverted with AccountingValidityPeriodExpired. */
  accountingExpired: z.boolean(),
  /** `cachedTotalAssets()`: the total at the last accrual. */
  cachedAssets: z.number().nullable(),
  /** In USD at the asset price below; null where the asset has no price we read. */
  tvlUsd: z.number().nullable(),
  assetUsd: dated.nullable(),
  /** Why there is no USD figure; null when there is one. */
  noUsdReason: z.string().nullable(),
  /** Deposit asset per share, after fees. */
  sharePrice: z.number().nullable(),
  totalSupply: z.number().nullable(),
  paused: z.boolean().nullable(),
  /** Ratios of a year (management) and of the gain (performance); null where `getFeeConfig()` is not read. */
  managementFee: z.number().nullable(),
  performanceFee: z.number().nullable(),
  limits: z.object({
    /** Maximum total assets; null = no cap (uint256 max) or unread, see depositUnlimited. */
    depositMax: z.number().nullable(),
    depositUnlimited: z.boolean().nullable(),
    depositMin: z.number().nullable(),
    withdrawMax: z.number().nullable(),
    withdrawUnlimited: z.boolean().nullable(),
    withdrawMin: z.number().nullable(),
  }),
  hooks: z
    .object({
      target: z.string().nullable(),
      steps: z.array(z.string()),
      /** `depositLockDuration()` of the hook when it is a deposit lock, in seconds. */
      lockSeconds: z.number().nullable(),
      earlyUnlock: z.boolean().nullable(),
    })
    .nullable(),
  access: accessSchema,
  exit: z.object({
    queueActive: z.boolean().nullable(),
    epochId: z.number().nullable(),
    epochState: z.enum(['inactive', 'active', 'processing', 'processed']).nullable(),
    /** Shares requested for the active epoch, in whole shares. */
    requestedShares: z.number().nullable(),
    /** The vault's exit hook (preWithdraw or preRedeem) is set: who may exit is not established here. */
    exitHook: z.boolean(),
  }),
  strategies: z.array(
    z.object({
      address: z.string(),
      /** Assets the vault has allocated to it. */
      allocated: z.number().nullable(),
      /** Off-chain accounting getters; null when the strategy has none. */
      accounting: z
        .object({
          lastUpdate: z.string().nullable(),
          validitySec: z.number().nullable(),
          maxChangeBps: z.number().nullable(),
          cooldownSec: z.number().nullable(),
          nextNonce: z.number().nullable(),
        })
        .nullable(),
    }),
  ),
  /** The earliest time a strategy's accounting expires (last update + validity). */
  accountingExpiresAt: z.string().nullable(),
  /** [day-end block time ms, deposit asset per share], oldest first. */
  history: z.array(point),
  /** [the same times, totalAssets in the deposit asset]. */
  tvlHistory: z.array(point),
  historyGaps: z.array(z.number()).optional(),
  /** 'archive': read from the chain at each day's last block; 'recorded': one point per run since the first (no archive RPC). */
  historyKind: z.enum(['archive', 'recorded']),
  missing: z.array(z.string()),
});
export type ConcreteVault = z.infer<typeof concreteVaultSchema>;

export const concreteSnapshotSchema = z.object({
  fetchedAt: z.string(),
  checkedAt: z.string(),
  listed: z.number(),
  floorUsd: z.number(),
  vaults: z.array(concreteVaultSchema),
  pendingDays: z.number().optional(),
  errors: z.array(z.string()),
});
export type ConcreteSnapshot = z.infer<typeof concreteSnapshotSchema>;

// --- reads to a vault ----------------------------------------------------------------------

/** What the multicalls gave for one vault, decoded: bigints as decimal strings, null where a call reverted. */
export interface ConcreteReads {
  name: string | null;
  symbol: string | null;
  totalAssets: string | null;
  totalAssetsRevert: string | null;
  cachedTotalAssets: string | null;
  totalSupply: string | null;
  price: string | null;
  paused: boolean | null;
  version: string | null;
  isQueueActive: boolean | null;
  latestEpochID: string | null;
  epochState: number | null;
  requestedShares: string | null;
  feeConfig: { management: number; performance: number } | null;
  hooks: { target: string; flags: string } | null;
  depositLimits: { max: string; min: string } | null;
  withdrawLimits: { max: string; min: string } | null;
  implementation: string | null;
  hookLockSeconds: string | null;
  hookEarlyUnlock: boolean | null;
  hookRevert: string | null | undefined;
  depositRevert: string | null | undefined;
  strategies: {
    address: string;
    allocated: string | null;
    lastUpdate: string | null;
    validity: string | null;
    maxChange: string | null;
    cooldown: string | null;
    nonce: string | null;
  }[];
}

const big = (v: string | null) => (v === null ? null : BigInt(v));
const EPOCH_STATE = ['inactive', 'active', 'processing', 'processed'] as const;

/** Contract reads of one head block and the asset's USD price, to a snapshot vault. */
export function toConcreteVault(
  c: ConcreteVaultConfig,
  r: ConcreteReads,
  at: { block: number; blockAt: string },
  usd: { price: number; source: string; at: string } | null,
  extra: {
    history: [number, number][];
    tvlHistory: [number, number][];
    gaps: number[];
    kind: 'archive' | 'recorded';
  },
): ConcreteVault {
  const d = c.asset.decimals;
  const units = (v: string | null) => (v === null ? null : toUnits(BigInt(v), d));
  const ta = big(r.totalAssets);
  const totalAssets = ta === null ? null : toUnits(ta, d);
  const price = big(r.price);
  const dl = r.depositLimits;
  const wl = r.withdrawLimits;
  const lim = (v: bigint | undefined) =>
    v === undefined
      ? { n: null, unlimited: null }
      : v === MAX_UINT256
        ? { n: null, unlimited: true }
        : { n: toUnits(v, d), unlimited: false };
  const depMax = lim(dl ? BigInt(dl.max) : undefined);
  const wdMax = lim(wl ? BigInt(wl.max) : undefined);
  const hooks = r.hooks
    ? { target: r.hooks.target.toLowerCase(), flags: BigInt(r.hooks.flags) }
    : null;
  const steps = hooks ? hookSteps(hooks.flags) : [];
  const access = concreteAccess({
    paused: r.paused,
    depositLimits: dl ? { max: BigInt(dl.max), min: BigInt(dl.min) } : null,
    totalAssets: ta ?? big(r.cachedTotalAssets),
    hooks,
    hookRevert: r.hookRevert,
    depositRevert: r.depositRevert,
  });
  const epochId = big(r.latestEpochID);
  const strategies = r.strategies.map((s) => ({
    address: s.address.toLowerCase(),
    allocated: units(s.allocated),
    accounting:
      s.lastUpdate === null && s.validity === null
        ? null
        : {
            lastUpdate:
              s.lastUpdate === null || BigInt(s.lastUpdate) === 0n
                ? null
                : new Date(Number(BigInt(s.lastUpdate)) * 1000).toISOString(),
            validitySec: s.validity === null ? null : Number(BigInt(s.validity)),
            maxChangeBps: s.maxChange === null ? null : Number(BigInt(s.maxChange)),
            cooldownSec: s.cooldown === null ? null : Number(BigInt(s.cooldown)),
            nextNonce: s.nonce === null ? null : Number(BigInt(s.nonce)),
          },
  }));
  const expiries = strategies.flatMap((s) =>
    s.accounting?.lastUpdate && s.accounting.validitySec !== null
      ? [Date.parse(s.accounting.lastUpdate) + s.accounting.validitySec * 1000]
      : [],
  );
  const missing = (
    [
      ['name', r.name],
      ['totalAssets', r.totalAssets ?? r.totalAssetsRevert],
      ['totalSupply', r.totalSupply],
      ['convertToAssets', r.price],
      ['getFeeConfig', r.feeConfig],
      ['getDepositLimits', r.depositLimits],
      ['getWithdrawLimits', r.withdrawLimits],
      ['getHooks', r.hooks],
      ['paused', r.paused],
      ['isQueueActive', r.isQueueActive],
    ] as const
  )
    .filter(([, v]) => v === null)
    .map(([k]) => k);
  return {
    key: c.key,
    slug: concreteVaultSlug(c.key),
    name: r.name ?? c.key,
    symbol: r.symbol ?? c.key,
    chainId: c.chainId,
    address: c.address.toLowerCase(),
    asset: { symbol: c.asset.symbol, address: c.asset.address.toLowerCase(), decimals: d },
    version: r.version === null ? null : Number(BigInt(r.version)),
    implementation: r.implementation,
    block: at.block,
    blockAt: at.blockAt,
    totalAssets,
    accountingExpired: r.totalAssetsRevert === '0x9cb9a655',
    cachedAssets: units(r.cachedTotalAssets),
    tvlUsd: totalAssets !== null && usd ? totalAssets * usd.price : null,
    assetUsd: usd,
    noUsdReason: usd
      ? null
      : c.asset.usd.kind === 'none'
        ? c.asset.usd.why
        : 'The price was not read this run.',
    sharePrice: price === null ? null : toUnits(price, d + 6),
    totalSupply: r.totalSupply === null ? null : toUnits(BigInt(r.totalSupply), d),
    paused: r.paused,
    managementFee: r.feeConfig ? r.feeConfig.management / 10_000 : null,
    performanceFee: r.feeConfig ? r.feeConfig.performance / 10_000 : null,
    limits: {
      depositMax: depMax.n,
      depositUnlimited: depMax.unlimited,
      depositMin: dl ? toUnits(BigInt(dl.min), d) : null,
      withdrawMax: wdMax.n,
      withdrawUnlimited: wdMax.unlimited,
      withdrawMin: wl ? toUnits(BigInt(wl.min), d) : null,
    },
    hooks: hooks
      ? {
          target: hooks.target === ZERO ? null : hooks.target,
          steps,
          lockSeconds: r.hookLockSeconds === null ? null : Number(BigInt(r.hookLockSeconds)),
          earlyUnlock: r.hookEarlyUnlock,
        }
      : null,
    access,
    exit: {
      queueActive: r.isQueueActive,
      epochId: epochId === null ? null : Number(epochId),
      epochState: r.epochState === null ? null : (EPOCH_STATE[r.epochState] ?? null),
      requestedShares: r.requestedShares === null ? null : toUnits(BigInt(r.requestedShares), d),
      exitHook: steps.includes('preWithdraw') || steps.includes('preRedeem'),
    },
    strategies,
    accountingExpiresAt: expiries.length ? new Date(Math.min(...expiries)).toISOString() : null,
    history: extra.history,
    tvlHistory: extra.tvlHistory,
    historyGaps: extra.gaps,
    historyKind: extra.kind,
    missing,
  };
}

// --- pure helpers --------------------------------------------------------------------------

/**
 * Concrete share prices move when a strategy's value does: continuously for some vaults, in steps
 * for those whose strategy is valued off-chain (one adjustment at most every cooldown, at most a
 * few basis points each), and not at all for others (Delta weETH reads exactly 1 on every day
 * read). A window in which the price did not change has no figure: it says when the price was
 * last set, not what the vault earned. This is Ember's rule, with changes under 1e-9 of the
 * price left out as rounding of the 6 extra digits read.
 */
export function concretePriceMoved(
  history: readonly (readonly [number, number])[],
  days: number,
): boolean {
  const end = history.at(-1)?.[0];
  if (end === undefined) return false;
  for (let i = history.length - 1; i > 0; i--) {
    const [t, p] = history[i]!;
    const prev = history[i - 1]![1];
    if (t <= end - days * 86_400_000) return false;
    if (prev > 0 && Math.abs(p / prev - 1) >= 1e-9) return true;
  }
  return false;
}
