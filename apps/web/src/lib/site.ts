/** Canonical origin of the site, no trailing slash. Set NEXT_PUBLIC_SITE_URL once a custom domain exists. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'https://bearinginsider.com').replace(
  /\/+$/,
  '',
);

/**
 * The JSON API and its docs are built but not public yet. While false, /api/v1/* and /docs/api
 * answer 404 and nothing links to them.
 */
export const API_PUBLIC = true;

/**
 * The methodology page. While false, /methodology answers 404, robots disallow it and nothing links
 * to it.
 */
export const METHODOLOGY_PUBLIC = true;

export const SITE_NAME = 'BearingInsider';
export const SITE_TAGLINE = 'Tokenized yield, with the facts beside the number';
/** The account on X: footer link, twitter:site and Organization sameAs. */
export const X_HANDLE = 'bearinginsider';
export const X_URL = `https://x.com/${X_HANDLE}`;

export const SITE_DESCRIPTION =
  'Free, read-only dashboard for tokenized yield: APY against 3-month T-bills, TVL, incentives, curators, lending markets, contracts, oracles and incidents for Morpho, Midas, Accountable, Sky, Ethena, Spark, Maple, Fluid, Circle, Centrifuge, Upshift, Nest (Plume), Ember, Pareto, Wildcat, Concrete, Blockhouse, Euler, Lagoon, Kamino, Avant and Atoma products, Aave, SparkLend, Compound, Curvance and Tydro markets, Pendle fixed rates, and tokenized stocks from xStocks, Robinhood, Coinbase, Ondo and Backpack Securities.';

/** The operator named in the footer, the terms and the privacy policy. */
export const COMPANY = {
  name: 'Aiom Inc.',
  country: 'Panama',
  /** Registered office, as entered in the register. */
  address:
    'Oceania Business Plaza, 21st floor, Tower 1000, Isaac Hanono Missri Street, Punta Pacifica, Panama City, Republic of Panama',
  register: 'Public Registry Office of Panama, Mercantile Section, Folio 155767352',
  email: 'contact@syncra.xyz',
} as const;
