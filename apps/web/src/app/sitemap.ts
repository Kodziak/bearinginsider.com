import type { MetadataRoute } from 'next';
import { getAaveMarkets } from '@/lib/aave';
import { getCompound } from '@/lib/compound';
import { getCurvance } from '@/lib/curvance';
import { stockHref } from '@/lib/equity-groups';
import { getEquities, getEquityGroups } from '@/lib/equities';
import { getUniverse } from '@/lib/data';
import { fixedRateRows } from '@/lib/fixed-rates';
import { getPendleSnapshot } from '@/lib/fixed-rates.server';
import { getMorpho } from '@/lib/morpho';
import { PROVIDERS, SNAPSHOT_PROVIDERS } from '@/lib/providers';
import { docsTabs, TERMS_API_UPDATED } from '@/lib/docs-flags';
import { API_PUBLIC, METHODOLOGY_PUBLIC, SITE_URL } from '@/lib/site';
import { METHODOLOGY_CHANGELOG } from '@bearing/core';

/** Same form as each page's canonical (the home page has no trailing slash). */
const url = (path: string) => `${SITE_URL}${path === '/' ? '' : path}`;
const PROVIDER_SLUGS = Object.keys(PROVIDERS) as (keyof typeof PROVIDERS)[];
const EQUITY_SITEMAP_FLOOR_USD = 100_000;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [universe, morpho, pools, compound, curvance, equities, stocks, pendle] = await Promise.all(
    [
      getUniverse().catch(() => null),
      getMorpho().catch(() => null),
      getAaveMarkets().catch(() => []),
      getCompound().catch(() => null),
      getCurvance().catch(() => null),
      getEquities().catch(() => null),
      getEquityGroups().catch(() => null),
      getPendleSnapshot().catch(() => null),
    ],
  );
  const fixedRates = pendle ? fixedRateRows(pendle.snapshot, null, new Map()) : [];
  const updated = universe ? new Date(universe.updatedAt) : undefined;
  const pendleAt = pendle ? new Date(pendle.fetchedAt) : updated;
  const marketsAt = morpho ? new Date(morpho.snapshotAt) : updated;
  const equitiesAt = equities?.fetchedAt.market ? new Date(equities.fetchedAt.market) : updated;

  const pages: MetadataRoute.Sitemap = [
    { url: url('/'), lastModified: updated, changeFrequency: 'hourly', priority: 1 },
    { url: url('/overview'), lastModified: updated, changeFrequency: 'hourly', priority: 0.9 },
    { url: url('/vaults'), lastModified: updated, changeFrequency: 'hourly', priority: 0.9 },
    { url: url('/markets'), lastModified: marketsAt, changeFrequency: 'hourly', priority: 0.8 },
    {
      url: url('/terms'),
      lastModified: API_PUBLIC ? new Date(TERMS_API_UPDATED) : '2026-12-06',
      changeFrequency: 'yearly',
      priority: 0.1,
    },
    { url: url('/privacy'), lastModified: '2026-12-06', changeFrequency: 'yearly', priority: 0.1 },
    { url: url('/incidents'), lastModified: updated, changeFrequency: 'daily', priority: 0.6 },
    { url: url('/providers'), lastModified: updated, changeFrequency: 'daily', priority: 0.6 },
    {
      url: url('/leveraged-yield'),
      lastModified: marketsAt,
      changeFrequency: 'hourly',
      priority: 0.7,
    },
    ...(fixedRates.length
      ? [
          {
            url: url('/fixed-rates'),
            lastModified: pendleAt,
            changeFrequency: 'hourly' as const,
            priority: 0.7,
          },
        ]
      : []),
    { url: url('/routes'), lastModified: updated, changeFrequency: 'hourly', priority: 0.7 },
    { url: url('/strategies'), lastModified: updated, changeFrequency: 'weekly', priority: 0.6 },
    { url: url('/changes'), lastModified: updated, changeFrequency: 'daily', priority: 0.6 },
    ...(METHODOLOGY_PUBLIC
      ? [
          {
            url: url('/methodology'),
            lastModified: METHODOLOGY_CHANGELOG[0]!.date,
            changeFrequency: 'monthly' as const,
            priority: 0.5,
          },
        ]
      : []),
    ...(equities?.equities.length
      ? [
          {
            url: url('/equities'),
            lastModified: equitiesAt,
            changeFrequency: 'hourly' as const,
            priority: 0.7,
          },
          {
            url: url('/equities/actions'),
            lastModified: equitiesAt,
            changeFrequency: 'daily' as const,
            priority: 0.5,
          },
        ]
      : []),
    // A snapshot-sourced provider has no page until its first snapshot exists.
    ...PROVIDER_SLUGS.filter(
      (s) =>
        (!SNAPSHOT_PROVIDERS.includes(s) ||
          !universe ||
          universe.vaults.some((v) => v.provider === s)) &&
        (s !== 'curvance' || curvance || universe?.vaults.some((v) => v.provider === s)),
    ).map((s) => ({
      url: url(`/providers/${s}`),
      lastModified: updated,
      changeFrequency: 'daily' as const,
      priority: 0.6,
    })),
  ];
  // The developer docs, only for the pages that are on (docsTabs is empty while API_PUBLIC is off).
  const docs: MetadataRoute.Sitemap = docsTabs().map((t) => ({
    url: url(t.href),
    changeFrequency: 'weekly',
    priority: t.href === '/docs/api' ? 0.5 : 0.4,
  }));
  const vaults: MetadataRoute.Sitemap = (universe?.vaults ?? []).map((v) => ({
    url: url(`/vaults/${v.slug}`),
    lastModified: updated,
    changeFrequency: 'hourly',
    priority: 0.7,
  }));
  // Markets under the size floor are not worth a search result.
  const markets: MetadataRoute.Sitemap = (morpho?.markets ?? [])
    .filter((m) => !m.small)
    .map((m) => ({
      url: url(`/markets/${m.id}`),
      lastModified: marketsAt,
      changeFrequency: 'hourly',
      priority: 0.4,
    }));
  // Every Aave-style pool we read (Tydro, Aave v3 on Ethereum, SparkLend) and the Compound v3
  // markets, under the same size floor.
  const reserves: MetadataRoute.Sitemap = [
    ...pools.flatMap((p) =>
      p.reserves
        .filter((r) => !r.small)
        .map((r) => ({
          url: url(`/markets/aave/${r.id}`),
          lastModified: new Date(p.snapshotAt),
          changeFrequency: 'hourly' as const,
          priority: 0.4,
        })),
    ),
    ...(compound?.markets ?? [])
      .filter((m) => !m.small)
      .map((m) => ({
        url: url(`/markets/compound/${m.id}`),
        lastModified: new Date(compound!.snapshotAt),
        changeFrequency: 'hourly' as const,
        priority: 0.4,
      })),
    ...(curvance?.rows ?? [])
      .filter((r) => !r.small)
      .map((r) => ({
        url: url(`/markets/curvance/${r.id}`),
        lastModified: new Date(curvance!.snapshotAt),
        changeFrequency: 'hourly' as const,
        priority: 0.4,
      })),
  ];
  // Tokenized equities above the same floor as vaults: tiny ones are not worth a search result.
  const equityPages: MetadataRoute.Sitemap = (equities?.equities ?? [])
    .filter((e) => (e.tvl ?? 0) >= EQUITY_SITEMAP_FLOOR_USD)
    .map((e) => ({
      url: url(`/equities/${e.slug}`),
      lastModified: equitiesAt,
      changeFrequency: 'daily',
      priority: 0.4,
    }));
  // Stock pages: two or more tokens to compare, or priced TVL above the same floor.
  const stockPages: MetadataRoute.Sitemap = (stocks?.groups ?? [])
    .filter(
      (g) =>
        g.tokens.length >= 2 ||
        g.tokens.reduce((s, t) => s + (stocks!.tokens.get(t)?.tvl ?? 0), 0) >=
          EQUITY_SITEMAP_FLOOR_USD,
    )
    .map((g) => ({
      url: url(stockHref(g.slug)),
      lastModified: equitiesAt,
      changeFrequency: 'daily',
      priority: 0.5,
    }));
  const ptPages: MetadataRoute.Sitemap = fixedRates.map((r) => ({
    url: url(`/fixed-rates/${r.id}`),
    lastModified: pendleAt,
    changeFrequency: 'hourly',
    priority: 0.4,
  }));
  return [
    ...pages,
    ...docs,
    ...vaults,
    ...markets,
    ...reserves,
    ...ptPages,
    ...equityPages,
    ...stockPages,
  ];
}
