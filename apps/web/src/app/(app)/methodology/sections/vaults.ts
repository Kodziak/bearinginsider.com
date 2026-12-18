import { NO_LIQUIDITY_USD, USABLE_LIQUIDITY_USD } from '@/components/leverage/figures';
import { MARKET_FLOOR_USD } from '@/components/markets/format';
import type { Entry, Section } from '../content';

const usd = (n: number) => (n >= 1000 ? `$${n / 1000}K` : `$${n}`);

/** The leveraged yield page: formula, sources and what is left out. */
export function leveragedSection(): Section {
  return {
    id: 'leveraged',
    title: 'Leveraged yield',
    lead: 'Net APY of looping a yield-bearing product: supply it as collateral, borrow against it, and repeat to the leverage you pick.',
    entries: [
      {
        title: 'Net APY on your own money',
        body: 'Net APY = L × collateral APY − (L − 1) × borrow APY. L is the leverage you choose, from the control above the table or per row with the plus and minus buttons, capped at 1 ÷ (1 − max LTV), the most the market lets you borrow. Each row shows its own cap as max N×. At the cap the debt sits at the borrow limit, so a small fall in the collateral against the borrowed asset can liquidate it. The page leverage is in the address (lev=); row choices are not saved.',
      },
      {
        title: 'Break-even borrow APY',
        body: 'The borrow APY at which net APY on your own money is 0 at the leverage shown: collateral APY × L ÷ (L − 1). It moves with leverage and is not available at 1×.',
      },
      {
        title: 'Borrow limit and liquidation level',
        body: 'Morpho has one limit, the LLTV, which is both the borrow limit and the liquidation level, so max leverage there leaves no buffer. Tydro separates the two: max LTV is the most you can borrow, the liquidation threshold is higher. Tydro e-mode categories are used for collateral whose own LTV is 0, at the category LTV, and the row names the category. Euler does the same per collateral: the borrow LTV and the higher liquidation LTV the lending vault’s governor set.',
        list: [
          'Aave v3 pools on Ethereum and SparkLend work like Tydro. Their e-mode categories are also used where the category LTV is above the collateral’s own: one row per collateral and loan pair, at the highest LTV a category allows, and the row names the category. Isolated collateral is only paired with a loan the pool lets you borrow in isolation.',
          'On Compound v3 the borrow collateral factor is the limit and the liquidation collateral factor is higher.',
          'On Curvance the max LTV is the limit and liquidation starts higher; paused and matured markets are not listed.',
          'A loop is always inside one pool, Comet or Curvance market.',
        ],
      },
      {
        title: 'Liquidation buffer and max investment',
        body: 'Liquidation buffer = 1 − LTV used ÷ liquidation LTV, with LTV used = (L − 1) ÷ L: how far the collateral price can fall against the borrowed asset before liquidation. Max investment = available to borrow ÷ (L − 1).',
      },
      {
        title: 'Collateral APY',
        body: 'Trailing: the product’s headline net APY (its window is in the cell tooltip), or its stored NAV or share price annualised over 7 or 30 days. It excludes incentives and points. On Tydro the supply APY the pool pays on the collateral is not added.',
      },
      {
        title: 'Borrow APY',
        body: 'Collateral APY is trailing, while the spot borrow rate is the current rate of the market, and many of these markets sit at 87 to 100% utilization where the rate moves fast. Where we store history we show the average beside spot (Morpho: 7 days of hourly samples; Tydro: up to 30 days of on-chain reserve samples, time-weighted) and net APY uses the higher of the two; switch to spot only in the Borrow rate menu. Rates exclude incentives.',
        list: [
          'Euler and any market without samples show spot only, as do the Aave v3 pools on Ethereum, SparkLend, Compound and Curvance, whose history we do not store.',
          'Rates on those pools are read on-chain like Tydro’s. Compound’s per-second rate is compounded to an APY (Compound’s app shows APR). Curvance’s is the rate model’s rate now, compounded every 10 minutes.',
          'Morpho rates are computed from the verified adaptive curve, so a market on another rate model is not listed.',
          'Tydro rates are the pool’s variable rate, read on-chain.',
          'Euler rates are the lending vault’s current borrow APY, computed from its rate read on-chain, and available liquidity is the cash the vault holds, limited by its borrow cap.',
        ],
      },
      {
        title: 'Worst drawdown',
        body: 'NAV-based: the largest peak-to-trough fall in the product’s NAV or share price we store, with its dates and how many days of history that covers. 0.0% means no fall in that history, which on a short history says little. It is not a market price: a depeg on a secondary market does not show. A dash means fewer than two points.',
      },
      {
        title: 'What is ignored and what is not listed',
        body: `Ignored: swap and entry costs, rate changes, oracle and depeg risk, liquidation penalties, gas. Collateral and borrowed asset must be in the same unit; other pairings are counted on the page and not listed. Markets with under ${usd(MARKET_FLOOR_USD)} supplied are not listed. Rows under ${usd(USABLE_LIQUIDITY_USD)} available to borrow, or whose net APY is not positive at the page leverage, are listed below the rest with the reason. Rows whose collateral has no APY for the chosen basis have no net APY and sit in their own group. Markets with under ${usd(NO_LIQUIDITY_USD)} available to borrow sit in a collapsed group at the end, not ranked: nobody can enter the loop there. Order inside each group follows the column you sort by and the page leverage, so a row does not move when you step its own leverage.`,
      },
      {
        title: 'Your amount',
        body: 'Type the money you would put in, and each row shows the borrow it needs at the leverage shown, (L − 1) × your amount, against what is available to borrow. A row where it does not fit says so. The amount is kept in the address (amt=). It ignores borrow caps per user and price impact on entry.',
      },
      {
        title: 'Exit terms and eligibility',
        body: 'Exit terms come from contract reads (Avant cooldown, Midas instant redemption fee, the Accountable loan’s maturity, deposit window and withdrawal period). Nest products show none: Nest’s API states a redemption liquidity schedule, not exit terms. Eligibility and KYC are not verified for any product, so there is no permissionless filter.',
      },
      {
        title: 'Nest (Plume) loops',
        body: 'The Morpho markets on Ethereum that take Nest tokens as collateral against USDC are listed like any other market, with the Nest product’s own share price history behind collateral APY and drawdown. Max leverage here is 1 ÷ (1 − LLTV), 7.14× at 86%. Plume’s Loop page caps leverage lower (6.7× at 86%, 4.2× at 77%), uses Nest’s own 30-day APY where we compute ours from the daily share price, and shows a “live spread” of that APY minus the borrow APY, so its figures differ from ours by method, not by market data. The same pairs on the Plume chain (98866) are not listed: Plume’s page marks them position-only and winding down, and Morpho’s API does not serve that chain (app.plume.org/loop).',
      },
    ],
  };
}

/** The yield breakdown view of the vault list and its T-bill benchmark. */
export function yieldSection(): Section {
  return {
    id: 'yield',
    title: 'Yield breakdown and the T-bill benchmark',
    lead: 'How the yield breakdown view splits a product’s yield and what it is measured against.',
    entries: [
      {
        title: 'The benchmark',
        body: 'The 13-week Treasury bill, coupon-equivalent yield, converted to an APY by assuming the bill is rolled at the same rate. Vault yields are realised: for Accountable and Morpho the 30-day share-price change after fees, and for Midas the 30-day NAV change annualised.',
      },
      {
        title: 'Base yield, incentives and points',
        body: 'Base yield is what the product earns without incentives. Incentives are listed beside it. Hatched bars are incentives that count in the total. Points are an Accountable estimate in dollar terms, not cash, so a product whose total is above the T-bill only because of points is marked.',
      },
      {
        title: 'Morpho rewards',
        body: 'Morpho rewards come from Merkl, where vault campaigns are distributed. The total is the realized base APY plus the live Merkl reward APR, a simple sum of an APY and an APR; a vault with no live campaign counts 0.',
      },
      {
        title: 'Midas and Accountable incentives',
        body: 'Midas products show an incentive only where Merkl has a campaign on the token; other Midas programmes are not tracked, so the rest are classed on base yield alone. Accountable’s points and token rewards, Merkl’s included, are paid outside the share price: they are listed as Accountable reports them and not added to the realised APY.',
      },
      {
        title: 'Products not compared',
        body: 'Products that earn in BTC, ETH, gold, EUR or another asset are not compared: a USD rate says nothing about them. All bars share one scale, and the vertical line is the T-bill APY. A › marks a yield beyond the scale; the exact figure is in the Total column.',
      },
      {
        title: 'Several chains',
        body: 'A product deployed on several chains is one row. Its base, total and APY are weighted by TVL across the chains; the row opens to each deployment.',
      },
    ],
  };
}

/** The returns-by-period card on a product page. */
export function returnsSection(): Section {
  return {
    id: 'returns',
    title: 'Monthly returns',
    lead: 'How the returns by period on a product page are measured.',
    entries: [
      {
        title: 'Windows',
        body: 'Each APY window ends on the last NAV or share price observation and starts the stated number of days earlier, then annualises. The headline Net APY uses the same 30-day window for Midas products. APY is compounded over the days actually elapsed; differences against SOFR are in percentage points.',
      },
      {
        title: 'Formula',
        body: '(end price / start price)^(365 / elapsed days) − 1, using the days actually elapsed between the two observations. It is not the SEC 7-day yield of US money-market funds.',
      },
      {
        title: 'Missing data',
        body: 'Each window starts at the latest observation on or before the calendar date, within 3 days; otherwise the cell is empty.',
      },
      {
        title: 'Monthly returns',
        body: 'Change per calendar month, not annualised. Each month runs from the last observation of the previous month to the last observation of the month. The first month runs from the first observation and the current month to the latest one; both are marked as partial. A month whose previous month has no observation is left blank rather than measured from further back. Nothing is interpolated.',
      },
      {
        title: 'SOFR',
        body: 'Compounded daily on act/360 from the published overnight rate. SOFR is published the next business day, so its windows end on its newest rate and run the same calendar length; the difference compares windows that can end a few days apart.',
      },
    ],
  };
}

/** The risk facts columns of the vault list. Merged into the contract facts section. */
export function riskNoteEntries(): Entry[] {
  return [
    {
      title: 'Risk facts',
      body: 'Risk facts are facts, not a score or a rating. Each product page has them with links to the section behind each. “Not recorded” means we do not hold the fact, never that it is absent.',
    },
    {
      title: 'Where each risk fact comes from',
      body: 'Audits are the reports each provider lists for its contracts, so they are per provider, not per product. Admin and timelock come from our contract reads, which cover Morpho, Midas, Accountable, Avant, Atoma and the savings tokens read on-chain; for the others the price source is the provider’s API and the contract is not read. Top 10 holders needs an indexed share token (Midas, Accountable, Avant, Atoma). Incidents count the entries of our curated incident record that name the product.',
    },
  ];
}
