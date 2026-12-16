import { z } from 'zod';
import { toUnits } from './onchain-vaults';

/**
 * Pareto (pareto.credit, formerly Idle credit vaults): epoch-based credit vaults that lend one
 * institutional borrower's facility the deposits of the vault between epochs. Written by the
 * indexer pipeline `pareto-vaults` into api_snapshots (source PARETO_VAULTS_SOURCE).
 *
 * Source: contract reads on Ethereum only, no API and no subgraph. The vault list is the one
 * Pareto publishes (docs.pareto.credit, "Contract addresses", reviewed 2026-11-25): no on-chain
 * factory lists the vaults, so the list below is config and a vault Pareto adds is not seen until
 * it is added here. Per vault, at one pinned block (the contracts are IdleCDOEpochVariant and
 * IdleCreditVault, verified on Sourcify, implementation 0x67F8…E9f8, checked 2026-12-16):
 * - `getContractValue()`: value of the vault in the deposit asset, net of unclaimed fees. With
 *   the AA tranche the only one with supply (BB supply is 0 on every vault) it equals AA supply
 *   times `tranchePrice(AA)`, which is how the share price was checked.
 * - `tranchePrice(AA)`: deposit asset per 1e18 AA tokens, saved when the vault accounts (a
 *   deposit, a request, an epoch stop). It moves in steps, not daily, so a window with no step
 *   has no yield figure (see paretoPriceMoved).
 * - `getApr(AA)`: percent x 1e18 of the rate set for the epoch. From the contract source: the
 *   stored strategy rate (`lastApr`) split between the tranches, with no fee taken out. The
 *   performance fee is taken from the gain when the vault accounts (`unclaimedFees += gain x
 *   fee`), so the realised change of the price is after it and the stated rate is before it.
 * - `fee()` and `managementFee()`: 100000 is 100%. The management fee is a year's rate. The
 *   older implementation behind the Bastion vault has no `managementFee()`.
 * - `paused()` is true while an epoch runs: that is normal and says nothing about an incident.
 *   `defaulted()` is the borrower default flag.
 * - `isWalletAllowed` is `keyring == 0 or Keyring policy check`: the vault stores the checker and
 *   the policy id.
 *
 * Deposit asset in USD: Chainlink USDC/USD and BTC/USD on Ethereum, read in the same multicall
 * (WBTC is priced at the BTC reference price, as the Morpho fallback does).
 */

export const PARETO_VAULTS_SOURCE = 'pareto:vaults';
export const PARETO_CHECKED_AT = '2026-12-16';
export const PARETO_ETHEREUM = 1;
export const paretoVaultSlug = (key: string) => `pareto-${key}`;
export const PARETO_DOCS = 'https://docs.pareto.credit';
export const PARETO_ADDRESS_LIST = `${PARETO_DOCS}/developers/addresses/product/credit-vaults/`;
export const PARETO_LIVE_VAULTS = `${PARETO_DOCS}/product/credit-vaults/live-vaults/`;
export const PARETO_LIQUIDITY_DOC = `${PARETO_DOCS}/product/credit-vaults/liquidity/`;
export const PARETO_FEES_DOC = `${PARETO_DOCS}/product/credit-vaults/fees/`;
export const PARETO_APP = 'https://app.pareto.credit';
/** Verified source of the implementation behind six of the seven vaults (Sourcify exact match). */
export const PARETO_IMPLEMENTATION_SOURCE =
  'https://repo.sourcify.dev/contracts/full_match/1/0x67F839a44E8B6d2CD403d9cB14f3862F2b85E9f8/';
export const PARETO_USD_FEEDS = {
  USDC: { feed: '0x8fFfFfd4AfB6115b954Bd326cbe7B4BA576818f6', description: 'USDC / USD' },
  BTC: { feed: '0xF4030086522a5bEEa4988F8cA5B36dbC97BeE88c', description: 'BTC / USD' },
} as const;

/** The scale of fees and ratios in the contract: 100000 is 100%. */
export const PARETO_FULL = 100_000;
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

type Hex = `0x${string}`;

export interface ParetoVaultConfig {
  /** Slug suffix; the page is /vaults/pareto-<key>. */
  key: string;
  /** The name Pareto's live-vaults page gives the facility. */
  name: string;
  /** The borrower Pareto's docs name for this vault's LP token. */
  borrower: string;
  /** Curator as the live-vaults page states it. */
  curator: string;
  /** The borrower's vertical as the live-vaults page states it; null where it states none. */
  vertical: string | null;
  /** How the rate is set, as the live-vaults page states it; null where it states none. */
  rate: string | null;
  chainId: number;
  /** Vault proxy: deposits, requests and claims go here. */
  vault: Hex;
  /** The AA tranche token, the share token a lender holds. */
  aa: Hex;
  /** The BB (junior) tranche token: no supply on any vault. */
  bb: Hex;
  strategy: Hex;
  queue: Hex | null;
  asset: { symbol: 'USDC' | 'WBTC'; address: Hex; decimals: number; feed: 'USDC' | 'BTC' };
  /** Anchor of the vault on the live-vaults and address pages. */
  anchor: string;
}

const USDC: ParetoVaultConfig['asset'] = {
  symbol: 'USDC',
  address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
  decimals: 6,
  feed: 'USDC',
};
const WBTC: ParetoVaultConfig['asset'] = {
  symbol: 'WBTC',
  address: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599',
  decimals: 8,
  feed: 'BTC',
};

/**
 * The seven Ethereum vaults on Pareto's address list. Names, borrowers, curators and verticals are
 * from its live-vaults page (reviewed 2026-11-25), which ties each borrower to the vault's LP
 * token; every address was read on-chain on 2026-12-16 (`token()`, `AATranche()`, `strategy()`).
 */
export const PARETO_VAULTS: ParetoVaultConfig[] = [
  {
    key: 'falconx',
    name: 'FalconX USDC',
    borrower: 'FalconX',
    curator: 'M11 Credit',
    vertical: 'Prime brokerage',
    rate: 'Fixed rate per epoch',
    chainId: PARETO_ETHEREUM,
    vault: '0x433D5B175148dA32Ffe1e1A37a939E1b7e79be4d',
    aa: '0xC26A6Fa2C37b38E549a4a1807543801Db684f99C',
    bb: '0xacbb25b7DD30B6B2F7131865Dc1023622de3b3D6',
    strategy: '0x17E9Ab2992dfecBe779a06A92a6cDB9fE6aEeEf3',
    queue: '0x5cC24f44cCAa80DD2c079156753fc1e908F495DC',
    asset: USDC,
    anchor: 'falconx',
  },
  {
    key: 'rockawayx',
    name: 'RockawayX USDC',
    borrower: 'RockawayX',
    curator: 'Pareto',
    vertical: 'Private credit & DeFi liquidity',
    rate: 'Fixed rate per epoch',
    chainId: PARETO_ETHEREUM,
    vault: '0x9cF358aff79DeA96070A85F00c0AC79569970Ec3',
    aa: '0xEC6a70F62a83418c7fb238182eD2865F80491a8B',
    bb: '0x53026B3aDb9956Dd4D4C381E1544C998c38D140D',
    strategy: '0x3Fc0265E92EeafED0cCd9F8621764Ce0981882cE',
    queue: '0xBC6cffAFC8F98d7DF780cE05fA55e14781C1C14D',
    asset: USDC,
    anchor: 'rockawayx',
  },
  {
    key: 'bastion',
    name: 'Bastion Trading USDC',
    borrower: 'Bastion Trading',
    curator: 'Pareto',
    vertical: null,
    rate: null,
    chainId: PARETO_ETHEREUM,
    vault: '0x4462eD748B8F7985A4aC6b538Dfc105Fce2dD165',
    aa: '0xC49b4ECc14aa31Ef0AD077EdcF53faB4201b724c',
    bb: '0x5B20BddA9457464e156917De7194d17f7f823735',
    strategy: '0x06975bB418EFFB0029fe278A6fA15B92bb97496F',
    queue: null,
    asset: USDC,
    anchor: 'bastion-trading',
  },
  {
    key: 'adaptive-frontier',
    name: 'Adaptive Frontier USDC',
    borrower: 'Adaptive Frontier',
    curator: 'Pareto',
    vertical: 'High-frequency trading',
    rate: 'Fixed rate per epoch',
    chainId: PARETO_ETHEREUM,
    vault: '0x14B8E918848349D1e71e806a52c13D4e0d3246E0',
    aa: '0xae7913c672c7F1f76C2a1a0Ac4de97d082681234',
    bb: '0xff80E0DE1CC54B110632Da8A3296E52590cb2374',
    strategy: '0xa30bE796FB2BAbF9228359E86A041c14e29f86Fc',
    queue: '0x5eCF8bF9eae51c2FF47FAc8808252FaCd8e36797',
    asset: USDC,
    anchor: 'adaptive-frontier',
  },
  {
    key: 'fasanara',
    name: 'Fasanara Digital USDC',
    borrower: 'Fasanara Digital',
    curator: 'Pareto',
    vertical: 'Basis trading (delta neutral)',
    rate: 'Variable rate, set at epoch settlement',
    chainId: PARETO_ETHEREUM,
    vault: '0xf6223C567F21E33e859ED7A045773526E9E3c2D5',
    aa: '0x45054c6753b4Bce40C5d54418DabC20b070F85bE',
    bb: '0xed9cD82076160Bbc5F734D596a039Baf616D44c4',
    strategy: '0xC35D078092872Ec1f2ae82bcd6f0b6b89F0850de',
    queue: '0x0b4F695B05902efc14344d19ED1d0B0E061C8A3E',
    asset: USDC,
    anchor: 'fasanara-digital',
  },
  {
    key: 'm1-capital',
    name: 'M1 Capital USDC',
    borrower: 'M1 Capital',
    curator: 'Pareto',
    vertical: 'Market-neutral fund',
    rate: 'Fixed rate per epoch',
    chainId: PARETO_ETHEREUM,
    vault: '0x7A4E728B9fEbec04de724821eb9056828C2D1c06',
    aa: '0x9372a533Db980bD9591D3c7C457dC220Bf1A0Ab4',
    bb: '0x9704B7b30775Bc5712b5Fc186dE6e224853dED4D',
    strategy: '0xf6b24eC487680Aa3716f0DAEfB9264419b429384',
    queue: null,
    asset: USDC,
    anchor: 'm1-capital',
  },
  {
    key: 'axiom-wbtc',
    name: 'Axiom WBTC Yield',
    borrower: 'Two Prime',
    curator: 'NorthBridge',
    vertical: 'BTC lending',
    rate: null,
    chainId: PARETO_ETHEREUM,
    vault: '0x338e0a8008364a4d5139cB49E00e93bDb51290d6',
    aa: '0xD1624bb76743dd8dC8D8043246e7338A5CD23772',
    bb: '0xE56EC386dBE81E79F4620dd7235e80E3f2C83502',
    strategy: '0x74E862277B5BEC233E2f1b0272CE1e215462507a',
    queue: '0x2Cd361544a3647Ab16A983cA2576f084abEA80D0',
    asset: WBTC,
    anchor: 'axiom-wbtc-yield-two-prime',
  },
];

export const paretoConfig = (key: string) => PARETO_VAULTS.find((v) => v.key === key);

/**
 * Vaults on Pareto's address list that are not read: they sit on chains the indexer does not
 * read. Size is `getContractValue()` in the deposit token on the day checked. Shown on the
 * provider page so the number left out is stated.
 */
export const PARETO_NOT_READ = {
  checkedAt: PARETO_CHECKED_AT,
  vaults: [
    {
      name: 'FalconX USDC',
      chain: 'Base',
      address: '0x9363B905036db51e80DA3C55Cc166149C7984103',
      size: '1,018 USDC',
      deprecated: false,
    },
    {
      name: 'FalconX',
      chain: 'Optimism',
      address: '0xD2c0D848aA5AD1a4C12bE89e713E70B73211989B',
      size: '17,572,567 USDC.e',
      deprecated: true,
      // Read on 2026-12-16: epochEndDate() is 2025-07-31 and isEpochRunning() is still true.
      note: 'its epoch end date, 31 Jul 2025, has passed and the contract still reports an epoch running',
    },
    {
      name: 'Bastion Trading',
      chain: 'Arbitrum',
      address: '0x3919396Cd445b03E6Bb62995A7a4CB2AC544245D',
      size: '0.47 USDT',
      deprecated: true,
    },
    {
      name: 'Bastion Trading',
      chain: 'Polygon',
      address: '0xF9E2AE779a7d25cDe46FccC41a27B8A4381d4e52',
      size: '41.69 USDT',
      deprecated: true,
    },
  ],
} as const;

// --- snapshot ------------------------------------------------------------------------------

const point = z.tuple([z.number(), z.number()]);
const dated = z.object({ price: z.number(), source: z.string(), at: z.string() });

export const paretoVaultSchema = z.object({
  key: z.string(),
  slug: z.string(),
  name: z.string(),
  borrower: z.object({
    name: z.string(),
    /** `borrower()` on the strategy contract, lowercased; null when the read failed. */
    address: z.string().nullable(),
  }),
  curator: z.string(),
  vertical: z.string().nullable(),
  rate: z.string().nullable(),
  chainId: z.number(),
  /** Vault proxy, lowercased. */
  address: z.string(),
  /** AA tranche token, the share token a lender holds, lowercased. */
  token: z.string(),
  strategy: z.string(),
  queue: z.string().nullable(),
  asset: z.object({ symbol: z.string(), address: z.string(), decimals: z.number() }),
  /** Pinned block of the head read and its time. */
  block: z.number(),
  blockAt: z.string(),
  /** `getContractValue()` in the deposit asset, and in USD at the asset's Chainlink price. */
  tvlAsset: z.number().nullable(),
  tvlUsd: z.number().nullable(),
  assetUsd: dated.nullable(),
  /** Deposit asset per AA token. */
  sharePrice: z.number().nullable(),
  /** AA tokens outstanding, and BB tokens (0 everywhere: no junior capital). */
  totalSupply: z.number().nullable(),
  juniorSupply: z.number().nullable(),
  juniorDepositsOpen: z.boolean().nullable(),
  /** `getApr(AA)` as a ratio of a year (0.0807 is 8.07%). Before the performance fee. */
  statedApr: z.number().nullable(),
  /** Strategy `unscaledApr()`, the rate before the buffer adjustment, as a ratio. */
  unscaledApr: z.number().nullable(),
  /** The epoch before: `lastEpochApr()` as a ratio and `lastEpochInterest()` in the deposit asset. */
  lastEpochApr: z.number().nullable(),
  lastEpochInterest: z.number().nullable(),
  expectedEpochInterest: z.number().nullable(),
  epoch: z.object({
    running: z.boolean().nullable(),
    /** `epochEndDate()`, ISO; null when 0 or unread. */
    endsAt: z.string().nullable(),
    durationSec: z.number().nullable(),
    bufferSec: z.number().nullable(),
  }),
  /** `paused()` is true while an epoch runs. */
  paused: z.boolean().nullable(),
  defaulted: z.boolean().nullable(),
  /** Ratios of 1; the management fee is a year's rate and null where the contract has none. */
  performanceFee: z.number().nullable(),
  managementFee: z.number().nullable(),
  /** Deposit limit in the deposit asset; null when the contract's limit is 0 (none). */
  limit: z.number().nullable(),
  wallet: z.object({
    /** The checker contract; null when it is the zero address (no wallet check). */
    keyring: z.string().nullable(),
    policyId: z.string().nullable(),
  }),
  /** Withdrawal requests are open (`allowAAWithdrawRequest()`): false while an epoch runs. */
  requestsOpen: z.boolean().nullable(),
  /** Deposits while an epoch runs (`isDepositDuringEpochDisabled()` false). */
  midEpochDeposits: z.boolean().nullable(),
  /** Conditional early exit: on, and the fall in the rate (percentage points) that qualifies. */
  earlyExit: z.object({ enabled: z.boolean(), aprDropPp: z.number().nullable() }).nullable(),
  /** [day-end block time ms, deposit asset per AA token], oldest first, the last block of each UTC day. */
  history: z.array(point),
  /** [the same times, TVL in USD at that block and the feed's price then]. */
  tvlHistory: z.array(point),
  /** Days (00:00 UTC, ms) whose history read found no contract yet: not tried again. */
  historyGaps: z.array(z.number()).optional(),
  /** Reads that failed, by field: a null above with a name here is "not read", not zero. */
  missing: z.array(z.string()),
});
export type ParetoVault = z.infer<typeof paretoVaultSchema>;

export const paretoSnapshotSchema = z.object({
  fetchedAt: z.string(),
  /** Vaults on the address list on chains we read, before the floor. */
  listed: z.number(),
  floorUsd: z.number(),
  vaults: z.array(paretoVaultSchema),
  belowFloor: z.object({ vaults: z.number(), tvlUsd: z.number() }),
  /** Days of history still to read (the backfill runs a few days per run). */
  pendingDays: z.number().optional(),
  errors: z.array(z.string()),
});
export type ParetoSnapshot = z.infer<typeof paretoSnapshotSchema>;

// --- reads to a vault ----------------------------------------------------------------------

/** What one vault's multicall gave, decoded: bigints as decimal strings, null where a call failed. */
export interface ParetoReads {
  contractValue: string | null;
  tranchePrice: string | null;
  aaSupply: string | null;
  bbSupply: string | null;
  bbDepositEnabled: boolean | null;
  apr: string | null;
  unscaledApr: string | null;
  lastEpochApr: string | null;
  lastEpochInterest: string | null;
  expectedEpochInterest: string | null;
  isEpochRunning: boolean | null;
  epochEndDate: string | null;
  epochDuration: string | null;
  bufferPeriod: string | null;
  paused: boolean | null;
  defaulted: boolean | null;
  fee: string | null;
  managementFee: string | null;
  limit: string | null;
  keyring: string | null;
  keyringPolicyId: string | null;
  allowAAWithdrawRequest: boolean | null;
  isDepositDuringEpochDisabled: boolean | null;
  allowInstantWithdraw: boolean | null;
  disableInstantWithdraw: boolean | null;
  instantWithdrawAprDelta: string | null;
  borrower: string | null;
}

export const PARETO_READ_FIELDS = [
  'contractValue',
  'tranchePrice',
  'aaSupply',
  'bbSupply',
  'bbDepositEnabled',
  'apr',
  'unscaledApr',
  'lastEpochApr',
  'lastEpochInterest',
  'expectedEpochInterest',
  'isEpochRunning',
  'epochEndDate',
  'epochDuration',
  'bufferPeriod',
  'paused',
  'defaulted',
  'fee',
  'managementFee',
  'limit',
  'keyring',
  'keyringPolicyId',
  'allowAAWithdrawRequest',
  'isDepositDuringEpochDisabled',
  'allowInstantWithdraw',
  'disableInstantWithdraw',
  'instantWithdrawAprDelta',
  'borrower',
] as const satisfies readonly (keyof ParetoReads)[];

const big = (v: string | null) => (v === null ? null : BigInt(v));
/** APR as the contract stores it: percent x 1e18. To a ratio of a year. */
export const paretoAprRatio = (raw: string | null): number | null =>
  raw === null ? null : toUnits(BigInt(raw), 18) / 100;
const feeRatio = (raw: string | null) => (raw === null ? null : Number(BigInt(raw)) / PARETO_FULL);

/** Contract reads of one head block, and the USD price of the deposit asset, to a snapshot vault. */
export function toParetoVault(
  c: ParetoVaultConfig,
  r: ParetoReads,
  at: { block: number; blockAt: string },
  usd: { price: number; source: string; at: string } | null,
  extra: { history: [number, number][]; tvlHistory: [number, number][]; gaps: number[] },
): ParetoVault {
  const d = c.asset.decimals;
  const value = big(r.contractValue);
  const tvlAsset = value === null ? null : toUnits(value, d);
  const price = big(r.tranchePrice);
  const seconds = (v: string | null) => (v === null ? null : Number(BigInt(v)));
  const end = seconds(r.epochEndDate);
  const limit = big(r.limit);
  const instant = r.allowInstantWithdraw;
  const missing = PARETO_READ_FIELDS.filter((f) => r[f] === null);
  const zero = (a: string | null) => a === null || a.toLowerCase() === ZERO_ADDRESS;
  return {
    key: c.key,
    slug: paretoVaultSlug(c.key),
    name: c.name,
    borrower: { name: c.borrower, address: r.borrower === null ? null : r.borrower.toLowerCase() },
    curator: c.curator,
    vertical: c.vertical,
    rate: c.rate,
    chainId: c.chainId,
    address: c.vault.toLowerCase(),
    token: c.aa.toLowerCase(),
    strategy: c.strategy.toLowerCase(),
    queue: c.queue?.toLowerCase() ?? null,
    asset: { symbol: c.asset.symbol, address: c.asset.address.toLowerCase(), decimals: d },
    block: at.block,
    blockAt: at.blockAt,
    tvlAsset,
    tvlUsd: tvlAsset !== null && usd ? tvlAsset * usd.price : null,
    assetUsd: usd,
    sharePrice: price === null ? null : toUnits(price, d),
    totalSupply: r.aaSupply === null ? null : toUnits(BigInt(r.aaSupply), 18),
    juniorSupply: r.bbSupply === null ? null : toUnits(BigInt(r.bbSupply), 18),
    // The older implementation (Bastion) has no isBBDepositEnabled: nothing to read, not "closed".
    juniorDepositsOpen: r.bbDepositEnabled,
    statedApr: paretoAprRatio(r.apr),
    unscaledApr: paretoAprRatio(r.unscaledApr),
    lastEpochApr: paretoAprRatio(r.lastEpochApr),
    lastEpochInterest:
      r.lastEpochInterest === null ? null : toUnits(BigInt(r.lastEpochInterest), d),
    expectedEpochInterest:
      r.expectedEpochInterest === null ? null : toUnits(BigInt(r.expectedEpochInterest), d),
    epoch: {
      running: r.isEpochRunning,
      endsAt: end === null || end === 0 ? null : new Date(end * 1000).toISOString(),
      durationSec: seconds(r.epochDuration),
      bufferSec: seconds(r.bufferPeriod),
    },
    paused: r.paused,
    defaulted: r.defaulted,
    performanceFee: feeRatio(r.fee),
    managementFee: feeRatio(r.managementFee),
    limit: limit === null || limit === 0n ? null : toUnits(limit, d),
    wallet: {
      keyring: zero(r.keyring) ? null : r.keyring!.toLowerCase(),
      policyId: r.keyringPolicyId,
    },
    requestsOpen: r.allowAAWithdrawRequest,
    midEpochDeposits:
      r.isDepositDuringEpochDisabled === null ? null : !r.isDepositDuringEpochDisabled,
    earlyExit:
      instant === null || r.disableInstantWithdraw === null
        ? null
        : {
            enabled: instant && !r.disableInstantWithdraw,
            aprDropPp:
              r.instantWithdrawAprDelta === null
                ? null
                : toUnits(BigInt(r.instantWithdrawAprDelta), 18),
          },
    history: extra.history,
    tvlHistory: extra.tvlHistory,
    historyGaps: extra.gaps,
    missing,
  };
}

// --- pure helpers --------------------------------------------------------------------------

/**
 * A day-to-day change of the price smaller than this is not a step. Epochs step the price when the
 * vault accounts (0.07% to 0.8% on the vaults read on 2026-12-16); between steps it only
 * drifts by accrued fees, at most 0.007% a day on FalconX (read 2026-12-16), and a 1-day or 7-day
 * rate annualised from that drift says nothing about what the vault earns.
 */
export const PARETO_STEP_MIN = 0.0001;

/**
 * Epochs step the price: it moves when the vault accounts, not every day. A window in which it did
 * not step says when it was last set, not what the vault earned, so it has no figure. This is
 * Ember's rule (the last change of a stepped price falls inside the window), with a change counted
 * only from PARETO_STEP_MIN: Ember's prices are exact between updates, these drift with fees.
 */
export function paretoPriceMoved(
  history: readonly (readonly [number, number])[],
  days: number,
): boolean {
  const end = history.at(-1)?.[0];
  if (end === undefined) return false;
  for (let i = history.length - 1; i > 0; i--) {
    const [t, p] = history[i]!;
    const prev = history[i - 1]![1];
    if (t <= end - days * 86_400_000) return false;
    if (prev > 0 && Math.abs(p / prev - 1) >= PARETO_STEP_MIN) return true;
  }
  return false;
}

/** The stated rate is the one set for the epoch; the vault's own price change is the realised one. */
export const PARETO_RATE_BASIS =
  'getApr(AA) on the vault: the rate set for the epoch, before the performance fee. A stated rate, not a return.';

/** Vault reads that mean the borrower defaulted: the contract flag, nothing inferred. */
export const paretoDefaulted = (v: Pick<ParetoVault, 'defaulted'>) => v.defaulted === true;

/**
 * The epoch the vault is in, as a sentence's facts: running with an end date, or between epochs.
 * `now` is epoch ms.
 */
export function paretoEpochState(
  v: Pick<ParetoVault, 'epoch' | 'defaulted'>,
  now: number,
): 'defaulted' | 'running' | 'overdue' | 'between' | 'unknown' {
  if (v.defaulted === true) return 'defaulted';
  if (v.epoch.running === null) return 'unknown';
  if (!v.epoch.running) return 'between';
  const end = v.epoch.endsAt ? Date.parse(v.epoch.endsAt) : NaN;
  return Number.isFinite(end) && end < now ? 'overdue' : 'running';
}
