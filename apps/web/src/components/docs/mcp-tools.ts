// TODO: render this from packages/core/src/mcp/tools.ts once the MCP server (agent E) ships it, so
// the docs cannot drift from the server.
export const MCP_TOOLS: { name: string; purpose: string; api: string }[] = [
  {
    name: 'search',
    purpose: 'Find vaults, providers, curators and markets by name, token or address.',
    api: '/vaults, /markets',
  },
  {
    name: 'list_vaults',
    purpose:
      'List vaults filtered by provider, category, chain, denomination and minimum TVL, sorted and paged.',
    api: '/vaults',
  },
  {
    name: 'get_vault',
    purpose:
      'Facts of one product: yield split, TVL, flows, curator, contracts, access and holders.',
    api: '/vaults/{slug}',
  },
  {
    name: 'get_vault_history',
    purpose: 'Daily share price or NAV, TVL and 30-day flows of one product.',
    api: '/vaults/{slug}/history',
  },
  {
    name: 'get_vault_returns',
    purpose:
      'Cumulative and annualised returns of one product over fixed windows, against the benchmark.',
    api: '/vaults/{slug}/returns',
  },
  {
    name: 'compare_vaults',
    purpose: 'Two to five products side by side, with the same fields as the list.',
    api: '/vaults',
  },
  {
    name: 'list_markets',
    purpose:
      'Lending markets (Morpho, Tydro, Aave, Spark, Compound, Euler, Curvance): rates, utilization, oracle, collateral.',
    api: '/markets',
  },
  {
    name: 'get_market',
    purpose: 'One lending market or reserve, with its parameters and contracts.',
    api: '/markets/{id}',
  },
  {
    name: 'list_events',
    purpose: 'Detected incidents and changes, filtered by product and time.',
    api: '/events',
  },
  {
    name: 'list_incidents',
    purpose: 'Documented incidents, each with its public sources and the day they were verified.',
    api: '/incidents/curated',
  },
  {
    name: 'get_overview',
    purpose: 'Tracked TVL by provider, category and chain, with the median APY.',
    api: '/overview',
  },
  {
    name: 'get_benchmarks',
    purpose: 'The 3-month Treasury bill and SOFR, latest and as a series.',
    api: '/benchmarks',
  },
];

export const MCP_PROMPTS: { name: string; title: string; purpose: string }[] = [
  {
    name: 'due_diligence',
    title: 'Due diligence on a vault',
    purpose:
      'Collects the facts of one product, with source and as-of: yield split, TVL, contracts, access, incidents. It lists facts and open questions; it does not give a verdict.',
  },
  {
    name: 'yields_above_tbill',
    title: 'Yields above the T-bill',
    purpose:
      'Lists products whose net APY is above the 3-month T-bill, with the spread in percentage points and the as-of time of each figure.',
  },
];
