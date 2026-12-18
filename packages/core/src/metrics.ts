/**
 * Metric dictionary: one definition per number the app shows. It feeds the label popovers and the
 * public /methodology page, so a definition here must match what the code does today. When a
 * computation changes, change the entry, bump METHODOLOGY_VERSION and add a changelog line.
 *
 * Code references (checked 2026-12-15): apps/web/src/lib/{data,house-apy,as-of,overview,rankable,
 * vault,morpho,providers,yield-sources}.ts, packages/core/src/{accountable,morpho,morpho-vaults,
 * returns,nav-high}.ts.
 */

import { DEFAULT_TOLERANCE_DAYS } from './returns';
import { NAV_HIGH_MIN_BELOW, NAV_HIGH_WINDOW_DAYS } from './nav-high';

/** A ratio as a short percent for definitions: 0.01 -> "1%", 0.0025 -> "0.25%". */
const pctText = (ratio: number) => `${Number((ratio * 100).toFixed(4))}%`;

export const METHODOLOGY_VERSION = '1.19.0';

export interface ChangelogEntry {
  version: string;
  /** ISO date, UTC. */
  date: string;
  changes: string[];
}

/** Newest first. */
export const METHODOLOGY_CHANGELOG: ChangelogEntry[] = [
  {
    version: '1.19.0',
    date: '2026-12-18',
    changes: [
      'Ember’s vault list on Ethereum, Monad and Base is read on-chain from VaultCreated logs, keeping a vault when an Ember account created it or it runs Ember’s vault code; on Monad, Ember’s API list is used until our scan reaches the chain head. Names and managers come from our registry, else the contract’s name(). Ember’s API still says whether a vault is live and gives the performance fee, withdrawal period, target APY and depositor count.',
      'Lagoon and Accountable vault lists come from factory creation logs; a Lagoon vault is listed once it is in our registry, which also gives its curator and category. Lagoon deposit caps, and Accountable capacity, fees, permission level, maturity, deposit deadline and withdrawal period, are read from the contracts. A value going from unknown to known, or back, is not recorded as a change.',
      'Nest vaults that Nest’s public list does not include but that Nest’s deployers created on Plume are listed from the chain under the same rules (TVL floor, posted share count, holdings in other Nest vaults counted once). For them, holders, targets and the liquidity schedule are not stated.',
      'Ember: total assets, cap, pauses, management and redemption fees are read from the vault contracts and, on Sui, from the vault objects; Base is read for Upshift and Ember. Vault lists, performance fees, withdrawal periods and the share-price history of Sui-only vaults remain the providers’ API.',
      'Nest: which vaults exist, their accountants and tellers are read from the logs of the CreateX deployer Nest uses on Plume, counting only contracts created by Nest’s deployer accounts. TVL of every Nest vault, Veda ones included, is the share count Nest’s updater posts on Plume × rate, in USD; Nest’s API figure when no count was posted in 7 days. Holdings in other Nest vaults are share balances on Plume, Ethereum and Monad. Holders, target composition and APY, deposit assets, chains and the liquidity schedule stay on Nest’s API.',
      'Atoma: the daily share price and TVL series is read on-chain at the last block of each UTC day, through an archive node; the chart’s base return and each day’s 30-day APY come from it. Points, venue balances and margin, idle funds and Atoma’s stated APR remain Atoma’s API, because no contract holds them.',
      'Tokenized equities: the paused state of each xStock token and its multiplier changes are read from the token contracts. The token list, names, ISINs, share holdings, quotes and dividend amounts stay with the issuers’ APIs.',
      'Morpho is read on-chain: markets are listed from Morpho Blue’s CreateMarket logs (created at that block’s time), and vault names, assets, curators, owners, fees, timelocks, allocations and caps from the vault contracts. Curator names come from our registry by address. The vault list is Morpho’s listing of 4 December 2026 plus vaults we review. Reallocatable liquidity is no longer shown. Share-price and TVL history before 5 December 2026 stays as Morpho’s API reported it.',
      'Where Chainlink has no feed in its Feed Registry, USD prices are read from the feed contract directly (for example RLUSD, PYUSD, USDe, and AUSD and mUSD on Monad). Tokens with no feed at all take the price of their deepest on-chain pool (Uniswap v3 or Curve, at least $10,000 on each side, the quote token at its own Chainlink price), and the source names the pool. CoinGecko is used only where neither exists.',
      'Avant’s APY is computed from the chain instead of read from Avant’s API: the 24-hour share-price change for savkBTC, the 7-day price change for avkBTCx, the windows Avant’s app shows.',
      'Euler v2 figures are read from each vault’s contract on-chain: borrow APY compounds interestRate() per second over 365.2425 days, supply APY is borrow APY × utilization × (1 − fee), and USD comes from the vault’s own oracle router (Chainlink for an ETH, BTC or EUR unit of account). Euler’s API stays for which vaults are listed, labels and curators, rewards, intrinsic yield and the creation date.',
      'Upshift and Ember vaults on Ethereum and Monad: TVL, share price and APY are read from the vault contracts, at the last block of each UTC day, with 120 days backfilled. Vaults on other chains, and Ember vaults that also live on Sui, Base or Pharos, keep the provider’s figures; names, rewards and Ember’s held-in-vaults figure stay on the providers’ APIs.',
      'Added Blockhouse: the Bedrock vault (a Pareto credit vault) and the Royco Senior and Junior tranches over it, read on Ethereum. APY comes from each product’s share price or NAV per token, only when it changed in the window. The tranches’ TVL sits inside Bedrock’s and is counted once.',
      'Kamino vaults are read from Solana: vault state, AUM, tokens per share, fees and reserves come from the vault and Kamino Lend accounts, and USD prices from the oracle price stored in the reserve. APY is the 30-day growth of tokens per share from our daily reads; history before the switch stays Kamino API data and is tagged so. Holders and the vault farm’s reward APY are read on Solana too: holders are the owners of a non-zero share balance or a stake in the vault’s farm, and the farm APY is the farm account’s current reward rate for a year, at the reward token’s price stored on a Kamino Lend reserve, over the value of the staked shares. Kamino’s own APY windows, the vault incentive APY and the reserve reward APYs stay on Kamino’s API.',
      'Lagoon vaults on chains we read: TVL, share price, supply and fees are read from the vault contracts, and USD is total assets times our price of the asset. The 30-day APY is measured between valuations, because the share price only moves when a valuation is settled: the window starts at the valuation in effect at or before 30 days before the latest one, so it is never shorter than 30 days and a markdown inside the period is never skipped, and ends at the latest valuation. A vault younger than that starts at its first valuation; under 7 days between valuations, Lagoon’s own figure is shown. The vault list, curator names and incentives stay on Lagoon’s API.',
      'Accountable vaults on Ethereum and Monad: TVL is the share supply times convertToAssets, read from the share contract, in USD at our price of the asset (Chainlink, including AUSD on Monad). The 7 and 30-day APY are the compounded change of the daily share price read on-chain. A vault whose asset we cannot price keeps Accountable’s USD figure; the vault list, capacity, fees, terms and incentives stay on Accountable’s API.',
      'Nest: the daily share price is the accountant’s rate on Plume at the end of each UTC day, rebuilt from its rate updates (120 days; earlier days as Nest’s API reported them), so the 1, 7 and 30-day APY are on-chain. Hub vaults’ TVL is the share count across all chains that Nest posts on Plume, times the rate, in USD at Chainlink’s USDC price; Veda vaults keep Nest’s API TVL because bridged shares are burned on Plume and minted on chains we do not read.',
    ],
  },
  {
    version: '1.18.0',
    date: '2026-12-18',
    changes: [
      'Lending-market USD prices are read on-chain where Chainlink has a feed for the token, found through Chainlink’s Feed Registry on Ethereum by token address (a token quoted in ETH or BTC is converted with ETH/USD or BTC/USD). A feed pushes a new price when it moves past its threshold or at least every 24 hours, so a price is dated by our read while its round is under 25 hours old, and by the round after that. A collateral token is priced by its market’s own oracle times the loan token’s price, which is how the market values it and can differ from where the token trades. Stablecoins with no feed take CoinGecko’s spot price, read every 30 minutes. Markets with nothing supplied no longer count toward the age of the prices.',
    ],
  },
  {
    version: '1.17.0',
    date: '2026-12-16',
    changes: [
      'Read times and source state are shown in one place, the data status in the corner of every page, instead of beside each figure. A late source is marked there.',
      'How lending markets, leveraged yield, the yield breakdown, monthly returns, tokenized equities and incident detection are sourced and defined is written on this page; the pages that show them link here. No computation changed.',
    ],
  },
  {
    version: '1.16.0',
    date: '2026-12-16',
    changes: [
      'Added Backpack Securities to tokenized equities: tokens issued by Trek Nexus Markets Ltd (BVI) on Solana, read from the chain only (nothing from Backpack’s API or website). Supply is the mint’s own supply divided by its decimals, with the Token-2022 multiplier shown separately. There is no price and so no value. Mints are found in one Solana wallet that holds an account for every Backpack token we know of, each confirmed by its freeze authority and name; only mints with supply above zero are shown. A token joins a stock by ticker only, and only when the ticker matches exactly one underlying ISIN at the other issuers.',
    ],
  },
  {
    version: '1.15.0',
    date: '2026-12-16',
    changes: [
      'Added Concrete: 19 Earn V2 vaults on Ethereum, Arbitrum and Stable that held at least $100K when the list was made on 16 Dec 2026, read from the contracts only. The list is fixed in our code, made from the vault factories; a vault Concrete adds later is not seen until we add it. Not listed: Earn V2 vaults under $100K, empty or named as tests, and 17 whose strategy accounting has expired (together under $0.3M at DefiLlama prices), and Earn V1 (the older contracts), whose 178 vaults on Ethereum and Arbitrum hold about $11,000 in priced assets; its 49 vaults on Berachain are on a chain we do not read.',
      'Net APY is the realised 30-day change of the share price (convertToAssets), and there is none where the price has not changed or fewer than 30 days are stored. Several vaults state a share price of exactly 1 on every day we read, including the weETH vault, which holds about half the listed deposits: they show no APY. Stable has no archive node, so its history starts at our first read.',
      'Where the deposit asset has no USD price from a source we already use (BTCcx, WLFIcx, thBILL, CT), the vault is shown in its own asset with no USD value and is left out of USD totals. Who can deposit is read from the pause flag, the deposit limits and a dry run of the deposit hook; where the chain does not settle it the access is shown as not established, and routes by asset offer only vaults shown as open.',
    ],
  },
  {
    version: '1.14.0',
    date: '2026-12-16',
    changes: [
      'Added Curvance: its isolated lending markets on Monad as lending market supply, and its High Yield AUSD Earn vault as a product. Markets are read on-chain at one block from the central registry’s market managers. Supplied counts what lenders deposit in tokens that have a debt cap or open debt, including what is lent out; collateral-only tokens earn nothing and are shown apart, never counted as supplied. Supply and borrow APY come from the rate model now (the rate a token stores is only updated when someone uses it), compounded every 10 minutes, without incentives, which are not read.',
      'A market whose manager has paused redemptions and liquidations (eBTC, after the May 2026 Echo exploit) is left out of the supplied totals and shown on its own; markets with principal-token collateral past maturity are not offered as open. The Earn vault’s deposits sit inside Curvance’s own AUSD markets, so they are in Vault TVL and in lending market supply, two figures that are not added.',
    ],
  },
  {
    version: '1.13.0',
    date: '2026-12-16',
    changes: [
      'Added Wildcat: one product per live V2 market on Ethereum and Plasma with at least $100K of lender supply, read from the contracts (ArchController and each market). Markets below the floor, and V1 markets (a different contract, all seven closed), are counted on the provider page and not listed.',
      'Size is lender supply: what the borrower owes lenders, including withdrawals still waiting in the queue. The reserves a market holds are shown beside it under their own name and never added to it. A market holds a fraction of what it owes, so a figure built from reserves reads far lower than ours.',
      'The rate is what the borrower set (annual, simple), converted to a yearly rate with per-second compounding and labelled as a stated rate, not a realised return. The realised figure is the change of the market’s scale factor, which we show once we hold about 30 days of daily readings. A closed or delinquent market has no APY; its stated rate is listed in its terms.',
    ],
  },
  {
    version: '1.12.0',
    date: '2026-12-16',
    changes: [
      'Added Pareto: the credit vaults on Pareto’s published address list that are on Ethereum and hold at least $100K, read from the contracts only. Each vault lends to one institutional borrower between epochs. Net APY is the realised 30-day change of the share price (tranchePrice of the AA token), which moves at epoch stops, so a vault whose price has not changed within 30 days has no APY. The rate set for the epoch (getApr) is shown as a stated rate, before the performance fee.',
      'Pareto vaults do not take deposits while an epoch runs unless the vault allows it, and a running epoch pauses the contract: that is not recorded as a pause. The borrower default flag turning true, fee changes and share price falls are recorded.',
    ],
  },
  {
    version: '1.11.0',
    date: '2026-12-16',
    changes: [
      'Added Ember: live vaults with at least $100K, run by outside managers and by Ember on Ethereum, Sui, Base, Monad and Pharos, from Ember’s public API. Net APY is the realised 30-day change of the share price, after fees. Several managers reprice weekly, monthly or less often: a vault whose price has not changed within 30 days has no APY. Ember’s target and reported APY are not used.',
      'Ember deposits that sit in other Ember vaults, as each vault’s capital report states them, are left out of totals so the same dollars count once. Where the report names Ember but not the vault, the amount is left out too.',
    ],
  },
  {
    version: '1.10.0',
    date: '2026-12-15',
    changes: [
      'Changes are now also recorded for Kamino, Upshift, Nest and the savings tokens read on-chain (Sky, Ethena, Spark, Maple, Fluid, Circle, Centrifuge): fees, admins, strategists, deposit assets, rates and cooldowns where the source states them, and share price falls. Funds marked to market are listed from a daily fall of more than 0.25%, the others from 0.01%.',
      'Launch dates of Nest vaults and of savings tokens read on-chain are the block that deployed the share token.',
    ],
  },
  {
    version: '1.9.0',
    date: '2026-12-15',
    changes: [
      'Added fixed rates: Pendle principal tokens on Ethereum, Arbitrum and Monad, read on-chain. The rate is the one implied by a market’s last trade and holds only to expiry. It is a quote, so it is kept out of rankings, medians, totals and the API.',
    ],
  },
  {
    version: '1.8.0',
    date: '2026-12-15',
    changes: [
      'Added savings tokens read on-chain: Sky sUSDS, Ethena sUSDe, Spark Savings, Maple syrup pools, Fluid fTokens (Ethereum and Arbitrum), Circle USYC and the Centrifuge funds JTRSY and JAAA (Ethereum supply). TVL is supply × share price × the deposit asset’s USD price; a product whose deposit asset has no USD price has no TVL in USD and stays out of totals. Net APY is the realised 30-day change of the share price. Our daily readings start about five weeks before this date, so TVL history steps up there.',
      'Shares of one of these tokens held by another listed one (sUSDS in Spark’s vaults) are counted once, in the token that issued them.',
    ],
  },
  {
    version: '1.7.0',
    date: '2026-12-15',
    changes: [
      'One APY for rankings: the 30-day APY is the realised change of a product’s own share price or NAV over 27 to 33 days, compounded to a year, after the fees taken in that price, without rewards, with the newer reading at most 7 days old. Rankings, medians, the category chart and “highest APY” use it. Products without such a series keep the figure their provider reports in a separate Reported column with a method badge (30d, spot, 7d, under 30d, out of date, as reported) and are left out of rankings and medians.',
      'Net APY definitions corrected to what the code does: it is the base yield for every source except Accountable (whose net_apy already counts its incentives). Merkl rewards, Lagoon native yield, Euler rewards and intrinsic yield and Kamino farm rewards are added only to the total in the yield breakdown, not to net APY.',
      'Morpho vaults: net APY is now the realised 30-day change of the share price we read on-chain (the stored daily history plus the latest read), 7 days when no 30-day reading exists; the Morpho API averages are used only for vaults not yet read on-chain.',
      'Accountable share price is the daily convertToAssets reading of the share token where we hold one, instead of the price implied by each day’s deposits and withdrawals.',
      'Every figure built from several inputs is dated by its oldest input, with the year.',
      'Upshift (vaults of independent strategists, from Upshift’s API) and Nest (RWA vaults on Plume, from Nest’s API), added after 1.6.0 without a changelog entry, are now in this changelog; their definitions are under TVL, Net APY and APY, Upshift realised.',
      'This page is public, with how products are assigned to categories and the rules and thresholds that record detected events and changes.',
    ],
  },
  {
    version: '1.6.0',
    date: '2026-12-07',
    changes: [
      'Only products the issuer shows publicly are listed: Midas products that midas.app does not list, and Accountable rows that are not visible or not public on its opportunities page, are no longer shown, counted or ranked anywhere. They are still indexed.',
      'A product whose net APY is a trailing NAV or share-price change and whose latest value is more than 1% below its 90-day high is marked with the size and date of that fall. It stays in TVL rankings and medians, and is left out of rankings by net APY.',
      'The APY flag now also applies when net APY is positive while the return since launch is negative, besides a net APY below 0 or above 25%.',
    ],
  },
  {
    version: '1.5.0',
    date: '2026-12-06',
    changes: [
      'Added Kamino (Solana): Earn vaults whose deposit token is a USD stablecoin (USDC, USDT, USDS, PYUSD, USDG, USD1, AUSD, CASH) with at least $100K, from Kamino’s public API. Net APY is the realised 30-day growth of the vault’s tokens per share, annualised and compounded, which is after the vault’s fees; farm and incentive rewards are shown apart and added as Kamino states them. Vaults on other deposit tokens are counted, not listed',
    ],
  },
  {
    version: '1.4.1',
    date: '2026-12-05',
    changes: [
      'Atoma now shows its yield split explicitly: base APY (net revenue) is the on-chain 30-day share-price APY we measure, beside Atoma’s own stated net revenue APR; points APY is Atoma’s valuation of venue points, listed per venue and never added to the total; “base plus points” is Atoma’s own sum, shown apart and not our total. Added the daily base-versus-points series Atoma publishes since each vault’s first deposit, and gross leverage per vault as stated arithmetic (notional ÷ equity)',
    ],
  },
  {
    version: '1.4.0',
    date: '2026-12-05',
    changes: [
      'Added Euler v2: lending vaults (EVK) on Ethereum, Arbitrum and Monad that Euler lists for lending (not deprecated, not hidden) with at least $100K supplied, from Euler’s public Data API V3. Net APY is the current supply rate from the vault’s interest rate model, not a trailing average; live lend-side token rewards and the deposit asset’s own yield are added as Euler states them, points are listed and never added. Collateral-only vaults (no borrowing configured, no interest) are counted apart and not listed',
    ],
  },
  {
    version: '1.3.0',
    date: '2026-12-05',
    changes: [
      'Added Atoma: its two USDC vaults on Arbitrum (Atoma Index, Atoma RWA), with TVL and share price read on-chain at one block and a 30-day share-price APY. Atoma’s own API is kept as a cross-check, and its points APR is listed at Atoma’s valuation, never added to a total',
      'Added Lagoon: vaults on the chains we index with at least $100K TVL, from Lagoon’s public app API. Net APY is Lagoon’s 30-day share-price performance compounded to a year (over the vault’s age when younger than 30 days); native yield of the deposit asset is added, listed airdrops and points are not',
    ],
  },
  {
    version: '1.2.0',
    date: '2026-12-04',
    changes: [
      'Added Ink (chain 57073): Tydro, an Aave v3 market, with every reserve read on-chain (rates as ray converted to APY with per-second compounding, caps, risk parameters, Merkl incentive APR), and the Avant products savkBTC and avkBTCx with an on-chain 7-day share-price APY and Avant’s reported APY as a cross-check',
      'Added Morpho vaults (V1 and V2) whose curator Morpho marks as verified, with the realized APY after fees from the Morpho Read API',
      'Lending markets with under $10K supplied are listed apart and their rates are not shown in tables: on a few dollars one deposit sends utilization to 100% and the rate model to meaningless APYs',
      'Chart scales follow the bulk of the products; values beyond the scale sit on its edge, marked, with the exact figure on hover',
      'Reward campaigns from Merkl are now counted: for Morpho vaults the reward APR is added to the realized base APY (a vault with no live campaign counts 0), and a Midas product with a Merkl campaign shows it as an incentive. Accountable rewards that Merkl also lists are not added again',
      'Midas supply and net flows now come from stored end-of-day supply, with the same figures as the earlier per-request sum of mints and burns',
      'Tracked TVL over time gains a Midas plus Morpho view for the last 90 days; Morpho history is valued at the current asset price',
      'Public JSON API at /api/v1/vaults with the same fields as the CSV export, plus incentives',
    ],
  },
  {
    version: '1.1.0',
    date: '2026-12-04',
    changes: [
      'Added the 3-month T-bill benchmark and the spread against it',
      'Accountable products are now denominated by their asset (BTC, gold, and so on), not always USD',
    ],
  },
  { version: '1.0.0', date: '2026-12-04', changes: ['Initial definitions'] },
];

export type MetricGroup = 'size' | 'yield' | 'flows' | 'lending' | 'quality';

export const METRIC_GROUPS: { id: MetricGroup; label: string; blurb: string }[] = [
  { id: 'size', label: 'Size', blurb: 'How much value sits in a product, and how full it is.' },
  { id: 'yield', label: 'Yield', blurb: 'What a holder earns, and where the number comes from.' },
  {
    id: 'flows',
    label: 'Flows and holders',
    blurb: 'Who holds a product and how money moves in and out.',
  },
  {
    id: 'lending',
    label: 'Lending markets',
    blurb:
      'Morpho markets where tracked tokens can serve as collateral, and Tydro (Aave v3) reserves on Ink.',
  },
  {
    id: 'quality',
    label: 'Data quality',
    blurb: 'When a number is shown, and when we hold it back.',
  },
];

export type SourceKind =
  | 'on-chain'
  | 'accountable-api'
  | 'morpho-api'
  | 'merkl-api'
  | 'avant-api'
  | 'atoma-api'
  | 'lagoon-api'
  | 'euler-api'
  | 'kamino-api'
  | 'upshift-api'
  | 'nest-api'
  | 'ember-api'
  | 'wildcat-onchain'
  | 'treasury'
  | 'derived';

export const SOURCE_LABEL: Record<SourceKind, string> = {
  'on-chain': 'On-chain',
  'accountable-api': 'Accountable API',
  'morpho-api': 'Morpho API',
  'merkl-api': 'Merkl API',
  'avant-api': 'Avant API',
  'atoma-api': 'Atoma API',
  'lagoon-api': 'Lagoon API',
  'euler-api': 'Euler API',
  'kamino-api': 'Kamino API',
  'upshift-api': 'Upshift API',
  'nest-api': 'Nest API',
  'ember-api': 'Ember API',
  'wildcat-onchain': 'Wildcat contracts',
  treasury: 'U.S. Treasury',
  derived: 'Derived',
};

export interface MetricSource {
  kind: SourceKind;
  /** Who it applies to, for example "Midas" or "Accountable". */
  scope: string;
  /** What we take from that source. */
  detail: string;
}

export interface MetricDef {
  group: MetricGroup;
  /** Sentence case. */
  label: string;
  /** One sentence. */
  definition: string;
  /** Plain text. */
  formula: string;
  unit: string;
  /** Averaging or look-back window, when there is one. */
  window?: string;
  sources: MetricSource[];
  caveats: string[];
}

const defs = {
  tvl: {
    group: 'size',
    label: 'TVL',
    definition: 'The USD value of the tokens held by depositors in one product.',
    formula:
      'Midas: sum over chains of (tokens minted − tokens burned) × latest NAV × USD price of the quote unit.\nAccountable: tvl_in_usd as reported.\nMorpho market: total supplied assets × loan token USD price.\nAvant: assets in avkBTC (savkBTC totalAssets; avkBTCx supply × price feed) × the Tydro oracle price of kBTC, read on-chain.\nMorpho vault: totalAssets read on-chain × the asset’s USD price (TVL in USD from the Morpho API for a vault not yet read on-chain).\nAtoma: vault totalAssets (USDC) read on-chain, counted at $1.\nLagoon: totalAssetsUsd as reported.\nEuler: totalSupplyUsd as reported, (cash + total borrows) × asset price.\nKamino: tokens lent (each reserve’s cTokens at its exchange rate) plus tokens held, read from the vault account on Solana, × the oracle price stored on a Kamino Lend reserve of the same token.\nUpshift: totalAssets read from the vault contract × the asset’s USD price for a vault on Ethereum or Monad; tvl as reported, in USD, elsewhere.\nNest: tvl as reported, in USD; shares one listed Nest vault holds in another are counted once.\nEmber: total assets read from the vault contract × the asset’s USD price for a vault only on Ethereum or Monad; deposits in USD as reported, over all chains, otherwise; deposits that sit in another Ember vault are counted once.\nPareto: getContractValue() × the USD price of the deposit asset, per vault.\nWildcat: lender supply (totalSupply, the debt owed to lenders) read on-chain × the asset’s USD price; the reserves a market holds are not added.\nConcrete: totalAssets of each vault read on-chain × the USD price of its deposit asset (Chainlink USDC/USD, USDT/USD and BTC/USD, CoinGecko for USD1, the Aave v3 oracle for weETH and wstETH); vaults whose asset has no price are left out of USD totals.\nSky, Ethena, Spark, Maple, Fluid, Circle, Centrifuge and Curvance: share supply × share price × USD price of the deposit asset, read on-chain; shares of one held by another listed one are counted once.\nTydro reserve: aToken supply × Aave oracle price (shown as supplied, not as product TVL).\nBlockhouse: the Bedrock vault the same way as Pareto; its Senior and Junior tranches (NAV in USDC × the Chainlink USDC/USD price) hold only Bedrock shares and are left out of totals.',
    unit: 'USD',
    sources: [
      {
        kind: 'on-chain',
        scope: 'Midas',
        detail:
          'Token supply from Transfer events to and from the zero address, stored as end-of-UTC-day supply, NAV from the product feed (AnswerUpdated), USD price of the quote unit (USD, BTC, ETH, gold or EUR) from the latest Chainlink snapshot.',
      },
      {
        kind: 'accountable-api',
        scope: 'Accountable',
        detail: 'tvl_in_usd from the hourly API snapshot.',
      },
      {
        kind: 'morpho-api',
        scope: 'Morpho markets',
        detail: 'Total supply assets and the loan token price from the Morpho Read API.',
      },
      {
        kind: 'morpho-api',
        scope: 'Morpho vaults',
        detail:
          'The asset’s USD price from the Morpho API snapshot (or a CoinGecko or Chainlink price when the API has none, dated by its own time); vault TVL in USD from the API for a vault not yet read on-chain.',
      },
      {
        kind: 'on-chain',
        scope: 'Morpho vaults',
        detail:
          'totalAssets, share price and allocations read from the vault contract by our indexer. The TVL is dated by the older of that read and the USD price.',
      },
      {
        kind: 'on-chain',
        scope: 'Avant on Ink',
        detail:
          'savkBTC totalAssets and avkBTCx supply × lastPrice at one block, valued at the Tydro (Aave) oracle price of kBTC. avkBTC is treated as 1:1 with kBTC, a documented assumption.',
      },
      {
        kind: 'on-chain',
        scope: 'Tydro (Ink)',
        detail:
          'Per reserve: aToken total supply and variable debt from PoolDataProvider at one block, priced with the Aave oracle (AaveOracle.getAssetPrice, 8 decimals USD).',
      },
      {
        kind: 'on-chain',
        scope: 'Atoma on Arbitrum',
        detail:
          'totalAssets() of each vault at one block. The figure is the NAV Atoma’s operator last posted on-chain (updateTotalAssets), so it is the issuer’s valuation of positions held on perp venues.',
      },
      {
        kind: 'lagoon-api',
        scope: 'Lagoon',
        detail: 'state.totalAssetsUsd from the hourly snapshot of app.lagoon.finance/api/vault.',
      },
      {
        kind: 'on-chain',
        scope: 'Euler',
        detail:
          'totalAssets() of each vault (cash plus total borrows), read hourly at one block, times the price of one asset from the vault’s own oracle router (getQuote into its unit of account; an ETH, BTC or EUR unit converted with Chainlink). When the oracle gives no quote: Chainlink’s price of the asset, else CoinGecko’s, named on the vault page.',
      },
      {
        kind: 'on-chain',
        scope: 'Kamino',
        detail:
          'Read hourly on Solana: the vault account’s tokens held plus the cTokens it holds in each Kamino Lend reserve at that reserve’s exchange rate (interest since the reserve’s last refresh added), fees not yet charged included, × the oracle price stored on the Kamino Lend reserve of the same token that refreshed it last. Kamino API figures before the move to chain reads (December 2026).',
      },
      {
        kind: 'upshift-api',
        scope: 'Upshift',
        detail:
          'tvl from the hourly snapshot of api.upshift.finance/v1/tokenized_vaults (equal to latest_reported_tvl, USD), with freshness.apy_computed_at as the time Upshift last recomputed it. Wrapper vaults over another vault are left out so a deposit is counted once.',
      },
      {
        kind: 'on-chain',
        scope: 'Nest (Plume), hub vaults',
        detail:
          'NestHubAccountant on Plume: totalSharesLastUpdate (the share count across all chains Nest’s updater posts with each rate) × getRate, in USD at the base asset’s Chainlink USDC price, every 6 hours. Where a vault holds shares of another listed Nest vault (positions endpoint), totals leave those dollars out so they are counted once.',
      },
      {
        kind: 'nest-api',
        scope: 'Nest (Plume), boring vaults',
        detail:
          'tvl per vault from api.nest.credit/v1/vaults/tvl (USD, one reading per UTC day), every 6 hours. Bridging burns shares on Plume and mints them on the other chain, so Plume’s totalSupply leaves bridged shares out, and most of those chains are not read. Held Nest vaults are left out as for hub vaults.',
      },
      {
        kind: 'on-chain',
        scope: 'Concrete',
        detail:
          'totalAssets() of each vault in its deposit asset, read on-chain every hour, × the USD price of the asset (Chainlink USDC/USD and USDT/USD, BTC/USD for the WBTC vault, CoinGecko for USD1, the Aave v3 oracle on Ethereum for weETH and wstETH). No price source here for BTCcx, WLFIcx, thBILL or CT.',
      },
      {
        kind: 'ember-api',
        scope: 'Ember',
        detail:
          'totalDepositsInUsdE9 per vault from vaults.api.prod.ember.so/api/v2/vaults, every 6 hours. The amount a vault keeps in other Ember vaults comes from its capital report (poc endpoint).',
      },
      {
        kind: 'on-chain',
        scope: 'Wildcat',
        detail:
          'totalSupply of each market contract (listed in the ArchController on Ethereum and Plasma), read at one block every hour, × the asset’s USD price (Chainlink on Ethereum for ETH, BTC, EUR, SOL and USDE; USDC, USDT and USDT0 at $1).',
      },
      {
        kind: 'on-chain',
        scope: 'Sky, Ethena, Spark, Maple, Fluid, Circle, Centrifuge and Curvance’s Earn vault',
        detail:
          'totalSupply and convertToAssets of one share, read on-chain at one block every hour (USYC: its price oracle; Centrifuge funds: the fund’s vault contract), × the deposit asset’s USD price (Chainlink, else our stored fallback price).',
      },
      {
        kind: 'on-chain',
        scope: 'Pareto',
        detail:
          'getContractValue() of each vault in its deposit asset, read on-chain at one block every hour, × the Chainlink USD price of the asset (USDC/USD; BTC/USD for the WBTC vault, the BTC reference price rather than WBTC’s own market).',
      },
      {
        kind: 'on-chain',
        scope: 'Blockhouse',
        detail:
          'getContractValue() of the Bedrock vault in USDC, and totalAssets().nav of each Royco tranche in USDC, read on-chain at one block every hour, × the Chainlink USDC/USD price. The tranches hold only Bedrock shares, so totals count the Bedrock vault alone.',
      },
    ],
    caveats: [
      'Atoma and Lagoon TVL rest on NAVs the vault operator or curator posts. We do not revalue the positions behind them.',
      'Midas TVL is hidden until the product has finished its backfill, and when no price exists for its quote unit.',
      'Each chain is counted separately. We do not yet net out bridged supply.',
      'Accountable TVL is the API figure. We do not recompute it from chain data.',
    ],
  },
  'tracked-tvl': {
    group: 'size',
    label: 'Tracked TVL',
    definition:
      'The sum of TVL across every vault and tokenized product whose TVL we can currently measure. Lending-market supply (Tydro) is not included: see Lending market supply.',
    formula:
      'Sum of TVL over products where TVL is known. Unknown TVL is left out, not set to zero. Avant products are counted once, as products. Shares one listed vault holds in another listed vault (a Nest or Ember vault holding another vault of the same provider) are counted once, in the vault that holds the assets.',
    unit: 'USD',
    sources: [
      {
        kind: 'derived',
        scope: 'All products',
        detail: 'Sum of the per-product TVL values above.',
      },
      {
        kind: 'derived',
        scope: 'History chart',
        detail:
          'Midas: daily supply × NAV. Morpho: vault total assets (monthly since launch, weekly for a year, daily for 90 days) at the asset’s current USD price. Accountable: share supply × share price from daily samples, at the asset’s current USD price. Avant: savkBTC and avkBTCx supply × current share price × the daily kBTC oracle price. Tydro lending supply is shown as its own band, apart from this total.',
      },
    ],
    caveats: [
      'History for Morpho, Accountable and Avant uses the current asset or share price, so past days ignore later price moves of non-USD assets. The chart’s Accountable figure is share supply × share price and can differ a little from the API TVL used in the headline.',
      'Not the size of the market. It covers the products in our registry, and only those we can measure.',
      'The Overview says how many products are not yet measured. Midas products count once their backfill completes. A Midas product whose price feed changes scale by a power of ten has no usable NAV, so it has no TVL.',
      'The total includes products below the listing floor of $100K. The Overview shows them as their own row, so every breakdown adds up to the total.',
      'Dated by its oldest input: a total is only as fresh as the oldest number in it.',
    ],
  },
  'lending-supply': {
    group: 'size',
    label: 'Lending market supply',
    definition:
      'The total supplied to the Tydro lending market on Ink, across all reserves. It is lending supply, not the TVL of a product, so it is never added to vault TVL.',
    formula:
      'Sum over reserves of aToken supply × Aave oracle price, from the latest aave:markets snapshot.',
    unit: 'USD',
    sources: [
      {
        kind: 'on-chain',
        scope: 'Tydro supplied',
        detail:
          'Market total from the latest aave:markets snapshot: aToken supply × Aave oracle price, summed over reserves.',
      },
    ],
    caveats: ['Reserve prices are the Aave oracle prices at the snapshot, not market prices.'],
  },
  'listed-products': {
    group: 'size',
    label: 'Vaults & products listed',
    definition:
      'The number of tracked products that appear in tables: unknown TVL, or measured TVL of at least $100,000.',
    formula: 'Count of products where TVL is unknown or TVL ≥ $100,000.',
    unit: 'count',
    sources: [{ kind: 'derived', scope: 'All products', detail: 'Count over the registry.' }],
    caveats: [
      'Products with unknown TVL stay listed so they are not silently hidden.',
      'The $100K floor is a display rule. It does not change any product’s own numbers.',
    ],
  },
  'capacity-used': {
    group: 'size',
    label: 'Capacity used',
    definition: 'The share of a vault’s published deposit cap that is already filled.',
    formula: 'TVL in the vault’s asset units ÷ capacity in the same units.',
    unit: 'percent',
    sources: [
      {
        kind: 'accountable-api',
        scope: 'Accountable',
        detail: 'Both tvl and capacity from the hourly API snapshot.',
      },
    ],
    caveats: [
      'Only Accountable vaults publish a cap. Midas products show a dash.',
      'Shown only when the API reports both a capacity and a TVL.',
    ],
  },
  'share-price': {
    group: 'size',
    label: 'Share price / NAV',
    definition: 'The value of one token or share, in the unit the product is quoted in.',
    formula:
      'Midas: the last AnswerUpdated value of each UTC day ÷ 10^8.\nAccountable: the last convertToAssets reading of each UTC day, in asset units. Where we hold no reading: for each UTC day with deposits or withdrawals, sum of assets ÷ sum of shares across those events.\nWildcat: the market’s scale factor, read on-chain; it is the share price of its rebasing token and only grows. One point per UTC day, kept from our own hourly reads (no history before we started).\nMorpho, Atoma, Avant, Lagoon, Euler, Kamino, Upshift, Nest, Ember, Pareto, Concrete and the savings tokens read on-chain (Sky, Ethena, Spark, Maple, Fluid, Circle, Centrifuge): the share price each source gives (see Sources), one point per UTC day.',
    unit: 'quote unit per token',
    window: 'One point per UTC day',
    sources: [
      {
        kind: 'on-chain',
        scope: 'Midas',
        detail: 'NAV feed events (AnswerUpdated).',
      },
      {
        kind: 'on-chain',
        scope: 'Accountable',
        detail:
          'convertToAssets of the share token, read by our indexer every hour (the last reading of each day is kept); Deposit and Withdraw events where there is no reading.',
      },
      {
        kind: 'on-chain',
        scope: 'Morpho, Atoma and Avant',
        detail:
          'Share price read from the vault contract (Morpho: convertToAssets; Atoma: the NAV its operator posts; Avant: convertToAssets or PriceStorage).',
      },
      {
        kind: 'on-chain',
        scope: 'Euler, Lagoon and Upshift',
        detail:
          'convertToAssets of one whole share, read by our indexer at the last block before 00:00 UTC each day. This series gives the 30-day APY of a vault whose provider states no 30-day window of its own.',
      },
      {
        kind: 'on-chain',
        scope: 'Euler',
        detail:
          'The same daily convertToAssets series draws the vault page chart; the latest point is the hourly read.',
      },
      {
        kind: 'upshift-api',
        scope: 'Upshift',
        detail: 'Share price as the Upshift API states it, for the vault page chart.',
      },
      {
        kind: 'lagoon-api',
        scope: 'Lagoon',
        detail: 'pricePerShare, one stored snapshot per day.',
      },
      {
        kind: 'on-chain',
        scope: 'Kamino',
        detail:
          'Tokens one share redeems for: (vault AUM − fees not yet charged) ÷ shares the program counts, read on Solana, the first read of each UTC day. Days before the move to chain reads in December 2026 (and a newly listed vault’s first 90 days) are the points Kamino’s API reported; public Solana RPCs serve no past account state to rebuild them.',
      },
      {
        kind: 'nest-api',
        scope: 'Nest (Plume)',
        detail: 'Daily share price on Plume (USD per share).',
      },
      {
        kind: 'on-chain',
        scope: 'Concrete',
        detail:
          'convertToAssets of one share at the last block before 00:00 UTC each day, in the deposit asset. Stable has no archive node: its days are recorded from our first read.',
      },
      {
        kind: 'ember-api',
        scope: 'Ember',
        detail: 'Daily share price in the deposit coin.',
      },
      {
        kind: 'on-chain',
        scope: 'Wildcat',
        detail: 'The market’s scale factor, one reading per UTC day from our own hourly reads.',
      },
      {
        kind: 'on-chain',
        scope: 'Sky, Ethena, Spark, Maple, Fluid, Circle and Centrifuge',
        detail:
          'Share price from the contract at the last block before 00:00 UTC each day, in the deposit asset.',
      },
      {
        kind: 'on-chain',
        scope: 'Pareto',
        detail:
          'tranchePrice of the AA token at the last block before 00:00 UTC each day, in the deposit asset. It moves when the vault accounts (an epoch stop, a deposit or a request), not daily.',
      },
      {
        kind: 'on-chain',
        scope: 'Blockhouse',
        detail:
          'tranchePrice of the Bedrock vault’s AA token, and convertToAssets(1e18).nav of each Royco tranche (USDC per tranche token), at the last block before 00:00 UTC each day.',
      },
    ],
    caveats: [
      'Midas NAV is the price the issuer’s feed publishes. We do not verify it against the underlying assets.',
      'Where an Accountable share price comes from deposit and withdrawal events, it exists only on days with one. Other days are gaps, not interpolated.',
      'Shown only after the product’s backfill completes.',
    ],
  },
  'house-apy': {
    group: 'yield',
    label: '30-day APY',
    definition:
      'What a holder earned over about the last 30 days, from the product’s own share price or NAV: the realised change, compounded to a year, after the fees taken in that price, rewards not included. One method for every product, so it is the figure rankings and medians use.',
    formula: `APY = (price at the end ÷ price at the start) ^ (365 ÷ days between the two) − 1.\nThe window counts only when 27 to 33 days lie between the two readings and the newer one is at most 7 days old.\nThe start is the latest daily reading on or before 30 days before the end, at most ${DEFAULT_TOLERANCE_DAYS} days earlier.`,
    unit: 'percent per year',
    window: '27 to 33 days, ending at most 7 days ago',
    sources: [
      {
        kind: 'on-chain',
        scope: 'Midas, Morpho, Atoma, Accountable, Euler and Upshift',
        detail:
          'Midas: the NAV feed (AnswerUpdated). Morpho, Atoma: the share price read from the vault. Accountable: daily convertToAssets readings. Euler and Upshift: convertToAssets read daily at 00:00 UTC, where we hold 30 days of it.',
      },
      {
        kind: 'lagoon-api',
        scope: 'Lagoon',
        detail: 'Lagoon’s 30-day share-price performance, compounded by us.',
      },
      {
        kind: 'on-chain',
        scope: 'Kamino',
        detail:
          'Growth of the tokens one share redeems for, from the daily series read on Solana (Kamino API points for days before the move to chain reads in December 2026).',
      },
      {
        kind: 'nest-api',
        scope: 'Nest (Plume)',
        detail: 'Daily share price on Plume, compounded by us.',
      },
      {
        kind: 'on-chain',
        scope: 'Concrete',
        detail:
          'convertToAssets of one share at the last block before 00:00 UTC each day (our own 30-day growth, compounded).',
      },
      {
        kind: 'ember-api',
        scope: 'Ember',
        detail: 'Daily share price in the deposit coin, compounded by us.',
      },
      {
        kind: 'on-chain',
        scope: 'Wildcat',
        detail: 'The market’s scale factor, compounded by us.',
      },
      {
        kind: 'on-chain',
        scope: 'Sky, Ethena, Spark, Maple, Fluid, Circle and Centrifuge',
        detail:
          'Share price from the contract at the last block before 00:00 UTC each day, compounded by us.',
      },
    ],
    caveats: [
      'A product without a share price or NAV series we can measure has no 30-day APY. Its provider’s figure is shown apart, labelled with how it is measured, and it is left out of rankings and medians.',
      'Backward-looking: it says what holders earned, not what they will earn.',
      'Fees charged on entry or exit, outside the share price, are not in it. Rewards and points are shown apart.',
      `A product whose latest price is more than ${pctText(NAV_HIGH_MIN_BELOW)} below its ${NAV_HIGH_WINDOW_DAYS}-day high is left out of rankings by APY (see APY flags).`,
    ],
  },
  'net-apy': {
    group: 'yield',
    label: 'Net APY',
    definition:
      'The annualised yield after fees as each source defines it, without rewards except where the source counts them itself (Accountable). Shown as the provider’s figure; rankings use the 30-day APY instead.',
    formula:
      'Midas: (latest NAV ÷ NAV about 30 days earlier) ^ (365 ÷ days between the two) − 1. No figure when the newest NAV update is more than 30 days old.\nAccountable: net_apy ÷ 100, as reported.\nMorpho vault: realised 30-day change of the share price read on-chain (7 days when there is no 30-day reading); the Morpho API’s 30-day average for a vault not yet read on-chain.\nAvant: the 7-day share-price APY.\nAtoma: the 30-day on-chain share-price APY (see APY, 30d share price).\nLagoon: (1 + 30-day performance rate) ^ (365 ÷ window days) − 1.\nEuler: current supply APY from the interest rate model.\nKamino: (tokens per share today ÷ tokens per share about 30 days earlier) ^ (365 ÷ days between the two) − 1, tokens per share read on Solana once a day (Kamino API points before the move to chain reads in December 2026); without that history, Kamino’s own 30-day APY less the rewards it states, not below 0.\nUpshift: (share price today ÷ share price at the start of its default window, 7 or 30 days) ^ (365 ÷ days between the two) − 1, from the share price read on-chain at each UTC day close for a vault on Ethereum or Monad; Upshift’s realised APY over that window elsewhere.\nNest: (share price today ÷ share price about 30 days earlier) ^ (365 ÷ days between the two) − 1.\nEmber: the same, from the daily share price in the deposit coin. No figure when the price has not changed within the 30 days.\nPareto: the same, from the daily price of the AA token, which moves at epoch stops; no figure when it did not move within the 30 days.\nConcrete: the same, from convertToAssets read at the last block of each UTC day. No figure when the price has not changed within the 30 days, or when fewer than 30 days are stored.\nWildcat: the borrower’s stated annual rate, converted with per-second compounding, while the market is open and not delinquent (see APY, Wildcat borrower rate). The realised 30-day change of the scale factor once we hold about 30 days of readings.\nSky, Ethena, Spark, Maple, Fluid, Circle and Centrifuge: the same, from the share price read on-chain. Fluid pays any reward programme into that price, so it is included there.\nThe total in the yield breakdown adds rewards on top: see Incentives.\nBlockhouse: the same, from the Bedrock vault’s AA token price and each Royco tranche’s USDC NAV per token (convertToAssets).',
    unit: 'percent per year',
    window:
      'Midas: about 30 days. Accountable: set by Accountable. Morpho: 30 days (7 without a 30-day reading). Avant: 7 days. Atoma: 30 days. Lagoon: 30 days, or the vault’s age when younger (at least 7 days). Euler: none, the rate at the hourly snapshot. Kamino: 30 days of daily points (at least 7). Upshift: 7 or 30 days, as Upshift sets it. Nest and Ember: 30 days. Pareto: 30 days. Blockhouse: 30 days. Wildcat: none for the stated rate; 30 days for the realised one. Concrete: 30 days. Sky, Ethena, Spark, Maple, Fluid, Circle and Centrifuge: 30 days.',
    sources: [
      {
        kind: 'derived',
        scope: 'Midas',
        detail: `From on-chain NAV. The earlier point is the latest daily NAV on or before 30 days ago, at most ${DEFAULT_TOLERANCE_DAYS} days earlier; without one, no figure. A NAV series that was re-based (a step of more than 50% in a day) is measured from the re-base on.`,
      },
      {
        kind: 'accountable-api',
        scope: 'Accountable',
        detail:
          'net_apy from the hourly snapshot. In our checks it is after the performance fee and after the incentives it counts.',
      },
      {
        kind: 'on-chain',
        scope: 'Morpho vaults',
        detail:
          'The vault’s share price read on-chain: the stored daily history plus the latest read. After the curator fee, which is taken in the share price.',
      },
      {
        kind: 'morpho-api',
        scope: 'Morpho vaults',
        detail: 'Realised 30-day net APY, for a vault our indexer has not read on-chain yet.',
      },
      {
        kind: 'on-chain',
        scope: 'Avant on Ink',
        detail: 'The 7-day share-price APY (see APY, 7d share price).',
      },
      {
        kind: 'on-chain',
        scope: 'Atoma on Arbitrum',
        detail: 'The 30-day share-price APY (see APY, 30d share price).',
      },
      {
        kind: 'lagoon-api',
        scope: 'Lagoon',
        detail:
          'monthlyPerformanceRate (share-price change over 30 days, percent) from app.lagoon.finance/api/vault, compounded by us. Lagoon’s own linearNetApr is kept as a cross-check. No APY when Lagoon disables annualization for the vault.',
      },
      {
        kind: 'on-chain',
        scope: 'Euler',
        detail:
          'The supply rate computed from the vault contract read hourly (interestRate, interestFee, cash, totalBorrows): the rate the interest rate model pays at current utilization, after the interest fee, without rewards.',
      },
      {
        kind: 'on-chain',
        scope: 'Kamino',
        detail:
          'Daily tokens per share read on Solana (our own 30-day growth); before the move to chain reads in December 2026, the daily points of /kvaults/{address}/metrics/history.',
      },
      {
        kind: 'kamino-api',
        scope: 'Kamino',
        detail:
          'apy30d and apyIncentives from /kvaults/{address}/metrics for the fallback when fewer than 7 days are stored; the farm reward APY taken off it is our read of the farm account on Solana (apyFarmRewards where that cannot be valued).',
      },
      {
        kind: 'upshift-api',
        scope: 'Upshift',
        detail:
          'historical_compound_apy (historical_apy where it is missing) over default_apy_horizon days from api.upshift.finance/v1/tokenized_vaults.',
      },
      {
        kind: 'on-chain',
        scope: 'Nest (Plume)',
        detail:
          'Daily share price on Plume: the accountant’s rate in effect at the end of each UTC day, rebuilt from its ExchangeRateUpdated events over the last 120 days (our own 30-day growth, compounded). Days before that window, or for an accountant that cannot be read, are Nest’s API figures (api.nest.credit/v1/vaults/{slug}/price-history), and the APY is tagged nest-api while its window uses them. Nest’s navApy and compositionApy are kept as a cross-check.',
      },
      {
        kind: 'on-chain',
        scope: 'Wildcat',
        detail:
          'annualInterestBips from each market’s currentState(), the rate the borrower set, at the hourly read.',
      },
      {
        kind: 'on-chain',
        scope: 'Concrete',
        detail:
          'convertToAssets of one share at the last block before 00:00 UTC each day (our own 30-day growth, compounded). The vault’s share price follows the value its strategies report, so it moves in steps; no rate is stated by the contracts.',
      },
      {
        kind: 'ember-api',
        scope: 'Ember',
        detail:
          'Daily share price from the share-price-history endpoint of vaults.api.prod.ember.so/api/v2/vaults (our own 30-day growth, compounded). targetApyE9 is shown as a target; reportedApyE9 is before the performance fee and is not used.',
      },
      {
        kind: 'on-chain',
        scope: 'Sky, Ethena, Spark, Maple, Fluid, Circle and Centrifuge',
        detail:
          'Share price from the contract at the last block before 00:00 UTC each day (our own 30-day growth, compounded).',
      },
      {
        kind: 'on-chain',
        scope: 'Pareto',
        detail:
          'tranchePrice of the AA token at the last block before 00:00 UTC each day (our own 30-day growth, compounded). getApr, the rate set for the epoch, is shown as a stated rate and is not used.',
      },
      {
        kind: 'on-chain',
        scope: 'Blockhouse',
        detail:
          'The Bedrock vault’s tranchePrice and each Royco tranche’s NAV per token at the last block before 00:00 UTC each day (our own 30-day growth, compounded). Blockhouse’s stated APYs are not used.',
      },
    ],
    caveats: [
      'Sources measure it differently (a realised window, a rate paid right now, a figure as stated), so it is not compared across sources. Tables show it as Reported, with a badge saying how it is measured; rankings and medians use the 30-day APY.',
      'Backward-looking figures compound the change over their window. They are not a forecast.',
      'When the two readings are not exactly 30 days apart, the exponent uses the real gap.',
      'Rewards are never in net APY except in Accountable’s own figure; the total in the yield breakdown adds them.',
      'Midas net APY is hidden until the backfill completes.',
    ],
  },
  'median-net-apy': {
    group: 'yield',
    label: 'Median 30-day APY',
    definition:
      'The middle 30-day APY (realised change of the product’s own share price or NAV over about 30 days, after fees, rewards not included) among listed products with a measured TVL and one.',
    formula:
      'Median of the 30-day APY over products with TVL ≥ $100,000 that have one and are not excluded from rankings. For an even count, the mean of the two middle values.\nPer category: the same median within the category, drawn only for categories with at least 3 such products; Other, a mixed group, is never drawn.',
    unit: 'percent per year',
    sources: [{ kind: 'derived', scope: 'All products', detail: 'Median over the product list.' }],
    caveats: [
      'Products with only a provider-reported figure (a spot rate, a 7-day window, as stated) are left out.',
      'Unweighted. A $200K product counts as much as a $200M one.',
      'The Overview shows how many products went into the median, and dates it by the oldest window end behind it.',
      'The public API’s overview medianApy is still the median of net APY as each source reports it.',
    ],
  },
  'base-yield': {
    group: 'yield',
    label: 'Base yield',
    definition: 'The part of net APY that does not come from incentives.',
    formula:
      'Accountable: net APY − incentives counted in it, shown only when quoted rate × (1 − performance fee) + counted incentives reproduces net APY.\nEvery other source: base = net APY, which never includes rewards (Midas: the 30-day NAV change; Morpho: the realised share-price APY after fees; Avant: the 7-day share-price APY).',
    unit: 'percent per year',
    sources: [
      {
        kind: 'derived',
        scope: 'Accountable',
        detail: 'From apy, performance_fee, net_apy and the boost fields of the API snapshot.',
      },
      { kind: 'derived', scope: 'Midas', detail: 'The 30-day NAV change.' },
      { kind: 'morpho-api', scope: 'Morpho vaults', detail: 'Realized 30-day APY after fees.' },
      { kind: 'on-chain', scope: 'Avant on Ink', detail: 'The 7-day share-price APY.' },
    ],
    caveats: [
      'When net APY is NAV-derived or manager-set and does not reproduce, the split cannot be proven. We then show the total and mark the split as unknown, not a guess.',
      'For a Midas product without a Merkl campaign the base is not a total, because other incentives are not tracked.',
    ],
  },
  incentives: {
    group: 'yield',
    label: 'Incentives',
    definition:
      'Extra APY-equivalent from points programmes or token rewards, listed separately from base yield.',
    formula:
      'Accountable: each boost as reported, percent ÷ 100. Counted in net APY: points always; token rewards only when the vault includes rewards and the token is not excluded.\nMerkl: the live reward APR of the campaigns on the token or vault address, percent ÷ 100, summed over campaigns. Simple interest, not compounded.',
    unit: 'percent per year',
    sources: [
      {
        kind: 'accountable-api',
        scope: 'Accountable',
        detail:
          'Points boosts (all_points_apy_boost) and token boosts (rewards_apy_boost), for example rewards distributed through Merkl.',
      },
      {
        kind: 'merkl-api',
        scope: 'Morpho, Midas and Avant',
        detail:
          'Reward APR (apr, not nativeApr) of the live campaigns whose identifier is the vault or token address. Refreshed hourly; used only while the snapshot is under 3 hours old.',
      },
      {
        kind: 'merkl-api',
        scope: 'Tydro (Ink)',
        detail:
          'Live campaigns of the tydro protocol on Ink, matched per reserve by the campaign token: the underlying or aToken for supply, the variable debt token for borrow. Token campaigns give an APR; points campaigns (reward token type PRETGE) give points a day.',
      },
    ],
    caveats: [
      'Points are an APY-equivalent estimate made by Accountable. Their value is not guaranteed.',
      'Token rewards not counted in net APY are listed and labelled as not included.',
      'Merkl rewards are an APR on the vault’s TVL at the time of the snapshot and change with it. Adding an APR to a realized APY is a simple sum.',
      'Morpho vaults: a vault with no live Merkl campaign counts 0. Campaigns that Merkl does not index, or paid off-platform, are not seen. When the Merkl snapshot is older than 3 hours the rewards are marked not tracked instead.',
      'Accountable rewards that Accountable already lists from Merkl are not added a second time.',
      'Midas: only a product with a Merkl campaign shows incentives. Other Midas programmes are not tracked, so for the rest the base is not a total.',
      'Tydro: reward APR is shown beside the reserve APY and never added into it.',
      'Points (Tydro, Avant) have no price, so they are shown as points a day and never as an APY in any total. See Implied points APY.',
    ],
  },
  'tbill-3m': {
    group: 'yield',
    label: '3-month T-bill',
    definition:
      'The U.S. Treasury 13-week bill rate, the risk-free yardstick a USD product has to beat.',
    formula:
      'Coupon-equivalent 13-week yield r as published (a simple rate, 365-day basis).\nAs APY, assuming the bill is rolled at the same rate: (1 + r × 91 ÷ 365) ^ (365 ÷ 91) − 1.',
    unit: 'percent per year',
    window: 'One business day. The rate is published the next business day.',
    sources: [
      {
        kind: 'treasury',
        scope: 'Benchmark',
        detail:
          'Daily Treasury Bill Rates, 13 weeks coupon equivalent (not the bank discount rate, which understates what a holder earns). Fetched into our own database; the newest fetch wins per date.',
      },
    ],
    caveats: [
      'The value is one business day old at best, and older over weekends and holidays.',
      'Rolling at a constant rate is an assumption. Real bills reprice at every auction.',
      'It is a pre-tax, pre-fee, no-credit-risk rate. It is a yardstick, not a recommendation.',
    ],
  },
  'spread-vs-tbill': {
    group: 'yield',
    label: 'Spread vs T-bill',
    definition:
      'How far a USD product’s base yield and total yield sit above or below the 3-month T-bill, in percentage points.',
    formula:
      'Base spread = base yield − T-bill APY.\nTotal spread = net APY − T-bill APY.\nClasses: base above (base spread ≥ 0); incentives carry (base below, total at or above, so incentives make the difference); below (total below too); split unknown (total compared, base unknown); not comparable.',
    unit: 'percentage points',
    sources: [
      {
        kind: 'derived',
        scope: 'USD products',
        detail: 'Base yield and net APY of the product against the 3-month T-bill as APY.',
      },
    ],
    caveats: [
      'Points are an Accountable dollar estimate, not cash. A product that beats T-bills only with points is marked as relying on them.',
      'Products earning in BTC, ETH, gold, EUR or another asset are not compared: a USD rate says nothing about them.',
      'A Midas total is measured only for products with a Merkl campaign. The others are classed on base yield alone.',
      'The T-bill rate is converted from a simple rate to an APY so both sides are compounding rates. Vault yields are used as each source defines them, and sources define them differently.',
      'A Midas product still backfilling has no APY yet. It is listed as waiting for data, not as below.',
    ],
  },
  'aave-reserve-apy': {
    group: 'lending',
    label: 'Reserve APY (Aave v3)',
    definition:
      'What a lender earns or a borrower pays on an Aave v3 reserve at its current utilization, excluding incentives.',
    formula:
      'The pool stores each rate as an annual rate in ray (1e27 = 100%).\nAPR = ray ÷ 1e27.\nAPY = (1 + APR ÷ 31,536,000)^31,536,000 − 1, which is per-second compounding.\nSupply uses liquidityRate, borrow uses variableBorrowRate.',
    unit: 'percent per year',
    sources: [
      {
        kind: 'on-chain',
        scope: 'Tydro (Ink)',
        detail:
          'PoolDataProvider.getReserveData at one block: liquidityRate and variableBorrowRate, plus supply, debt, caps and risk parameters. Prices from the Aave oracle.',
      },
      {
        kind: 'merkl-api',
        scope: 'Tydro (Ink)',
        detail: 'Live campaign APR per reserve, shown next to the APY, never added into it.',
      },
    ],
    caveats: [
      'Instantaneous at the snapshot block, not an average. The rate moves with every deposit, borrow and repayment.',
      'Variable rate only. Stable-rate borrowing does not exist on Aave v3.',
      'Merkl rewards are a simple APR and are listed apart from the APY.',
      'Reserves with under $10K supplied are listed apart and their rates are not shown.',
    ],
  },
  'avant-apy-7d': {
    group: 'yield',
    label: 'APY, 7d share price',
    definition:
      'The 7-day change of the product’s price against its underlying (avkBTC), compounded to a year. Measured on-chain, in BTC terms.',
    formula:
      'APY = (price now ÷ price 7 days ago)^(365 days ÷ window) − 1.\nsavkBTC (senior): price = ERC-4626 convertToAssets(1 share), read now and at the block closest to 7 days ago.\navkBTCx (junior): price = PriceStorage.lastPrice(), the latest price update at or before each time.',
    unit: 'percent per year',
    window: '7 days',
    sources: [
      {
        kind: 'on-chain',
        scope: 'Avant on Ink',
        detail: 'Share price of savkBTC and price feed of avkBTCx, read at one block.',
      },
    ],
    caveats: [
      'A 7-day window is short and noisy: a single price update moves it. The share-price change over the last 24 hours, the window Avant’s app shows, is read on-chain too and shown beside it, and the two can differ.',
      'Earned in BTC terms, not USD. These products are not compared with T-bills.',
      'No rewards or points are counted.',
    ],
  },
  'atoma-apy-30d': {
    group: 'yield',
    label: 'APY, 30d share price',
    definition:
      'The 30-day change of an Atoma vault’s share price in USDC, compounded to a year. Read on-chain, after the performance fee.',
    formula:
      'price = convertToAssets(10^18 share units) ÷ 10^12 (USDC per share), read now and at the block nearest 30 days earlier.\nAPY = (price now ÷ price then)^(365 days ÷ window) − 1, window from the two blocks’ timestamps.',
    unit: 'percent per year',
    window: '30 days (7 days shown beside it)',
    sources: [
      {
        kind: 'on-chain',
        scope: 'Atoma on Arbitrum',
        detail:
          'ERC-4626 views of the AtomaVault proxies at one block; the older reads on an archive endpoint. Share price moves when Atoma’s operator posts NAV (TotalAssetsUpdated).',
      },
      {
        kind: 'atoma-api',
        scope: 'Atoma',
        detail:
          'apr and points_apr from atoma.fi/api/vault/stats: shown as Atoma states them, as a cross-check. The apr window is not documented, so it is never used as the APY.',
      },
    ],
    caveats: [
      'The NAV is posted by Atoma’s operator within limits the contract enforces; it is not an independent valuation of the positions on the venues.',
      'The 0.5% withdrawal fee is charged at claim and is not in the share price.',
      'Venue points are valued by Atoma at its own USD-per-point figures. They are listed, never added to the total.',
    ],
  },
  'atoma-net-revenue-apr': {
    group: 'yield',
    label: 'Net revenue APR, Atoma stated',
    definition:
      'The trading return of an Atoma vault as Atoma’s API states it (apr in vault/stats). Its averaging window is not documented, so it sits beside our measured base APY and is never used as one.',
    formula:
      'As stated by Atoma; not recomputed.\nShown with the difference to our on-chain 30-day APY, in percentage points: on-chain APY − stated APR.',
    unit: 'percent per year',
    window: 'Not documented by Atoma',
    sources: [
      {
        kind: 'atoma-api',
        scope: 'Atoma',
        detail:
          'apr from atoma.fi/api/vault/stats, hourly. docs.atoma.fi does not define its window.',
      },
    ],
    caveats: [
      'APR is a simple rate, our APY is compounded: the two differ a little even over the same window.',
      'The difference to the on-chain figure can come from the window, the compounding, or the timing of NAV posts; we cannot tell which.',
    ],
  },
  'atoma-points-apy': {
    group: 'yield',
    label: 'Points APY, Atoma valuation',
    definition:
      'The value of the venue points a vault earns, as a yearly rate, at the USD-per-point figures Atoma assumes (points_apr in vault/stats). Points have no market price, so it is listed and never added to the total.',
    formula:
      'As stated by Atoma; not recomputed.\nPer venue: points × USD per point = value, from points_breakdown. The USD-per-point figures are Atoma’s assumptions, not prices.',
    unit: 'percent per year',
    window: 'Not documented by Atoma',
    sources: [
      {
        kind: 'atoma-api',
        scope: 'Atoma',
        detail:
          'points_apr, points_breakdown and total_points_value from atoma.fi/api/vault/stats, hourly.',
      },
    ],
    caveats: [
      'Atoma’s docs say 20% of venue points go to Atoma as a performance fee and the rest to depositors; whether the API figure is before or after that is not stated.',
      'Points are distributed by venues on their own terms and may be worth less, or nothing.',
    ],
  },
  'atoma-base-plus-points': {
    group: 'yield',
    label: 'Base plus points, Atoma valuation',
    definition:
      'Atoma’s own sum of net revenue and valued points (roi_with_points in vault/performance, or the two APRs added). It depends on Atoma’s points valuation, so it is not Bearing’s total.',
    formula:
      'Headline lines: net revenue APR + points APR, both as Atoma states them.\nChart: cumulative roi, points_roi and roi_with_points since the first day of Atoma’s daily series.',
    unit: 'percent per year, or cumulative percent',
    window: 'Not documented by Atoma',
    sources: [
      {
        kind: 'atoma-api',
        scope: 'Atoma',
        detail:
          'apr and points_apr from vault/stats; daily roi, points_roi and roi_with_points from vault/performance (range since the first deposit), hourly.',
      },
    ],
    caveats: [
      'Our net APY for these vaults stays the base only. This line is shown so the split is visible, not as a yield to expect.',
      'Cumulative points return is a valuation at the USD-per-point figures Atoma uses on each day.',
    ],
  },
  'atoma-gross-leverage': {
    group: 'quality',
    label: 'Gross leverage, notional over equity',
    definition:
      'Total notional of the vault’s perpetual positions divided by its equity on the venues, both from Atoma’s health endpoint. Arithmetic on Atoma’s figures: the positions are not independently verified.',
    formula:
      'Gross leverage = total_notional ÷ total_equity.\nMargin ratio per venue: as Atoma states it.',
    unit: 'multiple (x)',
    sources: [
      {
        kind: 'atoma-api',
        scope: 'Atoma',
        detail:
          'total_notional, total_equity and venues[].equity, margin_ratio from atoma.fi/api/vault/health, hourly.',
      },
    ],
    caveats: [
      'Positions are market-neutral by design per Atoma, so gross notional is not net exposure.',
      'Equity is on the venues; the vault’s idle USDC is separate.',
    ],
  },
  'lagoon-apy-30d': {
    group: 'yield',
    label: 'APY, Lagoon 30d performance',
    definition:
      'A Lagoon vault’s share-price change over the last 30 days as Lagoon reports it, compounded to a year by us.',
    formula:
      'APY = (1 + monthlyPerformanceRate ÷ 100)^(365 ÷ window) − 1.\nwindow = 30 days, or the vault’s age when younger. Under 7 days: no APY.\nTotal = APY + native yield of the deposit asset (APR) where Lagoon states one.',
    unit: 'percent per year',
    window: '30 days',
    sources: [
      {
        kind: 'lagoon-api',
        scope: 'Lagoon',
        detail:
          'monthlyPerformanceRate, pricePerShare, fees and monthlyApr (linearNetApr, nativeYields, airdrops, incentives) from app.lagoon.finance/api/vault, hourly.',
      },
    ],
    caveats: [
      'We do not recompute the share price from chain data; it is Lagoon’s figure for the NAV the curator last posted.',
      'Lagoon’s own APR is linear (not compounded) and can differ from ours.',
      'Airdrops and points Lagoon lists are its estimates of unpriced rewards: listed, never added.',
      'Directional vaults where Lagoon disables annualization show no APY.',
    ],
  },
  'wildcat-borrower-rate': {
    group: 'yield',
    label: 'APY, Wildcat borrower rate',
    definition:
      'The annual rate the borrower of a Wildcat market has set, as the market contract states it, converted to a yearly rate. It is stated by the borrower, not earned.',
    formula:
      'APY = (1 + APR ÷ seconds per year) ^ seconds per year − 1, with APR = annualInterestBips ÷ 10,000 from currentState().\nThe market compounds at every state update, so the APY is the yearly figure for a lender who stays.',
    unit: 'percent per year',
    window: 'None: the rate at the hourly read',
    sources: [
      {
        kind: 'on-chain',
        scope: 'Wildcat',
        detail:
          'annualInterestBips from each market’s currentState() on Ethereum and Plasma. Hourly.',
      },
    ],
    caveats: [
      'A stated rate, not a realised one. The borrower can change it, and lenders earn it only while the borrower pays.',
      'The borrower pays protocol fees on top; they do not reduce what lenders earn. When a market is delinquent past its grace period, the penalty rate is added to what lenders accrue.',
      'A closed or delinquent market shows no APY; its stated rate is listed in its terms.',
      'The realised figure is the change of the market’s scale factor. We show it once we hold about 30 days of readings.',
    ],
  },
  'wildcat-lender-supply': {
    group: 'size',
    label: 'Wildcat lender supply and reserves held',
    definition:
      'Lender supply is what the borrower owes lenders (the market token’s total supply). Reserves held are the assets the market contract holds. They are different things and are never added.',
    formula:
      'Lender supply = totalSupply, in asset units × the asset’s USD price. It includes withdrawals still waiting in the queue.\nReserves held = totalAssets, which includes withdrawals already paid into the contract and not yet claimed, and protocol fees not yet collected.',
    unit: 'USD',
    sources: [
      {
        kind: 'on-chain',
        scope: 'Wildcat',
        detail:
          'totalSupply, totalAssets and currentState() of each market, read at one block every hour.',
      },
    ],
    caveats: [
      'Wildcat markets are not fully reserved: the borrower holds the rest, with no collateral. Sources that count only the reserves a market holds show a far smaller figure.',
      'The figure in the headline is lender supply. Reserves held are shown beside it with their own name.',
    ],
  },
  'euler-supply-apy': {
    group: 'yield',
    label: 'APY, Euler supply rate',
    definition:
      'The supply rate an Euler lending vault pays at the moment of the snapshot, from its interest rate model at current utilization, after the interest fee.',
    formula:
      'Borrow APY = (1 + interestRate ÷ 10^27)^31,556,952 − 1: the per-second borrow rate the vault stores, compounded every second over 365.2425 days, as Euler computes it.\nAPY = borrow APY × utilization × (1 − interestFee ÷ 10,000), utilization = totalBorrows ÷ (cash + totalBorrows).\nTotal = APY + live lend-side token reward APR + intrinsic APY of the deposit asset, where Euler states them. Points are listed, never added.',
    unit: 'percent per year',
    window: 'None: the current rate, refreshed hourly',
    sources: [
      {
        kind: 'on-chain',
        scope: 'Euler',
        detail:
          'interestRate(), interestFee(), cash() and totalBorrows() of the vault, read hourly at one block per chain.',
      },
      {
        kind: 'euler-api',
        scope: 'Euler',
        detail:
          'Reward campaigns from /v3/apys/rewards (active euler_lend campaigns only) and the intrinsic APY of the deposit asset from /v3/apys/intrinsic, hourly. Snapshots before 2026-12-18 took supplyApy from /v3/evk/vaults.',
      },
    ],
    caveats: [
      'A spot rate, not a realised one: it moves with every deposit, borrow and repay, and can differ a lot from what a holder earned over the past month.',
      'At very high utilization the interest rate model can send the rate far above its usual level until borrowers repay.',
      'Reward and intrinsic APRs are Euler’s figures (simple, not compounded) added as a simple sum.',
    ],
  },
  'kamino-apy': {
    group: 'yield',
    label: 'APY, Kamino realised 30 days',
    definition:
      'What a holder of a Kamino Earn vault earned over about the last 30 days: the growth of the tokens one share redeems for, annualised and compounded. It is after the vault’s performance and management fees, because those are taken out of what shares are worth.',
    formula:
      'APY = (tokens per share today ÷ tokens per share ~30 days earlier) ^ (365 ÷ days between) − 1, from the stored daily series.\nTokens per share = (tokens held + Σ cTokens × reserve exchange rate − fees not yet charged) ÷ shares issued, read from the vault and reserve accounts on Solana.\nTotal = APY + the farm reward APY + the incentive APY Kamino’s API states now. Farm reward APY = Σ rewards (reward per second ÷ 10^decimals × seconds a year × reward token price) ÷ (shares staked in the farm × tokens per share × deposit token price), read from the farm account on Solana. Reserve-level rewards are not added again.',
    unit: 'percent per year',
    window:
      '30 days, needs at least 7 days of history; otherwise Kamino’s own 30-day APY less its stated rewards',
    sources: [
      {
        kind: 'on-chain',
        scope: 'Kamino',
        detail:
          'Tokens per share read hourly from the kvault VaultState account and the Kamino Lend reserves it lends into; the first read of each UTC day is added to the stored daily series. The farm reward APY from the vault’s FarmState account (Kamino farms program), its reward tokens priced at the oracle price stored on a Kamino Lend reserve of that token.',
      },
      {
        kind: 'kamino-api',
        scope: 'Kamino',
        detail:
          'Daily points before the move to chain reads in December 2026 and a newly listed vault’s first 90 days from /kvaults/{address}/metrics/history; apyIncentives and apy30d from /kvaults/{address}/metrics, and apyFarmRewards where the farm account cannot be valued (a reward token with no stored price, or a farm that issues per slot).',
      },
    ],
    caveats: [
      'For about 30 days after the move to chain reads, the start of the 30-day window is a point Kamino’s API reported, not our read. Where both were taken at the same moment they agreed within 0.1 basis point of tokens per share.',
      'A day the indexer did not read stays empty: there is no past account state to read it later.',
      'Kamino’s own 30-day figure (apy30d) can include farm rewards (seen on a vault whose apy30d was about 3 points above its share growth); we do not use it when share growth is available.',
      'Reward APYs are current rates, not a trailing average. Our farm figure matched Kamino’s apyFarmRewards within rounding when both were read at the same time (December 2026).',
    ],
  },
  'upshift-apy': {
    group: 'yield',
    label: 'APY, Upshift realised',
    definition:
      'The realised APY Upshift states for a vault over its default window, 7 or 30 days (30 days when it states none). Upshift derives it from the vault’s share price; its API does not say whether fees are deducted.',
    formula:
      'APY = historical_compound_apy[window], or historical_apy[window] when the compounded form is missing, as Upshift’s API states it.\nNo APY when all three windows (1, 7, 30 days) are exactly 0, or when the vault is younger than the window.',
    unit: 'percent per year',
    window: 'default_apy_horizon (7 or 30 days), 30 days when not stated',
    sources: [
      {
        kind: 'upshift-api',
        scope: 'Upshift',
        detail:
          'historical_apy, historical_compound_apy and default_apy_horizon from api.upshift.finance/v1/tokenized_vaults, hourly.',
      },
    ],
    caveats: [
      'reported_apy (a figure the vault’s operator enters, often months old) is shown as a cross-check and never used.',
      'Campaign APY is listed only on vaults Upshift flags as topping up to a target, as the gap to that target, and is never added.',
      'Points and token rewards Upshift lists have no APR, so they are shown and never added.',
      'The figure is Upshift’s, over a trailing window: it is not a forecast and can be negative.',
    ],
  },
  'implied-points-apy': {
    group: 'yield',
    label: 'Implied points APY',
    definition:
      'What a Merkl points campaign would be worth as an APY at an INK valuation the reader enters. Hypothetical, never part of any total.',
    formula:
      'INK price = FDV ÷ 1,000,000,000.\nAPR = (points a day ÷ eligible TVL) × INK price × 365, counting one point as one INK.\nAPY = (1 + APR ÷ 365)^365 − 1.',
    unit: 'percent per year',
    sources: [
      {
        kind: 'merkl-api',
        scope: 'Tydro and Avant',
        detail:
          'Points a day = campaign amount ÷ campaign days; eligible TVL = the TVL Merkl reports for the opportunity.',
      },
    ],
    caveats: [
      'Mirrors the calculator in the Tydro app. One point = one INK is that app’s assumption, not a published conversion we have verified.',
      'Tydro states points are discretionary and may carry eligibility requirements.',
      'Tydro takes points per $1,000 from its own backend, we derive it from Merkl’s TVL, so the two can differ slightly.',
      'Empty until the reader enters a valuation. We never pick one.',
    ],
  },
  'apy-7d': {
    group: 'yield',
    label: 'APY 7d, Accountable stated',
    definition: 'The 7-day APY as Accountable reports it.',
    formula: 'apy_7d ÷ 100.',
    unit: 'percent per year',
    window: '7 days',
    sources: [
      {
        kind: 'accountable-api',
        scope: 'Accountable',
        detail: 'apy_7d from the hourly snapshot.',
      },
    ],
    caveats: [
      'We do not recompute it. Accountable does not publish its method, so treat it as their number.',
      'Not available for Midas products.',
    ],
  },
  'apy-30d': {
    group: 'yield',
    label: 'APY 30d, Accountable stated',
    definition:
      'The 30-day APY as Accountable reports it. Not our 30-day APY, which we measure from the vault’s share price.',
    formula: 'apy_30d ÷ 100.',
    unit: 'percent per year',
    window: '30 days',
    sources: [
      {
        kind: 'accountable-api',
        scope: 'Accountable',
        detail: 'apy_30d from the hourly snapshot.',
      },
    ],
    caveats: [
      'We do not recompute it. It can differ from net APY, which has its own window and includes incentives.',
      'Shown for Accountable vaults only.',
    ],
  },
  'total-return': {
    group: 'yield',
    label: 'Total return',
    definition: 'The cumulative return Accountable reports for the vault (total_return_all).',
    formula: 'total_return_all ÷ 100.',
    unit: 'percent, cumulative',
    sources: [
      {
        kind: 'accountable-api',
        scope: 'Accountable',
        detail: 'total_return_all from the hourly snapshot.',
      },
    ],
    caveats: [
      'Not annualised. A young vault and an old one are not comparable on this number.',
      'Reported by Accountable. We have not recomputed it or checked its start date.',
    ],
  },
  'performance-fee': {
    group: 'yield',
    label: 'Performance fee',
    definition: 'The share of yield the vault manager keeps, as Accountable reports it.',
    formula: 'performance_fee ÷ 1,000,000.',
    unit: 'percent of yield',
    sources: [
      {
        kind: 'accountable-api',
        scope: 'Accountable',
        detail: 'performance_fee, reported in units of 1e-6.',
      },
    ],
    caveats: [
      'Midas shows no performance fee here. Its NAV is what the feed publishes.',
      'Other fees, such as redemption fees, are not part of this number.',
    ],
  },
  'net-flows-30d': {
    group: 'flows',
    label: 'Net flows, 30d',
    definition: 'Money that entered a product minus money that left it over the last 30 days.',
    formula:
      'Midas: sum over days of (tokens minted − tokens burned) × NAV × USD price.\nAccountable vault page: sum of deposit assets − withdrawal assets, in the vault’s asset.',
    unit: 'USD (Midas), vault asset (Accountable)',
    window: 'Last 30 days',
    sources: [
      {
        kind: 'on-chain',
        scope: 'Midas',
        detail:
          'Daily minted minus burned, from Transfer events to and from the zero address on the token contract.',
      },
      {
        kind: 'on-chain',
        scope: 'Accountable',
        detail: 'Deposit and Withdraw events of the shares contract.',
      },
    ],
    caveats: [
      'The Overview total adds Midas products only. Accountable flows are shown per vault, in the vault’s asset.',
      'Midas mints and burns include moves between chains if a bridge mints or burns the token.',
      'The Overview values each day at that day’s NAV. A vault page values the whole window at the latest NAV, so the two can differ slightly.',
      'Hidden until the backfill completes.',
    ],
  },
  holders: {
    group: 'flows',
    label: 'Holders',
    definition: 'The number of addresses with a positive token balance.',
    formula: 'Count of addresses where sum of received − sent tokens is above zero.',
    unit: 'addresses',
    sources: [
      {
        kind: 'on-chain',
        scope: 'All on-chain products',
        detail: 'Every Transfer event of the product’s token or shares contract.',
      },
    ],
    caveats: [
      'Addresses, not people. One investor can use many wallets, and a contract can hold for many investors.',
      'Balances are grouped by address across the product’s chains.',
      'Hidden until the backfill completes.',
    ],
  },
  'top-10-share': {
    group: 'flows',
    label: 'Top 10 holders',
    definition: 'The share of total supply held by the ten largest addresses.',
    formula: 'Sum of the ten largest balances ÷ sum of all positive balances.',
    unit: 'percent of supply',
    sources: [
      {
        kind: 'on-chain',
        scope: 'All on-chain products',
        detail: 'Balances rebuilt from Transfer events.',
      },
    ],
    caveats: [
      'Includes contract addresses such as vaults, bridges and lending markets, which may hold for many investors.',
      'Shows concentration of addresses, not of beneficial owners.',
      'Hidden until the backfill completes.',
    ],
  },
  lltv: {
    group: 'lending',
    label: 'LLTV',
    definition:
      'The loan-to-value ratio at which a position on this market can be liquidated, set when the market is created.',
    formula: 'lltv_wad ÷ 10^18.',
    unit: 'percent',
    sources: [{ kind: 'morpho-api', scope: 'Morpho', detail: 'Market config, lltv_wad.' }],
    caveats: ['It never changes for a given market. A new LLTV means a new market.'],
  },
  utilization: {
    group: 'lending',
    label: 'Utilization',
    definition: 'The share of supplied assets that is currently borrowed.',
    formula: 'total borrow assets ÷ total supply assets, capped at 100%.',
    unit: 'percent',
    sources: [
      {
        kind: 'morpho-api',
        scope: 'Morpho',
        detail: 'Market state, total_supply_assets and total_borrow_assets.',
      },
      {
        kind: 'on-chain',
        scope: 'Tydro (Ink)',
        detail:
          'Total variable debt ÷ total aToken supply from PoolDataProvider at one block. The optimal utilization comes from the reserve’s rate strategy contract.',
      },
    ],
    caveats: [
      'Empty when the market has no supply.',
      'State as of the API’s last indexed block, not live.',
    ],
  },
  'supply-apy': {
    group: 'lending',
    label: 'Supply APY',
    definition:
      'What a lender earns on this market at its current utilization, excluding incentives.',
    formula:
      'rate = borrow rate × utilization × (1 − fee), per second.\nAPY = exp(rate × 31,536,000) − 1.',
    unit: 'percent per year',
    sources: [
      {
        kind: 'derived',
        scope: 'Morpho',
        detail:
          'Computed from the market’s rate at target, utilization and fee, using the adaptive curve.',
      },
    ],
    caveats: [
      'Shown only for markets whose rate model we verified on-chain. Others show a dash.',
      'Instantaneous at the last indexed state, not an average over time. The history chart uses the API’s own averaged figures.',
      'Excludes any rewards paid on top.',
    ],
  },
  'borrow-apy': {
    group: 'lending',
    label: 'Borrow APY',
    definition: 'What a borrower pays on this market at its current utilization.',
    formula:
      'borrow rate = rate at target × (1 + k × error), per second.\nerror = (utilization − 90%) ÷ 90% below target, ÷ 10% above. k = 0.75 below target, 3 above.\nAPY = exp(rate × 31,536,000) − 1.',
    unit: 'percent per year',
    sources: [
      {
        kind: 'derived',
        scope: 'Morpho',
        detail:
          'Computed from the market’s rate at target and utilization with the AdaptiveCurveIRM.',
      },
    ],
    caveats: [
      'Shown only for markets whose rate model we verified on-chain.',
      'Instantaneous at the last indexed state. The rate at target drifts over time with utilization.',
      'Excludes any rewards paid to borrowers.',
    ],
  },
  'rate-at-target': {
    group: 'lending',
    label: 'Rate at target',
    definition: 'The borrow APY the market would charge at 90% utilization.',
    formula: 'APY = exp(rate_at_target_per_second × 31,536,000) − 1.',
    unit: 'percent per year',
    sources: [
      {
        kind: 'morpho-api',
        scope: 'Morpho',
        detail: 'rate_at_target_per_second_wad from market state, converted to APY by us.',
      },
    ],
    caveats: [
      'The rate model moves this value up when utilization stays above 90% and down when it stays below.',
      'The rate curve on a market page is valid only for today’s rate at target.',
      'Shown as APY only for verified rate models.',
    ],
  },
  'net-apy-max-leverage': {
    group: 'lending',
    label: 'Net APY at max leverage',
    definition:
      'The net yield of looping the collateral token up to the leverage where the position sits exactly at its LLTV.',
    formula: 'L = 1 ÷ (1 − LLTV).\nNet APY = L × collateral net APY − (L − 1) × borrow APY.',
    unit: 'percent per year',
    sources: [
      {
        kind: 'derived',
        scope: 'Morpho',
        detail: 'Combines a tracked product’s net APY with the market’s borrow APY.',
      },
    ],
    caveats: [
      'A position at exactly its LLTV has no liquidation buffer. Treat it as a ceiling, not a recommendation.',
      'Shown only when the collateral is a product we track, the loan is not, the borrow APY is known, and both sides are quoted in the same unit.',
      'Ignores swap costs, oracle risk and any change in the borrow rate. Uses the collateral’s trailing net APY.',
    ],
  },
  'leveraged-net-apy': {
    group: 'lending',
    label: 'Net APY at chosen leverage',
    definition:
      'The yield on your own money if you deposit a yield-bearing collateral, borrow a loan asset against it and re-deposit, at the leverage you pick.',
    formula:
      'Net APY = L × collateral APY − (L − 1) × borrow APY.\nL is the chosen leverage, capped at 1 ÷ (1 − max LTV), the highest borrowable LTV of the market.\nMax investment = available to borrow ÷ (L − 1).',
    unit: 'percent per year, on equity',
    window:
      'Collateral APY: the product’s 30-day APY (its provider’s net APY where it has none), or its 7-day or 30-day price change annualised. Borrow APY: the higher of today’s rate and the stored average (7 days on Morpho, 30 days on Tydro), or today’s rate alone where no history is stored (Euler) or when you choose spot only.',
    sources: [
      {
        kind: 'derived',
        scope: 'Morpho',
        detail:
          'A tracked product’s APY, the market’s borrow APY (adaptive curve, verified models only), its LLTV and available liquidity.',
      },
      {
        kind: 'on-chain',
        scope: 'Tydro (Ink)',
        detail:
          'Reserve LTV, liquidation threshold, variable borrow APY and available liquidity from PoolDataProvider; the collateral’s APY from our own product data.',
      },
    ],
    caveats: [
      'Arithmetic, not a forecast: the collateral APY is trailing and the borrow APY moves with utilization. Using the higher of spot and the stored average means a rate that has just dropped does not flatter the result.',
      'Ignores swap and entry costs, borrow-rate changes, depeg and oracle risk. Excludes incentives and points.',
      'Collateral and loan must be quoted in the same unit (dollar with dollar, BTC with BTC); other pairs are not listed. On Tydro the supply APY an aToken earns on the collateral is not added.',
      'On Morpho the only LTV limit is the LLTV, which is also the liquidation level, so the maximum leverage has no buffer. On Tydro the max borrowable LTV is below the liquidation threshold.',
      'Negative figures are shown: they are what the arithmetic gives.',
    ],
  },
  'break-even-borrow': {
    group: 'lending',
    label: 'Break-even borrow APY',
    definition:
      'The borrow APY at which net APY on your own money is exactly 0 at the leverage shown. A borrow rate above it makes the loop lose money at that leverage.',
    formula:
      'Net APY = L × collateral APY − (L − 1) × borrow APY = 0\nBreak-even borrow APY = collateral APY × L ÷ (L − 1).',
    unit: 'percent per year',
    sources: [
      {
        kind: 'derived',
        scope: 'Morpho, Tydro and Euler',
        detail: 'The collateral APY on the chosen basis and the leverage in use for the row.',
      },
    ],
    caveats: [
      'It moves with leverage: more leverage lowers it, towards the collateral APY. It is not defined at 1×, where nothing is borrowed.',
      'Compare it with the borrow APY the net figure uses. It does not include swap costs or rate changes.',
      'The borrow APY at which net APY equals the unlevered collateral APY is the collateral APY itself, at every leverage, so it is not shown separately.',
    ],
  },
  'liquidation-buffer': {
    group: 'lending',
    label: 'Liquidation buffer',
    definition:
      'How far the collateral’s price can fall against the loan asset, from today’s price, before the position can be liquidated.',
    formula:
      'LTV used = (L − 1) ÷ L.\nBuffer = 1 − LTV used ÷ liquidation LTV.\nLiquidation LTV: the LLTV on Morpho, the liquidation threshold on Tydro.',
    unit: 'percent',
    sources: [
      {
        kind: 'derived',
        scope: 'Morpho and Tydro',
        detail: 'The chosen leverage and the market’s liquidation LTV.',
      },
    ],
    caveats: [
      'Assumes the oracle follows the collateral’s market price one for one. A stale or manipulated oracle, or a depeg the oracle does not see, moves liquidation without this number changing.',
      'Interest accrues on the debt, so the buffer shrinks over time.',
      'Zero at max leverage on Morpho.',
    ],
  },
  'worst-drawdown': {
    group: 'lending',
    label: 'Worst drawdown',
    definition:
      'The largest fall from a peak to a later low in the collateral product’s stored price series, with the two dates.',
    formula: 'max over days t of (1 − price(t) ÷ highest price before or on t).',
    unit: 'percent',
    window:
      'All the history we store for the product, its NAV or share price series. Each row states the days: “NAV-based, N days of history”. 0.0% means no fall in that history.',
    sources: [
      {
        kind: 'on-chain',
        scope: 'Midas, Accountable and Avant',
        detail: 'Daily NAV (feed answers) or share price (ERC-4626 reads and events).',
      },
      { kind: 'morpho-api', scope: 'Morpho vaults', detail: 'Daily share price, last 90 days.' },
    ],
    caveats: [
      'A NAV or share price, not a market price: a secondary-market depeg, or a delay between NAV updates and trading, does not appear here.',
      'Short histories understate it. A dash means we hold fewer than two points.',
      'Past falls say nothing about future ones.',
    ],
  },
  'available-to-borrow': {
    group: 'lending',
    label: 'Available to borrow',
    definition: 'Loan assets supplied to this market and not yet borrowed.',
    formula: '(total supply assets − total borrow assets) × loan token USD price.',
    unit: 'USD',
    sources: [
      {
        kind: 'morpho-api',
        scope: 'Morpho',
        detail: 'Market state and the loan token price.',
      },
      {
        kind: 'on-chain',
        scope: 'Tydro (Ink)',
        detail: 'aToken supply − variable debt at one block, priced with the Aave oracle.',
      },
    ],
    caveats: [
      'Morpho: does not include liquidity that vaults could move into the market, so a borrower may reach more than this.',
      'Tydro reserves show it as available liquidity, in the reserve asset, also capped by the borrow cap.',
      'Empty when the API has no price for the loan token.',
    ],
  },
  'total-supplied': {
    group: 'lending',
    label: 'Total supplied',
    definition: 'The USD value of loan assets supplied to this market.',
    formula: 'total supply assets × loan token USD price.',
    unit: 'USD',
    sources: [
      { kind: 'morpho-api', scope: 'Morpho', detail: 'Market state and the loan token price.' },
      {
        kind: 'on-chain',
        scope: 'Tydro (Ink)',
        detail: 'aToken total supply at one block × Aave oracle price.',
      },
    ],
    caveats: [
      'Empty when the API has no price for the loan token.',
      'Tydro uses the price the pool itself uses for liquidations, which can differ from a market price.',
    ],
  },
  'apy-flags': {
    group: 'quality',
    label: 'APY flags',
    definition:
      'Marks on an APY that needs a second look. They do not change the number; one of them keeps the product out of rankings by APY.',
    formula: `Below its high: the latest share price or NAV is more than ${pctText(NAV_HIGH_MIN_BELOW)} below the highest value of the last ${NAV_HIGH_WINDOW_DAYS} days. Shown with the size and the date of the high.\nUnusual APY: net APY below 0 or above 25%, or above 0 while the return since launch is negative.`,
    unit: 'flag',
    window: `${NAV_HIGH_WINDOW_DAYS} days for the high`,
    sources: [
      {
        kind: 'derived',
        scope: 'Products with a share price or NAV series',
        detail:
          'The product’s own daily series; Lagoon’s return since inception where Lagoon states it.',
      },
    ],
    caveats: [
      'A product below its high stays in TVL rankings and medians and is left out of rankings by APY: its trailing APY annualises a move from that high.',
      'A flag is not a verdict on the product. It says the number is unusual, so read it with its source.',
    ],
  },
  coverage: {
    group: 'quality',
    label: 'Coverage and backfill',
    definition:
      'How much of a product’s on-chain history our indexer has read. Numbers that depend on history stay hidden until it is complete.',
    formula:
      'For each contract: (synced block − start block + 1) ÷ (finalized head − start block + 1). A product takes the lowest value among its contracts. Complete at 99.99% or more.',
    unit: 'percent',
    sources: [
      {
        kind: 'on-chain',
        scope: 'All on-chain products',
        detail: 'Indexer progress per contract against the latest finalized block of each chain.',
      },
    ],
    caveats: [
      'Gated while incomplete: Midas TVL, net APY, flows, holders, price history and sparkline. A partial history would show drops that never happened.',
      'Accountable TVL, APY and capacity come from its API and show regardless. Its price history, holders and flows wait for coverage.',
      'We index only finalized blocks, so on-chain numbers trail the chain head by minutes.',
    ],
  },
} as const satisfies Record<string, MetricDef>;

export type MetricId = keyof typeof defs;

export interface Metric extends MetricDef {
  id: MetricId;
}

export const METRICS: Metric[] = (Object.entries(defs) as [MetricId, MetricDef][]).map(([id, d]) =>
  Object.assign({ id }, d),
);

const byId = new Map<string, Metric>(METRICS.map((m) => [m.id, m]));

export function metric(id: MetricId): Metric {
  return byId.get(id)!;
}
