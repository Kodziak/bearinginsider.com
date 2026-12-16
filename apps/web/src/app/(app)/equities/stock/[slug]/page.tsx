import { ChevronLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ChainRow, type ChainRef } from '@/components/chain-row';
import { StockNews } from '@/components/equities/stock-news';
import { stamp, Section, Tile, supplyText } from '@/components/equities/issuer-asset';
import { EquityStatus } from '@/components/equities/equity-table';
import { MethodNote } from '@/components/method-note';
import { tokens } from '@/lib/equities-list';
import { StockSkeleton } from '@/components/skeletons/stock';
import { Avatar, Chip, ProviderMark } from '@/components/ui';
import { getEquities, getEquityGroups, type Equity } from '@/lib/equities';
import { WhereUsed } from '@/components/equities/where-used';
import { getPriceIndex, type TokenPrices } from '@/lib/equity-prices';
import { premiumText, priceText as tradePriceText } from '@/lib/equity-price-rule';
import { getDefiIndex, type EquityUse } from '@/lib/equity-usage';
import { chainLabel } from '@/lib/format';
import { issuerName } from '@/lib/equity-issuers';
import { equityStockDescription, equityStockTitle } from '@/lib/equity-seo';
import { stockHref, type EquityGroup } from '@/lib/equity-groups';
import { initials, usd } from '@/lib/format';
import { equityLogo } from '@/lib/equity-logo';
import { JsonLd, breadcrumbJsonLd, datasetJsonLd, pageMetadata } from '@/lib/seo';
import { EQUITY_ISSUERS, xstockNetwork, type EquityIssuerId } from '@bearing/core';

const list = (items: string[]) =>
  items.length < 2
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

async function load(slug: string) {
  const g = await getEquityGroups();
  const group = g.bySlug.get(slug);
  if (!group) return null;
  const rows = group.tokens.map((t) => g.tokens.get(t)).filter((e): e is Equity => !!e);
  return rows.length ? { group, rows } : null;
}

const issuersOf = (rows: Equity[]) => [...new Set(rows.map((e) => issuerName(e.issuer)))];

/** Logo key for networks without an EVM chain id (logos are keyed 501 / ton / tron). */
const NON_EVM_LOGO: Record<string, number | string> = { Solana: 501, Ton: 'ton', Tron: 'tron' };

const chainRefs = (e: Equity): ChainRef[] =>
  e.chains.length
    ? e.chains.map((c) => ({ label: c.label, id: c.chainId }))
    : e.networks.map((n) => {
        const x = xstockNetwork(n);
        return { label: x?.label ?? n, id: x?.chainId ?? NON_EVM_LOGO[n] ?? null };
      });

const chainLabels = (e: Equity) =>
  e.chains.length
    ? e.chains.map((c) => c.label)
    : e.networks.map((n) => xstockNetwork(n)?.label ?? n);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const d = await load(slug).catch(() => null);
  if (!d) return { title: 'Stock not found', robots: { index: false } };
  const { group, rows } = d;
  const issuers = issuersOf(rows);
  const chains = new Set(rows.flatMap(chainLabels));
  const meta = {
    name: group.name,
    ticker: group.ticker,
    issuers,
    tokens: rows.length,
    chains: chains.size,
  };
  return pageMetadata({
    title: equityStockTitle(meta),
    description: equityStockDescription(meta),
    path: stockHref(slug),
  });
}

/** Resolved before anything streams, so an unknown stock answers a real 404. */
export default async function StockPage({ params }: { params: Promise<{ slug: string }> }) {
  if (!(await load((await params).slug))) notFound();
  return (
    <div className="mx-auto max-w-[1600px]">
      <Suspense fallback={<StockSkeleton />}>
        <Stock params={params} />
      </Suspense>
    </div>
  );
}

const PRICE_KIND = { mid: 'bid/ask mid', nav: 'NAV' } as const;

const priceText = (e: Equity) =>
  e.quote === null ? '—' : `$${e.quote.toLocaleString('en-US', { maximumFractionDigits: 4 })}`;

const priceNote = (e: Equity) =>
  e.quote === null ? null : e.priceKind ? PRICE_KIND[e.priceKind] : 'issuer quote';

const multText = (e: Equity) =>
  e.multiplier !== null && e.multiplier !== 1
    ? `Multiplier ${e.multiplier.toLocaleString('en-US', { maximumFractionDigits: 8 })}`
    : null;

async function Stock({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = await load(slug);
  if (!d) notFound();
  const { group, rows } = d;
  const issuers = issuersOf(rows);
  const chains = [...new Map(rows.flatMap(chainRefs).map((c) => [c.label, c])).values()];
  const priced = rows.filter((e) => e.tvl !== null && e.tvl > 0);
  const pricedTotal = priced.reduce((s, e) => s + (e.tvl ?? 0), 0);
  const pricedIssuers = issuersOf(priced);
  const logoSlug = rows
    .map((e) => e.logoSlug ?? (e.issuer === 'xstocks' ? e.slug : null))
    .find(Boolean);
  const logo = (logoSlug ? equityLogo(logoSlug) : null) ?? null;
  const exch = rows.find((e) => e.exchangeName);
  const country = rows.find((e) => e.country)?.country ?? null;
  const kind = rows.find((e) => e.kind)?.kind ?? null;
  const meta = {
    name: group.name,
    ticker: group.ticker,
    issuers,
    tokens: rows.length,
    chains: new Set(rows.flatMap(chainLabels)).size,
  };
  const asOf = rows
    .flatMap((e) => [e.quotesAt, e.porAt, ...e.chains.map((c) => c.blockTime)])
    .filter((v): v is string => !!v)
    .toSorted()
    .at(-1);
  // Ondo-only stocks carry no dated quote or block: fall back to when the token lists were read.
  const listsAt = asOf ? null : (await getEquities()).fetchedAt.supply;
  const [priceIdx, defiIdx] = await Promise.all([
    getPriceIndex().catch(() => null),
    getDefiIndex().catch(() => null),
  ]);
  const prices = new Map(rows.map((e) => [e.slug, priceIdx?.bySlug.get(e.slug)] as const));
  const uses: EquityUse[] = rows
    .flatMap((e) =>
      (defiIdx?.bySlug.get(e.slug) ?? []).map((u) => ({ ...u, name: `${e.symbol}: ${u.name}` })),
    )
    .toSorted((a, b) => (b.suppliedUsd ?? -1) - (a.suppliedUsd ?? -1));

  return (
    <div className="flex flex-col gap-6">
      <JsonLd
        data={[
          breadcrumbJsonLd([
            { name: 'Tokenized equities', path: '/equities' },
            { name: group.name, path: stockHref(group.slug) },
          ]),
          datasetJsonLd({
            name: equityStockTitle(meta),
            description: equityStockDescription(meta),
            path: stockHref(group.slug),
            keywords: ['tokenized stock', group.ticker, group.name, ...issuers],
            variableMeasured: ['Supply by token', 'Price', 'TVL (USD)', 'Multiplier'],
            dateModified: asOf,
          }),
        ]}
      />
      <header className="flex flex-col gap-4">
        <Link
          href="/equities"
          className="inline-flex min-h-11 items-center gap-1 self-start text-[14px] text-muted hover:text-ink lg:min-h-0"
        >
          <ChevronLeft size={16} aria-hidden /> Tokenized equities
        </Link>
        <div className="flex items-start gap-4">
          <Avatar text={initials(group.ticker)} src={logo} tone="soft" size={48} />
          <div className="min-w-0">
            <h1 className="text-[30px] leading-[1.05] font-medium tracking-[-0.03em] wrap-anywhere text-ink sm:text-[36px] lg:text-[42px]">
              {group.name}
            </h1>
            <p className="mt-2 flex flex-wrap items-center gap-2 text-[15px] text-muted">
              <span className="font-mono">{group.ticker}</span>
              {group.isin ? <span className="font-mono text-[13px]">{group.isin}</span> : null}
              {kind ? <Chip>{kind === 'etf' ? 'ETF' : 'Stock'}</Chip> : null}
              {exch?.exchangeName ? (
                <Chip>
                  {exch.exchangeName}
                  {country ? `, ${country}` : ''}
                </Chip>
              ) : null}
            </p>
          </div>
        </div>
      </header>

      <Section
        title="Key facts"
        subtitle="Each issuer's token has its own wrapper and multiplier, so figures are shown per token and not added up, except TVL where an issuer gives a price."
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Tile label="Issuers" value={String(issuers.length)} hint={issuers.join(', ')} />
          <Tile
            label="Tokens"
            value={String(rows.length)}
            hint={issuers
              .map((i) => `${i} ${rows.filter((e) => issuerName(e.issuer) === i).length}`)
              .join(', ')}
          />
          <Tile
            label="TVL where priced"
            value={priced.length ? usd(pricedTotal) : '—'}
            hint={
              priced.length
                ? `Sum of ${list(pricedIssuers)} tokens with a price`
                : 'No issuer gives a price for these tokens'
            }
          />
          <Tile
            label="Chains"
            value={String(chains.length)}
            hint={chains.length ? <ChainRow chains={chains} /> : undefined}
          />
        </div>
      </Section>

      <Section
        title="Tokens by issuer"
        subtitle="Supply, price and TVL as each issuer gives them. Open a token for its chains and history."
      >
        <TokenTable rows={rows} group={group} pricedTotal={pricedTotal} prices={prices} />
        <MethodNote
          summary="Each issuer counts supply and price its own way, so tokens are not added up."
          title="How each issuer's figures are read"
          items={[
            {
              label: 'xStocks',
              provider: 'xstocks',
              text: "Supply is Backed's reported circulating supply. Price is Backed's quote.",
            },
            {
              label: 'Robinhood',
              provider: 'robinhood',
              text: 'Supply is our on-chain total supply on its one chain. Price is the bid/ask midpoint.',
            },
            {
              label: 'Coinbase',
              provider: 'coinbase',
              text: 'Supply is our on-chain total supply on its one chain. Price is the NAV Coinbase publishes.',
            },
            {
              label: 'Ondo',
              provider: 'ondo',
              text: 'A separate contract on each chain, so supply is never added up and the largest single chain is shown. Ondo gives no price we read.',
            },
            {
              label: 'Backpack Securities',
              provider: 'backpack',
              text: 'Supply is the mint’s own supply on Solana, read by us. There is no price. A Backpack token is placed on a stock by ticker only, as the chain gives no ISIN.',
            },
          ]}
          notes={[
            'Where a multiplier is not 1, one token is not one share.',
            'The price column is the issuer’s reference price. Under it, where a Uniswap v3 pool passes our liquidity rule, the price the token trades at and the premium or discount when both prices are close in time during the regular session. Open a token for the rule and the pools.',
          ]}
        />
        <p className="mt-2 text-[13px] text-muted">
          Issuer figures are not audited by us.
          {asOf
            ? ` Newest figure on this page is as of ${stamp(asOf)}.`
            : listsAt
              ? ` Token lists and supply as of ${stamp(listsAt)}.`
              : ''}{' '}
          Not investment advice.
        </p>
      </Section>

      <WhereUsed
        usage={{ rows: uses.slice(0, 12), more: Math.max(0, uses.length - 12) }}
        subtitle="Lending markets and vaults we track that take one of these tokens, matched by chain and contract address"
      />

      <Suspense fallback={null}>
        <StockNews group={group} />
      </Suspense>
    </div>
  );
}

function TokenTable({
  rows,
  group,
  pricedTotal,
  prices,
}: {
  rows: Equity[];
  group: EquityGroup;
  pricedTotal: number;
  prices: ReadonlyMap<string, TokenPrices | undefined>;
}) {
  return (
    <div className="@container -mx-4 sm:-mx-5 lg:-mx-7">
      <table className="w-full text-[14px]">
        <caption className="sr-only">{group.name} tokens by issuer</caption>
        <thead>
          <tr className="border-y border-rule bg-wash text-left text-[13px] text-muted">
            <th scope="col" className="py-3 pr-3 pl-4 font-medium sm:pl-5 lg:pl-7">
              Token
            </th>
            <th scope="col" className="hidden px-3 py-3 font-medium @min-[1100px]:table-cell">
              Issuing entity
            </th>
            <th scope="col" className="hidden px-3 py-3 font-medium @min-[860px]:table-cell">
              Chains
            </th>
            <th scope="col" className="px-3 py-3 text-right font-medium">
              Supply
            </th>
            <th
              scope="col"
              className="hidden px-3 py-3 text-right font-medium @min-[700px]:table-cell"
            >
              Price
            </th>
            <th
              scope="col"
              className="hidden py-3 pr-4 pl-3 text-right font-medium sm:pr-5 lg:pr-7 @min-[560px]:table-cell"
            >
              TVL
            </th>
            <th
              scope="col"
              className="hidden py-3 pr-4 pl-3 font-medium sm:pr-5 lg:pr-7 @min-[960px]:table-cell"
            >
              Share of priced TVL
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((e) => {
            const issuer = EQUITY_ISSUERS[e.issuer as EquityIssuerId];
            const share = e.tvl && pricedTotal > 0 ? e.tvl / pricedTotal : null;
            const mult = multText(e);
            const note = priceNote(e);
            const chainText = chainLabels(e).join(', ');
            const trade = tradeText(prices.get(e.slug));
            return (
              <tr
                key={e.slug}
                className="group relative border-b border-rule align-top transition-[background-color] duration-150 last:border-0 hover:bg-wash"
              >
                <td className="py-3 pr-3 pl-4 sm:pl-5 lg:pl-7">
                  <span className="flex min-w-0 items-start gap-2.5">
                    <ProviderMark id={e.issuer} name={issuerName(e.issuer)} size={20} />
                    <span className="min-w-0">
                      <span className="block font-medium text-ink">
                        {issuerName(e.issuer)}{' '}
                        {/* Stretched over the row: the whole row opens the token. */}
                        <Link
                          href={`/equities/${e.slug}`}
                          className="font-mono underline-offset-2 group-hover:underline after:absolute after:inset-0 after:content-['']"
                        >
                          {e.symbol}
                        </Link>
                      </span>
                      <span className="block text-[12px] text-muted">{issuer?.wrapper}</span>
                      <span className="block text-[12px] text-muted @min-[860px]:hidden">
                        {e.chainsDeployed} {e.chainsDeployed === 1 ? 'chain' : 'chains'}
                        {chainText ? `: ${chainText}` : ''}
                      </span>
                      {e.halted || e.redemptionOnly ? (
                        <span className="mt-1 block">
                          <EquityStatus e={e} />
                        </span>
                      ) : null}
                    </span>
                  </span>
                </td>
                <td className="hidden px-3 py-3 text-[13px] text-muted @min-[1100px]:table-cell">
                  {issuer?.entity}
                </td>
                <td className="hidden px-3 py-3 text-[13px] text-muted @min-[860px]:table-cell">
                  {chainText || '—'}
                </td>
                <td className="px-3 py-3 text-right font-mono tabular-nums">
                  {e.circulating === null && e.maxChainSupply ? (
                    <>
                      {tokens(e.maxChainSupply)}
                      <span className="block font-sans text-[12px] text-muted">
                        Largest of {e.chainsDeployed} chains
                      </span>
                    </>
                  ) : (
                    supplyText(e)
                  )}
                  <span className="block font-sans text-[12px] text-muted @min-[700px]:hidden">
                    Price {priceText(e)}
                    {note ? ` (${note})` : ''}
                    {trade ? `; ${trade}` : ''}
                  </span>
                  <span className="block font-sans text-[12px] text-muted @min-[560px]:hidden">
                    TVL {usd(e.tvl)}
                  </span>
                  {mult ? (
                    <span className="block font-sans text-[12px] text-muted @min-[700px]:hidden">
                      {mult}
                    </span>
                  ) : null}
                </td>
                <td className="hidden px-3 py-3 text-right font-mono tabular-nums @min-[700px]:table-cell">
                  {priceText(e)}
                  {note ? (
                    <span className="block font-sans text-[12px] text-muted">{note}</span>
                  ) : null}
                  {mult ? (
                    <span className="block font-sans text-[12px] whitespace-nowrap text-muted">
                      {mult}
                    </span>
                  ) : null}
                  {trade ? (
                    <span className="block font-sans text-[12px] text-muted">{trade}</span>
                  ) : null}
                </td>
                <td className="hidden py-3 pr-4 pl-3 text-right font-mono tabular-nums sm:pr-5 lg:pr-7 @min-[560px]:table-cell">
                  {usd(e.tvl)}
                </td>
                <td className="hidden py-3 pr-4 pl-3 sm:pr-5 lg:pr-7 @min-[960px]:table-cell">
                  {share === null ? (
                    <span className="text-muted">—</span>
                  ) : (
                    <span className="flex items-center gap-2">
                      <span className="h-1.5 w-20 overflow-hidden rounded-full bg-tile">
                        <span
                          className="block h-full rounded-full bg-ink"
                          style={{ width: `${Math.max(2, share * 100)}%` }}
                        />
                      </span>
                      <span className="font-mono text-[13px] tabular-nums">
                        {(share * 100).toLocaleString('en-US', { maximumFractionDigits: 1 })}%
                      </span>
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** "On a DEX $375.82 (X Layer), +0.12%" for a token with a pool that passes the rule. */
function tradeText(p: TokenPrices | undefined): string | null {
  if (!p?.dex) return null;
  const prem = p.premium.value === null ? '' : `, ${premiumText(p.premium.value)}`;
  return `On a DEX ${tradePriceText(p.dex.value)} (${chainLabel(p.dex.chainId)})${prem}`;
}
