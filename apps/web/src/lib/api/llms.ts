import {
  METHODOLOGY_VERSION,
  METRIC_GROUPS,
  METRICS,
  SOURCE_LABEL,
  type Metric,
} from '@bearing/core';
import { MCP_DOCS_ON, MCP_URL, SDK_DOCS_ON, SDK_PACKAGE } from '@/lib/docs-flags';
import { API_PUBLIC, METHODOLOGY_PUBLIC, SITE_DESCRIPTION, SITE_URL } from '@/lib/site';

const u = (path: string) => `${SITE_URL}${path}`;

export const TEXT_HEADERS = {
  'content-type': 'text/plain; charset=utf-8',
  'cache-control': 'public, max-age=300, s-maxage=3600',
  'access-control-allow-origin': '*',
} as const;

const EQUITIES_SECTION = `- [Tokenized equities](${u('/equities')}): every tokenized stock and ETF we list, from xStocks (Backed), Robinhood, Coinbase and Ondo, with token supply, price and TVL where the issuer gives a price, multiplier and status. Issuer figures are the issuer's and are not audited by us; supply per chain is our own on-chain read
- [Stock page](${u('/equities/stock/nvda')}): one page per underlying stock or ETF, \`/equities/stock/<ticker>\`, comparing the tokens of every issuer. Supply of different issuers is not added up
- [Token page](${u('/equities/nvdax')}): one page per token, \`/equities/<slug>\`: supply by chain with contract addresses, multiplier, corporate actions (xStocks), history charts, lending markets that use the token, and sources with as-of times
- [Corporate actions](${u('/equities/actions')}): dividends and splits announced by Backed for xStocks, with effective dates and multipliers
- Equity data is not in the JSON API or CSV yet; the pages above are the machine-readable entry point (each carries JSON-LD breadcrumbs)
`;

/** llms.txt per llmstxt.org: title, summary, then sections of links. */
export function llmsTxt(): string {
  return `# BearingInsider

> ${SITE_DESCRIPTION} BearingInsider shows facts with their source and as-of time. It does not rate, score or recommend products, and it is not investment advice.

Rates are ratios in the CSV (0.0642 is 6.42%). TVL is in USD unless a field says otherwise. A value that is unknown is null, never zero. Methodology version ${METHODOLOGY_VERSION}.

## Key facts

- Coverage: Midas (issuer of mTokens with NAV feeds), Accountable (verified credit and yield vaults), Morpho (vaults of verified curators and their lending markets), Avant (avkBTC products on Ink), Kamino (Earn vaults on Solana), Upshift (vaults of independent strategists on Ethereum, Base, Monad, Flare, HyperEVM, Fluent, Citrea, Solana and Stellar), Nest (RWA vaults on Plume), Tydro (Aave v3 market on Ink). Chains: Ethereum, Arbitrum, Monad, Ink, Solana, Stellar, Base, Flare, HyperEVM, Fluent, Citrea, Plume.
- Sources: our own indexer reads finalized on-chain data (token supply, NAV feeds, share prices, contract state); the Accountable API, Morpho Read API, Upshift API and Merkl API are snapshotted every hour, the Nest API every 6 hours; the U.S. Treasury publishes the 3-month T-bill rate and the New York Fed publishes SOFR.
- Net APY is defined per provider: Midas is the annualised 30-day NAV change; Accountable is the APY the API reports; Morpho is the realized 30-day APY after fees, without rewards. Incentives (Merkl rewards, points) are split from the base yield where the source allows it, and are marked as counted or not counted in the total.
- Benchmark: the 13-week U.S. Treasury bill, coupon-equivalent yield converted to an APY. SOFR is used for returns of USD products.
- Incidents are events found by written rules (a NAV fall of 0.25% or more in one update, a share price drop, an APY drop above a threshold, a paused loan). Documented incidents are curated by hand from public sources and only confirmed events are listed.
- Gating: on-chain numbers that depend on history stay hidden until the indexer has read the whole history of the product (backfilling).
- Data may be used freely. Please credit "Data: BearingInsider" with a link to ${SITE_URL}.

## Docs

${METHODOLOGY_PUBLIC ? `- [Methodology](${u('/methodology')}): how every metric is defined, sourced and gated\n` : ''}${API_PUBLIC ? `- [API documentation](${u('/docs/api')}): endpoints, parameters, response fields, limits, errors and curl examples\n- [OpenAPI 3.1 document](${u('/api/v1/openapi.json')}): machine-readable description of the API\n- [API changelog](${u('/docs/api/changelog')}): releases, deprecations and sunsets\n` : ''}${SDK_DOCS_ON ? `- [TypeScript SDK](${u('/docs/sdk')}): \`npm install ${SDK_PACKAGE}\`, a typed client for the API\n` : ''}${MCP_DOCS_ON ? `- [MCP server docs](${u('/docs/mcp')}): remote MCP server at ${MCP_URL} (Streamable HTTP, read-only, no sign-in) with tools for vaults, markets, events, incidents, overview and benchmarks\n` : ''}- [Full metric dictionary as text](${u('/llms-full.txt')}): every metric with definition, formula, sources and caveats

## Data

${API_PUBLIC ? `- [All vaults as JSON](${u('/api/v1/vaults?limit=500')}): headline numbers of every tracked product, up to 500 a page\n` : ''}- [All vaults as CSV](${u('/vaults.csv')})
${API_PUBLIC ? `- [Lending markets as JSON](${u('/api/v1/markets')}): Morpho markets and Tydro reserves\n` : ''}${API_PUBLIC ? `- [Overview as JSON](${u('/api/v1/overview')}): tracked TVL by provider, category and chain\n` : ''}${API_PUBLIC ? `- [Benchmarks as JSON](${u('/api/v1/benchmarks')}): T-bill and SOFR\n` : ''}${API_PUBLIC ? `- [Events as JSON](${u('/api/v1/events')}): detected incidents and changes\n` : ''}${API_PUBLIC ? `- [Documented incidents as JSON](${u('/api/v1/incidents/curated')})\n` : ''}- [Incidents RSS feed](${u('/incidents/feed.xml')})
- [Changes RSS feed](${u('/changes/feed.xml')}): launches, configuration changes and rule-detected drops labelled "Detected, unverified"

## Pages

- [Overview](${u('/overview')}): tracked TVL, median APY against T-bills, TVL over time
- [Vaults](${u('/vaults')}): every product with TVL, APY, curator and category; multi-chain deployments of one product are grouped; each vault page has yield split, access pathway, contracts and incidents
- [Vaults, yield breakdown](${u('/vaults?view=yield')}): the same products with base yield, incentives, total and the spread to the 3-month T-bill
- [Lending markets](${u('/markets')}): Morpho and Tydro rates, utilization, oracles
- [Providers](${u('/providers')}): who issues or runs each product and where its data comes from
- [Changes](${u('/changes')}): products launched in the last 30 days, net flows, largest TVL and APY moves, configuration changes and drops found by automatic rules (unverified). History of detected changes starts when snapshots began (Dec 5, 2026)
- [Incidents](${u('/incidents')}): documented incidents only, curated by hand from public sources, each with sources and a verification date

## Tokenized equities

${EQUITIES_SECTION}`;
}

function metricText(m: Metric): string {
  const lines = [
    `### ${m.label} (${m.id})`,
    '',
    m.definition,
    '',
    `Unit: ${m.unit}${m.window ? `. Window: ${m.window}` : ''}`,
    '',
    'Formula:',
    ...m.formula.split('\n').map((l) => `  ${l}`),
    '',
    'Sources:',
    ...m.sources.map((s) => `- ${SOURCE_LABEL[s.kind]}, ${s.scope}: ${s.detail}`),
  ];
  if (m.caveats.length) lines.push('', 'Caveats:', ...m.caveats.map((c) => `- ${c}`));
  return lines.join('\n');
}

/** The metric dictionary of packages/core/src/metrics.ts as plain text. */
export function llmsFullTxt(): string {
  const groups = METRIC_GROUPS.map((g) => {
    const ms = METRICS.filter((m) => m.group === g.id);
    return `## ${g.label}\n\n${g.blurb}\n\n${ms.map(metricText).join('\n\n')}`;
  });
  return `# BearingInsider: metric dictionary

> Definitions of every metric on ${SITE_URL}, version ${METHODOLOGY_VERSION}. Each metric lists its formula and the source behind it. Overview and links: ${u('/llms.txt')}.${METHODOLOGY_PUBLIC ? ` Page version: ${u('/methodology')}.` : ''}

${groups.join('\n\n')}

## Tokenized equities

${EQUITIES_SECTION}
Notes: token supply is read from each token contract and divided by its decimals; the multiplier (uiMultiplier on Robinhood and Coinbase tokens, a rebasing factor on xStocks) is not applied to supply. xStocks circulating supply and price are Backed's. Chain totals are an upper bound on xStocks circulating supply because Backed pre-mints inventory. Ondo is shown per chain and never summed.
`;
}
