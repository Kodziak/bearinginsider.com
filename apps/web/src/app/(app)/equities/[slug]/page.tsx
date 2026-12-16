import { SegmentedPanels } from '@/components/segmented-panels';
import { MethodNote } from '@/components/method-note';
import { ExternalLink } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import {
  AddressCell,
  BackToStock,
  equityCrumbs,
  IssuerAsset,
  SameUnderlying,
} from '@/components/equities/issuer-asset';
import { EquityStatus } from '@/components/equities/equity-table';
import { SupplyStack } from '@/components/equities/supply-chart';
import { MultiplierChart, ReserveRatioChart } from '@/components/equities/xstock-history';
import { BridgesTable, OraclesTable } from '@/components/equities/xstock-feeds';
import { TableCardSkeleton } from '@/components/skeletons/parts';
import { Avatar, Card, CardHeader, Chip } from '@/components/ui';
import {
  getEquity,
  getEquityPeers,
  getEquityActions,
  getEquityFeeds,
  getEquityReserveHistory,
  getEquitySupplyHistory,
  multiplierSteps,
  type Equity,
  type EquityChain,
} from '@/lib/equities';
import { tokens } from '@/lib/equities-list';
import { getEquityUsage } from '@/lib/equity-usage';
import { WhereUsed } from '@/components/equities/where-used';
import { TokenPrice } from '@/components/equities/token-price';
import { getTokenPrices } from '@/lib/equity-prices';
import { getIssuerSupplyHistory, issuerName } from '@/lib/equity-issuers';
import { equityChainColor } from '@/lib/equities-palette';
import { date, initials, usd } from '@/lib/format';
import { equityLogo } from '@/lib/equity-logo';
import { JsonLd, breadcrumbJsonLd, pageMetadata } from '@/lib/seo';
import { XSTOCKS_API, XSTOCK_TRACKED_CHAIN_IDS, type XstockActionRow } from '@bearing/core';

const ISSUER = 'Backed Assets (JE) Limited';

const describe = (e: Equity) =>
  e.issuer !== 'xstocks'
    ? `${e.name} (${e.symbol}) is a tokenized ${e.underlyingSymbol ?? 'share or fund'} from ${issuerName(e.issuer)}. Token supply by chain from our on-chain reads, multiplier${e.issuer === 'ondo' ? '' : ', price and TVL'}, and the same underlying from other issuers, with source and date.`
    : `${e.name} (${e.symbol}) is an xStock, a tracker certificate on ${e.underlyingSymbol ?? 'a listed share or fund'} issued by ${ISSUER}. Issuer-reported TVL and circulating supply, supply by chain, multiplier and corporate actions, with source and date.`;

export async function generateMetadata({
  params,
}: PageProps<'/equities/[slug]'>): Promise<Metadata> {
  const { slug } = await params;
  const e = await getEquity(slug).catch(() => null);
  if (!e) return { title: 'Asset not found', robots: { index: false } };
  return pageMetadata({
    title:
      e.issuer === 'xstocks'
        ? `${e.name} (${e.symbol}): xStock supply, TVL and chains`
        : `${e.name} (${e.symbol}): ${issuerName(e.issuer)} token supply and chains`,
    description: describe(e),
    path: `/equities/${e.slug}`,
  });
}

export default async function EquityPage({ params }: PageProps<'/equities/[slug]'>) {
  // Resolved before Suspense: notFound() inside a streamed boundary answers 200, not 404.
  if (!(await getEquity((await params).slug))) notFound();
  return (
    <div className="mx-auto max-w-[1600px]">
      <Suspense
        fallback={
          <TableCardSkeleton
            label="Loading asset"
            h={[1500, 1300, 1200, 1200]}
            filter={[220, 180, 160, 160]}
            rowH={[96, 80, 72, 72]}
          />
        }
      >
        <Asset params={params} />
      </Suspense>
    </div>
  );
}

/** "Dec 8, 2026, 14:05 UTC" */
const stamp = (iso: string | null | undefined) =>
  iso ? `${date(iso)}, ${new Date(iso).toISOString().slice(11, 16)} UTC` : null;

/** Small dollar amounts (a dividend of $0.62) keep their cents. */
const cents = (v: number | null) =>
  v === null
    ? '—'
    : v.toLocaleString('en-US', {
        style: 'currency',
        currency: 'USD',
        maximumFractionDigits: Math.abs(v) < 1 ? 4 : 2,
      });

/** Backed gives the rate as a fraction (0.15); a value above 1 is read as already in percent. */
const rate = (v: number | null) =>
  v === null
    ? '—'
    : `${(v > 1 ? v : v * 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}%`;

const multiplier = (v: number | null) =>
  v === null ? '—' : v.toLocaleString('en-US', { maximumFractionDigits: 8 });

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="mt-0.5 text-[14px] wrap-anywhere text-ink">{children}</dd>
    </div>
  );
}

const Mono = ({ children }: { children: ReactNode }) => (
  <span className="font-mono text-[13px]">{children}</span>
);

function Section({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader title={title} subtitle={subtitle} aside={action} />
      <div className="mt-4">{children}</div>
    </Card>
  );
}

async function Asset({ params }: { params: PageProps<'/equities/[slug]'>['params'] }) {
  const { slug } = await params;
  const e = await getEquity(slug);
  if (!e) notFound();
  const { group, peers } = await getEquityPeers(e);
  if (e.issuer !== 'xstocks') {
    const [history, usage, prices] = await Promise.all([
      getIssuerSupplyHistory(e),
      getEquityUsage(e.slug),
      getTokenPrices(e),
    ]);
    return (
      <IssuerAsset
        e={e}
        history={history}
        peers={peers}
        group={group}
        usage={usage}
        priceSection={<TokenPrice symbol={e.symbol} prices={prices} />}
      />
    );
  }
  const [actions, history, reserveHistory, feeds, usage, prices] = await Promise.all([
    getEquityActions(e.symbol),
    getEquitySupplyHistory(e.symbol),
    getEquityReserveHistory(e.symbol),
    getEquityFeeds(e.symbol),
    getEquityUsage(e.slug),
    getTokenPrices(e),
  ]);
  const reserveRatio =
    e.sharesHeld !== null && e.circulating !== null && e.circulating > 0
      ? (e.sharesHeld / e.circulating) * 100
      : null;
  const reservePoints = reserveHistory.map((p) => ({
    t: p.day,
    v: (p.sharesHeld / p.circulating) * 100,
  }));
  const steps = multiplierSteps(actions.past);
  const now = Date.now();
  const multiplierPoints = steps.length
    ? [
        {
          t: steps[0]!.at - Math.max(7 * 86_400_000, (now - steps[0]!.at) * 0.1),
          v: steps[0]!.from,
        },
        ...steps.map((s) => ({ t: s.at, v: s.to })),
        { t: now, v: steps.at(-1)!.to },
      ]
    : [];
  // Both charts empty: one compact line instead of two large empty cards.
  const noHistory = reservePoints.length < 2 && history.length < 2;
  const hasFeeds = !!feeds && (feeds.oracles.length > 0 || feeds.bridges.length > 0);

  const readChains = e.chains.filter((c) => c.status === 'read');
  const seriesIds = XSTOCK_TRACKED_CHAIN_IDS.filter((id) =>
    history.some((p) => (p.outside[id] ?? 0) > 0),
  );
  const series = seriesIds.map((id) => ({
    id,
    label: e.chains.find((c) => c.chainId === id)?.label ?? `Chain ${id}`,
    color: equityChainColor(id),
  }));

  const untracked = e.chains.filter((c) => c.status === 'not-tracked');
  const firstDay = Math.min(
    ...[reserveHistory[0]?.day, history[0]?.day].filter((d): d is number => d !== undefined),
  );
  const noHistoryText = `Not enough daily samples yet for supply and shares held per token${
    Number.isFinite(firstDay) ? `, recorded since ${date(firstDay)}` : ''
  }; the charts appear once two days exist.`;
  const historyPanels = [
    ...(history.length >= 2
      ? [
          {
            key: 'supply',
            label: 'Supply outside system wallets',
            content: (
              <div className="mt-4">
                <SupplyStack
                  points={history.map((p) => ({ day: p.day, v: p.outside }))}
                  series={series}
                  symbol={e.symbol}
                />
                <p className="mt-3 text-[13px] text-muted">
                  Per tracked chain, read on-chain by us. Scaled by the multiplier.
                </p>
              </div>
            ),
          },
        ]
      : []),
    ...(reservePoints.length >= 2
      ? [
          {
            key: 'reserve',
            label: 'Shares per token',
            content: (
              <div className="mt-4">
                <ReserveRatioChart points={reservePoints} symbol={e.symbol} />
                <p className="mt-3 text-[13px] text-muted">
                  Shares held ÷ circulating supply, both from Backed&apos;s proof of reserves. Not
                  an independent attestation.
                </p>
              </div>
            ),
          },
        ]
      : []),
    ...(steps.length
      ? [
          {
            key: 'multiplier',
            label: 'Multiplier',
            content: (
              <div className="mt-4">
                <MultiplierChart points={multiplierPoints} symbol={e.symbol} />
                <p className="mt-3 text-[13px] text-muted">
                  Now {multiplier(e.multiplier ?? steps.at(-1)!.to)}
                  {e.multiplier !== null
                    ? ' (our on-chain read)'
                    : ' (after the latest listed action)'}
                  , from {multiplier(steps[0]!.from)} before{' '}
                  {stamp(new Date(steps[0]!.at).toISOString())}. Steps on each action in the table
                  below.
                </p>
              </div>
            ),
          },
        ]
      : []),
  ];
  return (
    <div className="flex flex-col gap-6">
      <JsonLd data={breadcrumbJsonLd(equityCrumbs(e, group))} />
      <header className="flex flex-col gap-4">
        <BackToStock group={group} />
        <div className="flex items-start gap-4">
          <Avatar text={initials(e.symbol)} src={equityLogo(e.slug)} tone="soft" size={48} />
          <div className="min-w-0">
            <h1 className="text-[30px] leading-[1.05] font-medium tracking-[-0.03em] wrap-anywhere text-ink sm:text-[36px] lg:text-[42px]">
              {e.name}
            </h1>
            <p className="mt-2 flex flex-wrap items-center gap-2 text-[15px] text-muted">
              <span className="font-mono">{e.symbol}</span>
              {e.underlyingSymbol ? <Chip>Underlying {e.underlyingSymbol}</Chip> : null}
              <EquityStatus e={e} />
            </p>
          </div>
        </div>
        <Card className="p-4 sm:p-5 lg:p-7">
          <dl className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            <Fact label="Issuer">{ISSUER}</Fact>
            <Fact label="Instrument">
              Tracker certificate
              <span className="block text-[12px] text-muted">
                A debt certificate whose value follows the underlying share, not the share itself.
              </span>
            </Fact>
            <Fact label="Token ISIN">
              <Mono>{e.tokenIsin ?? '—'}</Mono>
            </Fact>
            <Fact label="Underlying ticker">
              <Mono>{e.underlyingSymbol ?? '—'}</Mono>
            </Fact>
            <Fact label="Underlying ISIN">
              <Mono>{e.underlyingIsin ?? '—'}</Mono>
            </Fact>
            <Fact label="Currency of the underlying">{e.currency ?? '—'}</Fact>
            <Fact label="Listing exchange">
              {e.exchangeName ?? '—'}
              {e.exchangeMic ? <span className="text-muted"> ({e.exchangeMic})</span> : null}
            </Fact>
            <Fact label="Country">{e.country ?? '—'}</Fact>
            <Fact label="Issuer homepage">
              <a
                href="https://xstocks.fi"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 underline-offset-2 hover:underline"
              >
                xstocks.fi <ExternalLink size={13} aria-hidden />
              </a>
            </Fact>
          </dl>
        </Card>
      </header>

      <Section
        title="Key facts"
        subtitle="Issuer-reported unless marked as ours. TVL is circulating supply times Backed's quote."
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Tile
            label="Backed's quote"
            value={
              e.quote === null
                ? '—'
                : `$${e.quote.toLocaleString('en-US', { maximumFractionDigits: 4 })}`
            }
            hint={
              (e.refAt ?? e.quotesAt)
                ? `Per token, as of ${stamp(e.refAt ?? e.quotesAt)}`
                : 'Per token'
            }
          />
          <Tile
            label="Circulating supply"
            value={tokens(e.circulating)}
            hint={e.porAt ? `Proof of reserves, ${stamp(e.porAt)}` : 'Issuer-reported'}
          />
          <Tile
            label="TVL"
            value={usd(e.tvl)}
            hint={e.tvl === null ? 'Needs a supply and a quote' : 'Circulating supply × quote'}
          />
          <Tile
            label="Multiplier"
            value={multiplier(e.multiplier)}
            hint="Shares per token, read on Ethereum by us"
          />
        </div>
        <div className="mt-5">
          <h3 className="text-[14px] font-medium text-ink">Shares held, by custodian</h3>
          {e.holdings.length ? (
            <>
              <ul className="mt-2 divide-y divide-rule rounded-2xl bg-tile px-4 text-[14px]">
                {e.holdings.map((h) => (
                  <li key={h.provider} className="flex justify-between gap-4 py-2.5">
                    <span className="min-w-0 wrap-anywhere text-ink">{h.provider}</span>
                    <span className="font-mono tabular-nums">{tokens(h.quantity)}</span>
                  </li>
                ))}
                {e.sharesHeld !== null ? (
                  <li className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-2.5 text-muted">
                    <span>Total shares held</span>
                    <span className="font-mono tabular-nums">
                      {tokens(e.sharesHeld)}
                      {reserveRatio !== null ? (
                        <span className="font-sans">
                          {' · '}
                          {reserveRatio.toLocaleString('en-US', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                          % of circulating
                        </span>
                      ) : null}
                    </span>
                  </li>
                ) : null}
              </ul>
              <p className="mt-2 text-[13px] text-muted">
                As listed in Backed&apos;s proof of reserves
                {e.porAt ? `, stamped ${stamp(e.porAt)}` : ''}. Backed&apos;s own figure, not an
                independent attestation.
              </p>
            </>
          ) : (
            <p className="mt-1 text-[14px] text-muted">
              Backed&apos;s proof of reserves lists no holdings for this asset.
            </p>
          )}
        </div>
      </Section>

      <TokenPrice symbol={e.symbol} prices={prices} />

      <Section
        title="Supply by chain"
        subtitle={`${e.chainsDeployed} chains deployed, ${e.chainsRead} read on-chain by us`}
      >
        <ChainTable
          chains={e.chains.filter((c) => c.status !== 'not-tracked')}
          symbol={e.symbol}
          circulating={e.circulating}
        />
        {untracked.length ? (
          <div className="mt-4 flex flex-wrap items-baseline gap-x-5 gap-y-2 text-[13px] text-muted">
            <span>Not tracked by us:</span>
            {untracked.map((c) => (
              <span key={`${c.network}-${c.address}`} className="inline-flex items-baseline gap-2">
                <span className="text-ink">{c.label}</span>
                <AddressCell chainId={c.chainId} address={c.address} explorerUrl={c.explorerUrl} />
              </span>
            ))}
          </div>
        ) : null}
        <MethodNote
          summary="Outside system wallets is an upper bound on what holders have, not circulating supply."
          title="How supply by chain is read"
          items={[
            {
              label: 'System wallets',
              text: 'The addresses Backed lists as its own, for example pre-minted inventory.',
            },
            {
              label: 'Outside them',
              text: `Total supply on the chain minus the balances of those wallets. Backed's own circulating figure${e.circulating !== null ? ` (${tokens(e.circulating)} for ${e.symbol})` : ''} excludes more than the listed wallets, so the two differ.`,
            },
            {
              label: 'Not tracked',
              text: 'Chains we do not read are listed under the table with their contract. No remainder is inferred for them.',
            },
          ]}
        />
      </Section>

      {historyPanels.length ? (
        <Section title="History" subtitle="Last 90 days, one sample a day">
          <SegmentedPanels label="Show" panels={historyPanels} />
          {noHistory ? <p className="mt-3 text-[13px] text-muted">{noHistoryText}</p> : null}
        </Section>
      ) : (
        <Card className="px-4 py-3.5 sm:px-5 lg:px-7">
          <p className="text-[13px] text-muted">
            <span className="font-medium text-ink">History charts:</span> {noHistoryText}
          </p>
        </Card>
      )}

      <Section
        title="Corporate actions"
        subtitle="Dividends, splits and other events, as Backed lists them"
        action={
          <Link
            href="/equities/actions"
            className="inline-flex min-h-11 items-center text-right text-[14px] text-muted underline-offset-2 hover:text-ink hover:underline lg:min-h-0"
          >
            All corporate actions
          </Link>
        }
      >
        <ActionsTable title="Upcoming" rows={actions.upcoming} />
        <div className="mt-6">
          <ActionsTable title="Past" rows={actions.past} />
        </div>
        <MethodNote
          summary="A cash dividend is reinvested by raising the multiplier, so balances grow with no transfer."
          title="How corporate actions work"
          items={[
            {
              label: 'Multiplier',
              text: 'The number of underlying shares one token stands for. Balances are scaled by it, so supply steps on a corporate action with no mint or transfer.',
            },
            {
              label: 'Status',
              text: "Copied from Backed's API and not interpreted by us.",
            },
          ]}
        />
      </Section>

      <WhereUsed usage={usage} />

      {peers.length && group ? <SameUnderlying e={e} peers={peers} group={group} /> : null}

      <Section title="Access, as the issuer states it">
        <ul className="list-disc space-y-1.5 pl-5 text-[14px] text-ink marker:text-faint">
          <li>
            Issuing and redeeming with Backed requires onboarding with KYC and AML and a whitelisted
            wallet. Minimum $5,000 a transaction.
          </li>
          <li>
            xStocks are not marketed, offered or solicited in the United States, to U.S. persons or
            in other prohibited jurisdictions. Nothing on-chain blocks a transfer, and whether a
            person may hold a token bought on a secondary market is a legal question.
          </li>
          <li>
            Issuance and redemption run 24/5; secondary trading is 24/7.
            {e.tradingHoursMode
              ? ` Backed lists this asset's trading hours as ${tradingHoursLabel(e.tradingHoursMode)}.`
              : ''}
          </li>
          <li>
            Allowed operations listed by Backed: {e.allowedOperations.join(', ') || 'none'}.
            {e.halted ? ' Backed flags trading in this asset as halted.' : ''}
          </li>
          <li>The certificate gives economic exposure and no shareholder voting rights.</li>
        </ul>
        <p className="mt-3 text-[13px] text-muted">
          Wording from Backed&apos;s documentation and FAQ at xstocks.fi, not verified by us.
        </p>
      </Section>

      <Section
        title="Verify the data"
        subtitle="Where each figure on this page comes from, and the feeds and contracts to check it against"
      >
        <ul className="space-y-2 text-[14px] text-ink">
          <li>
            Backed public API, <span className="font-mono text-[13px]">{XSTOCKS_API}</span>: asset
            list, proof of reserves, quote, corporate actions, price oracles and bridges.
          </li>
          <li>
            Our on-chain reads: total supply and balances of Backed&apos;s listed system wallets
            {readChains.length
              ? `, ${readChains
                  .map((c) => `${c.label} block ${c.block?.toLocaleString('en-US') ?? '—'}`)
                  .join(', ')}`
              : ''}
            .
          </li>
        </ul>
        <p className="mt-3 text-[13px] text-muted">
          Issuer figures are Backed&apos;s and are not audited by us. Not investment advice.
        </p>
        {hasFeeds && feeds ? (
          <div className="mt-6 border-t border-rule pt-5">
            <h3 className="mb-3 text-[14px] font-medium text-ink">Price oracles and bridges</h3>
            <SegmentedPanels
              label="Show"
              panels={[
                ...(feeds.oracles.length
                  ? [
                      {
                        key: 'oracles',
                        label: `Price oracles (${feeds.oracles.length})`,
                        content: <OraclesTable oracles={feeds.oracles} />,
                      },
                    ]
                  : []),
                ...(feeds.bridges.length
                  ? [
                      {
                        key: 'bridges',
                        label: `Bridges (${feeds.bridges.length})`,
                        content: <BridgesTable bridges={feeds.bridges} />,
                      },
                    ]
                  : []),
              ]}
            />
            <p className="mt-3 text-[13px] text-muted">
              Feeds and bridge contracts as Backed lists them, as of {stamp(feeds.fetchedAt)}. We
              have not read the feeds or routes on-chain.
            </p>
          </div>
        ) : null}
      </Section>
    </div>
  );
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="min-w-0 rounded-2xl bg-tile px-4 py-3.5">
      <div className="text-[13px] text-muted">{label}</div>
      <div className="mt-1 text-[24px] leading-tight font-medium tracking-[-0.02em] text-ink tabular-nums sm:text-[28px]">
        {value}
      </div>
      {hint ? <div className="mt-1 text-[12px] text-muted">{hint}</div> : null}
    </div>
  );
}

function ChainTable({
  chains,
  symbol,
  circulating,
}: {
  chains: EquityChain[];
  symbol: string;
  circulating: number | null;
}) {
  if (!chains.length)
    return <p className="text-[14px] text-muted">No deployments listed for {symbol}.</p>;
  const read = chains.filter((c) => c.status === 'read');
  const sum = (f: (c: EquityChain) => number | null) => read.reduce((t, c) => t + (f(c) ?? 0), 0);
  return (
    <div className="@container -mx-4 sm:-mx-5 lg:-mx-7">
      <table className="w-full text-[14px]">
        <thead>
          <tr className="border-y border-rule bg-wash text-left text-[13px] text-muted">
            <th scope="col" className="py-3 pr-3 pl-4 font-medium sm:pl-5 lg:pl-7">
              Chain
            </th>
            <th scope="col" className="px-3 py-3 text-right font-medium">
              Total supply
            </th>
            <th
              scope="col"
              className="hidden px-3 py-3 text-right font-medium @min-[640px]:table-cell"
            >
              Backed system wallets
            </th>
            <th scope="col" className="px-3 py-3 text-right font-medium">
              Outside them
            </th>
            <th
              scope="col"
              className="hidden py-3 pr-4 pl-3 font-medium sm:pr-5 lg:pr-7 @min-[900px]:table-cell"
            >
              Block and as-of
            </th>
          </tr>
        </thead>
        <tbody>
          {chains.map((c) => (
            <tr key={`${c.network}-${c.address}`} className="border-b border-rule last:border-0">
              <td className="py-3 pr-3 pl-4 sm:pl-5 lg:pl-7">
                <span className="flex items-center gap-2">
                  {c.chainId !== null ? (
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ background: equityChainColor(c.chainId) }}
                    />
                  ) : null}
                  <span className="font-medium text-ink">{c.label}</span>
                </span>
                <AddressCell chainId={c.chainId} address={c.address} explorerUrl={c.explorerUrl} />
                {c.status === 'read' ? (
                  <span className="mt-0.5 block text-[12px] text-muted @min-[900px]:hidden">
                    Block {c.block?.toLocaleString('en-US') ?? '—'}
                    {c.blockTime ? `, ${stamp(c.blockTime)}` : ''}
                  </span>
                ) : null}
              </td>
              {c.status === 'read' ? (
                <>
                  <td className="px-3 text-right font-mono tabular-nums">
                    {tokens(c.totalSupply)}
                    <span className="block font-sans text-[12px] text-muted @min-[640px]:hidden">
                      {tokens(c.systemHeld)} in Backed wallets
                    </span>
                  </td>
                  <td className="hidden px-3 text-right font-mono tabular-nums @min-[640px]:table-cell">
                    {tokens(c.systemHeld)}
                  </td>
                  <td className="px-3 text-right font-mono tabular-nums">{tokens(c.outside)}</td>
                  <td className="hidden py-3 pr-4 pl-3 text-[13px] text-muted sm:pr-5 lg:pr-7 @min-[900px]:table-cell">
                    <span className="font-mono">{c.block?.toLocaleString('en-US') ?? '—'}</span>
                    {c.blockTime ? <span className="block">{stamp(c.blockTime)}</span> : null}
                  </td>
                </>
              ) : (
                <>
                  <td className="px-3 text-right text-[13px] text-muted">
                    {c.status === 'not-read' ? 'Not read this run' : 'Not tracked'}
                  </td>
                  <td className="hidden px-3 text-right text-muted @min-[640px]:table-cell">—</td>
                  <td className="px-3 text-right text-muted">—</td>
                  <td className="hidden py-3 pr-4 pl-3 text-muted sm:pr-5 lg:pr-7 @min-[900px]:table-cell">
                    —
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
        {read.length ? (
          <tfoot>
            <tr className="border-t border-rule bg-wash text-[13px]">
              <th scope="row" className="py-3 pr-3 pl-4 text-left font-medium sm:pl-5 lg:pl-7">
                Sum of {read.length} chains read
              </th>
              <td className="px-3 text-right font-mono tabular-nums">
                {tokens(sum((c) => c.totalSupply))}
              </td>
              <td className="hidden px-3 text-right font-mono tabular-nums @min-[640px]:table-cell">
                {tokens(sum((c) => c.systemHeld))}
              </td>
              <td className="px-3 text-right font-mono tabular-nums">
                {tokens(sum((c) => c.outside))}
              </td>
              <td className="hidden @min-[900px]:table-cell" />
            </tr>
            {circulating !== null ? (
              <tr className="bg-wash text-[13px]">
                <th scope="row" className="py-3 pr-3 pl-4 text-left font-medium sm:pl-5 lg:pl-7">
                  Backed&apos;s circulating supply
                  <span className="block text-[12px] font-normal text-muted">
                    Issuer-reported, a different measure
                  </span>
                </th>
                <td className="px-3 text-right font-mono tabular-nums">{tokens(circulating)}</td>
                <td className="hidden @min-[640px]:table-cell" />
                <td />
                <td className="hidden @min-[900px]:table-cell" />
              </tr>
            ) : null}
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}

const TYPE_LABEL: Record<string, string> = {
  CashDividend: 'Cash dividend',
  StockSplit: 'Stock split',
  ReverseStockSplit: 'Reverse split',
};
const typeLabel = (t: string) =>
  TYPE_LABEL[t] ?? t.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());

function ActionsTable({ title, rows }: { title: string; rows: XstockActionRow[] }) {
  // Chronologically, a row should start at the multiplier the row before it ended at.
  const asc = rows
    .filter((r) => r.effectiveAt)
    .toSorted((a, b) => Date.parse(a.effectiveAt!) - Date.parse(b.effectiveAt!));
  const gap = new Set<unknown>();
  asc.forEach((r, i) => {
    const prev = asc[i - 1]?.multiplierNew;
    if (prev != null && r.multiplierOld != null && Math.abs(prev - r.multiplierOld) > 1e-12)
      gap.add(r.id);
  });
  return (
    <div>
      <h3 className="text-[14px] font-medium text-ink">{title}</h3>
      {rows.length ? (
        <div className="@container -mx-4 mt-2 sm:-mx-5 lg:-mx-7">
          <table className="w-full text-[14px]">
            <thead>
              <tr className="border-y border-rule bg-wash text-left text-[13px] text-muted">
                <th scope="col" className="py-3 pr-3 pl-4 font-medium sm:pl-5 lg:pl-7">
                  Type and effective date
                </th>
                <th scope="col" className="px-3 py-3 text-right font-medium">
                  Multiplier
                </th>
                <th
                  scope="col"
                  className="hidden px-3 py-3 text-right font-medium @min-[640px]:table-cell"
                >
                  Gross
                </th>
                <th
                  scope="col"
                  className="hidden px-3 py-3 text-right font-medium @min-[640px]:table-cell"
                >
                  Net
                </th>
                <th
                  scope="col"
                  className="hidden py-3 pr-4 pl-3 text-right font-medium sm:pr-5 lg:pr-7 @min-[760px]:table-cell"
                >
                  Withholding
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.id}`} className="border-b border-rule last:border-0">
                  <td className="py-3 pr-3 pl-4 sm:pl-5 lg:pl-7">
                    <span className="block text-ink">{typeLabel(r.type)}</span>
                    <span className="block text-[13px] text-muted">
                      {r.effectiveAt ? stamp(r.effectiveAt) : 'Date not given'}
                      {r.status && r.status.toLowerCase() !== 'active'
                        ? ` · Status: ${r.status}`
                        : ''}
                    </span>
                    {r.fromUnits !== null && r.toUnits !== null ? (
                      <span className="block text-[13px] text-muted">
                        {multiplier(r.fromUnits)} to {multiplier(r.toUnits)} units
                      </span>
                    ) : null}
                    <span className="mt-0.5 block text-[12px] text-muted @min-[640px]:hidden">
                      Gross {cents(r.grossUsd)} · net {cents(r.netUsd)}
                      {r.withholdingTaxRate !== null
                        ? ` · withholding ${rate(r.withholdingTaxRate)}`
                        : ''}
                    </span>
                  </td>
                  <td className="px-3 text-right font-mono text-[13px] whitespace-nowrap tabular-nums">
                    {multiplier(r.multiplierOld)}
                    {gap.has(r.id) ? (
                      <sup
                        title="Differs from the previous row's new multiplier"
                        className="text-muted"
                      >
                        {' '}
                        †
                      </sup>
                    ) : null}
                    <span className="text-faint"> → </span>
                    {multiplier(r.multiplierNew)}
                  </td>
                  <td className="hidden px-3 text-right font-mono tabular-nums @min-[640px]:table-cell">
                    {cents(r.grossUsd)}
                  </td>
                  <td className="hidden px-3 text-right font-mono tabular-nums @min-[640px]:table-cell">
                    {cents(r.netUsd)}
                  </td>
                  <td className="hidden py-3 pr-4 pl-3 text-right font-mono tabular-nums sm:pr-5 lg:pr-7 @min-[760px]:table-cell">
                    {rate(r.withholdingTaxRate)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-1 text-[14px] text-muted">None listed by Backed for this asset.</p>
      )}
      {gap.size ? (
        <p className="mt-3 text-[13px] text-muted">
          † This row starts from a multiplier that differs from the one the previous row ended at.
          Both are shown as Backed reports them; we have not corrected either.
        </p>
      ) : null}
    </div>
  );
}

/** Backed's trading-hours enum in plain words; unknown values are shown as given. */
function tradingHoursLabel(mode: string): string {
  const known: Record<string, string> = {
    TwentyFourFive: '24/5',
    TwentyFourSeven: '24/7',
    MarketHours: 'market hours',
    Regular: 'regular hours',
  };
  return known[mode] ?? mode;
}
