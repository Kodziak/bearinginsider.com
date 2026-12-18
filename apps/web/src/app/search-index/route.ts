import { getAaveMarkets } from '@/lib/aave';
import { getCompound } from '@/lib/compound';
import { getCurvance } from '@/lib/curvance';
import { assetOptions, routeHref } from '@/lib/asset-routes';
import { familyOf, getRoutes } from '@/lib/routes';
import { statedApy } from '@/lib/house-apy';
import { getUniverse } from '@/lib/data';
import { docsTabs } from '@/lib/docs-flags';
import { getEquityGroups } from '@/lib/equities';
import { stockHref } from '@/lib/equity-groups';
import { chainLabel, initials, pct, usd } from '@/lib/format';
import { curatorLogo, productLogo, providerLogo } from '@/lib/logos';
import { tokenLogo } from '@/lib/token-logo';
import { equityLogo } from '@/lib/equity-logo';
import { filterFixedRates, fixedRateRows } from '@/lib/fixed-rates';
import { getPendleSnapshot } from '@/lib/fixed-rates.server';
import { getMorpho } from '@/lib/morpho';
import { PROVIDER_ORDER, PROVIDERS } from '@/lib/providers';
import type { SearchItem } from '@/lib/search';
import { METHODOLOGY_PUBLIC } from '@/lib/site';

const PAGES: [string, string, string][] = [
  ['/overview', 'Overview', 'Tracked TVL, APY against T-bills, TVL over time'],
  ['/vaults', 'Vaults', 'Every tracked product with TVL, APY and curator'],
  ['/vaults?view=yield', 'Yield breakdown', 'Base APY and incentives by vault'],
  ['/compare', 'Compare', 'Compare vaults side by side'],
  [
    '/markets',
    'Markets',
    'Morpho, Euler, Aave, SparkLend, Compound, Curvance and Tydro lending markets',
  ],
  ['/equities', 'Equities', 'Tokenized stocks and funds by issuer'],
  [
    '/equities/actions',
    'Corporate actions',
    'Dividends, splits and other events on xStocks tokens',
  ],
  ['/leveraged-yield', 'Leveraged yield', 'Looping a product as collateral'],
  ['/fixed-rates', 'Fixed rates', 'Pendle principal tokens: fixed rate to expiry'],
  ['/routes', 'Routes by asset', 'Where USDC, ETH or BTC can go: vaults, markets and loops'],
  ['/changes', 'Changes', 'Recently launched products and TVL moves'],
  ['/incidents', 'Incidents', 'Detected events and documented incidents'],
  ['/providers', 'Providers', 'Who issues or runs each product'],
  ['/strategies', 'Strategies', 'Plan where an asset goes and what it earns'],
  ['/watchlist', 'Watchlist', 'Products you saved and what changed on them'],
  ...(METHODOLOGY_PUBLIC
    ? ([['/methodology', 'Methodology', 'How every number is defined and sourced']] as [
        string,
        string,
        string,
      ][])
    : []),
];

/**
 * Everything the command palette can find, in one small JSON file fetched when the palette first
 * opens. Ordered by weight (TVL) inside each kind so ties in the match score keep the big ones first.
 */
export async function GET() {
  const [u, morpho, pools, compound, curvance, eq, routes, pendle] = await Promise.all([
    getUniverse(),
    getMorpho(),
    getAaveMarkets().catch(() => []),
    getCompound().catch(() => null),
    getCurvance().catch(() => null),
    getEquityGroups().catch(() => null),
    getRoutes().catch(() => null),
    getPendleSnapshot().catch(() => null),
  ]);
  const items: SearchItem[] = [];

  for (const [href, label, sub] of PAGES) items.push({ k: 'page', l: label, s: sub, h: href });
  // One entry per token with routes, so "usdc" also finds where USDC can go.
  for (const g of routes ? assetOptions(routes.routes, familyOf) : [])
    for (const a of g.assets)
      items.push({
        k: 'page',
        l: `Routes for ${a.symbol}`,
        s: `${a.routes} vaults, markets and loops that take ${a.symbol}`,
        h: routeHref({ asset: a.symbol }),
        x: `${a.symbol.toLowerCase()} where deposit supply lend`,
      });
  for (const tab of docsTabs()) {
    items.push({ k: 'page', l: tab.label, s: 'Developer documentation', h: tab.href });
  }

  for (const p of PROVIDER_ORDER) {
    const n = u.vaults.filter((v) => v.provider === p).length;
    if (!n && p !== 'tydro') continue;
    items.push({
      k: 'provider',
      l: PROVIDERS[p].name,
      s: `${PROVIDERS[p].role}${n ? ` · ${n} products` : ''}`,
      h: `/providers/${p}`,
      i: providerLogo(p),
      a: initials(PROVIDERS[p].name),
    });
  }

  // Token symbols that point at a product: Morpho knows some products under another spelling
  // (mF-ONE for mFONE), so a search for the symbol still finds the product.
  const aliases = new Map<string, Set<string>>();
  for (const m of morpho?.markets ?? []) {
    for (const t of [m.collateral, m.loan]) {
      if (!t.product) continue;
      const set = aliases.get(t.product.slug) ?? new Set<string>();
      set.add(t.symbol.toLowerCase());
      aliases.set(t.product.slug, set);
    }
  }
  const vaults = u.vaults.toSorted((a, b) => (b.tvlUsd ?? 0) - (a.tvlUsd ?? 0));
  const curators = new Map<string, { n: number; tvl: number }>();
  for (const v of vaults) {
    const addrs = [
      ...(v.ember?.chains ?? []),
      ...(v.pareto ? [{ address: v.pareto.address }, { address: v.pareto.token }] : []),
      ...(v.concrete ? [v.concrete] : []),
      ...(v.royco ? [{ address: v.royco.address }, { address: v.royco.kernel }] : []),
      v.morpho,
      v.lagoon,
      v.euler,
      v.atoma,
      v.earn,
      v.upshift,
      v.nest,
      v.onchain,
      v.wildcat,
    ]
      .map((x) => (x as { address?: unknown } | undefined)?.address)
      .filter((a): a is string => typeof a === 'string');
    items.push({
      k: 'vault',
      l: v.name,
      s: [
        PROVIDERS[v.provider].name,
        v.curator,
        v.chains.map(chainLabel).join(', '),
        v.tvlUsd !== null ? usd(v.tvlUsd) : null,
        statedApy(v) !== null ? `${pct(statedApy(v))} APY` : null,
      ]
        .filter(Boolean)
        .join(' · '),
      h: `/vaults/${v.slug}`,
      i: productLogo(v),
      a: initials(v.name),
      x: [
        v.slug,
        v.category,
        v.denomination,
        v.earn?.symbol,
        v.ember?.symbol,
        v.wildcat?.symbol,
        v.wildcat?.borrower,
        v.wildcat?.asset.symbol,
        ...(v.ember?.managers ?? []),
        v.pareto?.borrower.name,
        v.royco?.symbol,
        ...(aliases.get(v.slug) ?? []),
        ...addrs,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase(),
    });
    if (v.curator) {
      const c = curators.get(v.curator) ?? { n: 0, tvl: 0 };
      curators.set(v.curator, { n: c.n + 1, tvl: c.tvl + (v.tvlUsd ?? 0) });
    }
  }

  for (const [name, c] of [...curators].toSorted((a, b) => b[1].tvl - a[1].tvl)) {
    items.push({
      k: 'curator',
      l: name,
      s: `Curator · ${c.n} products · ${usd(c.tvl)}`,
      h: `/vaults?curator=${encodeURIComponent(name)}&all=1`,
      i: curatorLogo(name),
      a: initials(name),
    });
  }

  const pts = pendle ? fixedRateRows(pendle.snapshot, null, new Map()) : [];
  for (const r of filterFixedRates(pts, { chain: null, asset: null, sort: 'liquidity' })) {
    items.push({
      k: 'market',
      l: r.market.ptSymbol ?? `PT ${r.underlying}`,
      s: `Pendle principal token · ${chainLabel(r.chainId)} · ${pct(r.fixedRate)} fixed to expiry`,
      h: `/fixed-rates/${r.id}`,
      i: tokenLogo(r.chainId, r.market.yieldToken),
      a: initials(r.underlying),
      x: `pendle pt fixed ${r.underlying} ${r.market.market} ${r.market.pt}`.toLowerCase(),
    });
  }

  for (const m of (morpho?.markets ?? []).toSorted(
    (a, b) => (b.supplyUsd ?? 0) - (a.supplyUsd ?? 0),
  )) {
    items.push({
      k: 'market',
      l: `${m.collateral.symbol} / ${m.loan.symbol}`,
      s: [
        'Morpho market',
        chainLabel(m.chainId),
        `LLTV ${pct(m.lltv, 1)}`,
        m.supplyUsd !== null ? `${usd(m.supplyUsd)} supplied` : null,
      ]
        .filter(Boolean)
        .join(' · '),
      h: `/markets/${m.id}`,
      i:
        (m.collateral.product ? productLogo(m.collateral.product) : null) ??
        tokenLogo(m.chainId, m.collateral.address),
      a: initials(m.collateral.symbol),
      x: [m.marketId, m.collateral.address, m.loan.address].join(' ').toLowerCase(),
    });
  }

  for (const p of pools)
    for (const r of p.reserves) {
      items.push({
        k: 'market',
        l: r.symbol,
        s: `${p.name} reserve · ${chainLabel(r.chainId)}`,
        h: `/markets/aave/${r.id}`,
        i: tokenLogo(r.chainId, r.asset),
        a: initials(r.symbol),
        x: [r.id, r.asset].join(' ').toLowerCase(),
      });
    }

  for (const m of compound?.markets ?? []) {
    items.push({
      k: 'market',
      l: m.label,
      s: `Compound v3 market · ${chainLabel(m.chainId)}`,
      h: `/markets/compound/${m.id}`,
      i: tokenLogo(m.chainId, m.base.address),
      a: initials(m.base.symbol),
      x: [m.id, m.symbol, m.base.address].join(' ').toLowerCase(),
    });
  }

  for (const r of curvance?.rows ?? []) {
    items.push({
      k: 'market',
      l: r.label,
      s: `Curvance market · ${chainLabel(r.chainId)}`,
      h: `/markets/curvance/${r.id}`,
      i: tokenLogo(r.chainId, r.token.asset.address),
      a: initials(r.token.asset.symbol),
      x: [r.id, r.token.address, r.market.manager, r.token.asset.address].join(' ').toLowerCase(),
    });
  }

  // One item per stock or fund, biggest TVL first. The ticker, ISIN and token symbols match too.
  const stocks = (eq?.groups ?? []).map((g) => {
    const toks = g.tokens.flatMap((t) => eq?.tokens.get(t) ?? []);
    const tvl = toks.reduce((s, t) => s + (t.tvl ?? 0), 0);
    return { g, toks, tvl };
  });
  for (const { g, toks, tvl } of stocks.toSorted((a, b) => b.tvl - a.tvl)) {
    const logoSlug = toks.map((t) => t.logoSlug ?? t.slug).find((s) => equityLogo(s));
    const symbols = toks.map((t) => t.symbol);
    items.push({
      k: 'stock',
      l: g.name,
      s: [
        g.ticker,
        `${g.tokens.length} ${g.tokens.length === 1 ? 'issuer' : 'issuers'}`,
        tvl >= 1 ? usd(tvl) : null,
      ]
        .filter(Boolean)
        .join(' · '),
      h: stockHref(g.slug),
      i: logoSlug ? equityLogo(logoSlug) : null,
      a: initials(g.ticker),
      x: [g.isin, ...symbols].filter(Boolean).join(' ').toLowerCase(),
    });
  }

  return Response.json(items, {
    headers: { 'cache-control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=600' },
  });
}
