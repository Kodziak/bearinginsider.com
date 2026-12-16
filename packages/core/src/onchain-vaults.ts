import { z } from 'zod';
import { apy as trailingApy } from './returns';

/**
 * Yield-bearing tokens whose value is readable on-chain: a share price from ERC-4626
 * `convertToAssets`, a price oracle, or a Centrifuge vault. One reviewed config entry per product;
 * the indexer pipeline `onchain-vaults` reads every entry at one pinned block per chain and writes
 * one api_snapshots row (source ONCHAIN_VAULTS_SOURCE) carrying the readings and a daily share-price
 * series rebuilt from archive reads, so a 30-day house APY exists from the first run.
 *
 * Every address was taken from the source named in `addressSource` on its `checkedAt` day and then
 * confirmed on-chain (symbol(), decimals(), asset()). Nothing here is from memory.
 *
 * TVL rule, for every product: the share token's supply on the chain named, times the share price,
 * times the deposit asset's USD price. Where the same share token lives on several chains, the rule
 * for that product (`supplyRule`) says which chains are counted and why, so bridged supply is never
 * counted twice. A product that holds another tracked product (`holds`) is kept out of the total.
 */

export const ONCHAIN_VAULTS_SOURCE = 'onchain:vaults';

/** Day the config below was last reviewed against its sources. */
export const ONCHAIN_VAULTS_CHECKED_AT = '2026-12-15';

export const ONCHAIN_PROVIDERS = [
  'sky',
  'ethena',
  'spark',
  'maple',
  'fluid',
  'circle',
  'centrifuge',
  'curvance',
] as const;
export type OnchainProviderKey = (typeof ONCHAIN_PROVIDERS)[number];

type Hex = `0x${string}`;

/** Where the deposit asset's USD price comes from. */
export type AssetUsd =
  /** A Chainlink feed on Ethereum (from Chainlink's feed directory), read in the same pinned multicall. */
  | { kind: 'chainlink'; feed: Hex; description: string }
  /** Another product in this config: its share price times its own asset's USD price. */
  | { kind: 'product'; key: string }
  /** The indexer's fallback prices (coingecko:pegs by contract address); none in a dry run. */
  | { kind: 'fallback' }
  /** The price is already in USD (an oracle that quotes USD). */
  | { kind: 'usd' }
  | { kind: 'none'; why: string };

export type PriceSource =
  /** ERC-4626 convertToAssets on the share token. */
  | { kind: 'erc4626' }
  /** A Chainlink-interface oracle quoting the token in USD: latestRoundData(), its decimals. */
  | { kind: 'oracle'; oracle: Hex; decimals: number; description: string }
  /**
   * A Centrifuge V3 vault (ERC-7540) of the share class: convertToAssets on the vault. The hub's
   * pricePoolPerShare(poolId, scId) gives the time the price was computed.
   */
  | { kind: 'centrifuge-vault'; vault: Hex; hub: Hex; poolId: string; scId: Hex };

export interface Sourced {
  value: string;
  basis: string;
  source: string;
}

export interface OnchainProduct {
  /** Product slug, unique. */
  key: string;
  provider: OnchainProviderKey;
  name: string;
  symbol: string;
  chainId: number;
  /** The share token. */
  address: Hex;
  shareDecimals: number;
  asset: { symbol: string; address: Hex | null; decimals: number; usd: AssetUsd };
  price: PriceSource;
  /** A governance-set rate, shown apart from the house APY as the current rate. */
  rate?: { fn: 'ssr' | 'vsr'; label: string; source: string };
  /** What "liquidity available for exit" is for this product, when a view gives it. */
  liquidity?: { kind: 'asset-balance' | 'fluid-resolver'; label: string; source: string };
  /** Ethena: cooldownDuration() on the staking contract. */
  cooldown?: { fn: 'cooldownDuration'; source: string };
  /** Maple: shares waiting in the withdrawal queue (totalShares() on the WithdrawalManagerQueue). */
  queue?: { kind: 'maple'; address: Hex; source: string };
  /** Fluid: the lending resolver whose getFTokenDetails gives supply rate and withdrawal limits. */
  fluidResolver?: Hex;
  category: Sourced & {
    value: 'tbill' | 'fixed-income' | 'private-credit' | 'basis' | 'lending' | 'other';
  };
  docsUrl: string;
  addressSource: { url: string; checkedAt: string };
  /** Which chains' supply is counted, and why that does not double count. */
  supplyRule: string;
  /** Keys of products in this config whose shares this product holds: kept out of the total. */
  holds?: string[];
  /** Overlap with products tracked elsewhere on the site, stated, not subtracted. */
  overlapNote?: string;
  /**
   * Shares of this product held by another tracked product (read as balanceOf(holder) on this
   * token): those dollars are already in the holder's TVL, so the total subtracts them once.
   */
  heldBy?: { key: string; holder: Hex; label: string; source: string }[];
  /** Pause: what is known and from where (no product here has a pause view we read). */
  pause?: Sourced;
  /** Fees: as the source states them (no fee view is read). */
  fees?: Sourced;
  /** The share price also carries reward programmes, so the house APY can include rewards. */
  rewardsInPrice?: Sourced;
}

// --- sources -------------------------------------------------------------------------------

const SKY_CHAINLOG = 'https://chainlog.sky.money/api/mainnet/active.json';
const SPARK_REGISTRY_ETH =
  'https://github.com/sparkdotfi/spark-address-registry/blob/494f592c4522ec6571164416a1f1828f345b1a58/src/Ethereum.sol';
const SPARK_REGISTRY_ARB =
  'https://github.com/sparkdotfi/spark-address-registry/blob/494f592c4522ec6571164416a1f1828f345b1a58/src/Arbitrum.sol';
const SPARK_VAULTS_DOC = 'https://docs.spark.finance/dev/savings/spark-vaults-v2';
const ETHENA_ADDRESSES = 'https://docs.ethena.fi/solution-design/key-addresses';
const MAPLE_INTEGRATION =
  'https://docs.maple.finance/integrate/ethereum-mainnet/smart-contract-integration';
const FLUID_DEPLOYMENTS =
  'https://github.com/Instadapp/fluid-contracts-public/blob/404d73f91e6806f881f8dabeb30494f93f9e99b7/deployments/deployments.md';
const FLUID_DOC =
  'https://docs.fluid.instadapp.io/fluid-integration/lending/read/lending-tokens.html';
const CIRCLE_USYC_CONTRACTS = 'https://developers.circle.com/tokenized/usyc/smart-contracts';
const CENTRIFUGE_API =
  'https://api.centrifuge.io/ (tokenInstances, vaults; docs developer.centrifuge.io)';
const CENTRIFUGE_ENV = 'https://github.com/centrifuge/protocol/blob/main/env/mainnet/ethereum.json';
const CHAINLINK_DIRECTORY = 'https://reference-data-directory.vercel.app/feeds-mainnet.json';

/** Chainlink USD feeds on Ethereum (Chainlink's feed directory, standard feeds, checked 2026-12-15). */
const FEED = {
  USDC: { feed: '0x8fFfFfd4AfB6115b954Bd326cbe7B4BA576818f6', description: 'USDC / USD' },
  USDT: { feed: '0x3E7d1eAB13ad0104d2750B8863b489D65364e32D', description: 'USDT / USD' },
  USDS: { feed: '0xfF30586cD0F29eD462364C7e81375FC0C71219b1', description: 'USDS / USD' },
  USDe: { feed: '0xa569d910839Ae8865Da8F8e70FfFb0cBA869F961', description: 'USDe / USD' },
  PYUSD: { feed: '0x8f1dF6D7F2db73eECE86a18b4381F4707b918FB1', description: 'PYUSD / USD' },
  GHO: { feed: '0x3f12643D3f6f874d39C2a4c9f2Cd6f2DbAC877FC', description: 'GHO / USD' },
  ETH: { feed: '0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419', description: 'ETH / USD' },
} as const satisfies Record<string, { feed: Hex; description: string }>;
const cl = (k: keyof typeof FEED): AssetUsd => ({ kind: 'chainlink', ...FEED[k] });

export const CHAINLINK_FEED_SOURCE = CHAINLINK_DIRECTORY;

const SPARK_LIQ = {
  kind: 'asset-balance',
  label: 'Idle balance in the vault, the instant redemption ceiling (Spark docs)',
  source: SPARK_VAULTS_DOC,
} as const;
const SPARK_RATE = {
  fn: 'vsr',
  label: 'Vault savings rate (vsr), set by Spark governance within admin bounds',
  source: SPARK_VAULTS_DOC,
} as const;
const SPARK_CATEGORY = {
  value: 'lending',
  basis:
    'Spark docs: yield is not generated inside the vault; the Spark Liquidity Layer deploys idle liquidity into yield-bearing strategies and pays the vault savings rate',
  source: SPARK_VAULTS_DOC,
} as const;
const SPARK_PAUSE = {
  value: 'none',
  basis: 'Spark docs: the Vault V2 contract has no pause, no kill and no recovery flag',
  source: SPARK_VAULTS_DOC,
} as const;
const FLUID_RESOLVER = '0x48D32f49aFeAEC7AE66ad7B9264f446fc11a1569';
const FLUID_CATEGORY = {
  value: 'lending',
  basis: 'Fluid docs: fTokens supply to Fluid Liquidity and earn its supply rate (APR)',
  source: FLUID_DOC,
} as const;
const FLUID_LIQ = {
  kind: 'fluid-resolver',
  label:
    'Withdrawable now at Fluid Liquidity under its withdrawal limit (lending resolver, liquidityUserSupplyData.withdrawable)',
  source: FLUID_DOC,
} as const;
const ONE_CHAIN = (chain: string) =>
  `${chain} only: the token is deployed by the protocol on this chain and its supply here is not a bridged copy of another tracked supply.`;

const fluid = (
  chainId: number,
  symbol: string,
  address: Hex,
  asset: OnchainProduct['asset'],
  extra: Partial<OnchainProduct> = {},
): OnchainProduct => ({
  key: `fluid-${symbol.toLowerCase()}-${chainId === 1 ? 'ethereum' : 'arbitrum'}`,
  provider: 'fluid',
  name: `Fluid ${symbol}${chainId === 1 ? '' : ' (Arbitrum)'}`,
  symbol,
  chainId,
  address,
  shareDecimals: asset.decimals,
  asset,
  price: { kind: 'erc4626' },
  liquidity: FLUID_LIQ,
  fluidResolver: FLUID_RESOLVER,
  rewardsInPrice: {
    value: 'yes',
    basis:
      'Fluid fToken SPEC: the token exchange price compounds Liquidity supply interest and an optional rewards programme; the resolver’s rewardsRate says whether one is running',
    source:
      'https://github.com/Instadapp/fluid-contracts-public/blob/main/contracts/protocols/lending/fToken/SPEC.md',
  },
  category: FLUID_CATEGORY,
  docsUrl: FLUID_DOC,
  addressSource: { url: FLUID_DEPLOYMENTS, checkedAt: ONCHAIN_VAULTS_CHECKED_AT },
  supplyRule: ONE_CHAIN(chainId === 1 ? 'Ethereum' : 'Arbitrum'),
  ...extra,
});

const ETH_USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const ETH_USDT = '0xdAC17F958D2ee523a2206206994597C13D831ec7';
const ETH_WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
const SUSDS = '0xa3931d71877C0E7a3148CB7Eb4463524FEc27fbD';
const CFG_HUB = '0xb611f9F9D4542f26381E1E2Da12a5FaEBE9A8996';

export const ONCHAIN_PRODUCTS: OnchainProduct[] = [
  {
    key: 'sky-susds',
    provider: 'sky',
    name: 'Sky Savings USDS',
    symbol: 'sUSDS',
    chainId: 1,
    address: SUSDS,
    shareDecimals: 18,
    asset: {
      symbol: 'USDS',
      address: '0xdC035D45d973E3EC169d2276DDab16f1e407384F',
      decimals: 18,
      usd: cl('USDS'),
    },
    price: { kind: 'erc4626' },
    rate: {
      fn: 'ssr',
      label: 'Sky Savings Rate (ssr), set by Sky governance',
      source: 'https://developers.skyeco.com/protocol/tokens/susds',
    },
    category: {
      value: 'other',
      basis: 'Sky: sUSDS is a tokenized implementation of the Sky Savings Rate for USDS',
      source: 'https://developers.skyeco.com/protocol/tokens/susds',
    },
    docsUrl: 'https://developers.skyeco.com/protocol/tokens/susds',
    heldBy: [
      {
        key: 'spark-spusdt',
        holder: '0x982e90885e21cfDE0557A96bac1a65Fdafc0D29b',
        label: 'Spark spUSDT liquidity layer (SPUSDT_PAU_ALM_PROXY)',
        source: SPARK_REGISTRY_ETH,
      },
      {
        key: 'spark-spusdc',
        holder: '0x8D719A830b00e5571db00D173505CD56c0Ec224a',
        label: 'Spark spUSDC liquidity layer (SPUSDC_PAU_ALM_PROXY)',
        source: SPARK_REGISTRY_ETH,
      },
    ],
    fees: {
      value: 'none',
      basis: 'Sky docs: no fees assessed on this route, and fees cannot be enabled on it',
      source: 'https://developers.skyeco.com/protocol/tokens/susds',
    },
    addressSource: { url: SKY_CHAINLOG, checkedAt: ONCHAIN_VAULTS_CHECKED_AT },
    supplyRule:
      'Ethereum only. Sky docs: the sUSDS token and vault are deployed on Ethereum only. sUSDS on Arbitrum, Base and other chains is not read; it is taken to be bridged from Ethereum, which was not checked against the bridge escrows.',
  },
  {
    key: 'ethena-susde',
    provider: 'ethena',
    name: 'Ethena Staked USDe',
    symbol: 'sUSDe',
    chainId: 1,
    address: '0x9D39A5DE30e57443BfF2A8307A4256c8797A3497',
    shareDecimals: 18,
    asset: {
      symbol: 'USDe',
      address: '0x4c9EDD5852cd905f086C759E8383e09bff1E68B3',
      decimals: 18,
      usd: cl('USDe'),
    },
    price: { kind: 'erc4626' },
    cooldown: {
      fn: 'cooldownDuration',
      source: 'https://docs.ethena.fi/technical-design/staking-usde/staking-key-functions',
    },
    category: {
      value: 'basis',
      basis:
        'Ethena docs: staking rewards come from staked ETH income and the funding and basis spread of the delta-hedging position',
      source: 'https://docs.ethena.fi/solution-design/staking-usde',
    },
    docsUrl: 'https://docs.ethena.fi/solution-design/staking-usde',
    addressSource: { url: ETHENA_ADDRESSES, checkedAt: ONCHAIN_VAULTS_CHECKED_AT },
    supplyRule:
      'Ethereum only. Ethena lists other sUSDe addresses on L2s, Solana, TON and others (Tempo’s is named an OFT); they are not read. The staking contract holding the USDe is on Ethereum, so its totalAssets is the staked pool; that the other-chain tokens are all bridged claims on it is not confirmed in Ethena’s docs.',
  },
  // Spark Savings Vaults V2 (Spark address registry, Ethereum and Arbitrum).
  ...(
    [
      ['spUSDC', '0x28B3a8fb53B741A8Fd78c0fb9A6B2393d896a43d', 'USDC', ETH_USDC, 6, cl('USDC')],
      ['spUSDT', '0xe2e7a17dFf93280dec073C995595155283e3C372', 'USDT', ETH_USDT, 6, cl('USDT')],
      ['spETH', '0xfE6eb3b609a7C8352A241f7F3A21CEA4e9209B8f', 'WETH', ETH_WETH, 18, cl('ETH')],
      [
        'spPYUSD',
        '0x80128DbB9f07b93DDE62A6daeadb69ED14a7D354',
        'PYUSD',
        '0x6c3ea9036406852006290770BEdFcAbA0e23A0e8',
        6,
        cl('PYUSD'),
      ],
    ] as const
  ).map(([symbol, address, assetSymbol, assetAddress, decimals, usd]): OnchainProduct => ({
    key: `spark-${symbol.toLowerCase()}`,
    provider: 'spark',
    name: `Spark Savings ${assetSymbol === 'WETH' ? 'ETH' : assetSymbol}`,
    symbol,
    chainId: 1,
    address,
    shareDecimals: decimals,
    asset: { symbol: assetSymbol, address: assetAddress, decimals, usd },
    price: { kind: 'erc4626' },
    rate: SPARK_RATE,
    liquidity: SPARK_LIQ,
    category: SPARK_CATEGORY,
    docsUrl: SPARK_VAULTS_DOC,
    pause: SPARK_PAUSE,
    addressSource: { url: SPARK_REGISTRY_ETH, checkedAt: ONCHAIN_VAULTS_CHECKED_AT },
    supplyRule: ONE_CHAIN('Ethereum'),
    overlapNote:
      'The Spark Liquidity Layer deploys this vault’s assets into strategies that may include products tracked elsewhere on Bearing; the strategy list was not read.',
  })),
  {
    key: 'spark-spusdt-arbitrum',
    provider: 'spark',
    name: 'Spark Savings USDT0 (Arbitrum)',
    symbol: 'spUSDT',
    chainId: 42161,
    address: '0x45d91340B3B7B96985A72b5c678F7D9e8D664b62',
    shareDecimals: 6,
    asset: {
      symbol: 'USDT0',
      address: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9',
      decimals: 6,
      usd: { kind: 'fallback' },
    },
    price: { kind: 'erc4626' },
    rate: SPARK_RATE,
    liquidity: SPARK_LIQ,
    category: SPARK_CATEGORY,
    docsUrl: SPARK_VAULTS_DOC,
    pause: SPARK_PAUSE,
    addressSource: { url: SPARK_REGISTRY_ARB, checkedAt: ONCHAIN_VAULTS_CHECKED_AT },
    supplyRule:
      'Arbitrum only: a separate Spark Vault V2 deployment over USDT0 on Arbitrum (its own proxy in the Arbitrum registry), not a bridged copy of Ethereum spUSDT.',
  },
  {
    key: 'spark-susdc',
    provider: 'spark',
    name: 'Spark Savings USDC (sUSDC)',
    symbol: 'sUSDC',
    chainId: 1,
    address: '0xBc65ad17c5C0a2A4D159fa5a503f4992c7B545FE',
    shareDecimals: 18,
    asset: { symbol: 'USDC', address: ETH_USDC, decimals: 6, usd: cl('USDC') },
    price: { kind: 'erc4626' },
    category: {
      value: 'other',
      basis:
        'Spark address registry: Spark Vault V1 (UsdcVault), a USDC entry to sUSDS; it holds sUSDS and pays the Sky Savings Rate',
      source: SPARK_REGISTRY_ETH,
    },
    docsUrl: 'https://docs.spark.fi/user-guides/earning-savings/susdc',
    addressSource: { url: SPARK_REGISTRY_ETH, checkedAt: ONCHAIN_VAULTS_CHECKED_AT },
    supplyRule: ONE_CHAIN('Ethereum'),
    holds: ['sky-susds'],
    overlapNote:
      'Holds sUSDS: on 2026-12-15 its sUSDS balance equalled its own share supply. Already counted in Sky sUSDS, so kept out of the total.',
  },
  // Maple syrup pools (Maple integration docs, Ethereum mainnet tab).
  ...(
    [
      [
        'syrupUSDC',
        '0x80ac24aA929eaF5013f6436cdA2a7ba190f5Cc0b',
        '0x1bc47a0Dd0FdaB96E9eF982fdf1F34DC6207cfE3',
        'USDC',
        ETH_USDC,
        cl('USDC'),
      ],
      [
        'syrupUSDT',
        '0x356B8d89c1e1239Cbbb9dE4815c39A1474d5BA7D',
        '0x86eBDf902d800F2a82038290B6DBb2A5eE29eB8C',
        'USDT',
        ETH_USDT,
        cl('USDT'),
      ],
      [
        'syrupUSDG',
        '0x87b65C4aAFFA76881f9E96F3e7ED945ddFC3Cd7A',
        '0xAf63C06970086d535F338565D77c5fA3bDC5fD79',
        'USDG',
        '0xe343167631d89B6Ffc58B88d6b7fB0228795491D',
        { kind: 'fallback' } as AssetUsd,
      ],
    ] as const
  ).map(([symbol, address, wmq, assetSymbol, assetAddress, usd]): OnchainProduct => ({
    key: `maple-${symbol.toLowerCase()}`,
    provider: 'maple',
    name: `Maple ${symbol}`,
    symbol,
    chainId: 1,
    address,
    shareDecimals: 6,
    asset: { symbol: assetSymbol, address: assetAddress, decimals: 6, usd },
    price: { kind: 'erc4626' },
    liquidity: {
      kind: 'asset-balance',
      label:
        'Idle cash in the pool contract only; Maple also pays withdrawals from strategy and loan repayments, which this does not include',
      source: MAPLE_INTEGRATION,
    },
    queue: { kind: 'maple', address: wmq, source: MAPLE_INTEGRATION },
    category: {
      value: 'private-credit',
      basis:
        'Maple FAQ: yield comes from fixed-rate, overcollateralized loans to institutional borrowers',
      source: 'https://docs.maple.finance/syrupusdc-usdt-usdg-for-lenders/faq',
    },
    docsUrl: MAPLE_INTEGRATION,
    addressSource: { url: MAPLE_INTEGRATION, checkedAt: ONCHAIN_VAULTS_CHECKED_AT },
    supplyRule:
      'Ethereum only. Maple’s pool is on Ethereum; syrup tokens on Solana, Arbitrum, Base and others move through CCIP (Maple crosschain docs) and are claims on Ethereum pool shares, so pool totalAssets already holds them.',
  })),
  // Fluid fTokens (Fluid deployments list), Ethereum then Arbitrum. Listed when above $1M at review
  // (2026-12-15): left out fWETH on Ethereum ($0.8M) and Arbitrum ($0.3M), fsUSDS on Ethereum (14
  // sUSDS) and Arbitrum, fwstETH, fARB and fPYUSD on Arbitrum.
  fluid(1, 'fUSDC', '0x9Fb7b4477576Fe5B32be4C1843aFB1e55F251B33', {
    symbol: 'USDC',
    address: ETH_USDC,
    decimals: 6,
    usd: cl('USDC'),
  }),
  fluid(1, 'fUSDT', '0x5C20B550819128074FD538Edf79791733ccEdd18', {
    symbol: 'USDT',
    address: ETH_USDT,
    decimals: 6,
    usd: cl('USDT'),
  }),
  fluid(1, 'fwstETH', '0x2411802D8BEA09be0aF8fD8D08314a63e706b29C', {
    symbol: 'wstETH',
    address: '0x7f39C581F595B53c5cb19bD0b3f8dA6c935E2Ca0',
    decimals: 18,
    usd: { kind: 'none', why: 'No wstETH/USD price is read; TVL is stated in wstETH.' },
  }),
  fluid(1, 'fGHO', '0x6A29A46E21C730DcA1d8b23d637c101cec605C5B', {
    symbol: 'GHO',
    address: '0x40D16FC0246aD3160Ccc09B8D0D3A2cD28aE6C2f',
    decimals: 18,
    usd: cl('GHO'),
  }),
  fluid(1, 'fUSDtb', '0x15e8c742614b5D8Db4083A41Df1A14F5D2bFB400', {
    symbol: 'USDtb',
    address: '0xC139190F447e929f090Edeb554D95AbB8b18aC1C',
    decimals: 18,
    usd: { kind: 'fallback' },
  }),
  fluid(42161, 'fUSDC', '0x1A996cb54bb95462040408C06122D45D6Cdb6096', {
    symbol: 'USDC',
    address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    decimals: 6,
    usd: cl('USDC'),
  }),
  fluid(42161, 'fUSDT', '0x4A03F37e7d3fC243e3f99341d36f4b829BEe5E03', {
    symbol: 'USDT0',
    address: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9',
    decimals: 6,
    usd: { kind: 'fallback' },
  }),
  fluid(42161, 'fGHO', '0x037dFf1C12805707d7c29F163E0F09fC9102657A', {
    symbol: 'GHO',
    address: '0x7dfF72693f6A4149b17e7C6314655f6A9F7c8B33',
    decimals: 18,
    usd: cl('GHO'),
  }),
  {
    key: 'circle-usyc',
    provider: 'circle',
    name: 'Circle USYC',
    symbol: 'USYC',
    chainId: 1,
    address: '0x136471a34f6ef19fE571EFFC1CA711fdb8E49f2b',
    shareDecimals: 6,
    asset: { symbol: 'USD', address: null, decimals: 0, usd: { kind: 'usd' } },
    price: {
      kind: 'oracle',
      oracle: '0x74f2199AEb743f68f05943e5715A33EaF2b61f53',
      decimals: 18,
      description: 'USYC / USD',
    },
    category: {
      value: 'tbill',
      basis:
        'Circle: USYC is the on-chain form of a fund that mainly invests in reverse repo agreements backed by U.S. government securities',
      source: 'https://developers.circle.com/tokenized/usyc/overview',
    },
    docsUrl: 'https://developers.circle.com/tokenized/usyc/overview',
    pause: {
      value: 'unknown',
      basis: 'paused() reverted on the USYC token on 2026-12-15; no pause view found',
      source: 'eth_call on 0x136471a34f6ef19fE571EFFC1CA711fdb8E49f2b',
    },
    addressSource: { url: CIRCLE_USYC_CONTRACTS, checkedAt: ONCHAIN_VAULTS_CHECKED_AT },
    supplyRule:
      'Ethereum only. Circle lists USYC on BNB Chain, Arc and Solana too; those chains are not read, so their supply (most of USYC on BNB Chain) is not in this figure. It is the Ethereum supply, not the fund size.',
  },
  {
    key: 'curvance-hyausd',
    provider: 'curvance',
    name: 'Curvance High Yield AUSD',
    symbol: 'hyAUSD',
    chainId: 143,
    address: '0xaD663aC84052b52BE4ed1b27BA416505e84a00Bf',
    shareDecimals: 6,
    asset: {
      symbol: 'AUSD',
      address: '0x00000000eFE302BEAA2b3e6e1b18d08D69a9012a',
      decimals: 6,
      usd: { kind: 'fallback' },
    },
    price: { kind: 'erc4626' },
    category: {
      value: 'lending',
      basis:
        'Curvance docs: an Earn Vault takes one asset and routes it across approved Curvance lending markets that use it',
      source: 'https://docs.curvance.com/app/protocol-overview/earn-vaults',
    },
    docsUrl: 'https://docs.curvance.com/app/protocol-overview/earn-vaults',
    pause: {
      value: 'unknown',
      basis:
        'Curvance docs: the vault rejects deposits when its own deposit switch is paused or any approved market has minting paused, and exits while any approved market has redemptions paused. We read none of these switches for the vault.',
      source: 'https://docs.curvance.com/app/developer-docs/earn-vaults',
    },
    fees: {
      value: 'performance',
      basis:
        'Curvance docs: a performance fee is charged on gains above the vault’s exchange-rate high watermark, paid as shares to the DAO. The rate is not read here; the share price we show is after it.',
      source: 'https://docs.curvance.com/app/developer-docs/earn-vaults',
    },
    addressSource: {
      url: 'https://docs.curvance.com/app/protocol-overview/monad-contract-addresses (Earn Vaults, AUSD); symbol(), asset() and totalAssets() confirmed on-chain',
      checkedAt: '2026-12-16',
    },
    supplyRule:
      'Monad only: the vault is deployed there and its shares are not read on another chain. Its sister vault hyUSDC holds about $57,000 and is under the 100,000 USD listing floor, so it is not tracked.',
    overlapNote:
      'On 2026-12-16 all of the vault’s AUSD sat as deposits in Curvance’s own AUSD markets (savUSD, PT-AUSD-17DEC2026 and PT-USDat-14JAN2027). That AUSD is also inside those markets’ supply on Bearing’s markets pages; the two figures are never added together.',
  },
  // Centrifuge V3 share classes, Ethereum spoke (Centrifuge API, vaults confirmed on-chain).
  ...(
    [
      [
        'JTRSY',
        'Janus Henderson Treasury Fund',
        '0x8c213ee79581Ff4984583C6a801e5263418C4b86',
        '0xFE6920eB6C421f1179cA8c8d4170530CDBdfd77A',
        '281474976710662',
        '0x00010000000000060000000000000001',
        {
          value: 'tbill',
          basis: 'Centrifuge API: share class named Janus Henderson Treasury Fund',
          source: CENTRIFUGE_API,
        },
      ],
      [
        'JAAA',
        'Janus Henderson AAA CLO Fund',
        '0x5a0F93D040De44e78F251b03c43be9CF317Dcf64',
        '0x4880799eE5200fC58DA299e965df644fBf46780B',
        '281474976710663',
        '0x00010000000000070000000000000001',
        {
          value: 'fixed-income',
          basis: 'Centrifuge API: share class named Janus Henderson AAA CLO Fund',
          source: CENTRIFUGE_API,
        },
      ],
    ] as const
  ).map(([symbol, name, address, vault, poolId, scId, category]): OnchainProduct => ({
    key: `centrifuge-${symbol.toLowerCase()}`,
    provider: 'centrifuge',
    name,
    symbol,
    chainId: 1,
    address,
    shareDecimals: 6,
    asset: { symbol: 'USDC', address: ETH_USDC, decimals: 6, usd: cl('USDC') },
    price: { kind: 'centrifuge-vault', vault, hub: CFG_HUB, poolId, scId },
    category,
    docsUrl: 'https://developer.centrifuge.io/developer/protocol/deployments',
    addressSource: {
      url: `${CENTRIFUGE_API}; hub ${CENTRIFUGE_ENV}`,
      checkedAt: ONCHAIN_VAULTS_CHECKED_AT,
    },
    supplyRule:
      'Ethereum spoke only. Centrifuge V3 issues the share class separately on each spoke chain (per-chain supplies add up to the hub total), so Ethereum supply is a part of the fund, not all of it: Base, Monad, Avalanche, BNB Chain, Plume and others are not read.',
    overlapNote:
      'Centrifuge deRWA tokens (deJTRSY, deJAAA) take these share tokens as a deposit asset; they are not tracked here.',
  })),
];

export const onchainProduct = (key: string) => ONCHAIN_PRODUCTS.find((p) => p.key === key);

// --- snapshot ------------------------------------------------------------------------------

const pointSchema = z.object({
  /** Epoch ms the share price stands for (block time, or the oracle's own update time). */
  t: z.number(),
  nav: z.number(),
  block: z.number(),
  /** The 00:00 UTC day (epoch ms) the point was read for; the block is the last one before it. */
  day: z.number().optional(),
  /** Share supply in whole tokens at the same block (absent on points read before it was added). */
  supply: z.number().optional(),
  /** Shares of this product held by tracked products (config heldBy), by product key. */
  held: z.record(z.string(), z.number()).optional(),
});
export type OnchainPoint = z.infer<typeof pointSchema>;

const dated = z.object({ price: z.number(), source: z.string(), at: z.string() });

export const onchainReadingSchema = z.object({
  key: z.string(),
  provider: z.string(),
  chainId: z.number(),
  address: z.string(),
  symbol: z.string(),
  block: z.number().nullable(),
  blockTime: z.string().nullable(),
  /** Shares in whole tokens. */
  totalSupply: z.number().nullable(),
  /** Deposit-asset units per share (USD per share for an oracle product). */
  sharePrice: z.number().nullable(),
  /** ISO time the price itself was set: block time for an accumulator, else the oracle's stamp. */
  priceAt: z.string().nullable(),
  /** totalSupply × sharePrice, in the deposit asset. */
  tvlAsset: z.number().nullable(),
  /** ERC-4626 totalAssets() as the contract states it (null where the price is not ERC-4626). */
  totalAssets: z.number().nullable().optional(),
  assetUsd: dated.nullable(),
  tvlUsd: z.number().nullable(),
  liquidity: z.object({ assets: z.number(), label: z.string() }).nullable(),
  cooldownSeconds: z.number().nullable(),
  queuedShares: z.number().nullable(),
  /**
   * A rate the protocol itself states, apart from the house APY: a governance rate compounded to an
   * APY (ssr, vsr) or an APR as stated (Fluid supply rate).
   */
  currentRate: z
    .object({
      value: z.number(),
      kind: z.enum(['apy', 'apr']),
      label: z.string(),
      source: z.string(),
    })
    .nullable(),
  /**
   * Fluid: the rewards rate (APR) the resolver states. fToken SPEC: rewards compound into the
   * share price, so while it is above zero the house APY includes them.
   */
  rewardsApr: z.number().nullable().optional(),
  /** Shares of this product held by other tracked products (config `heldBy`), with their USD value. */
  heldBy: z
    .array(
      z.object({
        key: z.string(),
        label: z.string(),
        shares: z.number(),
        usd: z.number().nullable(),
      }),
    )
    .optional(),
  /** Pause flag where a view gives one; null for every product so far (see config `pause`). */
  paused: z.boolean().nullable().optional(),
  history: z.array(pointSchema),
  /** Days (00:00 UTC, ms) where the price call reverted (contract not deployed yet): not retried. */
  historyGaps: z.array(z.number()).optional(),
  /**
   * What a history point's time is: the block read ('block'), or the price's own update time
   * ('price-update', oracle). Centrifuge is 'block': its valuation time is read at the head only
   * (the hub and spoke registry answered 0 at older blocks), and valuations reach the chain about
   * 3 to 4 days after their date.
   */
  historyDatedBy: z.enum(['block', 'price-update']).optional(),
  houseApy: z
    .object({ apy: z.number(), days: z.number(), fromT: z.number(), toT: z.number() })
    .nullable(),
  counted: z.boolean(),
  error: z.string().nullable(),
});
export type OnchainReading = z.infer<typeof onchainReadingSchema>;

export const onchainSnapshotSchema = z.object({
  fetchedAt: z.string(),
  checkedAt: z.string(),
  blocks: z.record(z.string(), z.object({ number: z.number(), time: z.string() })),
  products: z.array(onchainReadingSchema),
  totals: z.object({
    countedUsd: z.number(),
    countedProducts: z.number(),
    /** USD subtracted from the total because a counted product holds a counted product's shares. */
    overlapUsd: z.number().optional(),
    /** Products kept out of the total, with the reason. */
    excluded: z.array(z.object({ key: z.string(), reason: z.string() })),
    rule: z.string(),
  }),
  errors: z.array(z.string()),
});
export type OnchainSnapshot = z.infer<typeof onchainSnapshotSchema>;

export const ONCHAIN_TOTAL_RULE =
  'Sum of tvlUsd over products that do not hold another tracked product and have a USD price, minus shares of a counted product that another counted product holds (read on-chain). Each product counts only the chain its supplyRule names. Products tracked elsewhere on Bearing (Morpho, Midas, Nest) are not subtracted.';

// --- pure maths ----------------------------------------------------------------------------

const RAY = 10n ** 27n;
const YEAR_S = 31_536_000;

/** A per-second ray rate (ssr, vsr) to a compounded annual yield. */
export function rayRateToApy(rate: bigint): number {
  const x = Number(rate - RAY) / 1e27;
  return Math.expm1(YEAR_S * Math.log1p(x));
}

/** bigint amount with `decimals` to a float. Splits so values above 2^53 keep their precision. */
export function toUnits(v: bigint, decimals: number): number {
  const base = 10n ** BigInt(decimals);
  return Number(v / base) + Number(v % base) / Number(base);
}

/** Extra digits asked of convertToAssets so 6-decimal vaults are not quantised to 1e-6. */
export const PRICE_EXTRA_DIGITS = 6;

/** The share amount to pass to convertToAssets. */
export const priceProbeShares = (shareDecimals: number) =>
  10n ** BigInt(shareDecimals + PRICE_EXTRA_DIGITS);

/** convertToAssets(priceProbeShares) to assets per share. */
export const sharePriceOf = (assets: bigint, assetDecimals: number) =>
  toUnits(assets, assetDecimals + PRICE_EXTRA_DIGITS);

/**
 * Points in time order, one per day read (a later read of the same day replaces it; points without
 * a day are keyed by time). Drops non-positive and non-finite values.
 */
export function mergePoints(have: OnchainPoint[], add: OnchainPoint[]): OnchainPoint[] {
  const byKey = new Map<string, OnchainPoint>();
  for (const p of [...have, ...add])
    if (Number.isFinite(p.t) && Number.isFinite(p.nav) && p.nav > 0)
      byKey.set(p.day !== undefined ? `d${p.day}` : `t${p.t}`, p);
  return [...byKey.values()].toSorted((a, b) => a.t - b.t || (a.day ?? 0) - (b.day ?? 0));
}

/** Keep the newest `days` of history (plus one day of slack for the window start). */
export function trimPoints(points: OnchainPoint[], now: number, days: number): OnchainPoint[] {
  const from = now - (days + 1) * 86_400_000;
  return points.filter((p) => (p.day ?? p.t) >= from);
}

/**
 * The 30-day house APY from the daily share-price series, measured to `now`, with the same bounds
 * as the web's houseFromSeries: a window of 27 to 33 days whose end is within 3 days of `now`.
 */
export function onchainHouseApy(
  points: OnchainPoint[],
  now: number,
): { apy: number; days: number; fromT: number; toT: number } | null {
  if (points.length < 2) return null;
  const a = trailingApy(
    points.map((p) => ({ t: p.t, nav: p.nav })),
    30,
    { asOf: now },
  );
  if (!a || !Number.isFinite(a.apy) || a.actualDays < 27 || a.actualDays > 33) return null;
  return { apy: a.apy, days: a.actualDays, fromT: a.fromT, toT: a.toT };
}

/** USD price of each product's deposit asset, resolving `product` references after the reads. */
export function resolveAssetUsd(
  p: OnchainProduct,
  chainlink: ReadonlyMap<string, { price: number; at: string } | null>,
  fallback: ReadonlyMap<string, { price: number; at: string; source: string }>,
  readings: ReadonlyMap<string, Pick<OnchainReading, 'sharePrice' | 'priceAt' | 'assetUsd'>>,
): { price: number; source: string; at: string } | null {
  const u = p.asset.usd;
  switch (u.kind) {
    case 'usd':
      return null;
    case 'none':
      return null;
    case 'chainlink': {
      const r = chainlink.get(u.feed.toLowerCase());
      if (!r) return null;
      const label =
        p.chainId === 1
          ? `Chainlink ${u.description} (Ethereum)`
          : `Chainlink ${u.description} on Ethereum, applied to ${p.asset.symbol} on chain ${p.chainId}`;
      return { price: r.price, source: label, at: r.at };
    }
    case 'fallback': {
      const f = p.asset.address
        ? fallback.get(`${p.chainId}:${p.asset.address.toLowerCase()}`)
        : null;
      return f ? { price: f.price, source: f.source, at: f.at } : null;
    }
    case 'product': {
      const r = readings.get(u.key);
      if (!r || r.sharePrice === null || !r.assetUsd || !r.priceAt) return null;
      const at = Date.parse(r.priceAt) < Date.parse(r.assetUsd.at) ? r.priceAt : r.assetUsd.at;
      return {
        price: r.sharePrice * r.assetUsd.price,
        source: `${onchainProduct(u.key)?.symbol ?? u.key} share price × ${r.assetUsd.source}`,
        at,
      };
    }
  }
}

/** TVL in USD: tvlAsset × asset USD (an oracle product's tvlAsset is already USD). */
export function tvlUsdOf(
  p: OnchainProduct,
  tvlAsset: number | null,
  assetUsd: { price: number } | null,
): number | null {
  if (tvlAsset === null) return null;
  if (p.asset.usd.kind === 'usd') return tvlAsset;
  return assetUsd ? tvlAsset * assetUsd.price : null;
}

/** Whether a product's TVL enters the total, and why not when it does not. */
export function countRule(
  p: OnchainProduct,
  tvlUsd: number | null,
): { counted: boolean; reason?: string } {
  if (p.holds?.length)
    return {
      counted: false,
      reason: `Holds ${p.holds.map((k) => onchainProduct(k)?.symbol ?? k).join(', ')}, already counted`,
    };
  if (tvlUsd === null) return { counted: false, reason: 'No USD price for the deposit asset' };
  return { counted: true };
}

export function onchainTotals(
  readings: Pick<OnchainReading, 'key' | 'tvlUsd' | 'counted' | 'heldBy'>[],
  reasons: ReadonlyMap<string, string>,
): OnchainSnapshot['totals'] {
  let countedUsd = 0;
  let countedProducts = 0;
  const excluded: { key: string; reason: string }[] = [];
  const counted = new Set(readings.filter((r) => r.counted && r.tvlUsd !== null).map((r) => r.key));
  for (const r of readings) {
    if (counted.has(r.key)) {
      countedUsd += r.tvlUsd!;
      countedProducts++;
    } else excluded.push({ key: r.key, reason: reasons.get(r.key) ?? 'Not read' });
  }
  // Shares of a counted product held by another counted product are in both TVLs: subtract once.
  let overlapUsd = 0;
  for (const r of readings)
    if (counted.has(r.key))
      for (const h of r.heldBy ?? []) if (counted.has(h.key) && h.usd !== null) overlapUsd += h.usd;
  return {
    countedUsd: countedUsd - overlapUsd,
    countedProducts,
    overlapUsd,
    excluded,
    rule: ONCHAIN_TOTAL_RULE,
  };
}

/**
 * Daily TVL in the deposit asset (USD for an oracle-priced product such as USYC): supply × share
 * price at each history point that carries the supply, one value per UTC day (the last read wins).
 */
export function onchainTvlHistory(
  reading: Pick<OnchainReading, 'history'>,
  product: Pick<OnchainProduct, 'key'>,
): { day: number; asset: number }[] {
  void product;
  const byDay = new Map<number, number>();
  for (const p of reading.history)
    if (p.supply !== undefined && Number.isFinite(p.supply))
      byDay.set(p.day ?? Math.floor(p.t / 86_400_000) * 86_400_000, p.supply * p.nav);
  return [...byDay.entries()]
    .map(([day, asset]) => ({ day, asset }))
    .toSorted((a, b) => a.day - b.day);
}
