import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { EquityExplorer } from '@/components/equities/equity-explorer';
import type { Facet } from '@/components/equities/equity-filters';
import { BUTTON_SECONDARY, PageHeader } from '@/components/page-header';
import { TableCardSkeleton } from '@/components/skeletons/parts';
import { Card } from '@/components/ui';
import { getEquities, getEquityGroups } from '@/lib/equities';
import { EQUITY_ISSUERS, hasSupply, packEquities, type EquityRow } from '@/lib/equities-list';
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
import { Kpi, LEAN_GRID } from '@/components/overview/kpi-strip';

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
  const [d, g] = await Promise.all([getEquities(), getEquityGroups()]);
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
  }));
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
  const tvlBy = (id: string) => tvlAssets.filter((e) => e.issuer === id).length;
  return (
    <>
      <Card className="p-4 sm:p-5 lg:p-7">
        <div className={LEAN_GRID}>
          <Kpi
            label="Stocks and funds"
            value={g.groups.length.toLocaleString('en-US')}
            note={`${multi.toLocaleString('en-US')} from two or more issuers`}
          />
          <Kpi
            label="Tokens listed"
            value={d.equities.length.toLocaleString('en-US')}
            note={`${withSupply.length.toLocaleString('en-US')} with supply, from ${issuers.size} issuers`}
          />
          <Kpi
            label="TVL, where priced"
            value={usd(tvl)}
            note={`${tvlAssets.length.toLocaleString('en-US')} tokens: supply × the issuer's price`}
          />
          <Kpi
            label="Chains"
            value={String(d.networks.length)}
            note={`${readIds} EVM chains read on-chain by us`}
          />
        </div>
        <MethodNote
          summary="Each issuer counts supply and price its own way; Ondo has no price, so no Ondo value is in the TVL."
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
            "Stocks are matched on the underlying ticker, and the ISIN from xStocks, Robinhood and Coinbase. Ondo's published ISINs are not used, as some point at another company.",
            'Tokens with no supply are hidden unless you ask for them.',
          ]}
        />
        <AsOf
          className="mt-2"
          source="issuer APIs and token lists, plus our on-chain supply reads"
          at={d.fetchedAt.supply ?? d.fetchedAt.market ?? d.fetchedAt.catalog}
        >
          Quotes as of {d.fetchedAt.quotes ? utcStamp(d.fetchedAt.quotes) : 'unknown'}.
        </AsOf>
      </Card>
      <Card>
        <EquityExplorer packed={packed} issuers={issuerFacets} chains={chainFacets} />
      </Card>
    </>
  );
}
