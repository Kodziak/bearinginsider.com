import { TARGET_UTILIZATION } from '@bearing/core';
import { MARKET_FLOOR_USD } from '@/components/markets/format';
import { usd } from '@/lib/format';
import type { Entry, Section } from '../content';

const targetPct = `${Number((TARGET_UTILIZATION * 100).toFixed(2))}%`;
const floor = usd(MARKET_FLOOR_USD);

/** Lending markets: how the rates, limits and per-platform figures on /markets are defined. */
export function marketsSection(): Section {
  const entries: Entry[] = [
    {
      title: 'Rates, utilization and the platform column',
      body: 'Rates, utilization and LTV are shown the way each platform states them. The platform column says where a market is. A dash means that platform does not give the figure. Every rate is the current rate, not an average. Where a platform states an APR, the APY shown is the same per-second rate compounded per second, the conversion used for every lending market on this site, so platforms compare; market pages show both where the platform states an APR.',
      links: [{ href: '/markets', label: 'Lending markets' }],
    },
    {
      title: 'Open loans only',
      body: 'A borrow APY marked "open loans only" is on a reserve closed to new borrows. Only loans already open pay it.',
    },
    {
      title: 'Smaller markets',
      body: `Markets with less than ${floor} supplied are listed apart and their rates are not shown in tables. On a few dollars one deposit moves utilization to 100% and the rate model runs to absurd APYs.`,
    },
    {
      title: 'LTV limit',
      body: 'Each platform states one LTV figure, and the label under each figure says which it is.',
      list: [
        'Morpho: the LLTV is both the most you can borrow and the level where liquidation starts. It is fixed when the market is created.',
        'Tydro, Aave v3 pools and SparkLend: the max LTV is the most you can borrow against the asset. The liquidation threshold is higher.',
        'Euler v2: the max borrow LTV is the highest the vault’s governor set for any accepted collateral.',
        'Compound v3: the highest borrow collateral factor of the collateral the market accepts. The liquidation factor is higher.',
        'Curvance: the collateral token’s maximum LTV. Liquidation starts higher.',
      ],
    },
    {
      title: 'Morpho',
      collapsed: true,
      body: 'Morpho Blue markets, with the rate curve defined by the market’s rate model.',
      list: [
        'The market list comes from Morpho Blue’s CreateMarket logs: a market is listed when a token we track (a Midas, Accountable, Nest or Ember token) is its collateral or the asset it lends, plus a few markets we reviewed by hand. The market’s parameters come from the same log, its creation date from that block’s time, and token names and decimals from the token contracts.',
        'Supply, borrow, fee and rate at target are read on-chain from Morpho Blue and the market’s rate model, with interest accrued. Borrow to reach target is 90% of supply minus borrow. Reallocatable liquidity (what vaults could move into a market) is not shown: our reading of the PublicAllocator’s flow caps did not match the figure Morpho’s data gave, so we leave it out rather than show a different number.',
        'Supply and borrow APY are computed here from rate at target and utilization with the AdaptiveCurveIRM formula, which we checked against the IRM contracts on Ethereum and Monad. Markets on any other rate model show no APY. Rewards and incentives are not included: Morpho’s market data does not carry them.',
        'Net APY at max leverage uses the collateral yield from our own data (30-day NAV change for Midas, 30-day share-price change for Accountable). It shows a dash when the collateral is not ours, has no yield yet, or is quoted in a different unit than the loan.',
        `USD values use Chainlink where it has a feed for the token, a collateral’s own market oracle times the loan token’s price, else the deepest on-chain DEX pool, else CoinGecko, else the last price Morpho’s data gave, with its date. The utilization bar marks the ${targetPct} target.`,
        'Rate curve: the rate is 4× the target-utilization rate at 100% utilization, 2.5× at 95% and a quarter of it at 0%. Only its height moves, as the market adjusts the rate at target over time toward its own equilibrium. The ticks along the bottom of the curve are the market’s utilization at each hour of the last 7 days.',
      ],
    },
    {
      title: 'Tydro (Aave v3 on Ink)',
      collapsed: true,
      body: 'Tydro is Aave v3 on Ink. Where Tydro runs more than one pool, each is read the same way, and collateral in a pool backs loans in that pool only.',
      list: [
        'Reserves, supply, debt, rates, caps and risk parameters are read on-chain on Ink from Tydro’s pool. USD values use the pool’s own oracle price.',
        'Supply and borrow APY are the pool’s variable rates, compounded per second to a yearly figure, without incentives. The Merkl figure is a live campaign APR for suppliers, a simple rate, shown beside the APY and not added to it.',
        'State is what the pool stores: frozen, paused, new borrows disabled (existing debt stays and keeps accruing), or LTV 0% (the asset cannot back new borrows; its liquidation threshold still applies to positions already open). The utilization bar marks the reserve’s optimal utilization.',
      ],
    },
    {
      title: 'Euler v2',
      collapsed: true,
      body: 'Euler v2 vaults that accept at least one collateral with a borrow LTV above zero. Which vaults Euler lists, and their names and curators, come from Euler’s Data API; every figure is read from the vault contract on-chain, hourly, at one block per chain.',
      list: [
        'Deprecated vaults, vaults Euler lists as not for lending, vaults under $100K by Euler’s own TVL and collateral-only vaults are left out. When Euler’s API does not answer, the previous list is kept and its vaults are still read on-chain.',
        'Cash, total borrows, caps (decoded from caps()), interest fee, governor, hooks, rate model and each collateral’s borrow and liquidation LTV (LTVList and LTVFull; a collateral whose LTVs are both 0 is left out) are read from the vault.',
        'Borrow APY is the vault’s borrow rate per second (interestRate()) compounded every second over a year of 365.2425 days, as Euler computes it. Supply APY is the borrow APY × utilization × (1 − interest fee), where utilization is total borrows ÷ (cash + total borrows). No rewards. Max borrow LTV is the highest borrow LTV the vault’s governor set for an accepted collateral.',
        'USD values use the vault’s own oracle router: getQuote of one asset in the vault’s unit of account, converted to USD with Chainlink when the unit is ETH, BTC or EUR, or with another listed vault’s oracle price of that unit. When the oracle gives no quote, Chainlink’s price of the asset is used, else CoinGecko’s, and the vault page names which.',
      ],
    },
    {
      title: 'Aave v3 on Ethereum and SparkLend',
      collapsed: true,
      body: 'The Aave v3 pools other than Tydro, and SparkLend.',
      list: [
        'Reserves, supply, debt, rates, caps, e-mode categories and risk parameters are read on-chain from each pool. Pool addresses come from Aave’s and Spark’s address books and are checked on-chain against the pool’s addresses provider. USD values use each pool’s own oracle price.',
        'Supply and borrow APY are the variable rates, compounded per second, without incentives. Incentive campaigns are not read for these pools, so a reward a pool pays is not shown anywhere on the site.',
        `Listing: an inactive reserve, or a frozen or paused one with under ${floor} supplied (a wind-down, such as an expired Pendle PT), is left out. Every other reserve is listed, frozen ones with their state.`,
      ],
    },
    {
      title: 'Compound v3',
      collapsed: true,
      body: 'One row per Comet market on Ethereum and Arbitrum. The base asset is what lenders supply and borrowers take.',
      list: [
        'Collateral earns nothing and is not lent, so it is not in supplied. Everything is read on-chain from each Comet contract and its price feeds. Addresses come from Compound’s deployment files and are checked on-chain.',
        'Compound’s app shows APR. The APY here is the same per-second rate compounded per second; each market page shows both. COMP rewards are not read and not included.',
        'USD values use the Comet’s own price feeds. The WETH, wstETH and WBTC markets price in their base asset, so their USD figures use the price the USDC Comet on the same chain uses for that token.',
        `A collateral with a supply cap of 0 takes no new supply and is not counted as open. A market with supply paused and under ${floor} supplied is left out.`,
      ],
    },
    {
      title: 'Curvance',
      collapsed: true,
      body: 'One row per token lenders can deposit in Curvance’s isolated markets on Monad. Each market has two tokens.',
      list: [
        'A token that has a debt cap or open debt is lent out and has a row. One with neither is collateral only: it earns nothing, so it has no row and is not in supplied. Supplied counts deposits including what is lent out. The collateral token of an isolated market is counted only when it is also lent out, and then in its own market.',
        'Everything is read on-chain from the registry’s market managers, the cTokens, the rate model and the oracle manager. The contract source is not verified on an explorer we can read; the calls were checked against Curvance’s public contract repository.',
        'Rates are what the rate model gives now, read from the contract, as an APR and the APY compounded every 10 minutes. The rate a token stores is only updated when someone uses it, so it can be old; each market page shows both. Incentive rewards are not read and not included.',
        'A market whose manager has paused redemptions and liquidations is not in the totals, is shown on its market page, and has no rates. Markets whose principal-token collateral is past maturity are listed without rates and are not offered as open.',
      ],
    },
  ];
  return {
    id: 'markets',
    title: 'Lending markets',
    lead: 'How the rates, limits and per-platform figures on the lending markets pages are read and defined.',
    entries,
  };
}
