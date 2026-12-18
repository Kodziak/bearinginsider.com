import { YieldHeadline } from '@/components/vault/yield-headline';
import { IncidentReasons } from '@/components/vault/incident-reasons';
import { AuditsCard } from '@/components/vault/audits-card';
import { ProfileCard } from '@/components/vault/profile-card';
import { RollNumber } from '@/components/roll-number';
import { ArrowUpRight, ChevronRight, ExternalLink } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { TokenMark } from '@/components/token-mark';
import { AreaChart } from '@/components/area-chart';
import { DivergingBars } from '@/components/charts';
import { EventsCard } from '@/components/events/event-list';
import { CompareToggle } from '@/components/compare-toggle';
import { WatchToggle } from '@/components/watch-toggle';
import { RiskFactsCard } from '@/components/risk/risk-facts-card';
import { getRiskFactsFor } from '@/lib/risk-facts.server';
import { getTerms } from '@/lib/terms';
import { ListLink } from '@/components/list-return';
import { MetricLabel } from '@/components/metric-label';
import { AtomaHistory } from '@/components/onchain/atoma-history';
import { MidasDeposits } from '@/components/onchain/midas-deposits';
import { MidasRedemptionQueue } from '@/components/onchain/midas-redemption-queue';
import { NavCadence } from '@/components/onchain/nav-cadence';
import {
  getAtomaHistory,
  getMidasDeposits,
  getMidasRedemptions,
  getNavCadence,
} from '@/lib/onchain-facts';
import { ContractsControlCard } from '@/components/risk/contracts-control';
import { AccountableLoans } from '@/components/vault/accountable-loans';
import { getAccountableLoan } from '@/lib/accountable-loans';
import {
  MidasFeedsCard,
  MorphoOraclesCard,
  type OracleMarketRow,
} from '@/components/risk/price-oracles';
import { PositionRuler } from '@/components/position-ruler';
import { ReturnsSection } from '@/components/returns/returns-section';
import { VaultSkeleton } from '@/components/skeletons/vault-detail';
import { YieldCard } from '@/components/yield-breakdown';
import { AtomaSplitCard, ReturnSplitCard, VenueExposureCard } from '@/components/atoma-split';
import { apyRankable } from '@/lib/rankable';
import { getReturns } from '@/lib/returns';
import { getVaultTvl } from '@/lib/tvl-history';
import { VaultTvlCard } from '@/components/vault/tvl-card';
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from '@/components/page-header';
import { Avatar, Card, CardHeader, ChainMark, CuratorMark, Marked, Pill } from '@/components/ui';
import { curatorLogo, productLogo, providerLogo } from '@/lib/logos';
import { CATEGORY_COLOR, OTHER_COLOR } from '@/lib/palette';
import { getTbill, getTbillIndex, type Tbill, type TbillIndex } from '@/lib/benchmarks';
import type { AccountableOnchainField, VaultSummary } from '@/lib/data';
import { getUniverse, recordOnly, UNALLOCATED_ID } from '@/lib/data';
import { getProductEvents, getSnapshotTrackingStart, type ProductEvent } from '@/lib/events';
import {
  getMarketOracles,
  getProductFacts,
  type FactRow,
  type FeedFacts,
  type ProductFacts,
} from '@/lib/facts';
import { getMorpho } from '@/lib/morpho';
import { getMarketTokens } from '@/lib/morpho-params';
import { PROVIDERS } from '@/lib/providers';
import { pageMetadata } from '@/lib/seo';
import { getVaultSeo } from '@/lib/seo-data';
import {
  getAccountableExtra,
  getFlowsYear,
  getVaultDetail,
  productIndex,
  type AccountableExtra,
  type VaultDetail,
} from '@/lib/vault';
import { WhereUsed, type SupplyLink } from '@/components/vault/where-used';
import { AddressRef } from '@/components/vault/address-ref';
import { SectionIndex } from '@/components/vault/section-index';
import { getVaultUsage } from '@/lib/vault-usage';
import {
  KaminoAllocationsCard,
  KaminoExitColumn,
  KaminoExposureColumn,
  KaminoFactsCard,
} from '@/components/vault/kamino';
import {
  UpshiftAboutCard,
  UpshiftExitColumn,
  UpshiftExposureColumn,
  UpshiftFactsCard,
} from '@/components/vault/upshift';
import {
  BLOCKHOUSE_VAULT_PAGE,
  CONCRETE_APP,
  emberAppUrl,
  nestAppUrl,
  PARETO_LIVE_VAULTS,
} from '@bearing/core';
import {
  ConcreteAboutCard,
  ConcreteExitColumn,
  ConcreteExposureColumn,
  ConcreteFactsCard,
} from '@/components/vault/concrete';
import {
  EmberAboutCard,
  EmberExitColumn,
  EmberExposureColumn,
  EmberFactsCard,
} from '@/components/vault/ember';
import {
  ParetoAboutCard,
  ParetoExitColumn,
  ParetoExposureColumn,
  ParetoFactsCard,
} from '@/components/vault/pareto';
import {
  RoycoAboutCard,
  RoycoExitColumn,
  RoycoExposureColumn,
  RoycoFactsCard,
} from '@/components/vault/royco';
import {
  WildcatAboutCard,
  WildcatExitColumn,
  WildcatExposureColumn,
  WildcatFactsCard,
} from '@/components/vault/wildcat';
import {
  NestAboutCard,
  NestExitColumn,
  NestExposureColumn,
  NestFactsCard,
} from '@/components/vault/nest';
import {
  OnchainAboutCard,
  OnchainExitColumn,
  OnchainExposureColumn,
  OnchainFactsCard,
} from '@/components/vault/onchain';
import { FlowsYearCard } from '@/components/vault/flows-year-card';
import { SegmentedPanels } from '@/components/segmented-panels';
import type { FlowsYear } from '@/lib/vault';
import { houseApyOf } from '@/lib/house-apy';
import { whyNoApy, onHeadline, positionOf, reportedApy } from '@/lib/vault-position';
import {
  ATOMA_VAULTS,
  atomaVenueLabel,
  compareToBenchmark,
  eulerHookState,
  pegCoinOf,
  type MorphoMarketTokens,
} from '@bearing/core';
import { MiniPair } from '@/components/markets/token-pair';
import { earnsIn, pp, sameUnit } from '@/lib/yield-sources';
import { getPeg } from '@/lib/pegs';
import { PegCard } from '@/components/vault/peg-card';
import {
  signedUsd,
  signed,
  ISSUER_RUN,
  ago,
  belowHighLong,
  CATEGORY_LABEL,
  chainLabel,
  date,
  EXPLORER,
  initials,
  num,
  pct,
  ROLE_LABEL,
  usd,
} from '@/lib/format';

export async function generateMetadata({ params }: PageProps<'/vaults/[slug]'>): Promise<Metadata> {
  const { slug } = await params;
  const s = await getVaultSeo(slug).catch(() => null);
  if (!s) return { title: 'Vault not found', robots: { index: false } };
  return pageMetadata({ title: s.title, description: s.description, path: `/vaults/${slug}` });
}

export default function VaultPage({ params }: PageProps<'/vaults/[slug]'>) {
  return (
    <div className="mx-auto max-w-[1600px]">
      <Suspense fallback={<VaultSkeleton />}>
        <Vault params={params} />
      </Suspense>
    </div>
  );
}

/** Accountable's permissionLevel, labelled as its own app labels it (checked 2026-12-05). */
const ACCOUNTABLE_ACCESS: Record<number, string> = {
  0: 'Permissionless',
  1: 'KYC required',
  2: 'Whitelist only',
};

const IMPLEMENTATION: Record<string, string> = {
  OPEN_TERM: 'Open-term loan',
  COLLATERAL_FIXED_TERM: 'Collateralised fixed-term loan',
  EARLY_EXIT: 'Loan with early exit',
  YIELD_STRATEGY_V1_1: 'Yield strategy v1.1',
  LOOPING: 'Looping vault',
};

/** Name and home of every provider, from the shared map so a new provider can't be missing here. */
const PROVIDER_URL = PROVIDERS;

const MORPHO_CHAIN_SLUG: Record<number, string> = {
  1: 'ethereum',
  42161: 'arbitrum',
  143: 'monad',
};

/** The vault's own page on Morpho; the provider home for a chain we have no slug for. */
function morphoVaultUrl(m: NonNullable<VaultSummary['morpho']>): string {
  const chain = MORPHO_CHAIN_SLUG[m.chainId];
  return chain ? `https://app.morpho.org/${chain}/vault/${m.address}` : PROVIDER_URL.morpho.url;
}

/** The vault's own page at its provider where there is one, the provider home otherwise. */
function openUrl(v: VaultSummary): string {
  if (v.lagoon) return v.lagoon.appUrl;
  if (v.euler) return v.euler.appUrl;
  if (v.kamino) return v.kamino.appUrl;
  if (v.nest) return v.nest.apiListed === false ? PROVIDER_URL.nest.url : nestAppUrl(v.nest.slug);
  if (v.ember) return emberAppUrl(v.ember.symbol);
  if (v.provider === 'blockhouse') return BLOCKHOUSE_VAULT_PAGE;
  if (v.pareto) return PARETO_LIVE_VAULTS;
  if (v.wildcat) return PROVIDER_URL.wildcat.url;
  if (v.concrete) return CONCRETE_APP;
  if (v.onchain) return v.onchain.product.docsUrl;
  if (v.atoma) return ATOMA_VAULTS.find((x) => x.slug === v.slug)?.app ?? PROVIDER_URL.atoma.url;
  return PROVIDER_URL[v.provider].url;
}

/** Timelock in seconds as days, hours or minutes. */
function duration(seconds: number | null): string {
  if (seconds === null) return '—';
  if (seconds === 0) return 'None';
  if (seconds % 86_400 === 0) return `${seconds / 86_400} ${seconds === 86_400 ? 'day' : 'days'}`;
  if (seconds % 3_600 === 0) return `${seconds / 3_600} ${seconds === 3_600 ? 'hour' : 'hours'}`;
  return `${Math.round(seconds / 60)} min`;
}

/** Capacity in asset units: millions, thousands or plain, so a BTC vault does not read 0.0M. */
const capText = (c: number) =>
  c >= 1e6 ? `${num(c / 1e6, 1)}M` : c >= 1e3 ? `${num(c / 1e3, 1)}K` : num(c, 2);

/**
 * The window behind a Midas headline Net APY: the two NAV observations lib/data.ts used (the same
 * window Returns by period shows), with the days actually between them.
 */
function navWindowText(d: VaultDetail): string {
  const w = d.summary.apyWindows?.spans?.d30;
  if (!w) return '30d NAV change to the newest NAV, annualised';
  return `${num(w.actualDays, 1)} days, ${date(w.fromT)} – ${date(w.toT)}, annualised`;
}

/** Midas deposit and redemption settings read from contract events. */
function midasConfig(d: VaultDetail) {
  const roleOf = new Map(d.contracts.map((c) => [c.address.toLowerCase(), c.role]));
  const cfg = (event: string, role: string) =>
    d.config.find((c) => c.event === event && roleOf.get(c.vault) === role);
  return {
    minAmount: cfg('SetMinAmount', 'midas.deposit_vault'),
    fee: cfg('SetInstantFee', 'midas.redemption_vault'),
    limit: cfg('SetInstantDailyLimit', 'midas.redemption_vault'),
  };
}

/** CoinGecko id of the vault's asset when it is a tracked stablecoin, matched by contract address. */
/** The vault's deposit asset by chain and address, when the venue's data names it. */
function assetRefOf(v: VaultSummary): { chain: number | 'solana'; address: string } | null {
  if (v.kamino)
    return v.kamino.asset.mint ? { chain: 'solana', address: v.kamino.asset.mint } : null;
  const asset = (v.morpho?.asset ?? v.lagoon?.asset ?? v.euler?.asset ?? v.atoma?.asset) as
    { address?: unknown } | undefined;
  const chainId = v.morpho?.chainId ?? v.chains[0];
  return typeof asset?.address === 'string' && chainId !== undefined
    ? { chain: chainId, address: asset.address }
    : null;
}

function pegIdOf(v: VaultSummary): string | null {
  const ref = assetRefOf(v);
  return ref && ref.chain !== 'solana' ? pegCoinOf(ref.chain, ref.address) : null;
}

const isFeedRow = (r: ProductFacts['contracts'][number]): r is FactRow<FeedFacts> =>
  r.facts.kind === 'feed';

async function Vault({ params }: { params: PageProps<'/vaults/[slug]'>['params'] }) {
  const { slug } = await params;
  const [d, universe, tbill, tbillIndex, facts, events, trackedSince, morphoData] =
    await Promise.all([
      getVaultDetail(slug),
      getUniverse(),
      getTbill(),
      getTbillIndex(),
      getProductFacts(slug),
      getProductEvents(slug),
      getSnapshotTrackingStart(slug),
      getMorpho(),
    ]);
  if (!d) notFound();
  const v = d.summary;
  const isMidas = v.provider === 'midas';
  const pegId = pegIdOf(v);
  const [
    tvl,
    flowsYear,
    usage,
    accountableExtra,
    redemptions,
    deposits,
    cadence,
    atomaHistory,
    accountableLoan,
    peg,
    risk,
  ] = await Promise.all([
    getVaultTvl(d, universe),
    getFlowsYear(d),
    getVaultUsage(d, universe),
    v.accountable ? getAccountableExtra(v.accountable.id) : Promise.resolve(null),
    isMidas ? getMidasRedemptions(v.slug) : Promise.resolve(null),
    isMidas ? getMidasDeposits(v.slug) : Promise.resolve(null),
    isMidas ? getNavCadence(v.slug) : Promise.resolve(null),
    v.atoma ? getAtomaHistory(v.slug) : Promise.resolve(null),
    v.accountable ? getAccountableLoan(v.slug) : Promise.resolve(null),
    pegId ? getPeg(pegId).catch(() => null) : Promise.resolve(null),
    getRiskFactsFor(
      v,
      universe,
      getTerms(universe).catch(() => null),
      d.holders ? { count: d.holders.count, top10Share: d.holders.top10Share } : null,
    ).catch(() => null),
  ]);
  const provider = PROVIDER_URL[v.provider];
  const eventsCard = (
    <EventsCard
      events={events}
      provider={v.provider}
      providerName={provider.name}
      trackedSince={trackedSince}
      slug={v.slug}
      curator={v.curator}
    />
  );
  const flowsColumn = <FlowsCard d={d} year={flowsYear} />;
  const pos = positionOf(v, universe.vaults, tbill?.apy ?? null);
  const y = v.yield;
  const counted = y ? y.incentives.filter((i) => i.inTotal && (i.apy ?? 0) > 0) : [];
  const incentives = counted.length ? counted.reduce((a, i) => a + (i.apy ?? 0), 0) : null;
  const m = v.morpho;
  const marketLinks = m ? marketLinksOf(m, morphoData?.markets ?? []) : null;
  const marketTokens = m
    ? await getMarketTokens(
        m.chainId,
        m.allocations.map((a) => a.marketId),
      )
    : new Map<string, MorphoMarketTokens>();
  const oracleRows: OracleMarketRow[] =
    m && marketLinks
      ? m.allocations
          .filter((a) => a.supplyAssets > 0 && a.marketId !== UNALLOCATED_ID)
          .toSorted((a, b) => b.share - a.share)
          .map((a) => {
            const link = marketLinks.get(a.marketId)!;
            return {
              chainId: m.chainId,
              marketId: a.marketId,
              label: marketName(a),
              share: a.share,
              href: link.href,
              external: link.external,
            };
          })
      : [];
  const oracles = m
    ? await getMarketOracles(
        oracleRows.map((r) => ({
          chainId: r.chainId,
          marketId: r.marketId,
          oracle:
            morphoData?.markets.find((x) => x.id === `${r.chainId}-${r.marketId.toLowerCase()}`)
              ?.oracle ?? null,
        })),
      )
    : null;
  const collateral = usage.collateral;
  const supplies: SupplyLink[] =
    m && marketLinks
      ? m.allocations
          .filter((a) => a.supplyAssets > 0 && a.marketId !== UNALLOCATED_ID)
          .map((a) => ({ a, link: marketLinks.get(a.marketId) }))
          .filter((x) => x.link)
          .toSorted((p, q) => q.a.share - p.a.share)
          .slice(0, 6)
          .map((x) => ({
            href: x.link!.href,
            label: marketName(x.a),
            share: x.a.share,
            external: x.link!.external,
          }))
      : [];
  const usageSymbol =
    v.morpho?.symbol ??
    collateral.morpho[0]?.collateral ??
    collateral.tydro[0]?.symbol ??
    v.earn?.symbol ??
    v.name;
  const hasUsage =
    collateral.morpho.length > 0 ||
    collateral.tydro.length > 0 ||
    usage.euler.length > 0 ||
    supplies.length > 0;
  const usageCard = (
    <WhereUsed
      use={collateral}
      euler={usage.euler}
      supplies={supplies}
      symbol={usageSymbol}
      leverage={
        collateral.morpho.some((x) => !x.small) ||
        collateral.tydro.length > 0 ||
        usage.euler.length > 0
      }
    />
  );
  const earn = v.earn;
  const structure = m
    ? `Morpho vault ${m.version.toUpperCase()}`
    : earn
      ? earn.tranche === 'senior'
        ? 'Senior tranche (ERC-4626)'
        : 'Junior tranche (price feed)'
      : v.provider === 'midas'
        ? 'Midas tokenized product'
        : v.atoma
          ? `Atoma vault (ERC-4626, ${epochText(v.atoma.epochDurationSec)} withdrawal epochs)`
          : v.lagoon
            ? `Lagoon vault (ERC-7540${v.lagoon.version ? `, ${v.lagoon.version}` : ''})`
            : v.euler
              ? 'Euler lending vault (EVK, ERC-4626)'
              : v.kamino
                ? 'Kamino Earn vault (Solana)'
                : v.upshift
                  ? `Upshift vault${v.upshift.publicType ? ` (${v.upshift.publicType})` : ''}`
                  : v.nest
                    ? 'Nest vault on Plume (share token bridged to other chains)'
                    : v.ember
                      ? 'Ember vault (receipt token)'
                      : v.concrete
                        ? 'Concrete Earn V2 vault (ERC-4626, share token is the vault)'
                        : v.royco
                          ? `Royco ${v.royco.kind} tranche over Bedrock shares`
                          : v.pareto
                            ? 'Pareto credit vault (IdleCDOEpochVariant, AA tranche token)'
                            : v.wildcat
                              ? 'Wildcat market (rebasing token)'
                              : v.onchain
                                ? v.onchain.product.price.kind === 'oracle'
                                  ? 'Fund token priced by an on-chain oracle'
                                  : v.onchain.product.price.kind === 'centrifuge-vault'
                                    ? 'Fund share token (ERC-7540 vaults)'
                                    : 'Savings token (ERC-4626)'
                                : (IMPLEMENTATION[v.accountable?.implementation ?? ''] ??
                                  v.accountable?.implementation);
  const asset =
    m?.asset.symbol ??
    v.accountable?.assetSymbol ??
    v.atoma?.asset.symbol ??
    v.lagoon?.asset.symbol ??
    v.euler?.asset.symbol ??
    v.kamino?.asset.symbol ??
    v.upshift?.depositSymbol ??
    v.ember?.deposit.symbol ??
    v.pareto?.asset.symbol ??
    v.wildcat?.asset.symbol ??
    v.concrete?.asset.symbol ??
    (v.royco ? 'USDC' : undefined) ??
    v.onchain?.product.asset.symbol ??
    v.denomination;
  const assetRef = assetRefOf(v);
  const chainsText = v.chains.map(chainLabel).join(', ');
  // Who runs or vouches for the product, with a link where we have a page for them.
  const who: { label: string; name: string; href?: string; logo?: string | null } = m
    ? {
        label: 'Curator',
        name: m.curator.name,
        href: `/vaults?curator=${encodeURIComponent(m.curator.name)}&all=1`,
        logo: curatorLogo(m.curator.name),
      }
    : v.provider === 'accountable'
      ? {
          label: 'Verifier',
          name: 'Accountable',
          href: '/providers/accountable',
          logo: providerLogo('accountable'),
        }
      : v.lagoon || v.euler || v.upshift || v.ember
        ? v.curator
          ? {
              label: v.ember ? 'Manager' : 'Curator',
              name: v.curator,
              href: `/vaults?curator=${encodeURIComponent(v.curator)}&all=1`,
              logo: curatorLogo(v.curator),
            }
          : { label: 'Curator', name: 'Not listed' }
        : v.kamino || v.nest || v.onchain || v.pareto || v.wildcat || v.concrete || v.royco
          ? {
              label: 'Protocol',
              name: PROVIDERS[v.provider].name,
              href: `/providers/${v.provider}`,
              logo: providerLogo(v.provider),
            }
          : {
              label: PROVIDERS[v.provider].role,
              name: PROVIDERS[v.provider].name,
              href: `/providers/${v.provider}`,
              logo: providerLogo(v.provider),
            };
  const headFacts: { label: string; value: ReactNode }[] = [
    ...(structure ? [{ label: 'Structure', value: structure }] : []),
    {
      label: v.provider === 'midas' ? 'NAV in' : 'Asset',
      value: (
        <span className="inline-flex items-center gap-1.5">
          {assetRef ? (
            <TokenMark chain={assetRef.chain} address={assetRef.address} symbol={asset} size={16} />
          ) : null}
          {asset} on {chainsText}
        </span>
      ),
    },
    ...(v.tvlUsd === null
      ? []
      : [
          {
            label: 'TVL',
            // Read by scripts/site-audit.mjs to compare with the /vaults row.
            value: <span data-metric="tvl">{usd(v.tvlUsd)}</span>,
          },
        ]),
    {
      label: who.label,
      value: who.href ? (
        <Link href={who.href} className="inline-flex items-center gap-1.5 hover:underline">
          {who.logo ? <Avatar text="" src={who.logo} size={16} /> : null}
          {who.name}
        </Link>
      ) : (
        who.name
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <SectionIndex
        items={[
          { id: 'earn', label: 'Earn' },
          { id: 'exposure', label: 'Exposure' },
          { id: 'exit', label: 'Exit' },
          { id: 'returns', label: 'Returns' },
          ...(risk ? [{ id: 'risk-facts', label: 'Risk facts' }] : []),
          { id: 'breakdown', label: 'Yield breakdown' },
          { id: 'activity', label: 'Activity' },
          ...(hasUsage ? [{ id: 'where-used', label: 'Where used' }] : []),
          { id: 'data', label: 'Verify the data' },
        ]}
      />
      <Card className="overflow-hidden">
        <div className="px-4 pt-5 pb-6 sm:px-6 lg:px-8 lg:pt-7 lg:pb-8">
          <nav className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
            <ListLink base="/vaults" className="hover:text-ink">
              Vaults
            </ListLink>
            <ChevronRight size={13} />
            <Link
              href={`/providers/${v.provider}`}
              className="inline-flex items-center gap-1.5 hover:text-ink"
            >
              {providerLogo(v.provider) ? (
                <Avatar text="" src={providerLogo(v.provider)} size={16} />
              ) : null}
              {provider.name}
            </Link>
            {v.curator && v.curator !== provider.name && !ISSUER_RUN.has(v.provider) ? (
              <>
                <ChevronRight size={13} />
                <Link
                  href={`/vaults?curator=${encodeURIComponent(v.curator)}&all=1`}
                  className="inline-flex items-center gap-1.5 hover:text-ink"
                >
                  {curatorLogo(v.curator) ? (
                    <Avatar text="" src={curatorLogo(v.curator)} size={16} />
                  ) : null}
                  {v.curator}
                </Link>
              </>
            ) : null}
          </nav>
          <div className="mt-4 flex flex-col items-start justify-between gap-4 sm:flex-row sm:gap-6">
            <div className="min-w-0">
              <div className="flex items-center gap-3 lg:gap-4">
                <span className="sm:hidden">
                  <Avatar text={initials(v.name)} src={productLogo(v)} tone="soft" size={36} />
                </span>
                <span className="hidden sm:block">
                  <Avatar text={initials(v.name)} src={productLogo(v)} tone="soft" size={48} />
                </span>
                <h1 className="min-w-0 text-[28px] leading-[1.1] font-medium tracking-[-0.03em] sm:text-[34px] lg:text-[40px]">
                  {v.name}
                </h1>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Pill tone="ink" dot={CATEGORY_COLOR[v.category] ?? OTHER_COLOR}>
                  {CATEGORY_LABEL[v.category]}
                </Pill>
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:flex sm:flex-wrap sm:gap-x-8">
                {headFacts.map((f) => (
                  <div
                    key={f.label}
                    className={`min-w-0 ${f.label === 'Structure' ? 'max-sm:col-span-2' : ''}`}
                  >
                    <dt className="text-[12px] text-muted">{f.label}</dt>
                    <dd className="mt-0.5 text-[15px] text-ink">{f.value}</dd>
                  </div>
                ))}
              </dl>
              {v.belowHigh ? (
                <p className="mt-2 text-[13px] text-muted">{belowHighLong(v.belowHigh)}</p>
              ) : null}
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <WatchToggle slug={v.slug} name={v.name} />
              <CompareToggle slug={v.slug} name={v.name} />
              <a
                href={`/vaults/${v.slug}/feed.xml`}
                className={BUTTON_SECONDARY}
                title="RSS feed of incidents and changes for this vault"
              >
                RSS
              </a>
              <a
                href={m ? morphoVaultUrl(m) : openUrl(v)}
                target="_blank"
                rel="noreferrer"
                className={BUTTON_PRIMARY}
              >
                Open on {provider.name} <ArrowUpRight size={15} />
              </a>
            </div>
          </div>

          <div className="mt-9">
            <YieldHeadline
              v={v}
              pos={pos}
              tbillApy={pos.usd && tbill ? tbill.apy : null}
              reported={
                reportedApy(v) === null ? null : { provider: provider.name, apy: reportedApy(v)! }
              }
            />
          </div>
          {pos.showRuler ? (
            <div className="mt-6">
              <PositionRuler
                pos={pos}
                base={pos.headline}
                total={pos.headline}
                incentives={incentives}
                tracked={y?.incentivesTracked ?? true}
              />
              {pos.reason ? <p className="mt-1 text-[13px] text-muted">{pos.reason}</p> : null}
              <p className="mt-2 text-[12px] text-faint">
                Each grey dot is another {pos.unit} product above $100K TVL with a realised 30-day
                share-price or NAV APY, plotted at that figure without incentives. Products without
                one are left out.
                {pos.tbill !== null ? ' The shaded zone is above the 3-month T-bill.' : ''}
              </p>
            </div>
          ) : (
            <p className="mt-4 text-[14px] text-muted">
              {pos.reason ?? 'Fewer than three comparable products, so there is no scale to draw.'}
              {pos.reason && pos.peers.length < 3
                ? pos.peers.length === 0
                  ? ` No other ${pos.unit} product has a realised 30-day APY, so there is no scale to draw.`
                  : ` Only ${pos.peers.length} other ${pos.unit} ${pos.peers.length === 1 ? 'product has' : 'products have'} a realised 30-day APY, too few for a scale.`
                : ''}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 border-t border-rule lg:grid-cols-3">
          <ColumnFrame>
            <EarnColumn v={v} tbill={tbill} />
          </ColumnFrame>
          <ColumnFrame>
            {m ? (
              <MorphoExposureColumn m={m} tokens={marketTokens} />
            ) : earn ? (
              <AvantTrancheColumn d={d} e={earn} />
            ) : v.atoma ? (
              <AtomaExposureColumn d={d} a={v.atoma} />
            ) : v.lagoon ? (
              <LagoonExposureColumn l={v.lagoon} curator={v.curator} />
            ) : v.euler ? (
              <EulerExposureColumn e={v.euler} curator={v.curator} />
            ) : v.kamino ? (
              <KaminoExposureColumn k={v.kamino} />
            ) : v.upshift ? (
              <UpshiftExposureColumn u={v.upshift} />
            ) : v.nest ? (
              <NestExposureColumn
                n={v.nest}
                v={v}
                listed={
                  new Map(
                    universe.vaults.flatMap((x) =>
                      x.nest ? [[x.nest.slug, x.name] as const] : [],
                    ),
                  )
                }
              />
            ) : v.ember ? (
              <EmberExposureColumn
                e={v.ember}
                v={v}
                listed={
                  new Map(
                    universe.vaults.flatMap((x) => (x.ember ? [[x.ember.symbol, x.name]] : [])),
                  )
                }
              />
            ) : v.pareto ? (
              <ParetoExposureColumn p={v.pareto} />
            ) : v.wildcat ? (
              <WildcatExposureColumn w={v.wildcat} v={v} />
            ) : v.concrete ? (
              <ConcreteExposureColumn c={v.concrete} />
            ) : v.royco ? (
              <RoycoExposureColumn r={v.royco} />
            ) : v.onchain ? (
              <OnchainExposureColumn o={v.onchain} />
            ) : (
              <ExposureColumn d={d} />
            )}
          </ColumnFrame>
          <ColumnFrame>
            {m ? (
              <MorphoExitColumn m={m} />
            ) : earn ? (
              <AvantCooldownColumn d={d} e={earn} />
            ) : v.atoma ? (
              <AtomaExitColumn d={d} a={v.atoma} />
            ) : v.lagoon ? (
              <LagoonExitColumn l={v.lagoon} />
            ) : v.euler ? (
              <EulerExitColumn e={v.euler} capacityUsed={v.capacityUsed} />
            ) : v.kamino ? (
              <KaminoExitColumn k={v.kamino} />
            ) : v.upshift ? (
              <UpshiftExitColumn u={v.upshift} />
            ) : v.nest ? (
              <NestExitColumn n={v.nest} />
            ) : v.ember ? (
              <EmberExitColumn e={v.ember} />
            ) : v.pareto ? (
              <ParetoExitColumn p={v.pareto} now={d.now} />
            ) : v.wildcat ? (
              <WildcatExitColumn w={v.wildcat} />
            ) : v.concrete ? (
              <ConcreteExitColumn c={v.concrete} />
            ) : v.royco ? (
              <RoycoExitColumn r={v.royco} />
            ) : v.onchain ? (
              <OnchainExitColumn v={v} o={v.onchain} now={d.now} />
            ) : (
              <ExitColumn d={d} />
            )}
          </ColumnFrame>
        </div>

        <div
          id="returns"
          className="grid scroll-mt-32 grid-cols-1 gap-8 border-t border-rule px-4 py-6 max-sm:scroll-mt-20 sm:px-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-12 lg:px-8 lg:py-8"
        >
          <PerformanceChart d={d} tbillIndex={tbillIndex} usd={pos.usd} events={events} />
          <NearestPeers v={v} all={universe.vaults} headline={pos.headline} />
        </div>
      </Card>

      {risk ? (
        <div id="risk-facts" className="scroll-mt-32 max-sm:scroll-mt-20">
          <RiskFactsCard
            facts={risk}
            anchors={{
              audits: 'audits',
              control: 'control',
              price:
                risk.price.kind === 'nav-feed'
                  ? 'price-source'
                  : risk.price.kind === 'erc4626'
                    ? 'control'
                    : 'returns',
              holders: 'exposure',
              exit: 'exit',
              incidents: 'activity',
            }}
          />
        </div>
      ) : null}
      <div
        id="breakdown"
        className="grid scroll-mt-32 grid-cols-1 gap-6 max-sm:scroll-mt-20 lg:grid-cols-2"
      >
        <YieldCard
          y={onHeadline(v)}
          headline={pos.headline}
          house={reportedApy(v) === null ? null : { days: v.houseApy!.days }}
          belowHigh={v.belowHigh}
          tbill={tbill}
          usdProduct={v.denomination === 'USD'}
        />
        <ProviderFactsCard d={d} extra={accountableExtra} />
      </div>
      <div id="activity" className="flex scroll-mt-32 flex-col gap-6 max-sm:scroll-mt-20">
        <ProfileCard slug={v.slug} />
        <IncidentReasons slug={v.slug} />
        {v.accountable ? <AccountableLoans data={accountableLoan} /> : null}
        {v.atoma ? (
          <>
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <AtomaSplitCard a={v.atoma} netApy={v.netApy} />
              <ReturnSplitCard a={v.atoma} />
            </div>
            <AtomaHistory data={atomaHistory} />
          </>
        ) : null}
        {(m && marketLinks) || earn ? (
          <ReturnsSection result={await getReturns(v.slug, d)} />
        ) : null}
        {m && marketLinks ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <AllocationsCard m={m} links={marketLinks} tokens={marketTokens} />
            {eventsCard}
          </div>
        ) : earn ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {flowsColumn}
            {eventsCard}
          </div>
        ) : v.lagoon ? (
          <>
            <ReturnsSection result={await getReturns(v.slug, d)} />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <PathwayCard d={d} />
              <div className="flex flex-col gap-6 [&>*:last-child]:flex-1">
                <LagoonAboutCard l={v.lagoon} />
                {eventsCard}
              </div>
            </div>
          </>
        ) : v.kamino ? (
          <>
            <ReturnsSection result={await getReturns(v.slug, d)} />
            <KaminoAllocationsCard k={v.kamino} />
            {eventsCard}
          </>
        ) : v.upshift ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <UpshiftAboutCard u={v.upshift} />
            {eventsCard}
          </div>
        ) : v.nest ? (
          <>
            <ReturnsSection result={await getReturns(v.slug, d)} />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <NestAboutCard n={v.nest} />
              {eventsCard}
            </div>
          </>
        ) : v.ember ? (
          <>
            <ReturnsSection result={await getReturns(v.slug, d)} />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <EmberAboutCard e={v.ember} />
              {eventsCard}
            </div>
          </>
        ) : v.pareto ? (
          <>
            <ReturnsSection result={await getReturns(v.slug, d)} />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <ParetoAboutCard p={v.pareto} />
              {eventsCard}
            </div>
          </>
        ) : v.wildcat ? (
          <>
            <ReturnsSection result={await getReturns(v.slug, d)} />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <WildcatAboutCard
                w={v.wildcat}
                siblings={universe.vaults.filter((x) => x.wildcat && x.slug !== v.slug)}
              />
              {eventsCard}
            </div>
          </>
        ) : v.concrete ? (
          <>
            <ReturnsSection result={await getReturns(v.slug, d)} />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <ConcreteAboutCard c={v.concrete} />
              {eventsCard}
            </div>
          </>
        ) : v.royco ? (
          <>
            <ReturnsSection result={await getReturns(v.slug, d)} />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <RoycoAboutCard r={v.royco} />
              {eventsCard}
            </div>
          </>
        ) : v.onchain ? (
          <>
            <ReturnsSection result={await getReturns(v.slug, d)} />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <OnchainAboutCard o={v.onchain} />
              {eventsCard}
            </div>
          </>
        ) : v.euler ? (
          <>
            <ReturnsSection result={await getReturns(v.slug, d)} />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <PathwayCard d={d} />
              <div className="flex flex-col gap-6 [&>*:last-child]:flex-1">
                <EulerCollateralsCard e={v.euler} />
                {eventsCard}
              </div>
            </div>
          </>
        ) : (
          <>
            <ReturnsSection result={await getReturns(v.slug, d)} />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="flex flex-col gap-6 [&>*:last-child]:flex-1">
                <PathwayCard d={d} />
                {eventsCard}
              </div>
              <div className="flex flex-col gap-6 [&>*:last-child]:flex-1">
                {flowsColumn}
                {isMidas ? (
                  <Card className="p-4 sm:p-5 lg:p-7">
                    <CardHeader
                      title="Deposits and redemptions"
                      subtitle="Activity on the issuer's deposit and redemption vaults, read on-chain"
                    />
                    <div className="mt-5">
                      <SegmentedPanels
                        label="Deposits or redemptions"
                        panels={[
                          {
                            key: 'red',
                            label: 'Redemptions',
                            content: <MidasRedemptionQueue data={redemptions} bare />,
                          },
                          {
                            key: 'dep',
                            label: 'Deposits',
                            content: <MidasDeposits data={deposits} bare />,
                          },
                        ]}
                      />
                    </div>
                  </Card>
                ) : null}
              </div>
            </div>
          </>
        )}
      </div>
      {hasUsage ? (
        <div id="where-used" className="scroll-mt-32 max-sm:scroll-mt-20">
          {usageCard}
        </div>
      ) : null}
      <div id="data" className="flex scroll-mt-32 flex-col gap-6 max-sm:scroll-mt-20">
        <div className="px-1 pt-4">
          <h2 className="text-[20px] font-medium tracking-[-0.02em] text-ink">Verify the data</h2>
          <p className="mt-1 text-[14px] text-muted">
            The contracts, feeds and issuer figures behind this page, to check at the source.
          </p>
        </div>
        <VaultTvlCard result={tvl} now={d.now} tvlUsd={v.tvlUsd} />
        {v.atoma ? <VenueExposureCard a={v.atoma} /> : null}
        {peg ? <PegCard series={peg} /> : null}
        <div id="control" className="scroll-mt-32 max-sm:scroll-mt-20">
          <ContractsControlCard
            facts={facts}
            lookup={{ index: productIndex(universe.vaults), self: v.slug }}
          />
        </div>
        <div id="audits" className="scroll-mt-32 max-sm:scroll-mt-20">
          <AuditsCard provider={v.provider} name={provider.name} />
        </div>
        {m && oracles ? (
          <MorphoOraclesCard rows={oracleRows} oracles={oracles} />
        ) : v.provider === 'midas' ? (
          <div id="price-source" className="flex scroll-mt-32 flex-col gap-6 max-sm:scroll-mt-20">
            <MidasFeedsCard feeds={facts.contracts.filter(isFeedRow)} updates={d.feedUpdates} />
            <NavCadence data={cadence} />
          </div>
        ) : null}
        {d.contracts.length ? <ContractsCard d={d} /> : null}
      </div>
    </div>
  );
}

type Tone = 'up' | 'down' | 'stale' | 'muted' | 'accent';
type Row = {
  label: string;
  /** Mark drawn before the label, for example a market's token pair. */
  icon?: ReactNode;
  value: ReactNode;
  tone?: 'up' | 'down' | 'stale' | 'faint';
};

const ROW_TONE = { up: 'text-up', down: 'text-down', stale: 'text-stale', faint: 'text-faint' };
/** Facts a person has to check by hand (terms, KYC, custody). Not published until curated. */
const SOON: Row['value'] = 'Soon';
/** An on-chain value we read but don't have yet. */
const NOT_READ: Row['value'] = 'Not read yet';

function ColumnFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col border-t border-rule first:border-t-0 lg:border-t-0 lg:border-l lg:first:border-l-0">
      {children}
    </div>
  );
}

function Column({
  n,
  question,
  answer,
  chip,
  children,
  rows,
}: {
  n: number;
  question: string;
  answer: ReactNode;
  chip?: { text: string; tone: Tone };
  children?: ReactNode;
  rows: Row[];
}) {
  // Facts we do not hold yet are left out, not shown as a promise.
  const shown = rows.filter((r) => r.value !== SOON && r.value !== NOT_READ);
  return (
    <section
      id={['earn', 'exposure', 'exit'][n - 1]}
      className="flex-1 scroll-mt-32 px-4 py-5 max-sm:scroll-mt-20 sm:px-6 lg:px-8 lg:py-7"
    >
      <h2 className="flex items-center gap-3 text-[14px] font-normal text-muted">
        <span className="inline-flex size-6 items-center justify-center rounded-full bg-ink font-mono text-[12px] text-white">
          {n}
        </span>
        {question}
      </h2>
      <div className="mt-5 text-[22px] leading-8 font-medium tracking-tight">{answer}</div>
      {/* The chip sits on its own line, so the three columns keep their rows aligned. */}
      <div className="mt-2 flex h-6 items-center">
        {chip ? <Pill tone={chip.tone}>{chip.text}</Pill> : null}
      </div>
      <div className="mt-5 min-h-[10px]">{children}</div>
      <dl className="mt-5">
        {shown.map((r) => (
          <div
            key={r.label}
            className="flex min-h-11 items-baseline justify-between gap-4 border-b border-rule py-3 text-[14px] last:border-b-0"
          >
            <dt className="text-muted">
              {r.icon ? (
                <span className="inline-flex items-center gap-2 align-[-4px]">
                  {r.icon}
                  {r.label}
                </span>
              ) : (
                r.label
              )}
            </dt>
            <dd
              className={`min-w-0 text-right font-mono text-[14px] break-words ${
                r.tone ? ROW_TONE[r.tone] : 'text-ink'
              }`}
            >
              {r.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function EarnColumn({ v, tbill }: { v: VaultSummary; tbill: Tbill | null }) {
  const y = onHeadline(v);
  if (!y) {
    return (
      <Column
        n={1}
        question="What do I earn?"
        answer={v.wildcat ? 'No APY' : 'No APY yet'}
        chip={{ text: 'Nothing to compare', tone: 'muted' }}
        rows={[
          {
            label: 'Net APY',
            value:
              v.dataSource === 'on-chain' && !v.coverage.complete
                ? 'Contract history still loading'
                : (whyNoApy(v) ?? 'None reported'),
            tone: 'faint',
          },
        ]}
      />
    );
  }
  const usdProduct = v.denomination === 'USD';
  const cmp = usdProduct && tbill ? compareToBenchmark(y, tbill.apy, true) : null;
  // Neutral facts: the spread to the 3M T-bill, in percentage points, no good or bad colour.
  const chip: { text: string; tone: Tone } =
    !cmp || cmp.class === 'not-comparable'
      ? { text: usdProduct ? 'No benchmark yet' : 'Not comparable to T-bills', tone: 'muted' }
      : cmp.baseSpread === null
        ? { text: `Total ${pp(cmp.totalSpread)} vs 3M T-bill`, tone: 'muted' }
        : cmp.totalSpread !== null && cmp.totalSpread !== cmp.baseSpread
          ? {
              text: `Base ${pp(cmp.baseSpread)}, total ${pp(cmp.totalSpread)} vs 3M T-bill`,
              tone: 'muted',
            }
          : { text: `Base ${pp(cmp.baseSpread)} vs 3M T-bill`, tone: 'muted' };

  const counted = y.incentives.filter((i) => i.inTotal && (i.apy ?? 0) > 0);
  const inc = counted.reduce((a, i) => a + (i.apy ?? 0), 0);
  const floor = tbill && usdProduct ? tbill.apy : 0;
  const baseOrTotal = y.base ?? y.total ?? 0;
  const gray = Math.min(floor, baseOrTotal);
  const spread = Math.max(0, baseOrTotal - gray);
  const whole = Math.max(gray + spread + inc, 0.0001);
  const unsplit = y.base === null;
  const segs = unsplit
    ? [{ k: 'unsplit', w: 1, cls: 'bg-s3', label: 'Total, split unknown' }]
    : [
        { k: 'floor', w: gray / whole, cls: 'bg-s3', label: 'T-bill floor' },
        { k: 'spread', w: spread / whole, cls: 'bg-accent', label: 'Spread' },
        { k: 'inc', w: inc / whole, cls: 'bg-gold', label: 'Incentives' },
      ];

  const rows: Row[] = [];
  if (usdProduct && tbill) rows.push({ label: '3M T-bill floor', value: pct(tbill.apy) });
  if (usdProduct && tbill && y.base !== null)
    rows.push({
      label: 'Base spread over T-bills',
      value: pp(y.base - tbill.apy),
    });
  if (!usdProduct || !tbill)
    rows.push({ label: 'Base yield', value: y.base === null ? '—' : pct(y.base) });
  // One summary row: the itemised incentives and the net figure live in the Yield breakdown card.
  if (!y.incentivesTracked) rows.push({ label: 'Incentives', value: 'Not tracked', tone: 'faint' });
  else if (counted.length === 0) rows.push({ label: 'Incentives', value: 'None counted' });
  else rows.push({ label: 'Incentives counted', value: `+${pct(inc)}` });
  const m = v.morpho;
  if (m) {
    rows.push(
      { label: 'Realized APY, 1 day', value: pct(m.apy.d1) },
      { label: 'Realized APY, 7 days', value: pct(m.apy.d7) },
      { label: 'Realized APY, 30 days', value: pct(m.apy.d30) },
      { label: 'Realized APY, 90 days', value: pct(m.apy.d90) },
    );
  }

  return (
    <Column
      n={1}
      question="What do I earn?"
      answer={y.base === null ? `${pct(y.total)} total` : `${pct(y.base)} base`}
      chip={chip}
      rows={rows}
    >
      <div
        role="img"
        aria-label={segs.map((s) => `${s.label} ${(s.w * 100).toFixed(0)}%`).join(', ')}
        className={`flex h-2.5 w-full gap-px overflow-hidden rounded-full ${
          y.incentivesTracked ? '' : 'outline-1 outline-faint outline-dashed'
        }`}
      >
        {segs.map((s) => (
          <span key={s.k} className={`h-full ${s.cls}`} style={{ width: `${s.w * 100}%` }} />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 text-[12px] text-muted">
        {segs
          .filter((s) => s.w > 0)
          .map((s) => (
            <span key={s.k} className="inline-flex items-center gap-1.5">
              <span className={`size-2 rounded-full ${s.cls}`} />
              {s.label}
            </span>
          ))}
      </div>
    </Column>
  );
}

function ExposureColumn({ d }: { d: VaultDetail }) {
  const v = d.summary;
  const h = d.holders;
  const a = v.accountable;
  const rows: Row[] = [
    {
      label: 'Top 10 share',
      value: h ? pct(h.top10Share, 0) : '—',
    },
    a?.capacity
      ? {
          label: 'Capacity used',
          value: `${pct(v.capacityUsed, 0)} of ${capText(a.capacity)}`,
        }
      : { label: 'Largest wallet', value: h ? pct(h.largestShare, 0) : '—' },
    { label: 'Collateral', value: SOON, tone: 'faint' },
    { label: 'Counterparty and custody', value: SOON, tone: 'faint' },
  ];
  return (
    <Column
      n={2}
      question="What am I exposed to?"
      answer={h ? `${num(h.count)} ${h.count === 1 ? 'holder' : 'holders'}` : 'Holders unknown'}
      chip={
        h
          ? { text: `Top 10 hold ${pct(h.top10Share, 0)}`, tone: 'muted' }
          : { text: v.coverage.complete ? 'No holders yet' : 'Holders loading', tone: 'muted' }
      }
      rows={rows}
    >
      {h ? (
        <p className="text-[13px] text-muted">
          Holders are addresses with a balance of the share token now, on{' '}
          {v.chains.map(chainLabel).join(' and ')}. Addresses that ever deposited and have since
          left are not counted.
        </p>
      ) : null}
    </Column>
  );
}

function ExitColumn({ d }: { d: VaultDetail }) {
  const v = d.summary;
  const a = v.accountable;
  if (a) {
    const wd = d.withdrawals;
    const rows: Row[] = [
      { label: 'Term', value: a.maturesAt ? `Matures ${date(a.maturesAt)}` : 'Open-ended' },
      {
        label: 'Last withdrawal',
        value: wd ? (wd.last ? date(wd.last) : 'None yet') : '—',
        tone: wd ? undefined : 'faint',
      },
      {
        label: 'Withdraw events to date',
        value: wd ? num(wd.count) : '—',
        tone: wd ? undefined : 'faint',
      },
      {
        label: 'Deposits',
        value: a.isPaused
          ? 'Paused'
          : a.canDeposit
            ? a.depositClosesAt
              ? `Open until ${date(a.depositClosesAt)}`
              : 'Open, no deadline'
            : 'Closed',
      },
    ];
    return (
      <Column
        n={3}
        question="How do I get out?"
        answer={
          a.maturesAt || a.implementation === 'COLLATERAL_FIXED_TERM'
            ? 'Fixed term'
            : a.implementation === 'OPEN_TERM'
              ? 'Open-ended'
              : 'Per the vault terms'
        }
        rows={rows}
      />
    );
  }
  const { minAmount, fee, limit } = midasConfig(d);
  const paid = d.midasFees;
  const rows: Row[] = [
    {
      label: 'Instant redemption fee',
      value: fee ? (
        pct(Number(fee.value) / 10_000)
      ) : paid && paid.instant.count > 0 ? (
        <>
          {paid.instant.withFee === 0
            ? 'None charged'
            : paid.instant.rates === 1 && paid.instant.rate !== null
              ? pct(paid.instant.rate)
              : 'Varies'}
          <span className="block font-sans text-[12px] text-faint">
            {paid.instant.withFee === 0
              ? `on ${num(paid.instant.count)} instant redemptions`
              : `charged on ${num(paid.instant.withFee)} of ${num(paid.instant.count)} instant redemptions`}
          </span>
        </>
      ) : (
        NOT_READ
      ),
      tone: fee || paid ? undefined : 'faint',
    },
    ...(paid && paid.request.count > 0
      ? [
          {
            label: 'Fee on redemption requests',
            value: (
              <>
                {paid.request.withFee === 0 ? 'None charged' : `On ${num(paid.request.withFee)}`}
                <span className="block font-sans text-[12px] text-faint">
                  of {num(paid.request.count)} requests
                </span>
              </>
            ),
          },
        ]
      : []),
    {
      label: 'Instant daily limit',
      value: limit ? `${num(Number(limit.value) / 1e18)} ${v.name}` : NOT_READ,
      tone: limit ? undefined : 'faint',
    },
    {
      label: 'Minimum deposit',
      value: minAmount ? `${num(Number(minAmount.value) / 1e18, 2)} ${v.name}` : NOT_READ,
      tone: minAmount ? undefined : 'faint',
    },
    { label: 'Eligibility and KYC', value: SOON, tone: 'faint' },
  ];
  return (
    <Column
      n={3}
      question="How do I get out?"
      answer={fee || paid?.instant.count ? 'Instant or requested redemption' : 'Redemption terms'}
      chip={fee ? { text: 'Set in contract', tone: 'accent' } : undefined}
      rows={rows}
    >
      {paid ? (
        <p className="text-[13px] text-muted">
          Fees as the redemption vault’s events record them: the fee each redemption paid, divided
          by the tokens it redeemed.
        </p>
      ) : null}
    </Column>
  );
}

function PerformanceChart({
  d,
  tbillIndex,
  usd: isUsd,
  events = [],
}: {
  /** Detected drops and documented incidents, pinned on the chart. */
  events?: ProductEvent[];
  d: VaultDetail;
  tbillIndex: TbillIndex | null;
  usd: boolean;
}) {
  const v = d.summary;
  const series = d.priceSeries;
  const compare = isUsd && tbillIndex !== null;
  const title = compare
    ? `Return since ${recordOnly(v) ? 'first reading' : 'launch'} vs rolling 3M T-bills`
    : d.priceLabel;
  return (
    <div className="min-w-0">
      <h2 className="text-[17px] font-medium tracking-tight">{title}</h2>
      <div className="mt-4">
        {series.length >= 2 ? (
          <AreaChart
            points={series}
            kind={compare ? 'return' : 'price'}
            now={d.now}
            defaultRange="All"
            ranges={compare ? ['90D', '1Y', 'All'] : ['30D', '90D', '1Y', 'All']}
            height={260}
            benchmark={
              compare && tbillIndex ? { label: 'T-bills', points: tbillIndex.points } : undefined
            }
            seriesLabel="Vault"
            markers={events
              .filter((e) => e.category !== 'change')
              .slice(0, 8)
              .map((e) => ({
                day: Date.parse(e.at),
                label: `${e.title}${e.category === 'detected' ? ' (detected, unverified)' : ''}`,
              }))}
          />
        ) : (
          <div className="flex h-[260px] items-center justify-center rounded-2xl border border-dashed border-rule px-6 text-center text-[13px] text-faint">
            {d.priceUnavailable
              ? d.priceUnavailable
              : !v.coverage.complete
                ? `Contract history is still loading. ${v.provider === 'midas' ? 'NAV' : 'Share-price'} history, holders and flows appear when it completes.`
                : v.provider === 'midas'
                  ? 'No NAV updates found for this product.'
                  : v.atoma
                    ? 'No NAV posts found for this vault.'
                    : v.morpho
                      ? 'Morpho has no daily share-price history for this vault.'
                      : v.earn
                        ? 'No share-price updates found for this product.'
                        : 'No deposits or withdrawals yet, so no share-price history.'}
          </div>
        )}
      </div>
      {series.length >= 2 ? (
        <p className="mt-3 text-[12px] text-muted">
          {compare
            ? `${v.provider === 'midas' ? 'NAV' : 'Share price'} change over the selected range. T-bills: the 13-week rate rolled and compounded daily, U.S. Treasury quotes ${date(`${tbillIndex!.from}T00:00:00Z`)} to ${date(`${tbillIndex!.to}T00:00:00Z`)}. `
            : isUsd
              ? 'No T-bill history is stored yet, so there is no comparison line. '
              : `Earns in ${earnsIn(v)}, so a USD benchmark is not drawn. `}
          {d.priceSampling.length
            ? 'The line steps between points, it is not interpolated. '
            : null}
          {d.droppedPoints > 0
            ? `${d.droppedPoints} feed ${d.droppedPoints === 1 ? 'answer' : 'answers'} out of range ${d.droppedPoints === 1 ? 'was' : 'were'} left out. `
            : null}
        </p>
      ) : null}
    </div>
  );
}

function NearestPeers({
  v,
  all,
  headline,
}: {
  v: VaultSummary;
  all: VaultSummary[];
  /** This product's headline APY: it is always listed, at that figure. */
  headline: number | null;
}) {
  // Peers are ranked by the house APY only, the one figure measured the same way for all.
  const apyOf = (p: VaultSummary) => (p.slug === v.slug ? headline : houseApyOf(p));
  const mine = headline;
  const others = all
    .filter(
      (p) =>
        p.slug !== v.slug &&
        p.category === v.category &&
        sameUnit(p, v) &&
        houseApyOf(p) !== null &&
        apyRankable(p) &&
        (p.tvlUsd === null || p.tvlUsd >= 100_000),
    )
    .toSorted((a, b) => Math.abs(apyOf(a)! - (mine ?? 0)) - Math.abs(apyOf(b)! - (mine ?? 0)))
    .slice(0, mine === null ? 4 : 3);
  const rows = [...others, v].toSorted((a, b) => (apyOf(b) ?? -1) - (apyOf(a) ?? -1));
  const label = `${v.denomination === 'OTHER' ? earnsIn(v) : v.denomination} ${(CATEGORY_LABEL[v.category] ?? v.category).toLowerCase()}`;
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <h2 className="text-[17px] font-medium tracking-tight">Nearest {label}</h2>
        <Link
          href={`/vaults?category=${v.category}&sort=apy&dir=desc`}
          className="shrink-0 text-[13px] text-accent hover:underline"
        >
          See all by APY ›
        </Link>
      </div>
      {others.length === 0 ? (
        <p className="mt-4 text-[14px] text-muted">
          No other {label} product with a yield above $100K TVL, so there is nothing to compare it
          with.
        </p>
      ) : (
        <ul className="mt-3">
          {rows.map((p) => {
            const self = p.slug === v.slug;
            const body = (
              <>
                <span className="flex min-w-0 items-center gap-2.5">
                  <Avatar text={initials(p.name)} src={productLogo(p)} tone="soft" size={28} />
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-medium text-ink">
                      {p.name}
                    </span>
                    <span className="block truncate text-[12px] text-muted">
                      {p.curator ?? PROVIDER_URL[p.provider].name}
                    </span>
                  </span>
                </span>
                <span className="flex shrink-0 items-baseline gap-3 font-mono">
                  <span className="w-14 text-right text-[14px] font-medium text-ink">
                    {pct(apyOf(p))}
                  </span>
                </span>
              </>
            );
            return (
              <li key={p.slug} className="border-b border-rule last:border-b-0">
                {self ? (
                  <div
                    aria-current="true"
                    className="my-1 flex items-center justify-between gap-3 rounded-2xl bg-tile px-4 py-3"
                  >
                    {body}
                  </div>
                ) : (
                  <Link
                    href={`/vaults/${p.slug}`}
                    className="flex items-center justify-between gap-3 px-3 py-3 transition-colors duration-150 hover:bg-canvas"
                  >
                    {body}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-3 text-[12px] text-muted">
        Same category and denomination, products with a realised 30-day share-price or NAV APY only.
        Closest by that APY, listed by it; this product at its headline.
      </p>
    </div>
  );
}

function FactsCard({ d, extra }: { d: VaultDetail; extra: AccountableExtra | null }) {
  const v = d.summary;
  const series = d.priceSeries;
  const latest = series.at(-1);
  const change = d.change30d;
  const a = v.accountable;
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <div className="text-[15px] font-medium text-accent">
        <MetricLabel id="share-price">{d.priceLabel}</MetricLabel>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <span className="font-mono text-[26px] leading-none font-medium sm:text-[32px]">
          <RollNumber value={latest ? latest.v.toFixed(v.provider === 'midas' ? 6 : 5) : '—'} />
        </span>
        {change !== null ? (
          <Pill tone={change >= 0 ? 'up' : 'down'}>
            <span className="font-mono">
              {change >= 0 ? '+' : ''}
              {pct(change)} 30d
            </span>
          </Pill>
        ) : null}
      </div>
      <p className="mt-2 text-[14px] text-muted">
        {v.apySource === 'nav-30d' ? (
          <>
            <MetricLabel id="net-apy" /> {pct(v.netApy)} ({navWindowText(d)}) · derived from
            on-chain NAV, net of fees
          </>
        ) : a && houseApyOf(v) !== null ? (
          // The house figure is the page's Net APY; Accountable's own figures are labelled as its.
          <>
            <MetricLabel id="house-apy" /> {pct(houseApyOf(v))} · realised 30-day share-price
            change, after fees. Accountable reports <MetricLabel id="apy-7d" /> {pct(a.apy7d)} ·{' '}
            <MetricLabel id="apy-30d">30d</MetricLabel> {pct(a.apy30d)}
          </>
        ) : a ? (
          <>
            <MetricLabel id="net-apy" /> {pct(v.netApy)} · <MetricLabel id="apy-7d" />{' '}
            {pct(a.apy7d)} · <MetricLabel id="apy-30d">30d</MetricLabel> {pct(a.apy30d)} · as
            reported by Accountable
          </>
        ) : (
          'No APY yet'
        )}
      </p>
      <dl className="mt-6 grid grid-cols-2 border-t border-rule">
        {a ? (
          <Fact
            label={<MetricLabel id="capacity-used">Capacity</MetricLabel>}
            value={
              a.capacity
                ? `${capText(a.capacity)} ${a.assetSymbol} · ${pct(v.capacityUsed, 0)} used`
                : '—'
            }
          />
        ) : (
          <Fact label="Supply" value={d.supply ? num(d.supply) : '—'} />
        )}
        {/* Performance fee and total return are Accountable API fields: no row for Midas. */}
        {a ? (
          <>
            <Fact
              label={<MetricLabel id="performance-fee" />}
              value={
                a.performanceFee !== null && a.performanceFee !== undefined
                  ? pct(a.performanceFee, 0)
                  : '—'
              }
            />
            <Fact
              label={<MetricLabel id="total-return" />}
              value={a.totalReturn !== undefined ? pct(a.totalReturn) : '—'}
            />
            {a.onchain ? (
              <>
                <Fact label="Total value" value={`${num(a.onchain.tvlAsset)} ${a.assetSymbol}`} />
                <Fact
                  label="Queued for redemption"
                  value={
                    a.onchain.queuedShares === null ? '—' : `${num(a.onchain.queuedShares)} shares`
                  }
                />
                <Fact
                  label="Cash in the vault"
                  value={
                    a.onchain.idleAssets === null ? (
                      '—'
                    ) : (
                      <>
                        {num(a.onchain.idleAssets)} {a.assetSymbol}
                        <span className="block font-sans text-[12px] text-faint">
                          Held by the share contract, not lent out
                        </span>
                      </>
                    )
                  }
                />
              </>
            ) : null}
          </>
        ) : null}
        {latest && v.provider === 'midas' ? (
          <Fact label="Latest NAV update" value={date(latest.day)} />
        ) : null}
        <Fact
          label="Live since"
          value={d.liveSince ? date(d.liveSince, { day: undefined }) : '—'}
        />
        <Fact
          label={v.provider === 'midas' ? 'NAV source' : 'Data source'}
          value={
            v.provider === 'midas'
              ? 'Midas custom feed'
              : a?.onchain
                ? 'Share contract and Accountable API'
                : 'Accountable API'
          }
        />
        {extra?.label ? (
          <Fact
            label="Loan type"
            value={
              <>
                {extra.label.charAt(0).toUpperCase() + extra.label.slice(1).toLowerCase()}
                <span className="block font-sans text-[12px] text-faint">
                  Accountable’s own label
                </span>
              </>
            }
          />
        ) : null}
        {extra?.debtUsd != null ? (
          <Fact
            label="Debt"
            value={
              <>
                {usd(extra.debtUsd)}
                <span className="block font-sans text-[12px] text-faint">
                  Accountable API, as reported
                </span>
              </>
            }
          />
        ) : null}
        {extra?.apyInception != null ? (
          <Fact
            label="APY since inception"
            value={
              <>
                {pct(extra.apyInception)}
                <span className="block font-sans text-[12px] text-faint">
                  Accountable’s annualised figure, cross-check only
                </span>
              </>
            }
          />
        ) : null}
      </dl>
      {a?.onchain ? (
        <p className="mt-4 text-[12px] text-muted">
          Share price, total value, queued shares and cash are read from the share contract at block{' '}
          {a.onchain.blockNumber.toLocaleString('en-US')} (
          {ago(new Date(a.onchain.blockTime * 1000))}). USD value uses{' '}
          {a.onchain.priceSource ?? 'Accountable’s own USD figure: we have no price for this asset'}
          . Capacity, fees, total return, terms and incentives are Accountable’s API values (
          {ago(new Date(a.fetchedAt))}).
        </p>
      ) : null}
    </Card>
  );
}

const fmtCooldown = (sec: number | null) =>
  sec === null
    ? 'Not read'
    : sec === 0
      ? 'None'
      : sec % 86_400 === 0
        ? `${sec / 86_400} ${sec === 86_400 ? 'day' : 'days'}`
        : sec % 3_600 === 0
          ? `${sec / 3_600} hours`
          : `${Math.round(sec / 60)} minutes`;

const TRANCHE_LINE = {
  senior:
    'Senior: the ERC-4626 vault over avkBTC, which sits first in line and redeems after the cooldown.',
  junior:
    'Junior: avkBTCx, the tranche that absorbs losses before the senior one and is priced by a price feed.',
} as const;

function AvantTrancheColumn({ d, e }: { d: VaultDetail; e: NonNullable<VaultSummary['earn']> }) {
  return (
    <Column
      n={2}
      question="What am I exposed to?"
      answer={e.tranche === 'senior' ? 'Senior tranche' : 'Junior tranche'}
      chip={{ text: `${e.assetSymbol} on Ink`, tone: 'muted' }}
      rows={[
        { label: 'Asset', value: e.assetSymbol },
        { label: 'Listed in', value: e.via === 'tydro' ? 'Tydro Earn' : e.via },
        {
          label: 'Holders',
          value: d.holders ? num(d.holders.count) : '—',
          tone: d.holders ? undefined : 'faint',
        },
        {
          label: 'Top 10 share',
          value: d.holders ? pct(d.holders.top10Share, 0) : '—',
          tone: d.holders ? undefined : 'faint',
        },
        {
          label: 'Live since',
          value: d.liveSince ? date(d.liveSince) : '—',
          tone: d.liveSince ? undefined : 'faint',
        },
        { label: 'Collateral and custody', value: SOON, tone: 'faint' },
      ]}
    >
      <p className="text-[13px] text-muted">{TRANCHE_LINE[e.tranche]}</p>
    </Column>
  );
}

function AvantCooldownColumn({ d, e }: { d: VaultDetail; e: NonNullable<VaultSummary['earn']> }) {
  return (
    <Column
      n={3}
      question="How do I get out?"
      answer={e.cooldownSeconds ? `${fmtCooldown(e.cooldownSeconds)} cooldown` : 'Redemption terms'}
      chip={
        e.cooldownSeconds !== null
          ? { text: 'Read from contract', tone: 'accent' }
          : { text: 'Full terms soon', tone: 'muted' }
      }
      rows={[
        { label: 'Cooldown', value: fmtCooldown(e.cooldownSeconds) },
        e.tranche === 'junior'
          ? {
              label: 'Withdrawals to date',
              value: '— (no Withdraw event on this token)',
              tone: 'faint',
            }
          : {
              label: 'Withdraw events to date',
              value: d.withdrawals ? num(d.withdrawals.count) : '—',
              tone: d.withdrawals ? undefined : 'faint',
            },
        { label: 'Redemption fee', value: SOON, tone: 'faint' },
        { label: 'Eligibility and KYC', value: SOON, tone: 'faint' },
      ]}
    />
  );
}

/** One facts card per provider, so a new provider cannot silently inherit another one's rows. */
function ProviderFactsCard({ d, extra }: { d: VaultDetail; extra: AccountableExtra | null }) {
  const v = d.summary;
  switch (v.provider) {
    case 'morpho':
      return v.morpho ? <MorphoFactsCard d={d} m={v.morpho} /> : null;
    case 'avant':
      return v.earn ? <AvantFactsCard v={v} e={v.earn} /> : null;
    case 'atoma':
      return v.atoma ? <AtomaFactsCard d={d} a={v.atoma} /> : null;
    case 'lagoon':
      return v.lagoon ? <LagoonFactsCard d={d} l={v.lagoon} /> : null;
    case 'euler':
      return v.euler ? <EulerFactsCard d={d} e={v.euler} /> : null;
    case 'kamino':
      return v.kamino ? <KaminoFactsCard v={v} k={v.kamino} /> : null;
    case 'upshift':
      return v.upshift ? <UpshiftFactsCard v={v} u={v.upshift} /> : null;
    case 'nest':
      return v.nest ? <NestFactsCard v={v} n={v.nest} /> : null;
    case 'ember':
      return v.ember ? <EmberFactsCard v={v} e={v.ember} /> : null;
    case 'pareto':
      return v.pareto ? <ParetoFactsCard v={v} p={v.pareto} /> : null;
    case 'wildcat':
      return v.wildcat ? <WildcatFactsCard v={v} w={v.wildcat} /> : null;
    case 'concrete':
      return v.concrete ? <ConcreteFactsCard v={v} c={v.concrete} /> : null;
    case 'blockhouse':
      return v.pareto ? (
        <ParetoFactsCard v={v} p={v.pareto} />
      ) : v.royco ? (
        <RoycoFactsCard v={v} r={v.royco} />
      ) : null;
    case 'sky':
    case 'ethena':
    case 'spark':
    case 'maple':
    case 'fluid':
    case 'circle':
    case 'centrifuge':
    case 'curvance':
      return v.onchain ? <OnchainFactsCard v={v} o={v.onchain} /> : null;
    case 'midas':
    case 'accountable':
      return <FactsCard d={d} extra={extra} />;
    default:
      return null;
  }
}

function AvantFactsCard({ v, e }: { v: VaultSummary; e: NonNullable<VaultSummary['earn']> }) {
  const explorer = EXPLORER[57073];
  const diff = v.netApy !== null && e.apyReported !== null ? v.netApy - e.apyReported : null;
  const days = e.apyWindowDays ?? 7;
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <div className="text-[15px] font-medium text-accent">
        <MetricLabel id="share-price">Share price</MetricLabel>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <span className="font-mono text-[26px] leading-none font-medium sm:text-[32px]">
          <RollNumber value={e.sharePrice.toFixed(5)} />
        </span>
        <span className="text-[14px] text-muted">
          {e.sharePrice7dAgo === null
            ? `${e.assetSymbol} per ${e.symbol}`
            : `${e.sharePrice7dAgo.toFixed(5)} ${days} days ago`}
        </span>
      </div>
      <p className="mt-2 text-[14px] text-muted">
        <MetricLabel id="net-apy" /> {pct(v.netApy)} · {days}-day share-price change, compounded to
        a year
      </p>
      <dl className="mt-6 grid grid-cols-2 border-t border-rule">
        <Fact label={<MetricLabel id="tvl" />} value={usd(v.tvlUsd)} />
        <Fact label="Tranche" value={e.tranche === 'senior' ? 'Senior' : 'Junior'} />
        <Fact label="Cooldown" value={fmtCooldown(e.cooldownSeconds)} />
        <Fact label={`APY, ${days}d`} value={pct(v.netApy)} />
        {e.apyReportedWindowDays !== null &&
        Math.round(e.apyReportedWindowDays) === Math.round(days) ? null : (
          <>
            <Fact
              label={
                e.apyReportedWindowDays === null
                  ? 'Reported APY'
                  : `APY, ${num(e.apyReportedWindowDays, 0)}d`
              }
              value={
                <>
                  {e.apyReported === null ? '—' : pct(e.apyReported)}
                  <span className="block font-sans text-[12px] text-faint">
                    {e.apyReportedWindowDays === null
                      ? 'Avant API, cross-check only'
                      : 'On-chain, the window Avant’s app shows'}
                  </span>
                </>
              }
            />
            <Fact
              label={
                e.apyReportedWindowDays === null
                  ? 'On-chain minus reported'
                  : `${days}d minus ${num(e.apyReportedWindowDays, 0)}d`
              }
              value={diff === null ? '—' : signed(diff * 100, 2, ' pp')}
            />
          </>
        )}
        <Fact label="Total assets" value={`${num(e.totalAssets, 2)} ${e.assetSymbol}`} />
        <Fact label="Total supply" value={`${num(e.totalSupply, 2)} ${e.symbol}`} />
        <Fact
          label="Data source"
          value={
            e.block ? (
              <a
                href={`${explorer}${e.address}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 hover:text-accent hover:underline"
              >
                On-chain (Ink) <ExternalLink size={13} />
              </a>
            ) : (
              'On-chain (Ink)'
            )
          }
        />
        <Fact
          label="Contract"
          value={
            <a
              href={`${explorer}${e.address}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 hover:text-accent hover:underline"
            >
              {e.address.slice(0, 6)}…{e.address.slice(-4)} <ExternalLink size={13} />
            </a>
          }
        />
      </dl>
      <p className="mt-4 text-[12px] text-muted">{e.apyDerivation}</p>
    </Card>
  );
}

function Fact({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div className="min-w-0 border-b border-rule py-4 pr-3 sm:pr-4 [&:nth-child(even)]:border-l [&:nth-child(even)]:pl-3 sm:[&:nth-child(even)]:pl-5">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="mt-1 font-mono text-[15px] break-words">{value}</dd>
    </div>
  );
}

function PathwayCard({ d }: { d: VaultDetail }) {
  const v = d.summary;
  const a = v.accountable;
  const fetched = a ? 'Accountable API' : '';
  // Fields read from the share vault, the loan or its FeeManager (accountable:vaults).
  const accSrc = (f: AccountableOnchainField) =>
    a?.onchainFields?.includes(f) ? 'Share vault and loan, on-chain' : fetched;
  const withdrawalDays = a?.onchain?.terms?.withdrawalPeriodSeconds
    ? a.onchain.terms.withdrawalPeriodSeconds / 86_400
    : null;
  const { minAmount, fee, limit } = midasConfig(d);
  const provider = PROVIDER_URL[v.provider];

  const at = v.atoma;
  const lg = v.lagoon;
  const atomaSrc = at ? `Vault contract` : '';
  const lagoonSrc = lg ? (lg.onchain ? 'Vault contract' : 'Lagoon API') : '';
  const eu = v.euler;
  const eulerSrc = eu ? (eu.onchainAt ? 'Vault contract' : 'Euler API') : '';
  const rows: { label: string; value: string | null; source: string }[] = at
    ? [
        {
          label: 'Deposits',
          value: at.paused
            ? 'Paused'
            : v.capacityUsed !== null && v.capacityUsed >= 0.99
              ? 'At the deposit cap'
              : 'Open',
          source: atomaSrc,
        },
        { label: 'Deposit asset', value: at.asset.symbol, source: atomaSrc },
        {
          label: 'Deposit cap',
          value:
            at.maxTotalAssets === null
              ? 'None set'
              : `${num(at.maxTotalAssets)} ${at.asset.symbol}`,
          source: atomaSrc,
        },
        {
          label: 'Withdrawal',
          value:
            at.epochDurationSec === null
              ? null
              : `Request, then claim after ${epochText(at.epochDurationSec)} epochs`,
          source: atomaSrc,
        },
        {
          label: 'Withdrawal fee',
          value: at.withdrawalFee === null ? null : pct(at.withdrawalFee),
          source: atomaSrc,
        },
        { label: 'Eligibility and KYC', value: null, source: '' },
      ]
    : lg
      ? [
          {
            label: 'Deposits',
            value:
              lg.paused === null
                ? null
                : lg.paused
                  ? 'Paused'
                  : `Not paused (state: ${lg.state ?? 'not given'})`,
            source: lagoonSrc,
          },
          { label: 'Deposit asset', value: lg.asset.symbol, source: lagoonSrc },
          {
            label: 'Whitelist',
            value: lg.whitelist === null ? null : lg.whitelist ? 'Activated' : 'Not activated',
            source: lagoonSrc,
          },
          {
            label: 'Async only (ERC-7540)',
            value: lg.asyncOnly === null ? null : lg.asyncOnly ? 'Yes' : 'No',
            source: lagoonSrc,
          },
          {
            label: 'Average settlement time, observed',
            value: lg.settlementSec === null ? null : duration(lg.settlementSec),
            source: 'Lagoon API',
          },
          {
            label: 'Entry and exit fee',
            value:
              lg.fees.entry === null || lg.fees.exit === null
                ? null
                : `${pct(lg.fees.entry)} in, ${pct(lg.fees.exit)} out`,
            source: lagoonSrc,
          },
        ]
      : eu
        ? [
            {
              label: 'Deposits',
              value:
                eulerHook(eu, 'deposit', 'mint') === 'disabled'
                  ? 'Disabled (hooked with no hook target)'
                  : eu.supplyCap === 0
                    ? 'Closed (supply cap is zero)'
                    : v.capacityUsed !== null && v.capacityUsed >= 0.99
                      ? 'At the supply cap'
                      : 'Open, below the supply cap',
              source: eulerSrc,
            },
            { label: 'Deposit asset', value: eu.asset.symbol, source: eulerSrc },
            {
              label: 'Supply cap',
              value: eu.supplyCap === null ? 'None set' : `${num(eu.supplyCap)} ${eu.asset.symbol}`,
              source: eulerSrc,
            },
            {
              label: 'Who can deposit',
              value:
                eulerHook(eu, 'deposit', 'mint') === 'disabled'
                  ? 'Nobody: deposits are disabled (hooked with no hook target)'
                  : eulerHook(eu, 'deposit', 'mint') === 'hooked'
                    ? `Deposits go through a hook contract (${shortAddr(eu.hooks.target ?? '')}), which can restrict them`
                    : 'Any address: no hook on deposit or mint',
              source: eulerSrc,
            },
            {
              label: 'Withdrawal',
              value:
                eulerHook(eu, 'withdraw', 'redeem') === 'disabled'
                  ? 'Disabled (hooked with no hook target)'
                  : eulerHook(eu, 'withdraw', 'redeem') === 'hooked'
                    ? 'Withdrawals go through a hook contract, which can restrict them'
                    : 'Immediate, up to the cash the vault holds',
              source: eulerSrc,
            },
            {
              label: 'Available to withdraw now',
              value:
                eu.cash === null
                  ? null
                  : `${num(eu.cash, 2)} ${eu.asset.symbol}${eu.cashUsd === null ? '' : ` (${usd(eu.cashUsd)})`}`,
              source: eulerSrc,
            },
          ]
        : a
          ? [
              {
                label: 'Deposits',
                value: a.isPaused ? 'Paused' : a.canDeposit ? 'Open' : 'Closed',
                source: a.isPaused ? accSrc('isPaused') : fetched,
              },
              { label: 'Deposit asset', value: a.assetSymbol, source: fetched },
              {
                label: 'Who can deposit',
                value:
                  a.permissionLevel === null
                    ? null
                    : (ACCOUNTABLE_ACCESS[a.permissionLevel] ?? `Level ${a.permissionLevel}`),
                source: accSrc('permissionLevel'),
              },
              {
                label: 'Maturity',
                value: a.maturesAt ? date(a.maturesAt) : 'Open-ended',
                source: accSrc('maturesAt'),
              },
              {
                label: 'Deposit window closes',
                value: a.depositClosesAt ? date(a.depositClosesAt) : 'No deadline',
                source: accSrc('depositClosesAt'),
              },
              { label: 'Eligibility and KYC', value: null, source: '' },
              {
                label: 'Exit terms',
                value:
                  withdrawalDays === null
                    ? null
                    : `${withdrawalDays.toLocaleString('en-US', { maximumFractionDigits: 1 })}-day withdrawal period in the loan terms`,
                source: withdrawalDays === null ? '' : 'Loan terms, on-chain',
              },
            ]
          : [
              { label: 'Eligibility', value: null, source: '' },
              { label: 'KYC', value: null, source: '' },
              {
                label: 'Minimum deposit',
                value: minAmount ? `${num(Number(minAmount.value) / 1e18, 2)} ${v.name}` : null,
                source: contractSrc(minAmount?.at),
              },
              {
                label: 'Instant redemption fee',
                value: fee ? pct(Number(fee.value) / 10_000) : null,
                source: contractSrc(fee?.at),
              },
              {
                label: 'Instant redemption daily limit',
                value: limit ? `${num(Number(limit.value) / 1e18)} ${v.name}` : null,
                source: contractSrc(limit?.at),
              },
              { label: 'Custody supported', value: null, source: '' },
              { label: 'Time to first allocation', value: null, source: '' },
            ];

  return (
    <Card className="flex flex-col p-4 sm:p-5 lg:p-7">
      <CardHeader title="Access pathway" subtitle="How an allocator gets in and out" />
      <ul className="mt-4 flex-1">
        {rows
          .filter((r) => r.value !== null)
          .map((r) => (
            <li key={r.label} className="border-b border-rule py-3.5 last:border-0">
              <div className="flex justify-between gap-3 text-[13px]">
                <span className="text-muted">{r.label}</span>
                <span className="text-faint">{r.source}</span>
              </div>
              <div className="mt-1 text-[16px] font-medium text-ink">{r.value}</div>
            </li>
          ))}
      </ul>
      <a
        href={openUrl(v)}
        target="_blank"
        rel="noreferrer"
        className={`${BUTTON_PRIMARY} mt-5 w-full justify-center`}
      >
        Open subscription on {provider.name} <ArrowUpRight size={16} />
      </a>
      <p className="mt-3 text-center text-[13px] text-muted">
        We only show data. Deposits and redemptions happen on the{' '}
        {v.provider === 'midas' ? "issuer's" : "platform's"} site.
      </p>
    </Card>
  );
}

const contractSrc = (at?: string) => (at ? `Contract event · ${date(at)}` : 'Contract');

/** Net flows: the last 30 days by day, and the last 12 months by calendar month, behind one switch. */
function FlowsCard({ d, year }: { d: VaultDetail; year: FlowsYear | null }) {
  const v = d.summary;
  const total = d.flows.reduce((a, f) => a + f.v, 0);
  const positiveDays = d.flows.filter((f) => f.v > 0).length;
  const unit =
    v.provider === 'midas' || v.provider === 'avant' || v.atoma
      ? 'USD'
      : (v.accountable?.assetSymbol ?? '');
  const fmt = (x: number) =>
    unit === 'USD'
      ? signedUsd(x)
      : Math.round(x) === 0
        ? `0 ${unit}`
        : `${x >= 0 ? '+' : '−'}${num(Math.abs(x))} ${unit}`;
  const thirty = (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="font-mono text-[26px] leading-none sm:text-[32px]">
          <RollNumber value={d.flows.length ? fmt(total) : '—'} />
        </span>
        {d.flows.length ? <Pill tone="muted">In {positiveDays} of 30 days</Pill> : null}
        {!v.coverage.complete ? (
          <Pill tone="stale">Backfilling {pct(v.coverage.progress, 0)}</Pill>
        ) : null}
      </div>
      <div className="mt-6">
        {v.coverage.complete || d.flows.length ? (
          <DivergingBars values={d.flows} now={d.now} />
        ) : (
          <p className="text-[13px] text-faint">Appears when contract history has loaded.</p>
        )}
      </div>
    </>
  );
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title={<MetricLabel id="net-flows-30d">Net flows</MetricLabel>}
        subtitle={
          v.atoma
            ? 'Own indexer · USDC deposited minus withdrawals claimed'
            : v.provider === 'midas' || v.provider === 'avant'
              ? 'Own indexer · mints minus burns, in USD at the latest price'
              : 'Own indexer · deposits minus withdrawals'
        }
      />
      <div className="mt-5">
        <SegmentedPanels
          label="Flows window"
          panels={[
            { key: '30d', label: '30 days', content: thirty },
            ...(year
              ? [{ key: '12m', label: '12 months', content: <FlowsYearCard flows={year} bare /> }]
              : []),
          ]}
        />
      </div>
    </Card>
  );
}

function ContractsCard({ d }: { d: VaultDetail }) {
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-4 sm:px-5 lg:px-7 lg:py-5">
        <h2 className="text-[17px] font-medium tracking-tight">Contracts</h2>
        <span className="font-mono text-[13px] text-faint">
          Source:{' '}
          {d.summary.provider === 'midas'
            ? 'Midas contract address list, open-source repository'
            : d.summary.morpho
              ? d.summary.morpho.roles
                ? 'On-chain'
                : d.summary.morpho.onchainAt
                  ? 'On-chain, Morpho API metadata'
                  : 'Morpho API'
              : d.summary.earn
                ? 'On-chain (Ink)'
                : d.summary.atoma
                  ? 'On-chain (Arbitrum), registry'
                  : d.summary.lagoon
                    ? d.summary.lagoon.onchain
                      ? 'Lagoon API vault list, on-chain'
                      : 'Lagoon API'
                    : d.summary.euler
                      ? d.summary.euler.onchainAt
                        ? 'On-chain (vault contract)'
                        : 'Euler API'
                      : d.summary.wildcat
                        ? 'Wildcat ArchController, on-chain'
                        : 'Accountable API'}
        </span>
      </div>
      <div className="@container">
        <table className="w-full text-[14px]">
          <tbody>
            {d.contracts.map((c) => {
              const synced = !(
                d.summary.morpho ||
                d.summary.lagoon ||
                d.summary.euler ||
                d.summary.wildcat
              );
              const status =
                c.progress >= 0.9999 ? (
                  <Pill tone="up">Synced</Pill>
                ) : (
                  <Pill tone="stale">Backfilling {pct(c.progress, 0)}</Pill>
                );
              return (
                <tr key={`${c.chainId}:${c.address}`} className="border-t border-rule">
                  <td className="w-[38%] py-3.5 pr-3 pl-4 align-top font-medium sm:pl-5 lg:pl-7 @min-[640px]:w-56">
                    {ROLE_LABEL[c.role] ?? c.role}
                    <span className="block text-[13px] font-normal text-muted @min-[640px]:hidden">
                      {chainLabel(c.chainId)}
                    </span>
                  </td>
                  <td className="hidden w-40 pr-4 whitespace-nowrap text-muted @min-[640px]:table-cell">
                    <Marked mark={<ChainMark chainId={c.chainId} name={chainLabel(c.chainId)} />}>
                      {chainLabel(c.chainId)}
                    </Marked>
                  </td>
                  <td className="py-3.5 pr-3 align-top font-mono text-[12px] sm:text-[13px]">
                    <AddressRef
                      chainId={c.chainId}
                      address={c.address}
                      full
                      className="font-mono text-[12px] sm:text-[13px]"
                    />
                    {synced ? (
                      <span className="mt-1.5 block font-sans @min-[640px]:hidden">{status}</span>
                    ) : null}
                  </td>
                  <td className="hidden pr-4 text-right sm:pr-5 lg:pr-7 @min-[640px]:table-cell">
                    {synced ? status : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/**
 * Rows with `roles` are read wholly on-chain (curator name from our registry by address); older
 * on-chain rows read amounts on-chain and carried names, curators and fees from the last API
 * snapshot: say which, so a reader can tell them apart.
 */
const morphoSourceNote = (m: { onchainAt?: string; roles?: unknown }) =>
  m.roles
    ? 'On-chain reads; curator name from our registry by address'
    : m.onchainAt
      ? 'On-chain reads; names, curator and fees from the Morpho API'
      : 'Morpho API';

/** Market name in the allocation lists: collateral / loan, or Idle when there is no collateral. */
const marketName = (a: {
  marketId: string;
  collateralSymbol: string | null;
  loanSymbol: string | null;
}) =>
  a.marketId === UNALLOCATED_ID
    ? 'In vault, not lent'
    : a.collateralSymbol === null
      ? 'Idle market'
      : `${a.collateralSymbol} / ${a.loanSymbol ?? '—'}`;

function MarketCell({
  a,
  link,
}: {
  a: Parameters<typeof marketName>[0];
  link: MarketLink | undefined;
}) {
  if (!link || a.marketId === UNALLOCATED_ID) return <>{marketName(a)}</>;
  return link.external ? (
    <a
      href={link.href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 hover:text-accent hover:underline"
    >
      {marketName(a)}
      <ArrowUpRight size={12} className="text-faint" />
    </a>
  ) : (
    <Link href={link.href} className="hover:text-accent hover:underline">
      {marketName(a)}
    </Link>
  );
}

function MorphoExposureColumn({
  m,
  tokens,
}: {
  m: NonNullable<VaultSummary['morpho']>;
  tokens: Map<string, MorphoMarketTokens>;
}) {
  const live = m.allocations
    .filter((a) => a.supplyAssets > 0)
    .toSorted((a, b) => b.share - a.share);
  const top = live.slice(0, 4);
  const rest = live.length - top.length;
  const markets = live.filter((a) => a.marketId !== UNALLOCATED_ID).length;
  const rows: Row[] = top.map((a) => ({
    label: marketName(a),
    icon:
      a.collateralSymbol === null ? undefined : (
        <MiniPair
          chainId={m.chainId}
          tokens={tokens.get(a.marketId)}
          collateralSymbol={a.collateralSymbol}
          loanSymbol={a.loanSymbol}
        />
      ),
    value: `${pct(a.share, 1)}${a.supplyCap === null ? '' : ` · cap ${capText(a.supplyCap)}`}`,
    tone: a.collateralSymbol === null ? 'faint' : undefined,
  }));
  if (rest > 0)
    rows.push({
      label: `${rest} more ${rest === 1 ? 'row' : 'rows'}`,
      value: 'see table below',
      tone: 'faint',
    });
  if (top.length === 0) rows.push({ label: 'Allocations', value: 'None reported', tone: 'faint' });
  return (
    <Column
      n={2}
      question="What am I exposed to?"
      answer={`${markets} ${markets === 1 ? 'market' : 'markets'}`}
      chip={{ text: 'Set by the curator', tone: 'muted' }}
      rows={rows}
    />
  );
}

function MorphoExitColumn({ m }: { m: NonNullable<VaultSummary['morpho']> }) {
  const w = m.withdrawableAssets;
  const share = w !== null && m.totalAssets > 0 ? w / m.totalAssets : null;
  const rows: Row[] = [
    {
      label: 'Withdrawable now',
      value: w === null ? '—' : `${capText(w)} ${m.asset.symbol}`,
      tone: w === null ? 'faint' : undefined,
    },
    { label: 'Share of vault assets', value: share === null ? '—' : pct(share, 1) },
    { label: 'Timelock', value: duration(m.timelockSeconds) },
    { label: 'Vault version', value: m.version.toUpperCase() },
  ];
  return (
    <Column
      n={3}
      question="How do I get out?"
      answer={share === null ? 'Liquidity unknown' : `${pct(share, 0)} withdrawable now`}
      chip={{ text: 'Point-in-time reading', tone: 'muted' }}
      rows={rows}
    />
  );
}

function MorphoFactsCard({ d, m }: { d: VaultDetail; m: NonNullable<VaultSummary['morpho']> }) {
  const v = d.summary;
  const change = d.change30d;
  const price = m.sharePrice ?? d.priceSeries.at(-1)?.v ?? null;
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <div className="text-[15px] font-medium text-accent">
        <MetricLabel id="share-price">Share price</MetricLabel>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <span className="font-mono text-[26px] leading-none font-medium sm:text-[32px]">
          <RollNumber value={price === null ? '—' : price.toFixed(5)} />
        </span>
        {change !== null ? (
          <Pill tone={change >= 0 ? 'up' : 'down'}>
            <span className="font-mono">
              {change >= 0 ? '+' : ''}
              {pct(change)} 30d
            </span>
          </Pill>
        ) : null}
      </div>
      <p className="mt-2 text-[14px] text-muted">
        Realized 30d APY {pct(v.netApy)} · after fees, rewards not tracked
      </p>
      <dl className="mt-6 grid grid-cols-2 border-t border-rule">
        <Fact label={<MetricLabel id="tvl" />} value={usd(v.tvlUsd)} />
        <Fact label="Total assets" value={`${capText(m.totalAssets)} ${m.asset.symbol}`} />
        <Fact
          label="Curator"
          value={<Marked mark={<CuratorMark name={m.curator.name} />}>{m.curator.name}</Marked>}
        />
        <Fact label="Version" value={m.version.toUpperCase()} />
        <Fact label={<MetricLabel id="performance-fee" />} value={pct(m.performanceFee)} />
        <Fact label="Management fee" value={pct(m.managementFee)} />
        <Fact
          label="Live since"
          value={d.liveSince ? date(d.liveSince, { day: undefined }) : '—'}
        />
        <Fact label="Data source" value={morphoSourceNote(m)} />
      </dl>
    </Card>
  );
}

type MarketLink = { href: string; external: boolean };

/** Our market page when we track the market, otherwise the market on the Morpho app. */
function marketLinksOf(
  m: NonNullable<VaultSummary['morpho']>,
  tracked: { id: string }[],
): Map<string, MarketLink> {
  const ours = new Set(tracked.map((t) => t.id));
  const chain = MORPHO_CHAIN_SLUG[m.chainId];
  return new Map(
    m.allocations.map((a) => {
      const id = `${m.chainId}-${a.marketId.toLowerCase()}`;
      const link: MarketLink = ours.has(id)
        ? { href: `/markets/${id}`, external: false }
        : {
            href: chain
              ? `https://app.morpho.org/${chain}/market/${a.marketId}`
              : PROVIDER_URL.morpho.url,
            external: true,
          };
      return [a.marketId, link];
    }),
  );
}

function AllocationsCard({
  m,
  links,
  tokens,
}: {
  m: NonNullable<VaultSummary['morpho']>;
  links: Map<string, MarketLink>;
  tokens: Map<string, MorphoMarketTokens>;
}) {
  const rows = m.allocations
    .filter((a) => a.supplyAssets > 0)
    .toSorted((a, b) => b.share - a.share);
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Market allocations"
        subtitle="Where the vault lends, set by its curator. Share is of total vault assets."
      />
      {rows.length === 0 ? (
        <p className="mt-4 text-[14px] text-muted">
          The API reports no allocations for this vault.
        </p>
      ) : (
        <div className="@container mt-4">
          <table className="w-full text-[14px]">
            <thead>
              <tr className="text-left text-[13px] text-muted">
                <th className="py-2 pr-3 font-normal whitespace-nowrap">Collateral / loan</th>
                <th className="py-2 pl-3 text-right font-normal whitespace-nowrap">Share</th>
                <th className="hidden py-2 pl-3 text-right font-normal whitespace-nowrap @min-[440px]:table-cell">
                  Supplied
                </th>
                <th className="hidden py-2 pl-3 text-right font-normal whitespace-nowrap @min-[560px]:table-cell">
                  Cap
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.marketId} className="border-t border-rule">
                  <td
                    className={`py-3 pr-3 wrap-anywhere ${a.collateralSymbol === null ? 'text-muted' : 'font-medium'}`}
                  >
                    <span className="flex items-center gap-2.5">
                      {a.collateralSymbol === null ? null : (
                        <MiniPair
                          chainId={m.chainId}
                          tokens={tokens.get(a.marketId)}
                          collateralSymbol={a.collateralSymbol}
                          loanSymbol={a.loanSymbol}
                        />
                      )}
                      <span className="min-w-0">
                        <MarketCell a={a} link={links.get(a.marketId)} />
                      </span>
                    </span>
                    <span className="block text-[12px] font-normal text-muted @min-[440px]:hidden">
                      {capText(a.supplyAssets)} {m.asset.symbol} supplied
                    </span>
                    <span className="block text-[12px] font-normal text-muted @min-[560px]:hidden">
                      Cap {a.supplyCap === null ? '—' : `${capText(a.supplyCap)} ${m.asset.symbol}`}
                    </span>
                  </td>
                  <td className="py-3 pl-3 text-right font-mono whitespace-nowrap">
                    {pct(a.share, 1)}
                  </td>
                  <td className="hidden py-3 pl-3 text-right font-mono whitespace-nowrap @min-[440px]:table-cell">
                    {capText(a.supplyAssets)} {m.asset.symbol}
                  </td>
                  <td className="hidden py-3 pl-3 text-right font-mono whitespace-nowrap @min-[560px]:table-cell">
                    {a.supplyCap === null ? '—' : `${capText(a.supplyCap)} ${m.asset.symbol}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-[12px] text-faint">A dash means no cap reported.</p>
    </Card>
  );
}

const NOT_GIVEN = 'Not given';

/** '3-day' for a whole number of days, otherwise the plain duration. */
const epochText = (sec: number | null) =>
  sec !== null && sec > 0 && sec % 86_400 === 0 ? `${sec / 86_400}-day` : fmtCooldown(sec);

const sourceLink = (href: string, text: string) => (
  <a
    href={href}
    target="_blank"
    rel="noreferrer"
    className="inline-flex items-center gap-1.5 hover:text-accent hover:underline"
  >
    {text} <ExternalLink size={13} />
  </a>
);

const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

function AtomaExposureColumn({ d, a }: { d: VaultDetail; a: NonNullable<VaultSummary['atoma']> }) {
  const h = d.holders;
  const venues = a.issuer?.health?.venues.filter((x) => x.equity !== null && x.equity > 0) ?? [];
  return (
    <Column
      n={2}
      question="What am I exposed to?"
      answer={h ? `${num(h.count)} ${h.count === 1 ? 'holder' : 'holders'}` : 'Holders unknown'}
      chip={
        a.issuer
          ? { text: 'Strategy per Atoma', tone: 'muted' }
          : { text: 'Issuer API unavailable at snapshot', tone: 'stale' }
      }
      rows={[
        {
          label: 'Top 10 share',
          value: h ? pct(h.top10Share, 0) : '—',
          tone: h ? undefined : 'faint',
        },
        {
          label: 'Capacity used',
          value:
            a.maxTotalAssets && a.maxTotalAssets > 0
              ? `${pct(d.summary.capacityUsed, 0)} of ${capText(a.maxTotalAssets)} ${a.asset.symbol}`
              : 'No cap set',
        },
        {
          label: 'Venues with equity',
          value: a.issuer
            ? venues.length
              ? venues.map((x) => atomaVenueLabel(x.venue)).join(', ')
              : 'None reported'
            : 'Issuer API unavailable at snapshot',
          tone: a.issuer ? undefined : 'stale',
        },
        { label: 'Counterparty and custody', value: SOON, tone: 'faint' },
      ]}
    >
      <p className="text-[13px] text-muted">
        {a.asset.symbol} deposited into perpetual-venue positions that Atoma’s operator runs. The
        share price is the NAV the operator posts on-chain, not a valuation BearingInsider checks.
      </p>
    </Column>
  );
}

function AtomaExitColumn({ d, a }: { d: VaultDetail; a: NonNullable<VaultSummary['atoma']> }) {
  const wd = d.withdrawals;
  return (
    <Column
      n={3}
      question="How do I get out?"
      answer={
        a.epochDurationSec
          ? `${epochText(a.epochDurationSec)} withdrawal epochs`
          : 'Redemption terms'
      }
      chip={
        a.epochDurationSec !== null
          ? { text: 'Read from contract', tone: 'accent' }
          : { text: 'Full terms soon', tone: 'muted' }
      }
      rows={[
        { label: 'Epoch length', value: fmtCooldown(a.epochDurationSec) },
        { label: 'Current epoch', value: a.currentEpoch === null ? '—' : num(a.currentEpoch) },
        { label: 'Withdrawal fee', value: a.withdrawalFee === null ? '—' : pct(a.withdrawalFee) },
        {
          label: 'Withdrawals claimed to date',
          value: wd ? num(wd.count) : '—',
          tone: wd ? undefined : 'faint',
        },
        {
          label: 'Last claim',
          value: wd ? (wd.last ? date(wd.last) : 'None yet') : '—',
          tone: wd ? undefined : 'faint',
        },
        { label: 'Eligibility and KYC', value: SOON, tone: 'faint' },
      ]}
    >
      <p className="text-[13px] text-muted">
        A withdrawal is requested first and can be claimed once its epoch has settled. Epoch length
        and fee are read from the vault contract.
      </p>
    </Column>
  );
}

function LagoonExposureColumn({
  l,
  curator,
}: {
  l: NonNullable<VaultSummary['lagoon']>;
  curator: string | null;
}) {
  return (
    <Column
      n={2}
      question="What am I exposed to?"
      answer={l.strategyCategory?.label ?? 'Strategy not given'}
      chip={
        l.detailOk || l.onchain
          ? { text: 'Curator-run vault', tone: 'muted' }
          : { text: 'List data only', tone: 'stale' }
      }
      rows={[
        { label: 'Curator', value: curator ?? NOT_GIVEN, tone: curator ? undefined : 'faint' },
        { label: 'Deposit asset', value: l.asset.symbol },
        {
          label: 'Total assets',
          value: l.totalAssets === null ? '—' : `${num(l.totalAssets, 2)} ${l.asset.symbol}`,
          tone: l.totalAssets === null ? 'faint' : undefined,
        },
        { label: 'Holders', value: 'Not indexed', tone: 'faint' },
        { label: 'Counterparty and custody', value: SOON, tone: 'faint' },
      ]}
    >
      <p className="text-[13px] text-muted">
        {l.detailOk
          ? (l.description ?? 'The curator gave no description.')
          : l.onchain
            ? 'Lagoon’s API gave no description for this vault at this snapshot (it is only asked for vaults above the listing floor).'
            : 'Lagoon’s per-vault call failed at this snapshot, so only list data (TVL, curator, category) is shown.'}
      </p>
    </Column>
  );
}

function LagoonExitColumn({ l }: { l: NonNullable<VaultSummary['lagoon']> }) {
  return (
    <Column
      n={3}
      question="How do I get out?"
      answer="Request, then settlement"
      chip={{ text: 'Settlement period not stated', tone: 'stale' }}
      rows={[
        {
          label: 'Async only (ERC-7540)',
          value: l.asyncOnly === null ? '—' : l.asyncOnly ? 'Yes' : 'No',
          tone: l.asyncOnly === null ? 'faint' : undefined,
        },
        {
          label: 'Average settlement, observed',
          value: l.settlementSec === null ? '—' : duration(l.settlementSec),
          tone: l.settlementSec === null ? 'faint' : undefined,
        },
        {
          label: 'Exit fee',
          value: l.fees.exit === null ? '—' : pct(l.fees.exit),
          tone: l.fees.exit === null ? 'faint' : undefined,
        },
        {
          label: 'Whitelist',
          value: l.whitelist === null ? '—' : l.whitelist ? 'Activated' : 'Not activated',
          tone: l.whitelist === null ? 'faint' : undefined,
        },
        { label: 'Eligibility and KYC', value: SOON, tone: 'faint' },
      ]}
    >
      <p className="text-[13px] text-muted">
        A redemption is a request that settles when the vault’s curator processes it. Lagoon gives
        an observed average settlement time, not a promised one.
      </p>
    </Column>
  );
}

function AtomaFactsCard({ d, a }: { d: VaultDetail; a: NonNullable<VaultSummary['atoma']> }) {
  const v = d.summary;
  const i = a.issuer;
  const diff = v.netApy !== null && i?.apr != null ? v.netApy - i.apr : null;
  const days = a.window30dDays;
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <div className="text-[15px] font-medium text-accent">
        <MetricLabel id="share-price">Share price</MetricLabel>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <span className="font-mono text-[26px] leading-none font-medium sm:text-[32px]">
          <RollNumber value={a.sharePrice.toFixed(5)} />
        </span>
        <span className="text-[14px] text-muted">
          {a.sharePrice30dAgo === null
            ? `${a.asset.symbol} per share`
            : `${a.sharePrice30dAgo.toFixed(5)} ${days ? `${Math.round(days)} days` : '30 days'} ago`}
        </span>
      </div>
      <p className="mt-2 text-[14px] text-muted">
        <MetricLabel id="net-apy" /> {pct(v.netApy)} · 30-day share-price change, compounded to a
        year
      </p>
      <dl className="mt-6 grid grid-cols-2 border-t border-rule">
        <Fact label={<MetricLabel id="tvl" />} value={usd(v.tvlUsd)} />
        <Fact label="Total shares" value={num(a.totalSupply, 2)} />
        <Fact
          label={<MetricLabel id="performance-fee" />}
          value={a.performanceFee === null ? '—' : pct(a.performanceFee, 0)}
        />
        <Fact
          label="Withdrawal fee"
          value={a.withdrawalFee === null ? '—' : pct(a.withdrawalFee)}
        />
        <Fact label="Withdrawal epoch" value={fmtCooldown(a.epochDurationSec)} />
        <Fact
          label="Last NAV post"
          value={a.lastNavUpdateAt === null ? '—' : `${ago(new Date(a.lastNavUpdateAt * 1000))}`}
        />
        <Fact label={<MetricLabel id="holders" />} value={d.holders ? num(d.holders.count) : '—'} />
        <Fact
          label="Live since"
          value={d.liveSince ? date(d.liveSince, { day: undefined }) : '—'}
        />
        <Fact
          label="Issuer APR"
          value={
            i ? (
              <>
                {i.apr === null ? '—' : pct(i.apr)}
                <span className="block font-sans text-[12px] text-faint">
                  Window not stated, cross-check only
                </span>
              </>
            ) : (
              <>
                —
                <span className="block font-sans text-[12px] text-stale">
                  Issuer API unavailable at snapshot
                </span>
              </>
            )
          }
        />
        <Fact
          label="On-chain minus issuer APR"
          value={diff === null ? '—' : signed(diff * 100, 2, ' pp')}
        />
        <Fact label="Contract" value={<AddressRef chainId={a.chainId} address={a.address} />} />
        <Fact
          label="High-water mark"
          value={
            a.highWaterMark === null ? (
              '—'
            ) : (
              <>
                {a.highWaterMark.toFixed(5)}
                <span className="block font-sans text-[12px] text-faint">
                  {a.asset.symbol} per share
                </span>
              </>
            )
          }
        />
        <Fact
          label="First day with shares"
          value={
            a.firstDayOnChain
              ? date(a.firstDayOnChain)
              : i?.firstDepositAt
                ? date(i.firstDepositAt)
                : '—'
          }
        />
        <Fact
          label="Operator"
          value={
            <>
              Atoma
              <span className="block font-sans text-[12px] text-faint">
                Posts NAV on-chain, about hourly
              </span>
            </>
          }
        />
      </dl>
      <p className="mt-4 text-[12px] text-muted">{a.apyDerivation}</p>
      <p className="mt-2 text-[12px] text-muted">
        {sourceLink(
          ATOMA_VAULTS.find((x) => x.slug === v.slug)?.docs ?? 'https://docs.atoma.fi/vaults',
          'Atoma docs',
        )}
        {i ? <> · {sourceLink(i.statsUrl, 'Atoma API (stats)')}</> : null}
      </p>
    </Card>
  );
}

function LagoonFactsCard({ d, l }: { d: VaultDetail; l: NonNullable<VaultSummary['lagoon']> }) {
  const v = d.summary;
  const change = d.change30d;
  const oc = l.onchain ?? null;
  const addressFact = (label: string, a: string | null | undefined, note: string) => (
    <Fact
      label={label}
      value={
        a ? (
          <>
            <AddressRef chainId={l.chainId} address={a} />
            <span className="block font-sans text-[12px] text-faint">{note}</span>
          </>
        ) : (
          '—'
        )
      }
    />
  );
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <div className="text-[15px] font-medium text-accent">
        <MetricLabel id="share-price">Share price</MetricLabel>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <span className="font-mono text-[26px] leading-none font-medium sm:text-[32px]">
          <RollNumber value={l.sharePrice === null ? '—' : `${l.sharePrice.toFixed(5)}`} />
        </span>
        <span className="text-[14px] text-muted">
          {l.sharePrice === null ? '' : `${l.asset.symbol} per share`}
        </span>
        {change !== null ? (
          <Pill tone={change >= 0 ? 'up' : 'down'}>
            <span className="font-mono">
              {change >= 0 ? '+' : ''}
              {pct(change)} 30d
            </span>
          </Pill>
        ) : null}
      </div>
      <p className="mt-2 text-[14px] text-muted">
        {v.netApy === null ? (
          l.detailOk || oc ? (
            <>
              No APY:{' '}
              {l.disableAnnualization
                ? 'the curator turned annualisation off in Lagoon'
                : oc && l.return30d === null
                  ? 'no valuation was settled in the last 30 days, so the share price did not move'
                  : 'the window is under 7 days'}
            </>
          ) : (
            'No APY: Lagoon’s per-vault call failed at this snapshot'
          )
        ) : (
          <>
            <MetricLabel id="net-apy" /> {pct(v.netApy)} ·{' '}
            {v.apySource === 'share-price-30d'
              ? 'share-price change between valuations at least 30 days apart, read on-chain'
              : 'Lagoon’s 30-day performance rate'}
            {l.window30dDays !== null && l.window30dDays < 29.5
              ? ` over ${Math.round(l.window30dDays)} days`
              : ''}
            , compounded to a year
          </>
        )}
      </p>
      <dl className="mt-6 grid grid-cols-2 border-t border-rule">
        <Fact label={<MetricLabel id="tvl" />} value={usd(v.tvlUsd)} />
        <Fact label="Vault type" value={`ERC-7540${l.version ? `, ${l.version}` : ''}`} />
        <Fact
          label="Curator"
          value={
            v.curator ? (
              <Marked mark={<CuratorMark name={v.curator} />}>{v.curator}</Marked>
            ) : (
              NOT_GIVEN
            )
          }
        />
        <Fact label="Strategy category" value={l.strategyCategory?.label ?? NOT_GIVEN} />
        <Fact
          label={<MetricLabel id="performance-fee" />}
          value={l.fees.performance === null ? '—' : pct(l.fees.performance, 0)}
        />
        <Fact
          label="Management fee"
          value={l.fees.management === null ? '—' : pct(l.fees.management)}
        />
        <Fact
          label="Lagoon protocol fee"
          value={
            l.fees.protocol === null ? (
              '—'
            ) : (
              <>
                {pct(l.fees.protocol)}
                <span className="block font-sans text-[12px] text-faint">
                  Lagoon’s share of the curator’s fees
                </span>
              </>
            )
          }
        />
        <Fact
          label="Live since"
          value={d.liveSince ? date(d.liveSince, { day: undefined }) : '—'}
        />
        {oc ? (
          <>
            <Fact
              label="Pending deposits"
              value={
                oc.pendingDeposits === null ? (
                  '—'
                ) : (
                  <>
                    {num(oc.pendingDeposits, 2)} {l.asset.symbol}
                    <span className="block font-sans text-[12px] text-faint">
                      Waiting for the next settlement
                    </span>
                  </>
                )
              }
            />
            <Fact
              label="Pending redemptions"
              value={
                oc.pendingRedemptions === null ? (
                  '—'
                ) : (
                  <>
                    {num(oc.pendingRedemptions, 2)} shares
                    <span className="block font-sans text-[12px] text-faint">
                      Waiting for the next settlement
                    </span>
                  </>
                )
              }
            />
            <Fact
              label="Last settled valuation"
              value={
                oc.lastValuationAt === null ? (
                  '—'
                ) : (
                  <>
                    {date(new Date(oc.lastValuationAt * 1000).toISOString())}
                    <span className="block font-sans text-[12px] text-faint">
                      {ago(new Date(oc.lastValuationAt * 1000))}, when fees were last taken
                    </span>
                  </>
                )
              }
            />
            <Fact label="Total shares" value={`${num(oc.totalSupply, 2)} ${l.symbol}`} />
          </>
        ) : null}
        <Fact
          label="Linear APR, 30d"
          value={
            <>
              {l.apr30d === null ? '—' : pct(l.apr30d)}
              <span className="block font-sans text-[12px] text-faint">
                Lagoon’s own figure, cross-check only
              </span>
            </>
          }
        />
        <Fact
          label="Base APR, 30d"
          value={
            <>
              {l.apr30dBase === null ? '—' : pct(l.apr30dBase)}
              <span className="block font-sans text-[12px] text-faint">
                Lagoon’s figure without native yield and incentives
              </span>
            </>
          }
        />
        <Fact
          label="Return since inception"
          value={
            <>
              {l.returnSinceInception === null ? '—' : pct(l.returnSinceInception)}
              <span className="block font-sans text-[12px] text-faint">
                {oc
                  ? 'Share price against the first share at 1.0'
                  : 'Share-price change, Lagoon’s figure'}
              </span>
            </>
          }
        />
        <Fact
          label="High-water mark"
          value={
            l.highWaterMark === null ? (
              '—'
            ) : (
              <>
                {l.highWaterMark.toFixed(5)}
                <span className="block font-sans text-[12px] text-faint">
                  {l.asset.symbol} per share, performance fee is charged above it
                </span>
              </>
            )
          }
        />
        {/* Read on snapshots that carry maxCap (v0.6); null there means no cap is set. */}
        {oc && oc.version?.startsWith('v0.6') && oc.maxCap !== undefined ? (
          <Fact
            label="Deposit cap"
            value={
              oc.maxCap == null ? (
                'None'
              ) : (
                <>
                  {oc.maxCap.toLocaleString('en-US', { maximumFractionDigits: 0 })} {l.asset.symbol}
                  <span className="block font-sans text-[12px] text-faint">
                    maxCap(), {pct(oc.totalAssets / oc.maxCap, 0)} used
                  </span>
                </>
              )
            }
          />
        ) : null}
        <Fact
          label="Chain"
          value={
            <Marked mark={<ChainMark chainId={l.chainId} name={chainLabel(l.chainId)} />}>
              {chainLabel(l.chainId)}
            </Marked>
          }
        />
        <Fact label="Contract" value={<AddressRef chainId={l.chainId} address={l.address} />} />
        {oc ? (
          <>
            {addressFact('Safe', oc.safe, 'Holds the assets, settles requests')}
            {addressFact('Valuation manager', oc.valuationManager, 'Proposes the total assets')}
            {addressFact('Owner', oc.owner, 'Can change roles and fees')}
            {addressFact('Pending silo', oc.silo, 'Holds requests until settlement')}
          </>
        ) : null}
        <Fact label="Data source" value={sourceLink(l.appUrl, 'Lagoon app')} />
      </dl>
      <p className="mt-4 text-[12px] text-muted">
        {oc ? (
          <>
            Share price, total assets, fees, deposit cap, high-water mark, pending requests and
            roles are read from the vault contract at block {oc.blockNumber.toLocaleString('en-US')}{' '}
            ({ago(new Date(oc.blockTime * 1000))}). USD value uses {oc.priceSource ?? 'no price'}.
            The vault was found in Lagoon’s factory logs; its curator and category are from our
            registry. Description, incentives, Lagoon’s own APRs and the observed settlement time
            are Lagoon’s API values.
          </>
        ) : (
          <>
            Share price, fees and performance are Lagoon’s API values for this vault: the contract
            read failed at this snapshot.{' '}
            {l.detailOk
              ? null
              : 'The per-vault call failed at this snapshot, so those fields are empty.'}
          </>
        )}
      </p>
    </Card>
  );
}

function LagoonAboutCard({ l }: { l: NonNullable<VaultSummary['lagoon']> }) {
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader title="About this vault" subtitle="As the curator describes it on Lagoon" />
      <p className="mt-4 text-[14px] leading-6 text-ink">
        {l.description ?? 'The curator gave no description, or the per-vault call failed.'}
      </p>
      {l.bundle ? (
        <p className="mt-3 text-[13px] text-muted">Part of Lagoon bundle: {l.bundle.name}.</p>
      ) : null}
      <p className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
        {sourceLink(l.appUrl, 'Vault on Lagoon')}
        {sourceLink(l.detailUrl, 'Lagoon API response')}
      </p>
    </Card>
  );
}

type EulerFactsT = NonNullable<VaultSummary['euler']>;

/** free, hooked (routed through the hook contract) or disabled (hooked with no target). */
const eulerHook = (e: EulerFactsT, ...ops: string[]) => eulerHookState(e.hooks, ops);

const ltvText = (c: EulerFactsT['collaterals'][number]) =>
  `${pct(c.borrowLtv, 0)} / ${pct(c.liquidationLtv, 0)}`;

function EulerExposureColumn({ e, curator }: { e: EulerFactsT; curator: string | null }) {
  const accepted = e.collaterals.filter((c) => c.borrowLtv > 0);
  return (
    <Column
      n={2}
      question="What am I exposed to?"
      answer={`Loans against ${accepted.length} ${accepted.length === 1 ? 'collateral' : 'collaterals'}`}
      chip={{ text: 'Over-collateralised lending', tone: 'muted' }}
      rows={[
        { label: 'Curator', value: curator ?? NOT_GIVEN, tone: curator ? undefined : 'faint' },
        {
          label: 'Market',
          value: e.product?.name ?? NOT_GIVEN,
          tone: e.product ? undefined : 'faint',
        },
        {
          label: 'Lent out (utilization)',
          value: e.utilization === null ? '—' : pct(e.utilization),
          tone: e.utilization === null ? 'faint' : undefined,
        },
        {
          label: 'Collateral accepted',
          value: accepted.map((c) => c.symbol ?? shortAddr(c.asset)).join(', ') || '—',
        },
        {
          label: 'Governor',
          value: e.governor ? shortAddr(e.governor) : 'None (governance renounced)',
        },
      ]}
    >
      <p className="text-[13px] text-muted">
        {e.product?.description ?? 'Euler’s labels give no description for this market.'}
      </p>
      {e.visibility.status === 'warning' && e.visibility.reason ? (
        <p className="mt-2 text-[13px] text-stale">Euler’s warning: {e.visibility.reason}</p>
      ) : null}
    </Column>
  );
}

function EulerExitColumn({ e, capacityUsed }: { e: EulerFactsT; capacityUsed: number | null }) {
  const hook = eulerHook(e, 'withdraw', 'redeem');
  return (
    <Column
      n={3}
      question="How do I get out?"
      answer={
        hook === 'disabled'
          ? 'Withdrawals are disabled'
          : hook === 'hooked'
            ? 'Withdrawals are hooked'
            : 'Instant, up to available cash'
      }
      chip={
        hook === 'disabled'
          ? { text: 'Hooked with no target', tone: 'down' }
          : hook === 'hooked'
            ? { text: 'Hook can restrict exits', tone: 'stale' }
            : { text: 'ERC-4626 withdraw', tone: 'up' }
      }
      rows={[
        {
          label: 'Available cash',
          value:
            e.cash === null
              ? '—'
              : `${capText(e.cash)} ${e.asset.symbol}${e.cashUsd === null ? '' : ` · ${usd(e.cashUsd)}`}`,
          tone: e.cash === null ? 'faint' : undefined,
        },
        {
          label: 'Lent out (utilization)',
          value: e.utilization === null ? '—' : pct(e.utilization),
          tone: e.utilization !== null && e.utilization >= 0.95 ? 'stale' : undefined,
        },
        {
          label: 'Supply cap',
          value:
            e.supplyCap === null
              ? 'None set'
              : e.supplyCap === 0
                ? 'Zero: deposits closed'
                : `${capText(e.supplyCap)} ${e.asset.symbol}${capacityUsed === null ? '' : ` · ${pct(capacityUsed, 0)} used`}`,
        },
        { label: 'Exit fee', value: 'None in the vault contract' },
        { label: 'Eligibility and KYC', value: SOON, tone: 'faint' },
      ]}
    >
      <p className="text-[13px] text-muted">
        Shares redeem for the deposit asset straight from the vault, up to the cash it holds. What
        borrowers hold cannot be withdrawn until they repay; at high utilization the rate model
        raises the borrow rate to pull that cash back.
      </p>
    </Column>
  );
}

function EulerFactsCard({ d, e }: { d: VaultDetail; e: EulerFactsT }) {
  const v = d.summary;
  const link = (a: string) => <AddressRef chainId={e.chainId} address={a} />;
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <div className="text-[15px] font-medium text-accent">
        <MetricLabel id="euler-supply-apy">Supply APY</MetricLabel>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <span className="font-mono text-[26px] leading-none font-medium sm:text-[32px]">
          <RollNumber value={e.supplyApy === null ? '—' : pct(e.supplyApy)} />
        </span>
        <span className="text-[14px] text-muted">rate now, before rewards</span>
      </div>
      <p className="mt-2 text-[14px] text-muted">
        Borrowers pay {e.borrowApy === null ? '—' : pct(e.borrowApy)} at{' '}
        {e.utilization === null ? '—' : pct(e.utilization)} utilization; lenders get the borrow
        interest less the {e.interestFee === null ? '' : `${pct(e.interestFee, 0)} `}interest fee,
        spread over all deposits.
      </p>
      <dl className="mt-6 grid grid-cols-2 border-t border-rule">
        <Fact label={<MetricLabel id="tvl" />} value={usd(v.tvlUsd)} />
        <Fact label="Borrowed" value={usd(e.totalBorrowsUsd)} />
        <Fact label="Interest fee" value={e.interestFee === null ? '—' : pct(e.interestFee, 0)} />
        <Fact
          label="Interest rate model"
          value={
            e.irm ? (
              <>
                {e.irm.type && e.irm.type !== 'unknown' ? `${e.irm.type}, ` : ''}
                {link(e.irm.address)}
              </>
            ) : (
              'None set'
            )
          }
        />
        <Fact
          label="Curator"
          value={
            v.curator ? (
              <Marked mark={<CuratorMark name={v.curator} />}>{v.curator}</Marked>
            ) : (
              NOT_GIVEN
            )
          }
        />
        <Fact label="Governor" value={e.governor ? link(e.governor) : 'None (renounced)'} />
        <Fact label="Prices quoted in" value={e.unitOfAccount ?? '—'} />
        <Fact label="Oracle router" value={e.oracle ? link(e.oracle) : '—'} />
        <Fact
          label="Max liquidation discount"
          value={e.maxLiquidationDiscount === null ? '—' : pct(e.maxLiquidationDiscount, 0)}
        />
        <Fact label="Share price" value={e.sharePrice === null ? '—' : e.sharePrice.toFixed(5)} />
        <Fact
          label="Live since"
          value={d.liveSince ? date(d.liveSince, { day: undefined }) : '—'}
        />
        <Fact
          label="Euler’s listing"
          value={e.visibility.status === 'warning' ? 'Listed with a warning' : 'Listed'}
        />
        <Fact
          label="Chain"
          value={
            <Marked mark={<ChainMark chainId={e.chainId} name={chainLabel(e.chainId)} />}>
              {chainLabel(e.chainId)}
            </Marked>
          }
        />
        <Fact label="Contract" value={link(e.address)} />
        <Fact label="Data source" value={sourceLink(e.appUrl, 'Euler app')} />
      </dl>
      <p className="mt-4 text-[12px] text-muted">
        {e.onchainAt ? (
          <>
            Rates, caps, cash, fees and collaterals are read from the vault contract (
            {e.onchainName})
            {e.blockNumber ? ` at block ${e.blockNumber.toLocaleString('en-US')}` : ''}. USD amounts
            use {e.assetUsd ? e.assetUsd.source : 'no USD price'}. The name, curator, rewards and
            creation date come from Euler’s Data API.
          </>
        ) : (
          <>
            Rates, caps, cash and collaterals are Euler’s Data API values for this vault (
            {e.onchainName}); the vault contract could not be read at this snapshot.
          </>
        )}
      </p>
    </Card>
  );
}

function EulerCollateralsCard({ e }: { e: EulerFactsT }) {
  const rows = e.collaterals.toSorted((a, b) => b.borrowLtv - a.borrowLtv);
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Collateral borrowers can post"
        subtitle="Borrow LTV / liquidation LTV, as the governor set them"
      />
      {rows.length === 0 ? (
        <p className="mt-4 text-[14px] text-muted">No collateral is configured.</p>
      ) : (
        <table className="mt-4 w-full text-[14px]">
          <tbody>
            {rows.map((c) => (
              <tr key={c.vault} className="border-t border-rule">
                <td className="py-2.5">{c.symbol ?? shortAddr(c.asset)}</td>
                <td className="py-2.5 text-right font-mono whitespace-nowrap">
                  {c.borrowLtv > 0 ? ltvText(c) : `not borrowable · ${pct(c.liquidationLtv, 0)}`}
                  {c.ramping ? ' (ramping down)' : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="mt-4 text-[13px] text-muted">
        A loan can be opened up to the borrow LTV and is liquidated past the liquidation LTV.{' '}
        {e.socializeDebt === null
          ? ''
          : e.socializeDebt
            ? 'Debt left unpaid after a liquidation is spread over this vault’s depositors (socializeDebt is on).'
            : 'The vault does not spread unpaid debt over depositors (socializeDebt is off).'}
      </p>
      <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
        {sourceLink(e.appUrl, 'Vault on Euler')}
        {sourceLink(e.detailUrl, 'Euler API response')}
      </p>
    </Card>
  );
}
