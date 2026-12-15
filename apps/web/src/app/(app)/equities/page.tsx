import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { EquityExplorer } from '@/components/equities/equity-explorer';
import type { Facet } from '@/components/equities/equity-filters';
import { BUTTON_SECONDARY, PageHeader } from '@/components/page-header';
import { TableCardSkeleton } from '@/components/skeletons/parts';
import { Card } from '@/components/ui';
import { getEquities, getEquityGroups } from '@/lib/equities';
import { getPriceIndex } from '@/lib/equity-prices';
import { getDefiIndex } from '@/lib/equity-usage';
import { DEX_RULE } from '@bearing/core';
import {
  EQUITY_ISSUERS,
  countStocksWithSupply,
  hasSupply,
  packEquities,
  type EquityRow,
} from '@/lib/equities-list';
import { chainLogo, equityLogo, providerLogo } from '@/lib/logos';
import { XSTOCK_NETWORKS, xstockNetwork } from '@bearing/core';

/** Chain ids for networks outside the xStocks list. */
const EXTRA_CHAIN_IDS: Record<string, number> = { Base: 8453, 'Robinhood Chain': 4663 };
/** Chains in the xStocks order, then the other issuers' chains, then non-EVM networks. */
const ORDER = [...XSTOCK_NETWORKS.map((n) => n.chainId), 8453, 4663];
const CHAIN_RANK = (id: number | null) => {
  const i = ORDER.indexOf(id);
  return i < 0 ? 99 : i;
};
import { usd, utcStamp } from '@/lib/format';
import { JsonLd, collectionPageJsonLd, pageMetadata } from '@/lib/seo';
import { AsOf } from '@/components/as-of';
import { MethodNote } from '@/components/method-note';
import { LEAN_GRID } from '@/components/overview/kpi-strip';
import { oldest } from '@/lib/as-of';

const DESCRIPTION =
  'Tokenized stocks and ETFs from xStocks, Robinhood, Coinbase and Ondo. Every listed token with supply by chain from our on-chain reads, TVL where the issuer gives a price, and the same share compared across issuers, with source and date.';

export const metadata: Metadata = pageMetadata({
  path: '/equities',
  title: 'Tokenized equities: xStocks, Robinhood, Coinbase and Ondo supply and TVL',
  description: DESCRIPTION,
});

export default function EquitiesPage() {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <JsonLd
        data={collectionPageJsonLd({
          name: 'Tokenized equities',
          description: DESCRIPTION,
          path: '/equities',
          about: 'Tokenized stocks and ETFs',
        })}
      />
      <PageHeader
        title="Tokenized equities"
        exports={false}
        subtitle="Tokenized stocks and funds from xStocks, Robinhood, Coinbase and Ondo"
        actions={
          <Link href="/equities/actions" className={BUTTON_SECONDARY}>
            Corporate actions
          </Link>
        }
      />
      <Suspense
        fallback={
          <TableCardSkeleton
            label="Loading tokenized equities"
            h={[1800, 1500, 1400, 1300]}
            filter={[200, 120, 96, 96]}
            rowH={[104, 80, 72, 72]}
          />
        }
      >
        <Body />
      </Suspense>
    </div>
  );
}

async function Body() {
  const [d, g, prices, defi] = await Promise.all([
    getEquities(),
    getEquityGroups(),
    getPriceIndex().catch(() => null),
    getDefiIndex().catch(() => null),
  ]);
  if (!d.equities.length) {
    return (
      <Card className="p-4 sm:p-5 lg:p-7">
        <p className="text-[15px] text-ink">The token lists have not been indexed yet</p>
        <p className="mt-1 text-[14px] text-muted">
          The lists come from the issuers&apos; public APIs and fill in once the next fetch
          finishes.
        </p>
      </Card>
    );
  }
  const withSupply = d.equities.filter(hasSupply);
  const tvlAssets = d.equities.filter((e) => e.tvl !== null);
  const tvl = tvlAssets.reduce((s, e) => s + (e.tvl ?? 0), 0);
  const readIds = Object.keys(d.readBlocks).length;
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
  const packed = packEquities(rows, (r) => logoOf.get(r.slug) ?? null, g.groups);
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
  const multi = g.groups.filter((x) => x.tokens.length > 1).length;
  // The table lists a stock when at least one of its tokens has supply (see queryEquities).
  const stocksWithSupply = countStocksWithSupply(g.groups, rows);
  // TVL multiplies supply by a quote: it is as old as the older of the two reads.
  const tvlAt = oldest(
    d.fetchedAt.supply,
    d.fetchedAt.market,
    d.fetchedAt.quotes,
    d.fetchedAt.issuers,
  );
  const tvlBy = (id: string) => tvlAssets.filter((e) => e.issuer === id).length;
  return (
    <>
      <Card className="p-4 sm:p-5 lg:p-7">
        {/* A description list, so a text reader keeps each figure with its label. */}
        <dl className={LEAN_GRID}>
          <Stat
            label="Stocks and funds"
            value={n(g.groups.length)}
            note={`${n(multi)} from two or more issuers`}
          />
          <Stat
            label="Tokens listed"
            value={n(d.equities.length)}
            note={`${n(withSupply.length)} with supply, from ${issuers.size} issuers`}
          />
          <Stat
            label="TVL, where priced"
            value={usd(tvl)}
            note={`${n(tvlAssets.length)} tokens: supply × the issuer's price. No Ondo tokens`}
          />
          <Stat
            label="Chains"
            value={String(d.networks.length)}
            note={`${readIds} EVM chains read on-chain by us`}
          />
        </dl>
        <p className="mt-5 text-[13px] leading-relaxed text-muted">
          {n(g.groups.length)} stocks and funds trade as {n(d.equities.length)} tokens: a stock that
          several issuers tokenize has one token from each. {n(withSupply.length)} of the tokens
          have supply and {n(d.equities.length - withSupply.length)} have none. The table lists the{' '}
          {n(stocksWithSupply)} stocks and funds with at least one token with supply; the other{' '}
          {n(g.groups.length - stocksWithSupply)} have only tokens with no supply and are hidden
          until you ask for them.
        </p>
        <p className="mt-2 text-[13px] leading-relaxed text-muted">
          The TVL leaves Ondo out: Ondo gives no price without an API key, so its tokens show supply
          but no value. xStocks supply held outside Backed&apos;s wallets is an upper bound: it is
          on-chain total supply minus only the system wallets Backed lists, while Backed&apos;s own
          circulating figure leaves out more than those. The xStocks TVL uses Backed&apos;s
          circulating figure.
        </p>
        <p className="mt-2 text-[13px] leading-relaxed text-muted">
          Price per token is the issuer&apos;s reference price (Backed&apos;s quote,
          Robinhood&apos;s bid/ask midpoint, Coinbase&apos;s NAV), which is not a trade.
          {columns.dex
            ? ` Where a Uniswap v3 pool passes our liquidity rule, the row shows the price the token trades at there instead: ${n(prices!.traded)} tokens, pools read on-chain by us${prices!.dexAt ? ` as of ${utcStamp(prices!.dexAt)}` : ''}.`
            : ''}
          {columns.premium
            ? ` ${n(prices!.withPremium)} have a premium or discount to the reference, computed only when both prices are within 30 minutes of each other during the underlying's regular session.`
            : ''}
          {columns.defi
            ? ` ${n(usedInDefi)} tokens are taken by a lending market or vault we track, matched by contract address.`
            : ''}
        </p>
        <MethodNote
          summary="Each issuer counts supply and price its own way."
          title="How supply and TVL are counted"
          items={[
            {
              label: 'xStocks',
              provider: 'xstocks',
              text: `${tvlBy('xstocks').toLocaleString('en-US')} tokens in the TVL: Backed's circulating supply × its quote. Supply outside Backed wallets is total supply minus Backed's listed system wallets on the EVM chains we read, an upper bound.`,
            },
            {
              label: 'Robinhood',
              provider: 'robinhood',
              text: `${tvlBy('robinhood').toLocaleString('en-US')} tokens in the TVL: our on-chain supply on its one chain × the token bid/ask midpoint.`,
            },
            {
              label: 'Coinbase',
              provider: 'coinbase',
              text: `${tvlBy('coinbase').toLocaleString('en-US')} tokens in the TVL: our on-chain supply × NAV, only where Coinbase has a feed.`,
            },
            {
              label: 'Ondo',
              provider: 'ondo',
              text: 'A separate contract per chain, bridged between them, so supply is shown per chain on each asset page and never added up. Ondo gives no keyless price, so no Ondo value is in the TVL.',
            },
          ]}
          notes={[
            ...(columns.dex ? [`Trading price: ${DEX_RULE}`] : []),
            "Stocks are matched on the underlying ticker, and the ISIN from xStocks, Robinhood and Coinbase. Ondo's published ISINs are not used, as some point at another company.",
            'Tokens with no supply are hidden unless you ask for them.',
          ]}
        />
        <AsOf
          className="mt-2"
          source="issuer APIs and token lists, plus our on-chain supply reads"
          at={tvlAt ?? d.fetchedAt.catalog}
        >
          {tvlAt ? 'That is the oldest input behind the TVL: ' : ''}xStocks supply read{' '}
          {d.fetchedAt.supply ? utcStamp(d.fetchedAt.supply) : 'at an unknown time'}, xStocks quotes
          of {d.fetchedAt.quotes ? utcStamp(d.fetchedAt.quotes) : 'an unknown time'}, Robinhood and
          Coinbase lists and supply from{' '}
          {d.fetchedAt.issuers ? utcStamp(d.fetchedAt.issuers) : 'an unknown time'} or later.
        </AsOf>
      </Card>
      <Card>
        <EquityExplorer
          packed={packed}
          issuers={issuerFacets}
          chains={chainFacets}
          columns={columns}
        />
      </Card>
    </>
  );
}

const n = (v: number) => v.toLocaleString('en-US');

/** One figure of the summary: label, value and note, kept together as dt and dd. */
function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="text-[14px] text-muted xl:min-h-[42px]">{label}</dt>
      <dd className="mt-2 text-[28px] leading-none font-medium tracking-[-0.02em] text-ink tabular-nums sm:text-[30px] lg:text-[32px]">
        {value}
      </dd>
      <dd className="mt-2.5 text-[13px] leading-snug text-muted">{note}</dd>
    </div>
  );
}
