import {
  METHODOLOGY_CHANGELOG,
  METHODOLOGY_VERSION,
  METRIC_GROUPS,
  METRICS,
  SOURCE_LABEL,
  type Metric,
} from '@bearing/core';
import {
  CLAUDE_CONNECTOR_URL,
  MCP_DOCS_ON,
  MCP_URL,
  SDK_DOCS_ON,
  SDK_PACKAGE,
} from '@/lib/docs-flags';
import { API_PUBLIC, METHODOLOGY_PUBLIC, SITE_DESCRIPTION, SITE_URL } from '@/lib/site';
import { TVL_FLOOR_USD } from '@/lib/floor';
import {
  EVENTS_SUMMARY,
  HOUSE_APY_INPUTS,
  HOUSE_APY_SUMMARY,
  methodologyText,
} from '@/app/(app)/methodology/content';
import { PROVIDER_ORDER, PROVIDERS } from '@/lib/providers';

const u = (path: string) => `${SITE_URL}${path}`;
/** Every provider, in the order of the providers page; a provider missing from that order comes last. */
const providerList = () =>
  (Object.keys(PROVIDERS) as (keyof typeof PROVIDERS)[])
    .toSorted(
      (a, b) => (PROVIDER_ORDER.indexOf(a) + 1 || 99) - (PROVIDER_ORDER.indexOf(b) + 1 || 99),
    )
    .map((p) => `${PROVIDERS[p].name} (${PROVIDERS[p].role.toLowerCase()})`)
    .join(', ');
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

export const TEXT_HEADERS = {
  'content-type': 'text/plain; charset=utf-8',
  'cache-control': 'public, max-age=300, s-maxage=3600',
  'access-control-allow-origin': '*',
} as const;

const EQUITIES_SECTION = `- [Tokenized equities](${u('/equities')}): every tokenized stock and ETF we list, from xStocks (Backed), Robinhood, Coinbase, Ondo and Backpack Securities (Solana, read from the chain only, with no price), with token supply, price and TVL where the issuer gives a price, multiplier and status. Issuer figures are the issuer's and are not audited by us; supply per chain is our own on-chain read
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

- Coverage: ${providerList()}. Chains: Ethereum, Arbitrum, Monad, Ink, Solana, Stellar, Base, Flare, HyperEVM, Fluent, Citrea, Plume, Sui, Pharos.
- Sources: our own indexer reads finalized on-chain data (token supply, NAV feeds, share prices, contract state); provider APIs and the Merkl API are snapshotted, most every hour; the U.S. Treasury publishes the 3-month T-bill rate and the New York Fed publishes SOFR. The sources of each provider are listed in ${u('/llms-full.txt')} and on its page at ${u('/providers')}/<provider>.
- 30-day APY (the house APY, what the site ranks by): ${lowerFirst(HOUSE_APY_SUMMARY)} Measured from each product's own series (${HOUSE_APY_INPUTS.map((i) => `${PROVIDERS[i.provider].name}: ${i.from}`).join('; ')}). Products without such a series have none and are left out of rankings, medians and the category chart. The CSV has it as house_apy_30d with the window end, and net_apy_method saying how net_apy is measured.
- Net APY (net_apy in the API and CSV) stays the figure as each source defines it: Midas is the annualised 30-day NAV change; Accountable is the APY the API reports; Morpho is the realized 30-day APY after fees, without rewards; Euler is the supply rate now (spot); Avant a 7-day share-price change; Upshift its own 7 or 30-day figure. The site shows it in a separate Reported column with a method badge, never ranked across methods. The API's overview medianApy is still the median of net APY. Incentives (Merkl rewards, points) are split from the base yield where the source allows it, and are marked as counted or not counted in the total.
- Totals: the Overview header counts listed products (a measured TVL of $${TVL_FLOOR_USD / 1000}K or more, or no TVL yet); vault TVL also includes the products under $${TVL_FLOOR_USD / 1000}K, shown as their own row so every breakdown adds up to it. A provider is one with a listed product; Tydro runs a lending market and is counted apart. Each figure is dated by its oldest input (for example Morpho TVL by the date of its USD prices).
- Benchmark: the 13-week U.S. Treasury bill, coupon-equivalent yield converted to an APY. SOFR is used for returns of USD products.
- Incidents and events: ${EVENTS_SUMMARY} Categories say where a product's yield comes from, mapped from each issuer's own wording; the rules per provider are in the methodology.
- Gating: on-chain numbers that depend on history stay hidden until the indexer has read the whole history of the product (backfilling).
- Data may be used freely. Please credit "Data: BearingInsider" with a link to ${SITE_URL}.

## Docs

${METHODOLOGY_PUBLIC ? `- [Methodology](${u('/methodology')}): how every metric is defined, sourced and gated\n` : ''}${API_PUBLIC ? `- [API documentation](${u('/docs/api')}): endpoints, parameters, response fields, limits, errors and curl examples\n- [OpenAPI 3.1 document](${u('/api/v1/openapi.json')}): machine-readable description of the API\n- [API changelog](${u('/docs/api/changelog')}): releases, deprecations and sunsets\n` : ''}${SDK_DOCS_ON ? `- [TypeScript SDK](${u('/docs/sdk')}): \`npm install ${SDK_PACKAGE}\`, a typed client for the API\n` : ''}${MCP_DOCS_ON ? `- [MCP server docs](${u('/docs/mcp')}): remote MCP server at ${MCP_URL} (Streamable HTTP, read-only, no sign-in) with tools for vaults, markets, events, incidents, overview and benchmarks\n- [BearingInsider in Claude](${CLAUDE_CONNECTOR_URL}): the same server in Claude's connector directory\n` : ''}- [Full methodology as text](${u('/llms-full.txt')}): the 30-day APY, category rules, sources, event rules and thresholds, and every metric with definition, formula, sources and caveats

## Data

${API_PUBLIC ? `- [All vaults as JSON](${u('/api/v1/vaults?limit=500')}): headline numbers of every tracked product, up to 500 a page\n` : ''}- [All vaults as CSV](${u('/vaults.csv')})
${API_PUBLIC ? `- [Lending markets as JSON](${u('/api/v1/markets')}): lending markets on Morpho, Tydro, Aave, SparkLend, Compound, Euler and Curvance\n` : ''}${API_PUBLIC ? `- [Overview as JSON](${u('/api/v1/overview')}): tracked TVL by provider, category and chain\n` : ''}${API_PUBLIC ? `- [Benchmarks as JSON](${u('/api/v1/benchmarks')}): T-bill and SOFR\n` : ''}${API_PUBLIC ? `- [Events as JSON](${u('/api/v1/events')}): detected incidents and changes\n` : ''}${API_PUBLIC ? `- [Documented incidents as JSON](${u('/api/v1/incidents/curated')})\n` : ''}- [Incidents RSS feed](${u('/incidents/feed.xml')})
- [Changes RSS feed](${u('/changes/feed.xml')}): launches, configuration changes and rule-detected drops labelled "Detected, unverified"

## Pages

- [Overview](${u('/overview')}): vault TVL, median 30-day APY against T-bills, breakdowns that add up to the header
- [Vaults](${u('/vaults')}): every product with TVL, 30-day APY, the provider-reported figure with its method, curator and category; multi-chain deployments of one product are grouped; each vault page has yield split, access pathway, contracts and incidents
- [Vaults, yield breakdown](${u('/vaults?view=yield')}): the same products with base yield, incentives, total and the spread to the 3-month T-bill
- [Lending markets](${u('/markets')}): Morpho and Tydro rates, utilization, oracles
- [Fixed rates](${u('/fixed-rates')}): Pendle principal tokens on Ethereum, Arbitrum and Monad, fixed rate to expiry at the last trade, expiry and pool liquidity, read on-chain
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
  const changelog = METHODOLOGY_CHANGELOG.map(
    (c) => `### ${c.version} (${c.date})\n\n${c.changes.map((x) => `- ${x}`).join('\n')}`,
  ).join('\n\n');
  return `# BearingInsider: methodology

> How every number on ${SITE_URL} is defined, version ${METHODOLOGY_VERSION}: the rules, the 30-day APY, categories, sources, incident and change rules, then every metric with its formula and the source behind it. Overview and links: ${u('/llms.txt')}.${METHODOLOGY_PUBLIC ? ` Page version: ${u('/methodology')}.` : ''}

${methodologyText(SITE_URL)}

# Metric dictionary

${groups.join('\n\n')}

## Changelog

${changelog}

## Tokenized equities

${EQUITIES_SECTION}
Notes: token supply is read from each token contract and divided by its decimals; the multiplier (uiMultiplier on Robinhood and Coinbase tokens, a rebasing factor on xStocks) is not applied to supply. xStocks circulating supply and price are Backed's. Chain totals are an upper bound on xStocks circulating supply because Backed pre-mints inventory. Ondo is shown per chain and never summed. Backpack Securities is issued by Trek Nexus Markets Ltd (BVI) and a token is a receipt for a pro rata beneficial entitlement under a bare trust, not a share.
`;
}
