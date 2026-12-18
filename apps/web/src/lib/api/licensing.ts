import {
  allPublic,
  applyLicence,
  LICENCE,
  licenceMeta,
  type FieldRule,
  type LicencePolicy,
  type LicenceMeta,
  type SourceKey,
  type SourceTag,
} from '@bearing/core/api';
import { MORPHO_READ_API_LAST_DAY, nestHistoryOnchain } from '@bearing/core';
import type { Universe, VaultSummary } from '@/lib/data';
import type { Provider } from '@bearing/registry';

/**
 * Which source fed which figure, per provider and per row, and the code that withholds figures of
 * sources that are not public (packages/core/src/api/licence.ts). Everything here is for the
 * public API and MCP; the website reads the same data ungated.
 */

export { LICENCE };
export type { LicencePolicy, SourceKey };

/** The source of a provider's headline figures (TVL, APY, capacity, listing numbers). */
export const PROVIDER_SOURCE: Record<Provider, SourceKey> = {
  midas: 'on-chain',
  avant: 'on-chain',
  atoma: 'on-chain',
  tydro: 'on-chain',
  // Vault list from factory logs; supply, share price, capacity, fees and terms read from the share
  // vaults and loans (pipeline accountable-vaults). Names, borrowers, visibility and incentives stay
  // Accountable's API (see the helpers below).
  accountable: 'on-chain',
  // Morpho vaults and markets are read on-chain (morpho-vaults-onchain, morpho-markets-onchain).
  morpho: 'on-chain',
  // Vault list from factory logs and figures from the vault contracts (pipeline lagoon-vaults);
  // curators from our registry. Incentives and native yields stay Lagoon's API (see below).
  lagoon: 'on-chain',
  // Read from the vault contracts by our indexer since 2026-12-18; the catalog (labels, rewards,
  // intrinsic yield, creation time) stays on Euler's API, see eulerKey and incentiveSourceKey.
  euler: 'on-chain',
  // Vault state, AUM, fees, prices, holders and the farm reward APY read from Solana since
  // 2026-12-18; the vault incentive APY stays Kamino API (incentiveSourceKey, the kamino rules below).
  kamino: 'on-chain',
  upshift: 'upshift-api',
  nest: 'nest-api',
  ember: 'ember-api',
  pareto: 'on-chain',
  concrete: 'on-chain',
  blockhouse: 'on-chain',
  // Read from public contracts by our indexer (pipeline onchain-vaults).
  sky: 'on-chain',
  ethena: 'on-chain',
  spark: 'on-chain',
  maple: 'on-chain',
  fluid: 'on-chain',
  circle: 'on-chain',
  centrifuge: 'on-chain',
  wildcat: 'wildcat-onchain',
  curvance: 'on-chain',
};

/** ApySource values to the licence source they belong to. */
export function apySourceKey(v: VaultSummary): SourceKey {
  // A Morpho row refreshed by the on-chain overlay has APY windows computed from share prices
  // read on-chain (APY_METHOD); every other Morpho row carries the API's averages.
  if (v.provider === 'morpho') return v.morpho?.onchainAt ? 'on-chain' : 'morpho-api';
  // Upshift and Ember: windows measured on the on-chain series, also when none has a figure (a
  // paused vault whose price has not moved).
  if (v.apySource === null && v.fieldSources?.price === 'on-chain' && v.apyWindows)
    return 'on-chain';
  switch (v.apySource) {
    case 'nav-30d':
    case 'morpho-onchain':
    case 'euler-onchain':
    case 'share-price-7d':
    case 'share-price-30d':
      return 'on-chain';
    // Our chain reads at both ends of the window, else a window that starts on a stored API point.
    case 'kamino-share-price':
      return v.kamino?.realised?.onchain ? 'on-chain' : 'kamino-api';
    case 'accountable-api':
    case 'morpho-api':
    case 'lagoon-api':
    case 'euler-api':
    case 'kamino-api':
    case 'upshift-api':
    case 'nest-api':
    case 'ember-api':
    case 'wildcat-onchain':
      return v.apySource;
    default:
      return PROVIDER_SOURCE[v.provider];
  }
}

/**
 * Source of an Euler vault's figures: on-chain when the row was read from the contracts, else the
 * API (snapshots before the on-chain reads, or a chain whose read failed while the API answered).
 */
const eulerKey = (v: VaultSummary): SourceKey => (v.euler?.onchainAt ? 'on-chain' : 'euler-api');

/** Source of the incentive rows: Merkl for Midas, Avant and Morpho; the issuer's API otherwise. */
export function incentiveSourceKey(v: VaultSummary): SourceKey {
  if (v.provider === 'midas' || v.provider === 'avant' || v.provider === 'morpho') return 'merkl';
  if (v.provider === 'atoma') return 'atoma-api';
  // Lagoon's native yields, airdrops and incentives come from its API only. A vault that lists
  // none has nothing of that source in its total.
  if (v.provider === 'lagoon') return v.yield?.incentives.length ? 'lagoon-api' : apySourceKey(v);
  // Accountable's points and token rewards come from its API.
  if (v.provider === 'accountable')
    return v.yield?.incentives.length ? 'accountable-api' : apySourceKey(v);
  // Euler's reward campaigns and the deposit asset's intrinsic yield come from its API.
  if (v.provider === 'euler') return 'euler-api';
  // Kamino: the farm reward row is read on Solana; the vault incentive row is Kamino's API, and so
  // is a farm figure the chain read could not value.
  if (v.provider === 'kamino')
    return v.kamino?.farmRewards?.src === 'chain' && !(v.kamino.incentives.incentives > 0)
      ? 'on-chain'
      : 'kamino-api';
  return PROVIDER_SOURCE[v.provider];
}

/**
 * Where a Morpho token's USD price came from: Chainlink feeds and DEX pools read by the indexer
 * ("Uniswap v3 EURCV/USDC pool 0x… on Ethereum") are on-chain, a market oracle price takes the
 * source of the loan price it is multiplied by, CoinGecko is CoinGecko, anything else (no stated
 * source) is the last Read API price.
 */
export function morphoAssetPriceKey(priceSource: string | null | undefined): SourceKey {
  const s = priceSource ?? '';
  if (s.startsWith('Chainlink') || s.startsWith('Uniswap') || s.startsWith('Curve '))
    return 'on-chain';
  if (s.startsWith('Morpho market oracle'))
    return morphoAssetPriceKey(s.slice(s.indexOf('×') + 1).trim());
  if (s.startsWith('CoinGecko')) return 'coingecko';
  return 'morpho-api';
}

/** TVL in USD is an amount times a USD price. */
function tvlSources(v: VaultSummary): SourceKey[] {
  // Upshift and Ember: on-chain per vault where we read its contracts, the API elsewhere.
  if (v.fieldSources) return v.fieldSources.tvl;
  if (v.provider === 'morpho')
    return v.morpho?.onchainAt
      ? [...new Set<SourceKey>(['on-chain', morphoAssetPriceKey(v.morpho.asset?.priceSource)])]
      : ['morpho-api'];
  // Euler: amounts read on-chain times the vault oracle's price (on-chain), or our fallback price
  // when the oracle gave none (Chainlink on-chain, else CoinGecko).
  if (v.provider === 'euler') {
    if (!v.euler?.onchainAt) return ['euler-api'];
    return coingeckoPriced({ assetUsd: v.euler.assetUsd ?? null })
      ? ['on-chain', 'coingecko']
      : ['on-chain'];
  }
  // Savings tokens are priced by Chainlink, or by our stored CoinGecko fallback, which may not be
  // passed on.
  if (v.onchain && coingeckoPriced(v.onchain)) return ['on-chain', 'coingecko'];
  // Lagoon: total assets read on-chain times the asset's price, whose source the row names; a row
  // without contract reads, or priced by Lagoon's own figure, is Lagoon's API.
  if (v.provider === 'lagoon') {
    const oc = v.lagoon?.onchain;
    if (!oc) return ['lagoon-api'];
    if (oc.priceSource === 'Lagoon API') return ['on-chain', 'lagoon-api'];
    return coingeckoPriced({ assetUsd: { source: oc.priceSource ?? '' } })
      ? ['on-chain', 'coingecko']
      : ['on-chain'];
  }
  // Accountable: supply times share price read on-chain, times our price of the asset; without our
  // price (or without contract reads) the USD figure is Accountable's.
  if (v.provider === 'accountable') {
    const oc = v.accountable?.onchain;
    if (!oc || oc.priceSource === null) return ['accountable-api'];
    return coingeckoPriced({ assetUsd: { source: oc.priceSource } })
      ? ['on-chain', 'coingecko']
      : ['on-chain'];
  }
  // Nest: the share count posted on Plume × rate, priced by Chainlink; the API when none is fresh.
  if (v.nest) return [v.nest.tvlSource === 'on-chain' ? 'on-chain' : 'nest-api'];
  // A Kamino snapshot from before the chain reads carries the API's TVL.
  if (v.kamino && !v.kamino.chain) return ['kamino-api'];
  return [PROVIDER_SOURCE[v.provider]];
}

/** True when the USD price of an on-chain savings token's deposit asset comes from CoinGecko. */
export const coingeckoPriced = (r: { assetUsd: { source: string } | null }) =>
  /coingecko/i.test(r.assetUsd?.source ?? '');

/** A Morpho vault's whole share-price series is our own reads: read on-chain, created after 4 Dec. */
function morphoSeriesOnchain(v: VaultSummary): boolean {
  const m = v.morpho;
  if (!m?.onchainAt || m.createdAt === null || m.createdAt === undefined) return false;
  const ms = m.createdAt > 1e12 ? m.createdAt : m.createdAt * 1000;
  return ms >= Date.parse(`${MORPHO_READ_API_LAST_DAY}T00:00:00Z`) + 86_400_000;
}

/** Source of the daily price or NAV series behind history, returns and the price block. */
export function priceSourceKey(v: VaultSummary): SourceKey {
  // Accountable's share-price series is read daily from the share contracts by our indexer.
  if (v.provider === 'accountable') return 'on-chain';
  // Lagoon's daily share price is read from the vault contract (vault_tvl_daily).
  if (v.provider === 'lagoon') return v.lagoon?.onchain ? 'on-chain' : 'lagoon-api';
  // Nest: rebuilt from the accountant's rate updates on Plume, except days carried from the API.
  if (v.nest) return nestPriceSource(v.nest);
  // Euler's chart is convertToAssets read by our indexer once a day (vault_tvl_daily).
  // Kamino's daily series holds Kamino API points until they age out (from 2026-12-18 on, our reads).
  if (v.kamino && (!v.kamino.series || v.kamino.series.apiUntil)) return 'kamino-api';
  // Morpho: the daily share price is read on-chain on overlay rows, but a vault created on or
  // before the last Read API day has that API's points in its series (returns go back to
  // inception), so the series stays that source.
  if (v.provider === 'morpho') return morphoSeriesOnchain(v) ? 'on-chain' : 'morpho-api';
  return v.fieldSources?.price ?? PROVIDER_SOURCE[v.provider];
}

/** 'on-chain' when every stored daily price of a Nest vault was read on Plume, else 'nest-api'. */
export const nestPriceSource = (n: Parameters<typeof nestHistoryOnchain>[0]): SourceKey =>
  nestHistoryOnchain(n) ? 'on-chain' : 'nest-api';

/** Source of 30-day net flows and holders: our indexer, for the providers it reads. */
const capacitySource = (v: VaultSummary): SourceKey =>
  v.provider === 'accountable'
    ? // The loan's maxCapacity over supply times share price, both read on-chain; else the API's.
      v.accountable?.onchainFields?.includes('capacity') && v.accountable.onchain
      ? 'on-chain'
      : 'accountable-api'
    : v.provider === 'euler'
      ? eulerKey(v)
      : v.provider === 'lagoon'
        ? // maxCap() over totalAssets(), both read from the vault contract.
          'on-chain'
        : (v.fieldSources?.capacity ?? PROVIDER_SOURCE[v.provider]);

/** Rules for the headline fields of a vault row. Paths are the VaultRow field names. */
export function rowRules(v: VaultSummary): FieldRule[] {
  const apy = [apySourceKey(v)];
  const inc = incentiveSourceKey(v);
  return [
    { path: 'tvlUsd', sources: tvlSources(v) },
    { path: 'netApy', sources: apy },
    { path: 'apySource', sources: apy },
    { path: 'capacityUsed', sources: [capacitySource(v)] },
    { path: 'netFlows30dUsd', sources: [PROVIDER_SOURCE[v.provider]] },
    { path: 'baseApy', sources: apy },
    { path: 'incentivesRate', sources: [inc] },
    { path: 'totalApy', sources: [...apy, inc] },
    { path: 'incentives', sources: [inc], blank: [] },
    { path: 'apyWindows', sources: apy },
    {
      path: 'tvlHeldInListedUsd',
      sources: v.fieldSources?.held ? [v.fieldSources.held] : tvlSources(v),
    },
    { path: 'belowHigh', sources: [priceSourceKey(v)] },
    { path: 'apyOutlier', sources: [...apy, priceSourceKey(v)] },
  ];
}

export interface Tags {
  withheld: string[];
  sources: SourceTag[];
  gated: SourceKey[];
}

/** Sanitised summaries remember what was withheld, so the row builder can report it. */
const GATED = new WeakMap<VaultSummary, Tags>();

/**
 * A copy of the summary with every figure of a non-public source removed (null, NaN inside the
 * yield, empty lists). The website's data is never touched. Idempotent for the same policy.
 */
export function gateSummary(v: VaultSummary, policy: LicencePolicy = LICENCE): VaultSummary {
  const known = GATED.get(v);
  if (known) return v;
  const y = v.yield;
  const counted = y?.incentives.filter((i) => i.inTotal) ?? [];
  // The fields as the row builder will see them, to be checked against the rules.
  const probe = {
    tvlUsd: v.tvlUsd,
    netApy: v.netApy,
    apySource: v.apySource,
    capacityUsed: v.capacityUsed,
    netFlows30dUsd: v.netFlows30dUsd,
    baseApy: y?.base ?? null,
    incentivesRate: y?.incentivesTracked ? counted.reduce((a, i) => a + (i.apy ?? 0), 0) : null,
    totalApy: y?.incentivesTracked ? y.total : null,
    incentives: y?.incentives ?? [],
    apyWindows: v.apyWindows ?? null,
    tvlHeldInListedUsd: v.tvlHeldInListedUsd ?? null,
    belowHigh: v.belowHigh ?? null,
    apyOutlier: v.netApy === null ? null : (v.apyOutlier ?? false),
  };
  const r = applyLicence(probe, rowRules(v), policy);
  const gated = r.withheld;
  const has = (p: string) => gated.includes(p);
  const out: VaultSummary = {
    ...v,
    tvlUsd: has('tvlUsd') ? null : v.tvlUsd,
    netApy: has('netApy') ? null : v.netApy,
    apySource: has('apySource') ? null : v.apySource,
    capacityUsed: has('capacityUsed') ? null : v.capacityUsed,
    netFlows30dUsd: has('netFlows30dUsd') ? null : v.netFlows30dUsd,
    spark: has('netApy') ? [] : v.spark,
    apyWindows: has('apyWindows') ? undefined : v.apyWindows,
    tvlHeldInListedUsd: has('tvlHeldInListedUsd') ? undefined : v.tvlHeldInListedUsd,
    belowHigh: has('belowHigh') ? undefined : v.belowHigh,
    apyOutlier: has('apyOutlier') ? undefined : v.apyOutlier,
    yield:
      y && (has('baseApy') || has('totalApy') || has('incentives'))
        ? {
            ...y,
            base: has('baseApy') ? Number.NaN : y.base,
            total: has('totalApy') ? Number.NaN : y.total,
            incentives: has('incentives') ? [] : y.incentives,
            merkl: has('incentives') ? undefined : y.merkl,
          }
        : y,
  };
  // The field-level flags are in the withheld list; "excluded" and outlier marks follow the
  // gated numbers so rankings built on the result stay consistent.
  if (out.tvlUsd === null && out.netApy === null) out.excluded = 'no-data';
  GATED.set(out, { withheld: r.withheld, sources: r.sources, gated: r.gated });
  return out;
}

/** What was withheld from a gated summary. Empty for one that never went through gateSummary. */
export const tagsOf = (v: VaultSummary): Tags =>
  GATED.get(v) ?? { withheld: [], sources: [], gated: [] };

/** The universe with every vault gated. Aggregates, sorts and filters must use this one. */
export function gateUniverse(u: Universe, policy: LicencePolicy = LICENCE): Universe {
  // The raw order is by TVL, which would give withheld figures away: sort again on what is shown.
  const vaults = u.vaults
    .map((v) => gateSummary(v, policy))
    .toSorted((a, b) => (b.tvlUsd ?? -1) - (a.tvlUsd ?? -1) || a.slug.localeCompare(b.slug));
  return { ...u, vaults };
}

/** Licence part of `meta` for a response built from these tags. */
export function metaFor(
  tags: Iterable<{ sources: readonly SourceTag[]; gated: readonly SourceKey[] }>,
  extra: SourceKey[] = [],
  policy: LicencePolicy = LICENCE,
): LicenceMeta {
  const sources = new Set<SourceKey>(extra);
  const gated = new Set<SourceKey>();
  for (const t of tags) {
    for (const s of t.sources) sources.add(s.source);
    for (const g of t.gated) gated.add(g);
  }
  return licenceMeta(sources, gated, policy);
}

/** True when a figure of this source may be served. */
export const servable = (key: SourceKey, policy: LicencePolicy = LICENCE) =>
  allPublic([key], policy);

/** Source key of a stored event's `source` column. */
export function eventSourceKey(source: string): SourceKey {
  switch (source) {
    case 'accountable-api':
    case 'morpho-api':
    case 'lagoon-api':
    case 'euler-api':
    case 'kamino-api':
    case 'upshift-api':
    case 'nest-api':
    case 'ember-api':
    case 'wildcat-onchain':
      return source;
    default:
      return 'on-chain'; // on-chain, onchain-snapshot, contract-facts, curated
  }
}

/** Providers whose figures are left out of the aggregates under this policy. */
export function gatedProviders(policy: LicencePolicy = LICENCE): Provider[] {
  return (Object.keys(PROVIDER_SOURCE) as Provider[]).filter(
    (p) => !allPublic([PROVIDER_SOURCE[p]], policy),
  );
}
