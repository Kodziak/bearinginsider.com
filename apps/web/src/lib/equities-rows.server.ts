import 'server-only';
import { XSTOCK_NETWORKS, xstockNetwork } from '@bearing/core';
import type { Facet } from '@/components/equities/equity-filters';
import { getEquities, getEquityGroups } from './equities';
import {
  countFacets,
  EQUITY_ISSUERS,
  equitiesHref,
  packEquities,
  queryEquities,
  unpackEquities,
  type EquityParams,
  type EquityRow,
  type FirstEquities,
  type PackedEquities,
} from './equities-list';
import { equityLogo } from './equity-logo';
import { getPriceIndex } from './equity-prices';
import { getDefiIndex } from './equity-usage';
import { chainLogo, providerLogo } from './logos';

/** Chain ids for networks outside the xStocks list. */
const EXTRA_CHAIN_IDS: Record<string, number> = {
  Base: 8453,
  'Robinhood Chain': 4663,
  Solana: 501,
};
/** Chains in the xStocks order, then the other issuers' chains, then non-EVM networks. */
const ORDER = [...XSTOCK_NETWORKS.map((n) => n.chainId), 8453, 4663, 501];
const CHAIN_RANK = (id: number | null) => {
  const i = ORDER.indexOf(id);
  return i < 0 ? 99 : i;
};

/** Every token of /equities as table rows, with the menus' issuers and chains. */
export async function getEquityList() {
  const [d, g, prices, defi] = await Promise.all([
    getEquities(),
    getEquityGroups(),
    getPriceIndex().catch(() => null),
    getDefiIndex().catch(() => null),
  ]);
  const issuers = new Set(d.equities.map((e) => e.issuer));
  const logoOf = new Map<string, string>();
  for (const e of d.equities) {
    const slug = e.logoSlug ?? e.slug;
    if (equityLogo(slug)) logoOf.set(e.slug, slug);
  }
  const rows: EquityRow[] = d.equities.map((e) => ({
    slug: e.slug,
    issuer: e.issuer,
    networks: e.networks,
    symbol: e.symbol,
    name: e.name,
    tokenIsin: e.tokenIsin,
    underlyingSymbol: e.underlyingSymbol,
    underlyingIsin: e.underlyingIsin,
    exchangeName: e.exchangeName,
    country: e.country,
    halted: e.halted,
    redemptionOnly: e.redemptionOnly,
    circulating: e.circulating,
    tvl: e.tvl,
    outsideTotal: e.outsideTotal,
    chainsDeployed: e.chainsDeployed,
    ...(e.maxChainSupply !== undefined ? { maxChainSupply: e.maxChainSupply } : {}),
    refPrice: prices?.bySlug.get(e.slug)?.ref?.value ?? null,
    dexPrice: prices?.bySlug.get(e.slug)?.dex?.value ?? null,
    dexDepth: prices?.bySlug.get(e.slug)?.dex?.quoteBalance ?? null,
    premium: prices?.bySlug.get(e.slug)?.premium.value ?? null,
    defi: defi?.bySlug.get(e.slug)?.length ?? 0,
  }));
  const usedInDefi = rows.filter((r) => (r.defi ?? 0) > 0).length;
  const columns = {
    dex: (prices?.traded ?? 0) > 0,
    premium: (prices?.withPremium ?? 0) > 0,
    defi: usedInDefi > 0,
  };
  const pack = (only?: ReadonlySet<string>): PackedEquities => {
    const groups = only ? g.groups.filter((x) => only.has(x.slug)) : g.groups;
    const listed = only ? new Set(groups.flatMap((x) => x.tokens)) : null;
    return packEquities(
      listed ? rows.filter((r) => listed.has(r.slug)) : rows,
      (r) => logoOf.get(r.slug) ?? null,
      groups,
    );
  };
  const issuerFacets: Facet[] = [...issuers].map((id) => ({
    value: id,
    label: EQUITY_ISSUERS[id] ?? id,
    logo: providerLogo(id),
  }));
  const chainFacets: Facet[] = d.networks
    .map((n) => {
      const x = xstockNetwork(n);
      const id = x?.chainId ?? EXTRA_CHAIN_IDS[n] ?? null;
      return { value: n, label: x?.label ?? n, logo: chainLogo(id ?? n.toLowerCase()), order: id };
    })
    .toSorted(
      (a, b) => CHAIN_RANK(a.order) - CHAIN_RANK(b.order) || a.label.localeCompare(b.label, 'en'),
    )
    .map(({ order: _o, ...f }) => f);
  return { d, g, prices, rows, columns, usedInDefi, issuerFacets, chainFacets, pack };
}

/** The page of the list a URL asks for, with the counts its menus show. */
export function firstEquities(
  list: Awaited<ReturnType<typeof getEquityList>>,
  p: EquityParams,
): FirstEquities {
  const stocks = unpackEquities(list.pack());
  const { rows, ...meta } = queryEquities(stocks, p);
  return {
    href: equitiesHref(p),
    params: p,
    packed: list.pack(new Set(rows.map((r) => r.stock.slug))),
    stocks: stocks.length,
    counts: countFacets(stocks, p, list.issuerFacets, list.chainFacets),
    ...meta,
  };
}
