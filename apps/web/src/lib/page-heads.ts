/**
 * Title and subtitle of the list pages. The page and its loading.tsx both read them, so the head
 * shown on click is the head of the loaded page.
 */
export const PAGE_HEADS = {
  routes: {
    title: 'Routes by asset',
    subtitle: 'Pick a token you hold: the tracked vaults, lending markets and loops that take it',
  },
  vaults: {
    title: 'Vaults',
    subtitle:
      'Tracked tokenized yield products, sorted by TVL. Products under $100K are hidden unless you lift the floor.',
  },
  markets: {
    title: 'Lending markets',
    subtitle:
      'Aave v3, SparkLend, Tydro and Euler reserves, Compound v3 markets, Curvance markets, and Morpho markets that use a tracked product',
  },
  leveragedYield: {
    title: 'Leveraged yield',
    subtitle: 'Markets where a tracked product is collateral, and what a loop returns',
  },
  fixedRates: {
    title: 'Fixed rates',
    subtitle:
      'Pendle principal tokens (PT): what a PT bought at the last trade price earns a year if held to expiry',
  },
  equities: {
    title: 'Tokenized equities',
    subtitle:
      'Tokenized stocks and funds from xStocks, Robinhood, Coinbase, Ondo and Backpack Securities',
  },
  compare: {
    title: 'Compare vaults',
    subtitle: 'Facts side by side, each with its source and as-of time',
  },
  strategies: {
    title: 'Strategies',
    subtitle: 'Lay out where an asset goes, step by step, and see what the plan earns and owes',
  },
  watchlist: {
    title: 'Watchlist',
    subtitle: 'Products you saved and what changed on them. Kept in this browser, no account',
  },
  changes: {
    title: 'Changes',
    subtitle: 'New products and the largest TVL and APY moves',
  },
  providers: {
    title: 'Providers',
    subtitle: 'Who issues, curates or verifies the products we track',
  },
} as const;

/** Vaults one comparison holds. */
export const COMPARE_MAX = 4;
/** Where the browser keeps the comparison (localStorage). */
export const COMPARE_KEY = 'bearing:compare';
