import type { Provider } from '@bearing/registry';
import type { Universe, VaultSummary } from './data';
import { TVL_FLOOR_USD, countedTvl } from './data';
import { houseApyOf } from './house-apy';

export const PROVIDERS: Record<
  Provider,
  { name: string; role: string; url: string; about: string; dataSources: string[] }
> = {
  midas: {
    name: 'Midas',
    role: 'Issuer',
    url: 'https://midas.app',
    about:
      'Issues tokenized products (mTokens) backed by off-chain and on-chain strategies. Each product has a NAV feed and on-chain deposit and redemption vaults.',
    dataSources: [
      'Contract addresses: midas-apps/contracts, config/constants/addresses.ts',
      'Supply, holders and flows: token Transfer events (own indexer)',
      'NAV: AnswerUpdated events on each custom feed (own indexer)',
    ],
  },
  accountable: {
    name: 'Accountable',
    role: 'Verifier',
    url: 'https://yield.accountable.capital',
    about:
      'Verification network and marketplace for credit and yield vaults run by third-party curators. Vaults are ERC-4626 / ERC-7540 share tokens.',
    dataSources: [
      'Vault list: AsyncRedeemVaultCreated logs of Accountable’s vault factories on Ethereum and Monad (the factory each chain’s Globals contract names), scanned every 30 minutes',
      'Share price, supply, TVL and APY: share contracts, read every hour (own indexer)',
      'Capacity (maxCapacity), deposit and withdrawal periods, maturity, deposit deadline and pause: the loan behind each share vault (strategy()), read every hour; permission level: the share vault',
      'Performance, management and establishment fees: the loan’s FeeManager (performanceFee, managementFee, establishmentFee), read every hour',
      'Which vaults are public, names, borrowers, verification level, the deposit flag and incentives: Accountable public API, snapshot every hour (no contract holds them)',
      'Deposits, withdrawals and holders: share-token events (own indexer)',
    ],
  },
  morpho: {
    name: 'Morpho',
    role: 'Vault infrastructure; vaults run by independent curators',
    url: 'https://app.morpho.org',
    about:
      'Lending protocol with ERC-4626 vaults (MetaMorpho V1 and V2). Each vault is run by a curator who picks the markets it lends into and sets the caps. We list the vaults Morpho listed with a curator it marks as verified (its list of 4 December 2026), plus vaults added after our review.',
    dataSources: [
      'Vaults, TVL, realized APY, allocations with caps, fees, timelock, roles and share-price history: read on-chain from the vault contracts and Morpho Blue every hour; curator names from our curator registry by address; creation dates from the factory logs',
      'Asset USD prices: Chainlink where it has a feed, else CoinGecko, else the last Morpho Read API price, dated',
      'Long share-price history before December 2026: Morpho REST Read API (api.morpho.org), stored',
      'Rewards: live campaign APR from the Merkl API (api.merkl.xyz), snapshot every hour, added to the base APY as a total. MORPHO token rewards outside Merkl are not seen',
    ],
  },
  avant: {
    name: 'Avant',
    role: 'Issuer',
    url: 'https://www.avantprotocol.com',
    about:
      'Issues avkBTC yield products on Ink: savkBTC, the senior tranche (an ERC-4626 vault over avkBTC with a 24 hour cooldown), and avkBTCx, the junior tranche (also called avkBTC MAX, priced by a price feed). Both are listed in Tydro Earn.',
    dataSources: [
      'TVL, share price and the 7-day APY: read on-chain on Ink at one block, hourly',
      'APY over the window Avant’s app shows (24 hours for savkBTC, 7 days for avkBTCx): read on-chain from the share price, shown beside the 7-day APY',
      'Holders and flows: share-token Transfer events on Ink (own indexer)',
      'Incentives: Merkl campaigns on the share token (token APR added to the total, points shown apart)',
    ],
  },
  atoma: {
    name: 'Atoma',
    role: 'Issuer',
    url: 'https://atoma.fi',
    about:
      'Runs two USDC vaults on Arbitrum that trade hedged positions on perpetual DEXs: long one contract and short another on the same underlying. Atoma RWA trades stock and commodity perpetuals (cross-venue spread and funding arbitrage); Atoma Index rotates capital across venues to earn their points. Withdrawals settle in 3-day epochs.',
    dataSources: [
      'TVL, share price, deposit cap, pause state, fees, withdrawal epoch and the 30-day APY: views of each vault contract (AtomaVault, verified on Sourcify) read on Arbitrum at one block, hourly. The 7- and 30-day-old share prices are read at the block nearest that time on an archive node',
      'Daily history: share price (convertToAssets) and totalAssets at the last block of each UTC day since the contract was deployed, read through an archive node. The chart’s base return and each day’s 30-day APY come from that series',
      'The share price is the NAV per share Atoma’s operator posts on-chain (updateTotalAssets, TotalAssetsUpdated events, hourly per Atoma’s docs). It is the issuer’s figure recorded by the contract, not an independent valuation of the positions on the venues',
      'Only what no contract holds comes from Atoma’s own API (atoma.fi/api/vault/stats, /health and /performance, vault_id 1 and 2), hourly: venue points and their daily return, venue balances and margin of the off-chain positions, idle funds, depositor count and Atoma’s stated APR. Its APR and points APR are shown as Atoma states them; points are never added to the total',
      'Holders, deposits and withdrawal requests: share-token events on Arbitrum (own indexer)',
      'Category and terms (fees, epochs, venues): docs.atoma.fi/vaults',
    ],
  },
  lagoon: {
    name: 'Lagoon',
    role: 'Vault infrastructure; vaults run by independent curators',
    url: 'https://lagoon.finance',
    about:
      'Vault platform for ERC-7540 asynchronous vaults. Each vault is run by its own curator, who sets the strategy, fees and valuation; deposits and redemptions settle when the curator posts a new NAV. We list vaults on the chains we index with at least $100K TVL.',
    dataSources: [
      'Vault list: ProxyDeployed and BeaconProxyDeployed logs of Lagoon’s factories on Ethereum, Arbitrum and Monad, plus six early vaults deployed without a factory, scanned every 30 minutes. A vault is listed when our registry knows it; one found later is counted, not listed, until it is added',
      'TVL, share price, fees, deposit cap (v0.6), high-water mark, pending requests, valuation manager, whitelist and pause: the vault contract, read every hour (own indexer)',
      'APY: the share-price change between two valuations read on-chain, compounded to a year. Lagoon’s own figure stays only where two valuations are under seven days apart',
      'Curator, strategy category and display name: our registry, mapped from Lagoon’s app on 2026-12-18',
      'Incentives, native yields, description, settlement time and Lagoon’s own APRs: Lagoon’s app API (app.lagoon.finance/api), one request per listed vault, paced (no contract holds them). Native yield of the deposit asset is added to the total as Lagoon states it; airdrops and points are shown apart, never added',
      'Vaults on Base, Avalanche, HyperEVM and other chains we do not index are left out',
    ],
  },
  euler: {
    name: 'Euler',
    role: 'Lending protocol; vaults configured by independent curators',
    url: 'https://euler.finance',
    about:
      'Modular lending protocol (Euler v2). Each EVK vault lends one asset against the collateral vaults its governor accepts, at a rate set by the vault’s interest rate model; curators group vaults into markets. Deposits can be withdrawn at any time up to the cash the vault holds. We list lending vaults Euler itself lists for lending on Ethereum, Arbitrum and Monad with at least $100K supplied.',
    dataSources: [
      'Vault list and Euler’s visibility verdict: Euler’s public Data API V3 (v3.euler.finance/v3/evk/vaults), every hour; the creation date and the rate model’s type name from its batch detail endpoint',
      'Every figure is read from the vault contract on-chain, hourly, at one block per chain: total assets, cash, total borrows, interest rate and fee, caps, governor, interest rate model, hooks, oracle router, unit of account and each accepted collateral with its LTVs',
      'USD values: the vault’s own oracle router prices the asset in its unit of account, converted to USD with Chainlink for ETH, BTC or EUR units; Chainlink or CoinGecko when the oracle gives no quote',
      'Market and curator names: Euler’s labels (/v3/labels/vaults and /v3/labels/entities, the data of the euler-labels repository)',
      'APY: the current supply rate, computed from the vault’s rate read on-chain, not a trailing average. Live lend-side reward campaigns (/v3/apys/rewards) and the deposit asset’s own yield (/v3/apys/intrinsic) are added as Euler’s API states them; points are shown apart, never added',
      'Left out: deprecated vaults, vaults Euler hides or does not list for lending, and collateral-only vaults (no borrowing configured, so no interest). Their counts are on this page',
      'Vaults on Base, Unichain, Plasma, HyperEVM, BNB Chain and other chains we do not index are left out',
    ],
  },
  kamino: {
    name: 'Kamino',
    role: 'Lending protocol with curated Earn vaults on Solana',
    url: 'https://kamino.com',
    about:
      'Lending protocol on Solana (Kamino Lend). Earn vaults take one deposit token and spread it across Kamino Lend reserves under an allocation strategy set by the vault’s admin; depositors hold vault shares whose redemption value grows as the reserves pay interest. We list Earn vaults whose deposit token is a USD stablecoin and that hold at least $100K.',
    dataSources: [
      'Vault list, deposit token, fees and admin: Kamino’s public API (api.kamino.finance/kvaults/vaults), snapshot every hour',
      'TVL, APY windows, holders, reward APYs and tokens per share: /kvaults/{address}/metrics, one request per vault',
      'Daily share-price and TVL history, and the allocation per reserve: /kvaults/{address}/metrics/history, merged into a stored daily series',
      'Reserve and market names, supply and borrow APY and utilization: the reserve metrics of each Kamino Lend market (/kamino-market/{market}/reserves/metrics)',
      'APY: the realised 30-day growth of tokens per share, annualised and compounded, which is after the vault’s fees. Farm and incentive reward APYs are added as Kamino states them now; Kamino’s own APY windows are shown beside it',
      'Left out: vaults whose deposit token is not an accepted USD stablecoin (USDC, USDT, USDS, PYUSD, USDG, USD1, AUSD, CASH) and vaults under $100K. Their counts are on this page',
    ],
  },
  upshift: {
    name: 'Upshift',
    role: 'Vault infrastructure; vaults run by independent strategists',
    url: 'https://upshift.finance',
    about:
      'Vault platform on EVM chains, Solana and Stellar. Each vault is run by a strategist who sets the strategy and posts its value; depositors hold share tokens whose price moves with the vault. We list vaults Upshift shows in its app and marks active, on mainnet chains, with at least $100K TVL.',
    dataSources: [
      'Vault list, TVL, strategist, type, access flag, rewards and realised APY: Upshift’s public REST API (api.upshift.finance/v1/tokenized_vaults), one request every hour',
      'TVL: the figure Upshift reports for the vault (tvl, equal to latest_reported_tvl), in USD, with the time Upshift last recomputed it',
      'APY: the realised APY Upshift states over its default window, 7 or 30 days (30 days when it states none), compounded where it gives that form. The API does not say whether fees are deducted. The APY entered by the vault’s operator (reported_apy) is a stale cross-check and is not used',
      'Strategist: only the name the API gives for the vault; vault names are not read for a curator',
      'Category: Upshift’s own type label (DeFi Yield, Lending), mapped to ours (packages/registry/src/categories.ts)',
      'Left out: vaults Upshift hides, vaults that are not active, withdrawal-only vaults, wrappers over another vault (counted in the vault they wrap), testnets and chains with no name in our table. Their counts and TVL are on this page',
    ],
  },
  nest: {
    name: 'Nest (Plume)',
    role: 'RWA vault protocol on Plume; vaults hold tokenized credit, Treasuries and funds',
    url: 'https://plume.org',
    about:
      'Nest is the vault protocol of Plume, an RWA chain. Depositors put in stablecoins and hold a vault share token whose price moves with the vault’s net asset value, which Nest’s accountant on Plume updates. Shares are also bridged to Ethereum, BNB Chain, Arc, Base, Solana and others. Exits go through instant redemption where liquidity allows, else a queue with a waiting period. We list vaults with at least $100K TVL.',
    dataSources: [
      'Vault list, contracts, deposit assets, holders and composition targets: Nest’s public Core API (api.nest.credit/v1/vaults), one run every 6 hours',
      'Read on Plume (chain 98866) by our indexer, every 6 hours: the share token’s name, symbol and supply on Plume; the accountant’s rate, base asset, last update, management and performance fees and pause flag; the teller’s pause flag',
      'TVL: for hub vaults (NestShareOFT and NestHubAccountant), the share count across all chains that Nest’s updater posts on Plume with each rate, times the rate, in USD at Chainlink’s USDC price. For boring vaults (Veda BoringVault), the USD figure Nest’s API states (/vaults/tvl): bridging burns shares on Plume and mints them on the other chain, and we do not read most of those chains. Where a vault holds shares of another listed Nest vault (nALPHA holds nOPAL), totals leave those dollars out so they are counted once',
      'APY: the realised 1, 7 and 30-day change of the daily share price, annualised and compounded by us, after fees taken in the price. The daily price is the accountant’s rate at the end of each UTC day, from its rate updates on Plume; days before the 120-day window read on chain are Nest’s API figures (/vaults/{slug}/price-history). Nest’s own navApy and compositionApy are shown beside it; Nest’s app shows navApy sec30d, a month-end window',
      'Redemption commitments: the dollar amounts Plume commits to fulfil by each date (/vaults/liquidity-schedule)',
      'Category: the asset class Nest’s docs name for the vault (packages/registry/src/categories.ts); vaults it does not name stay Other',
      'Left out: vaults under $100K TVL. Their count and TVL are on this page',
    ],
  },
  ember: {
    name: 'Ember',
    role: 'Vault platform; strategies run by outside managers and by Ember',
    url: 'https://ember.so',
    about:
      'Ember tokenizes funds and strategies as vaults on Ethereum, Sui, Base, Monad and Pharos. Depositors put in USDC, BTC or SUI tokens and hold a receipt token whose price moves with the vault; the manager sets the price daily to quarterly, depending on the vault. Managers include Bitwise, Tulipa Capital, Hilbert, Y10K Capital and Ember itself. Some vaults pay out at once through Ember Atomic, for a fee, while it has capacity. We list live vaults with at least $100K.',
    dataSources: [
      'Which vaults exist on Ethereum, Monad and Base: their VaultCreated logs, read on-chain every hour and kept when an Ember account created the vault or it runs Ember’s vault code. On Sui: the vaults Ember’s package announced. A vault found on chain that Ember’s API does not list is not listed here',
      'Whether a vault is live, strategy, performance fee, withdrawal period, target APY, depositors, and TVL where a chain is not read: Ember’s public Vaults API (vaults.api.prod.ember.so/api/v2/vaults), one run every 6 hours. Names and managers: our registry, else the contract’s name()',
      'Share price, total assets, cap, pauses, platform and redemption fees: the vault contracts on Ethereum, Monad and Base and the vault objects on Sui, read on-chain every run',
      'APY: the realised 1, 7 and 30-day change of the daily share price in the deposit coin (/share-price-history), annualised and compounded by us, after fees taken in the price. A window in which the price did not change has no figure',
      'Not used as a yield: Ember’s target APY, shown as a target, and its reported APY, which is before the performance fee',
      'Positions: Ember’s proof of capital report per vault (/poc). It also says how much of a vault sits in other Ember vaults; totals leave those dollars out so they are counted once, also where the report names Ember but not the vault',
      'Category: the strategy line or description Ember’s API gives the vault (packages/registry/src/categories.ts)',
      'Left out: beta vaults, the liquidity pool inside Ember Atomic (the same deposits as the Ember Atomic vault) and vaults under $100K. The count and TVL of the last are on this page',
    ],
  },
  pareto: {
    name: 'Pareto',
    role: 'Credit vaults; each vault lends to one institutional borrower in epochs',
    url: 'https://pareto.credit',
    about:
      'Pareto, formerly the Idle credit vaults, runs credit vaults on Ethereum. Depositors put in USDC or WBTC between epochs; the vault lends them to one named institutional borrower for the epoch (about a month) at a rate set for that epoch. Shares are AA tranche tokens whose price steps up when an epoch settles. While an epoch runs the vault is paused for deposits and requests: that is the normal cycle. To exit, request a withdrawal between epochs and claim after the next epoch settles. Wallets must pass the vault’s Keyring policy check where the vault has one set. We list the vaults on Pareto’s published address list that are on Ethereum and hold at least $100K.',
    dataSources: [
      'Vault list: Pareto’s published address list (docs.pareto.credit, Contract addresses), kept as config here because no contract lists the vaults. A vault Pareto adds is not seen until it is added',
      'TVL, share price, stated rate, fees, epoch dates, limits, default flag and wallet check: contract reads on Ethereum at one block, hourly',
      'Stated rate: getApr on the vault, the rate set for the epoch. It is before the performance fee. Shown apart from the realised APY and never used as one',
      'APY: realised change of the share price (tranchePrice), from daily archive reads. The price moves at epoch stops, so a window with no step has no figure',
      'USD price of the deposit asset: Chainlink USDC/USD and BTC/USD on Ethereum (WBTC is priced at the BTC reference price)',
      'Left out: vaults on chains we do not read (Base, Optimism, Arbitrum, Polygon, including the deprecated Optimism FalconX vault that still holds funds), the sUSP vault (no USD price source for USP) and vaults under $100K. The count and TVL of the last are on this page',
    ],
  },
  wildcat: {
    name: 'Wildcat',
    role: 'Credit markets; each market has one borrower and no collateral',
    url: 'https://wildcat.finance',
    about:
      'Wildcat is a protocol for undercollateralised, fixed-rate credit markets on Ethereum and Plasma. A borrower opens a market for one asset and sets its rate, deposit cap, reserve ratio and withdrawal cycle; lenders who pass the market’s access check deposit and hold a rebasing market token. The market holds only part of what it owes lenders: the borrower holds the rest. We list live V2 markets with at least $100K of lender supply.',
    dataSources: [
      'Market list: the ArchController contract (getRegisteredMarkets) on Ethereum and Plasma. Every figure below is read from the market contracts at one block, every hour; we do not use Wildcat’s app, site or subgraph',
      'Size: lender supply (totalSupply), the debt the borrower owes lenders, including withdrawals still in the queue. The reserves a market holds (totalAssets) are shown apart under their own name and never added. Sources that count only reserves show far less',
      'APY: the annual rate the borrower set (annualInterestBips), converted with per-second compounding. It is a stated rate, not a return. The realised figure is the change of the market’s scale factor, shown once we hold about 30 days of readings. A closed or delinquent market has no APY',
      'Delinquency: the contract’s own flag (reserves below the required ratio). The date it began is found by searching the market’s state at past blocks',
      'Access: the market’s hooks contract. A credential from the shared provider is issued to any address that is not sanctioned; a market whose providers issue none to an arbitrary address is gated',
      'Prices: Chainlink feeds on Ethereum for ETH, BTC, EUR, SOL and USDE; USDC, USDT and USDT0 at $1',
      'Left out: V1 markets (a different contract), markets under $100K of supply and markets whose asset has no price. Their count is on this page',
    ],
  },
  concrete: {
    name: 'Concrete',
    role: 'ERC-4626 vaults that a curator fills and allocates; each vault holds one asset',
    url: 'https://concrete.xyz',
    about:
      'Concrete, from Blueprint Finance, provides the vault contracts (Earn V2) that curators and institutions use to run a strategy on one asset. A depositor receives shares whose price rises or falls with the value of what the vault’s strategies hold, after a management and a performance fee that are paid in shares. Withdrawals are queued by epoch. Many vaults are closed to addresses on no list, and some hold a share price of exactly 1 because their strategies’ value is reported off-chain. We list the Earn V2 vaults on Ethereum, Arbitrum and Stable that held at least $100K at our review, and say for each what the contract shows about who can deposit.',
    dataSources: [
      'Vault list: Earn V2 vaults registered by Concrete’s factories (Deployed events) that held at least $100K on 2026-12-16, kept as config here. A vault created after that day is not seen until it is added',
      'TVL, share price, fees, deposit and withdrawal limits, hooks, queue state, strategy accounting and pause flag: contract reads at one block per chain, hourly. No Concrete app, API or subgraph is used',
      'Who can deposit: the vault’s pause flag and deposit limit, and a read-only call of its deposit hook for an address on no list. Where the contract does not settle it, access is shown as not established',
      'APY: realised change of the share price (convertToAssets) over 30 days, from daily archive reads on Ethereum and Arbitrum. No figure for a window in which the price did not change. Stable’s public RPC keeps no old state, so its history starts at our first read',
      'USD value: Chainlink USDC/USD, USDT/USD and BTC/USD on Ethereum, CoinGecko for USD1, and the Aave v3 oracle on Ethereum for weETH and wstETH. Vaults in BTCcx, WLFIcx, thBILL and CT have no USD price we read and are stated in their own asset',
      'Left out: Earn V1 vaults, vaults under $100K, empty and test vaults and vaults whose strategy accounting has expired. The count and size are on the methodology page',
    ],
  },
  blockhouse: {
    name: 'Blockhouse',
    role: 'Trading platform; its credit vault runs on Pareto and Royco contracts on Ethereum',
    url: 'https://crypto.blockhouse.app/strategies',
    about:
      'Blockhouse (Blockhouse Labs, Inc.) runs a trading terminal and strategy accounts, and offers one on-chain credit vault, “Systematic Trading”. Depositors put in USDC and choose one of three positions. Base deposits into the Bedrock vault, a Pareto credit vault that lends to a systematic market-making facility in cycles at a rate set for each cycle; the share price steps up when a cycle settles. Senior and Junior are the two tranches of a Royco market that holds Bedrock shares: Junior takes a loss first and Senior pays it part of the yield for that cover. A withdrawal is requested between cycles and paid when the next cycle completes. Blockhouse says it is not a party to the credit facility and does not hold deposits; Pareto requires a Keyring identity check, and the vault is not offered to US persons. Its other strategies, the HFT Market Making vault (VIP only), the closed Funding Rate Arbitrage vault and the exchange-connected strategy accounts, publish no contract and are not listed.',
    dataSources: [
      'Vault list: the contracts on Blockhouse’s vault page (Technical specifications, crypto.blockhouse.app, 2026-12-18), kept as config here. The Senior and Junior tranche tokens are read from the Royco market; their implementations match Royco’s Key Addresses page',
      'Bedrock vault: the same contract reads as every Pareto vault (TVL, share price, stated rate, fees, cycle dates, wallet check, default flag), hourly at one block on Ethereum',
      'Senior and Junior: totalAssets and convertToAssets of each tranche (NAV in USDC and the claim on Bedrock shares), the market’s coverage and its minimum, and the EntryPoint’s request delays, at the same block. The yield share Senior pays Junior is set in the market’s accountant, which is not verified source: not read',
      'APY: realised change of each share price over 30 days, from daily archive reads since the contracts were deployed. The prices step when a cycle settles, so a window with no step has no figure. Blockhouse’s stated APYs are not used',
      'Counted once: the Senior and Junior tranches hold Bedrock shares and nothing else, so totals count the Bedrock vault and leave the tranches out',
      'USD price: Chainlink USDC/USD on Ethereum',
    ],
  },
  sky: {
    name: 'Sky',
    role: 'Savings rate on USDS, set by Sky governance',
    url: 'https://sky.money',
    about:
      'Sky issues the USDS stablecoin. sUSDS is an ERC-4626 vault on Ethereum: deposit USDS, hold sUSDS, whose value grows at the Sky Savings Rate (ssr) that Sky governance sets. Sky’s docs state no fees on this route. sUSDS on other chains is bridged from Ethereum and is not counted again.',
    dataSources: [
      'Share price, supply and TVL: sUSDS contract on Ethereum (convertToAssets, totalSupply), read at one finalized block, hourly',
      'Current rate: ssr() on the sUSDS contract, a per-second rate compounded to a year, shown apart from the 30-day APY',
      'APY: realised 30-day change of the share price, from daily archive reads (last block before 00:00 UTC)',
      'USD price of USDS: Chainlink USDS/USD on Ethereum',
      'Address: Sky chainlog (chainlog.sky.money), confirmed on-chain',
    ],
  },
  ethena: {
    name: 'Ethena',
    role: 'Synthetic dollar; sUSDe is staked USDe',
    url: 'https://ethena.fi',
    about:
      'Staking Ethena’s USDe gives sUSDe, an ERC-4626 token on Ethereum whose value rises as protocol revenue (staked ETH income and the funding and basis spread) is paid in every 8 hours and vests over 8 hours. Unstaking has a cooldown that Ethena’s docs put at 1 to 7 days, set by governance.',
    dataSources: [
      'Share price, supply and TVL: sUSDe staking contract on Ethereum, hourly at one finalized block',
      'Cooldown: cooldownDuration() on the staking contract (read 0 seconds on 2026-12-15, while Ethena’s docs say 1 to 7 days; both are shown)',
      'APY: realised 30-day change of the share price from daily archive reads',
      'USD price of USDe: Chainlink USDe/USD on Ethereum',
      'Address: Ethena docs, key addresses',
    ],
  },
  spark: {
    name: 'Spark',
    role: 'Savings vaults (and SparkLend) funded by the Spark Liquidity Layer',
    url: 'https://spark.fi',
    about:
      'Spark Savings Vaults V2 (spUSDC, spUSDT, spETH, spPYUSD) are ERC-4626 vaults whose shares grow at a vault savings rate (vsr) Spark governance sets within admin bounds. The yield is earned outside the vault: the Spark Liquidity Layer takes idle deposits into strategies and pays the rate. Withdrawals are instant up to the idle balance in the vault. sUSDC is the older V1 vault, a USDC entry to sUSDS.',
    dataSources: [
      'Share price, supply, idle balance: the vault contracts on Ethereum and Arbitrum, hourly',
      'Current rate: vsr() per vault, compounded to a year',
      'APY: realised 30-day change of the share price from daily archive reads',
      'Addresses: Spark address registry on GitHub (commit 494f592)',
    ],
  },
  maple: {
    name: 'Maple',
    role: 'Institutional lending pools (syrupUSDC, syrupUSDT, syrupUSDG)',
    url: 'https://maple.finance',
    about:
      'Maple’s FAQ says syrup yield comes from fixed-rate, overcollateralized loans to institutional borrowers. syrup tokens are ERC-4626 pool shares on Ethereum, bridged to other chains with Chainlink CCIP. Deposits go through Maple’s router with permission checks. Withdrawals join a first-in, first-out queue that Maple says is typically processed in under 2 days and can take up to 30.',
    dataSources: [
      'Share price, supply and TVL: the Maple pool contracts on Ethereum, hourly',
      'Withdrawal queue: totalShares() on each pool’s WithdrawalManagerQueue; idle cash in the pool contract (Maple also pays from strategies and repayments, not read)',
      'APY: realised 30-day change of the share price from daily archive reads; Maple’s own boosted APY is not used',
      'Addresses: Maple docs, smart contract integration (Ethereum mainnet)',
    ],
  },
  fluid: {
    name: 'Fluid',
    role: 'Lending protocol; fTokens supply to Fluid Liquidity',
    url: 'https://docs.fluid.instadapp.io',
    about:
      'Fluid fTokens (fUSDC, fUSDT, fGHO and others) are ERC-4626 tokens that supply to Fluid’s shared liquidity layer and earn its supply rate. Withdrawals are instant up to a withdrawal limit that expands over time, so a large exit can have to wait. We list fTokens on Ethereum and Arbitrum above $1M.',
    dataSources: [
      'Share price, supply and TVL: fToken contracts, hourly',
      'Supply rate (APR), rewards rate (shown apart) and amount withdrawable now: Fluid’s LendingResolver getFTokenDetails, as deployed (verified source on Sourcify)',
      'APY: realised 30-day change of the share price from daily archive reads',
      'Addresses: Fluid deployments list on GitHub (fluid-contracts-public, commit 404d73f)',
    ],
  },
  circle: {
    name: 'Circle',
    role: 'Tokenized money market fund',
    url: 'https://www.circle.com/usyc',
    about:
      'USYC is the on-chain form of a Cayman fund that mainly invests in reverse repo agreements backed by U.S. government securities. It is available only to eligible non-U.S. entities after onboarding; subscriptions and redemptions settle in real time through Circle’s Teller. The price is published on-chain by an oracle. We read Ethereum only, so the TVL here is the Ethereum supply, not the fund size.',
    dataSources: [
      'Price: Circle’s USYC oracle on Ethereum (latestRoundData), dated by its own update time',
      'Supply: USYC token on Ethereum; BNB Chain, Arc and Solana are not read',
      'APY: realised 30-day change of the oracle price, read daily from archive blocks',
      'Addresses: Circle developer docs, USYC smart contracts',
    ],
  },
  centrifuge: {
    name: 'Centrifuge',
    role: 'Tokenized fund infrastructure (V3)',
    url: 'https://centrifuge.io',
    about:
      'Centrifuge issues tokenized fund share classes, such as Janus Henderson’s Treasury fund (JTRSY) and AAA CLO fund (JAAA), on several chains. Deposits and redemptions are requests settled by the pool manager (ERC-7540). The share price is posted on-chain after each valuation. We read the Ethereum share token only, so TVL is the Ethereum part of each fund.',
    dataSources: [
      'Share price: the USDC vault of each share class on Ethereum (convertToAssets); the hub’s pricePoolPerShare gives the valuation time',
      'Supply: the share token on Ethereum; other chains are not read',
      'APY: realised 30-day change of the share price from daily archive reads',
      'Addresses: Centrifuge public API (tokenInstances, vaults) and centrifuge/protocol env/mainnet, confirmed on-chain',
    ],
  },
  tydro: {
    name: 'Tydro',
    role: 'Lending market (Aave v3 fork)',
    url: 'https://app.tydro.com',
    about:
      'Whitelabel Aave v3 markets on Ink: the Core pool and the Euro pool, which lends EURC. Each pool has its own reserves and parameters. Lenders supply assets and borrowers draw against collateral at variable rates set by each reserve’s rate model. Tydro also lists the Avant Earn products. It has no vaults of its own, so it appears under Lending markets rather than Vaults.',
    dataSources: [
      'Reserves, rates, caps, risk parameters and prices: read on-chain on Ink, each pool at one block (PoolDataProvider and the Aave oracle), hourly',
      'Rate model: each reserve’s interest rate strategy contract (optimal utilization, base rate, slopes), read on-chain',
      'Incentives: live campaign APR per reserve from the Merkl API (api.merkl.xyz), shown beside the APY and never added to it',
      'Points: Merkl points campaigns (points a day and the TVL Merkl counts as eligible), shown apart; the implied APY appears only for a valuation the reader enters',
      'Contract addresses (Pool, PoolDataProvider, oracle): Tydro’s Aave v3 deployments on Ink, linked on every reserve page',
    ],
  },
  curvance: {
    name: 'Curvance',
    role: 'Lending markets and an Earn vault',
    url: 'https://curvance.com',
    about:
      'Isolated lending markets on Monad. Each market pairs two tokens under one market manager, with its own limits, caps and rate model. A token that borrowers can draw earns interest for its lenders; a token that cannot be borrowed is collateral only and earns nothing. Where both can be borrowed, each is its own row. Its Earn vault hyAUSD routes AUSD into the AUSD markets, so that AUSD is also counted in those markets’ supply. Incentive tokens are not read.',
    dataSources: [
      'Markets, rates, caps, risk parameters, pause flags and prices: read on-chain on Monad at one block (CentralRegistry, each market manager and cToken, the rate model and OracleManager), hourly',
      'Rates: the rate model’s current per-second rate, compounded per 600-second accrual period; lenders’ rate is the borrow rate times the debt share of deposits, less the protocol fee. The rate stored with a token’s last accrual is rewritten only when someone touches the token, so it can be old; it is kept beside the current one on each market page',
      'Earn vault hyAUSD: TVL and the realised 30-day change of its share price, read on-chain once a day',
      'Contract addresses: Curvance’s Monad contract address page, confirmed on-chain through the CentralRegistry',
    ],
  },
};

/** Same median as the Overview: mean of the two middle values for an even count. */
function median(sorted: number[]): number | null {
  if (!sorted.length) return null;
  const m = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[m]! : (sorted[m - 1]! + sorted[m]!) / 2;
}

export interface ProviderStats {
  products: number;
  listed: number;
  tvl: number;
  chains: number[];
  /** Median of net APY as each source defines it (the API's figure). */
  medianApy: number | null;
  /** Median of the comparable 30-day APY (houseApy), the one pages show, and the products behind it. */
  houseMedianApy: number | null;
  houseApyCount: number;
  curators: { name: string; tvl: number; products: number }[];
  /** Mean backfill progress of on-chain-sourced products; 1 when complete. */
  backfill: number;
}

export function providerStats(u: Universe, provider: Provider): ProviderStats {
  const vs = u.vaults.filter((v) => v.provider === provider);
  const listed = vs.filter((v) => (v.tvlUsd ?? 0) >= TVL_FLOOR_USD);
  const apys = listed
    .map((v) => v.netApy)
    .filter((a): a is number => a !== null)
    .toSorted((a, b) => a - b);
  const house = listed
    .map(houseApyOf)
    .filter((a): a is number => a !== null)
    .toSorted((a, b) => a - b);
  const byCurator = new Map<string, { tvl: number; products: number }>();
  for (const v of vs) {
    if (!v.curator) continue;
    const c = byCurator.get(v.curator) ?? { tvl: 0, products: 0 };
    c.tvl += v.tvlUsd ?? 0;
    c.products += 1;
    byCurator.set(v.curator, c);
  }
  const onchain = vs.filter((v) => v.dataSource === 'on-chain');
  const backfill = onchain.length
    ? onchain.reduce((a, v) => a + v.coverage.progress, 0) / onchain.length
    : 1;
  return {
    backfill: onchain.every((v) => v.coverage.complete) ? 1 : backfill,
    products: vs.length,
    listed: listed.length,
    tvl: vs.reduce((a, v) => a + (countedTvl(v) ?? 0), 0),
    chains: [...new Set(vs.flatMap((v) => v.chains))].toSorted((a, b) => a - b),
    medianApy: median(apys),
    houseMedianApy: median(house),
    houseApyCount: house.length,
    curators: [...byCurator.entries()]
      .map(([name, c]) => ({ name, tvl: c.tvl, products: c.products }))
      .toSorted((a, b) => b.tvl - a.tvl),
  };
}

export const isProvider = (s: string): s is Provider => Object.hasOwn(PROVIDERS, s);

/** Products grouped under a provider's own page; Tydro has reserves, not products. */
export const PROVIDER_ORDER: Provider[] = [
  'midas',
  'accountable',
  'morpho',
  'lagoon',
  'euler',
  'kamino',
  'upshift',
  'nest',
  'ember',
  'wildcat',
  'sky',
  'ethena',
  'spark',
  'maple',
  'fluid',
  'circle',
  'centrifuge',
  'avant',
  'pareto',
  'concrete',
  'blockhouse',
  'atoma',
  'tydro',
  'curvance',
];

/** Providers whose products come from a snapshot that may not exist yet: hidden without products. */
export const SNAPSHOT_PROVIDERS: Provider[] = [
  'avant',
  'atoma',
  'lagoon',
  'euler',
  'kamino',
  'upshift',
  'nest',
  'wildcat',
  'sky',
  'ethena',
  'spark',
  'maple',
  'fluid',
  'circle',
  'centrifuge',
  'pareto',
  'concrete',
  'blockhouse',
];
export type { VaultSummary };
