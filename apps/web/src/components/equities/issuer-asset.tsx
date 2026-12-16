import { ChevronLeft, ExternalLink } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { EquityStatus } from '@/components/equities/equity-table';
import { SupplyStack } from '@/components/equities/supply-chart';
import { Avatar, Card, CardHeader, ChainMark, Chip, ProviderMark } from '@/components/ui';
import type { Equity, EquityChain } from '@/lib/equities';
import { tokens } from '@/lib/equities-list';
import { equityChainColor } from '@/lib/equities-palette';
import { issuerName, type IssuerHistoryPoint } from '@/lib/equity-issuers';
import { date, initials, shortAddress, usd } from '@/lib/format';
import { equityLogo } from '@/lib/equity-logo';
import { addressHref } from '@/lib/address-href';
import { stockHref, type EquityGroup } from '@/lib/equity-groups';
import type { EquityUsage } from '@/lib/equity-usage';
import { WhereUsed } from '@/components/equities/where-used';
import { MethodNote } from '@/components/method-note';
import { SegmentedPanels } from '@/components/segmented-panels';
import { JsonLd, breadcrumbJsonLd } from '@/lib/seo';
import { equityTokenDataset } from '@/lib/equity-seo';
import {
  BACKPACK_ENTITY,
  BACKPACK_ISSUER_TERMS_URL,
  BACKPACK_TERMS,
  BACKPACK_TERMS_EFFECTIVE,
  COINBASE_TOKENS_URL,
  EQUITY_ISSUERS,
  ONDO_LIST_SOURCE,
  ROBINHOOD_ASSETS_URL,
  ROBINHOOD_PRICES_URL,
  type BackpackSnapshot,
  type EquityIssuerId,
  xstockNetwork,
} from '@bearing/core';

const networkLabel = (n: string) => xstockNetwork(n)?.label ?? n;

/** "Dec 8, 2026, 14:05 UTC" */
export const stamp = (iso: string | null | undefined) =>
  iso ? `${date(iso)}, ${new Date(iso).toISOString().slice(11, 16)} UTC` : null;

const mult = (v: number | null | undefined) =>
  v === null || v === undefined ? '—' : v.toLocaleString('en-US', { maximumFractionDigits: 8 });

const price = (v: number | null) =>
  v === null ? '—' : `$${v.toLocaleString('en-US', { maximumFractionDigits: 4 })}`;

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

const EVM = /^0x[0-9a-fA-F]{40}$/;

/**
 * A token address: the main link opens our address page (holdings of indexed products), the small
 * icon opens the chain explorer. Non-EVM addresses only have the explorer.
 */
export function AddressCell({
  chainId,
  address,
  explorerUrl,
}: {
  chainId: number | null;
  address: string;
  explorerUrl: string | null | undefined;
}) {
  const text = shortAddress(address);
  const internal = chainId !== null && EVM.test(address);
  const explorer = explorerUrl ? (
    <a
      href={explorerUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${address} on the chain explorer`}
      title="Open on the chain explorer"
      className="-my-2 inline-flex size-11 items-center justify-center text-muted hover:text-ink sm:-my-1 sm:size-7"
    >
      <ExternalLink size={13} aria-hidden />
    </a>
  ) : null;
  return (
    <span className="flex items-center gap-1">
      {internal ? (
        <Link
          href={addressHref(address)}
          title={address}
          className="inline-flex min-h-11 items-center font-mono text-[12px] text-muted underline-offset-2 hover:text-ink hover:underline sm:min-h-0"
        >
          {text}
        </Link>
      ) : (
        <span title={address} className="font-mono text-[12px] text-muted">
          {text}
        </span>
      )}
      {explorer}
    </span>
  );
}

export function Section({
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

export function Tile({ label, value, hint }: { label: string; value: string; hint?: ReactNode }) {
  return (
    <div className="min-w-0 rounded-2xl bg-tile px-4 py-3.5">
      <div className="text-[13px] text-muted">{label}</div>
      <div className="mt-1 text-[24px] leading-tight font-medium tracking-[-0.02em] text-ink tabular-nums sm:text-[28px]">
        {value}
      </div>
      {hint ? <div className="mt-1.5 text-[12px] text-muted">{hint}</div> : null}
    </div>
  );
}

const PRICE_HINT: Record<'mid' | 'nav', string> = {
  mid: "Robinhood's token bid/ask midpoint, per token",
  nav: "Coinbase's NAV feed, per token",
};

const SOURCES: Record<Exclude<EquityIssuerId, 'xstocks'>, ReactNode> = {
  robinhood: (
    <>
      Robinhood public API, <Mono>{ROBINHOOD_ASSETS_URL}</Mono> and{' '}
      <Mono>{ROBINHOOD_PRICES_URL}</Mono>: token list, multiplier and token bid/ask.
    </>
  ),
  coinbase: (
    <>
      Coinbase public API, <Mono>{COINBASE_TOKENS_URL}</Mono>: token list, multiplier, issuer supply
      and NAV where a feed exists.
    </>
  ),
  ondo: <>{ONDO_LIST_SOURCE}: names, ISINs and contract addresses. Nothing else from Ondo.</>,
  backpack: (
    <>
      Solana, read by us through the public RPC (<Mono>getTokenAccountsByOwner</Mono>,{' '}
      <Mono>getMultipleAccounts</Mono>): the mint account, its name, symbol, supply and scaled-UI
      multiplier. Nothing from Backpack&apos;s API or website.
    </>
  ),
};

/** What a Backpack Securities token is in law, from the issuer's terms, and how it was found. */
export function BackpackTerms({
  discovery,
  group,
}: {
  discovery: BackpackSnapshot['discovery'] | null;
  group: EquityGroup | null;
}) {
  return (
    <Section
      title="What the token is, in the issuer’s terms"
      subtitle={`Issuer Terms effective ${BACKPACK_TERMS_EFFECTIVE}, quoted in short`}
    >
      <dl className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2">
        <Fact label="Issuer">{BACKPACK_ENTITY}, under the Backpack Securities brand</Fact>
        <Fact label="What a holder has">{BACKPACK_TERMS.holds}</Fact>
        <Fact label="Redemption">{BACKPACK_TERMS.redeem}</Fact>
        <Fact label="Dividends and votes">{BACKPACK_TERMS.actions}</Fact>
        <Fact label="Who may hold">{BACKPACK_TERMS.restrictions}</Fact>
        <Fact label="Terms">
          <a
            href={BACKPACK_ISSUER_TERMS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 underline-offset-2 hover:underline"
          >
            Tokenized Securities Issuer Terms of Service <ExternalLink size={13} aria-hidden />
          </a>
        </Fact>
      </dl>
      <p className="mt-4 text-[13px] text-muted">
        {group && group.tokens.length > 1
          ? `Matched to ${group.name} by ticker only: the on-chain symbol equals one underlying ISIN's ticker at another issuer. The chain carries no ISIN.`
          : 'Not matched to a stock: the chain carries no ISIN, and the ticker does not match exactly one underlying ISIN at another issuer.'}
      </p>
      <p className="mt-2 text-[13px] text-muted">
        Mints are found in a Solana wallet{' '}
        {discovery ? (
          <>
            (<Mono>{shortAddress(discovery.wallet)}</Mono>){' '}
          </>
        ) : null}
        that holds an account for every Backpack Securities token we know of, and each is confirmed
        by its freeze authority and name. A token never held there would be missing. Only mints with
        supply above zero are shown.
      </p>
    </Section>
  );
}

/** Asset page of a Robinhood, Coinbase or Ondo token. */
export function IssuerAsset({
  e,
  history,
  peers,
  group,
  usage,
  priceSection,
  backpackDiscovery = null,
}: {
  e: Equity;
  /** Backpack Securities only: where the mints were found. */
  backpackDiscovery?: BackpackSnapshot['discovery'] | null;
  history: IssuerHistoryPoint[];
  /** Tokens of other issuers on the same stock, see lib/equity-groups.ts. */
  peers: Equity[];
  group: EquityGroup | null;
  usage?: EquityUsage;
  /** The price section (components/equities/token-price.tsx), placed after the key facts. */
  priceSection?: ReactNode;
}) {
  const issuer = EQUITY_ISSUERS[e.issuer as EquityIssuerId];
  const ondo = e.issuer === 'ondo';
  const backpack = e.issuer === 'backpack';
  const read = e.chains.filter((c) => c.status === 'read');
  const largest = read.toSorted((x, y) => (y.totalSupply ?? 0) - (x.totalSupply ?? 0))[0];
  const seriesIds = e.chains
    .map((c) => c.chainId)
    .filter((id): id is number => id !== null && history.some((p) => (p.supply[id] ?? 0) > 0));
  const series = seriesIds.map((id) => ({
    id,
    label: e.chains.find((c) => c.chainId === id)?.label ?? `Chain ${id}`,
    color: equityChainColor(id),
  }));
  const logo = equityLogo(e.logoSlug ?? '') ?? null;

  return (
    <div className="flex flex-col gap-6">
      <JsonLd
        data={[
          breadcrumbJsonLd(equityCrumbs(e, group)),
          equityTokenDataset({ ...e, issuerName: issuerName(e.issuer) }),
        ]}
      />
      <header className="flex flex-col gap-4">
        <BackToStock group={group} />
        <div className="flex items-start gap-4">
          <Avatar text={initials(e.symbol)} src={logo} tone="soft" size={48} />
          <div className="min-w-0">
            <h1 className="text-[30px] leading-[1.05] font-medium tracking-[-0.03em] wrap-anywhere text-ink sm:text-[36px] lg:text-[42px]">
              {e.name}
            </h1>
            <p className="mt-2 flex flex-wrap items-center gap-2 text-[15px] text-muted">
              <span className="font-mono">{e.symbol}</span>
              <Chip>
                <span className="inline-flex items-center gap-1.5">
                  <ProviderMark id={e.issuer} name={issuer.name} size={16} />
                  {issuer.name}
                </span>
              </Chip>
              {e.underlyingSymbol ? <Chip>Underlying {e.underlyingSymbol}</Chip> : null}
              <EquityStatus e={e} />
            </p>
          </div>
        </div>
        <Card className="p-4 sm:p-5 lg:p-7">
          <dl className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            <Fact label="Issuer">{issuer.entity}</Fact>
            <Fact label="Instrument">{issuer.wrapper}</Fact>
            {e.tokenIsin ? (
              <Fact label="Token ISIN">
                <Mono>{e.tokenIsin}</Mono>
              </Fact>
            ) : null}
            <Fact label="Underlying ticker">
              <Mono>{e.underlyingSymbol ?? '—'}</Mono>
            </Fact>
            <Fact label="Underlying ISIN">
              {backpack ? 'Not on chain' : <Mono>{e.underlyingIsin ?? '—'}</Mono>}
            </Fact>
            {e.kind ? <Fact label="Type">{e.kind === 'etf' ? 'ETF' : 'Stock'}</Fact> : null}
            <Fact label="Issuer documentation">
              <a
                href={issuer.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 underline-offset-2 hover:underline"
              >
                {new URL(issuer.url).host} <ExternalLink size={13} aria-hidden />
              </a>
            </Fact>
          </dl>
        </Card>
      </header>

      <Section
        title="Key facts"
        subtitle={
          ondo
            ? 'Supply is our on-chain read, per chain. Ondo publishes no keyless price.'
            : backpack
              ? 'Supply is our on-chain read of the mint. There is no price: the tokens trade where we may not read prices.'
              : 'Supply is our on-chain read. Price is the issuer’s. TVL is supply × price.'
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {!ondo ? (
            <>
              <Tile
                label="Price"
                value={price(e.quote)}
                hint={
                  e.priceKind
                    ? `${PRICE_HINT[e.priceKind]}${e.quotesAt ? `, ${stamp(e.quotesAt)}` : ''}`
                    : backpack
                      ? 'No price from a source we may use'
                      : 'The issuer gives no price'
                }
              />
              <Tile
                label="Token supply"
                value={tokens(e.circulating)}
                hint={
                  read[0]
                    ? `Our read, ${read[0].label} ${backpack ? 'slot' : 'block'} ${read[0].block?.toLocaleString('en-US') ?? '—'}${backpack && read[0].blockTime ? `, ${stamp(read[0].blockTime)}` : ''}`
                    : 'Not read yet'
                }
              />
              <Tile
                label="TVL"
                value={usd(e.tvl)}
                hint={e.tvl === null ? 'Needs a supply and a price' : 'Token supply × price'}
              />
            </>
          ) : (
            <>
              <Tile
                label="Chains read"
                value={`${e.chainsRead} of ${e.chainsDeployed}`}
                hint="Each chain is its own contract"
              />
              <Tile
                label="Largest single chain"
                value={largest ? tokens(largest.totalSupply) : '—'}
                hint={
                  largest
                    ? `${largest.label}, our read at block ${largest.block?.toLocaleString('en-US') ?? '—'}`
                    : 'Not read yet'
                }
              />
              <Tile label="Price" value="—" hint="Ondo publishes no keyless price" />
            </>
          )}
          <Tile
            label="Multiplier"
            value={mult(e.multiplier)}
            hint={
              ondo
                ? 'Ondo keeps it off the token'
                : backpack
                  ? 'Token-2022 scaled-UI multiplier on the mint; empty when the mint has none'
                  : 'Shares per token, read from the contract'
            }
          />
        </div>
        {e.issuer === 'coinbase' && e.issuerSupply !== null && e.issuerSupply !== undefined ? (
          <p className="mt-3 text-[13px] text-muted">
            Coinbase reports {tokens(e.issuerSupply)} tokens; the two can differ by mints and burns
            between its update and our block.
          </p>
        ) : null}
      </Section>

      {priceSection}

      {backpack ? <BackpackTerms discovery={backpackDiscovery} group={group} /> : null}

      <Section
        title="Supply by chain"
        subtitle={`${e.chainsDeployed} ${e.chainsDeployed === 1 ? 'chain' : 'chains'}, read on-chain by us`}
      >
        <SegmentedPanels
          label="Show"
          panels={[
            {
              key: 'now',
              label: 'Latest read',
              content: (
                <div className={history.length >= 2 ? 'mt-4' : ''}>
                  <IssuerChainTable chains={e.chains} />
                </div>
              ),
            },
            ...(history.length >= 2
              ? [
                  {
                    key: 'history',
                    label: 'Last 90 days',
                    content: (
                      <div className="mt-4">
                        <SupplyStack
                          points={history.map((p) => ({ day: p.day, v: p.supply }))}
                          series={ondo ? series.slice(0, 1) : series}
                          symbol={e.symbol}
                        />
                        <p className="mt-3 text-[13px] text-muted">
                          One sample a day, read on-chain by us
                          {ondo && series.length > 1
                            ? `. ${series[0]!.label} only; chains are not stacked.`
                            : '.'}
                        </p>
                      </div>
                    ),
                  },
                ]
              : []),
          ]}
        />
        {ondo ? (
          <MethodNote
            summary="Each chain is shown on its own; adding them up could count a token twice."
            title="Why Ondo chains are not added up"
            items={[
              {
                label: 'Bridging',
                text: 'Ondo deploys a separate contract on each chain and moves tokens between chains by bridge. Whether a bridge locks or burns the source token is not documented, so adding the chains up could count the same token twice.',
              },
            ]}
          />
        ) : backpack ? (
          <MethodNote
            summary="Mint supply, without the multiplier applied."
            title="How supply is read"
            items={[
              {
                label: 'Supply',
                text: 'The mint’s supply as Solana reports it, divided by its 6 decimals. Tokens held by Backpack Exchange count: they are not removed.',
              },
              {
                label: 'Multiplier',
                text: 'Not applied. Token-2022 mints can carry a scaled-UI multiplier that changes the amount a wallet shows; we read it from the mint and show it on its own.',
              },
            ]}
          />
        ) : (
          <MethodNote
            summary="Token supply, without the multiplier applied."
            title="How supply is read"
            items={[
              {
                label: 'Supply',
                text: 'Total supply as the contract reports it, divided by its decimals.',
              },
              {
                label: 'Multiplier',
                text: 'Not applied: share-equivalent supply is token supply × multiplier. The multiplier is read from the token contract (uiMultiplier); dividends raise it.',
              },
            ]}
          />
        )}
      </Section>

      {usage ? <WhereUsed usage={usage} /> : null}

      {peers.length && group ? <SameUnderlying e={e} peers={peers} group={group} /> : null}

      <Section title="Verify the data" subtitle="Where each figure on this page comes from">
        <ul className="space-y-2 text-[14px] text-ink">
          <li>{SOURCES[e.issuer as Exclude<EquityIssuerId, 'xstocks'>]}</li>
          <li>
            Our on-chain reads: total supply
            {ondo ? '' : ' and the share multiplier'}
            {read.length
              ? `, ${read.map((c) => `${c.label} ${backpack ? 'slot' : 'block'} ${c.block?.toLocaleString('en-US') ?? '—'}`).join(', ')}`
              : ''}
            .
          </li>
        </ul>
        <p className="mt-3 text-[13px] text-muted">
          {backpack
            ? 'Figures are our reads of Solana and are not audited by us.'
            : `Issuer figures are ${issuerName(e.issuer)}’s and are not audited by us.`}{' '}
          Not investment advice.
        </p>
      </Section>
    </div>
  );
}

function IssuerChainTable({ chains }: { chains: EquityChain[] }) {
  return (
    <div className="@container -mx-4 sm:-mx-5 lg:-mx-7">
      <table className="w-full text-[14px]">
        <thead>
          <tr className="border-y border-rule bg-wash text-left text-[13px] text-muted">
            <th scope="col" className="py-3 pr-3 pl-4 font-medium sm:pl-5 lg:pl-7">
              Chain
            </th>
            <th scope="col" className="px-3 py-3 text-right font-medium">
              Token supply
            </th>
            <th
              scope="col"
              className="hidden px-3 py-3 text-right font-medium @min-[640px]:table-cell"
            >
              Multiplier
            </th>
            <th
              scope="col"
              className="hidden py-3 pr-4 pl-3 font-medium sm:pr-5 lg:pr-7 @min-[900px]:table-cell"
            >
              Block (Solana: slot) and as-of
            </th>
          </tr>
        </thead>
        <tbody>
          {chains.map((c) => (
            <tr key={`${c.chainId}-${c.address}`} className="border-b border-rule last:border-0">
              <td className="py-3 pr-3 pl-4 sm:pl-5 lg:pl-7">
                <span className="flex items-center gap-2">
                  {c.chainId !== null ? (
                    <ChainMark chainId={c.chainId} name={c.label} size={16} />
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
              <td className="px-3 text-right font-mono tabular-nums">
                {c.status === 'read' ? (
                  tokens(c.totalSupply)
                ) : (
                  <span className="font-sans text-[13px] text-muted">Not read yet</span>
                )}
                <span className="block font-sans text-[12px] text-muted @min-[640px]:hidden">
                  Multiplier {mult(c.multiplier)}
                </span>
              </td>
              <td className="hidden px-3 text-right font-mono tabular-nums @min-[640px]:table-cell">
                {mult(c.multiplier)}
              </td>
              <td className="hidden py-3 pr-4 pl-3 text-[13px] text-muted sm:pr-5 lg:pr-7 @min-[900px]:table-cell">
                {c.status === 'read' ? (
                  <>
                    <span className="font-mono">{c.block?.toLocaleString('en-US') ?? '—'}</span>
                    {c.blockTime ? <span className="block">{stamp(c.blockTime)}</span> : null}
                  </>
                ) : (
                  '—'
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Supply figure of a row as shown in comparisons (Ondo: largest single chain, labelled). */
export const supplyText = (e: Equity) =>
  e.circulating !== null
    ? tokens(e.circulating)
    : e.maxChainSupply
      ? `${tokens(e.maxChainSupply)} on one chain`
      : '—';

/**
 * Every token on the same underlying ISIN, this one included, from all issuers we list. Facts only:
 * issuer, chains, supply and price as each issuer gives them.
 */
/** Breadcrumb of a token page: the list, the stock, the token. */
export const equityCrumbs = (e: Equity, group: EquityGroup | null) => [
  { name: 'Tokenized equities', path: '/equities' },
  ...(group ? [{ name: group.name, path: stockHref(group.slug) }] : []),
  { name: e.symbol, path: `/equities/${e.slug}` },
];

/** Back link of a token page: to its stock, or the list when it has none. */
export function BackToStock({ group }: { group: EquityGroup | null }) {
  return (
    <Link
      href={group ? stockHref(group.slug) : '/equities'}
      className="inline-flex min-h-11 items-center gap-1 self-start text-[14px] text-muted hover:text-ink lg:min-h-0"
    >
      <ChevronLeft size={16} aria-hidden />{' '}
      {group ? `${group.name}, all issuers` : 'Tokenized equities'}
    </Link>
  );
}

export function SameUnderlying({
  e,
  peers,
  group,
}: {
  e: Equity;
  peers: Equity[];
  group: EquityGroup;
}) {
  const rows = [e, ...peers];
  return (
    <Section
      title={`${group.name} from other issuers`}
      subtitle="Supply and price are not comparable one to one: each issuer has its own multiplier and wrapper."
      action={
        <Link
          href={stockHref(group.slug)}
          className="inline-flex min-h-11 shrink-0 items-center text-[14px] text-ink underline-offset-2 hover:underline lg:min-h-0"
        >
          {/* The name only from sm: a long one ran the header off a phone screen. */}
          All issuers<span className="sr-only sm:not-sr-only">&nbsp;of {group.name}</span>
        </Link>
      }
    >
      <div className="@container -mx-4 sm:-mx-5 lg:-mx-7">
        <table className="w-full text-[14px]">
          <thead>
            <tr className="border-y border-rule bg-wash text-left text-[13px] text-muted">
              <th scope="col" className="py-3 pr-3 pl-4 font-medium sm:pl-5 lg:pl-7">
                Token
              </th>
              <th scope="col" className="hidden px-3 py-3 font-medium @min-[760px]:table-cell">
                Chains
              </th>
              <th scope="col" className="px-3 py-3 text-right font-medium">
                Supply
              </th>
              <th
                scope="col"
                className="hidden py-3 pr-4 pl-3 text-right font-medium sm:pr-5 lg:pr-7 @min-[640px]:table-cell"
              >
                TVL
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.slug}
                className="relative border-b border-rule transition-[background-color] duration-150 last:border-0 hover:bg-wash"
              >
                <td className="py-3 pr-3 pl-4 sm:pl-5 lg:pl-7">
                  <Link
                    href={`/equities/${r.slug}`}
                    aria-current={r.slug === e.slug ? 'page' : undefined}
                    className="flex min-w-0 items-center gap-2.5 after:absolute after:inset-0 after:content-['']"
                  >
                    <ProviderMark id={r.issuer} name={issuerName(r.issuer)} size={20} />
                    <span className="min-w-0">
                      <span className="block font-medium text-ink">
                        {issuerName(r.issuer)} <span className="font-mono">{r.symbol}</span>
                        {r.slug === e.slug ? (
                          <span className="font-normal text-muted"> (this page)</span>
                        ) : null}
                      </span>
                      <span className="block text-[12px] text-muted @min-[760px]:hidden">
                        {r.chainsDeployed} {r.chainsDeployed === 1 ? 'chain' : 'chains'}
                      </span>
                    </span>
                  </Link>
                </td>
                <td className="hidden px-3 text-[13px] text-muted @min-[760px]:table-cell">
                  {(r.chains.length
                    ? r.chains.map((c) => c.label)
                    : r.networks.map(networkLabel)
                  ).join(', ')}
                </td>
                <td className="px-3 text-right font-mono tabular-nums">
                  {supplyText(r)}
                  <span className="block font-sans text-[12px] text-muted @min-[640px]:hidden">
                    TVL {usd(r.tvl)}
                  </span>
                </td>
                <td className="hidden py-3 pr-4 pl-3 text-right font-mono tabular-nums sm:pr-5 lg:pr-7 @min-[640px]:table-cell">
                  {usd(r.tvl)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[13px] text-muted">
        xStocks supply is Backed&apos;s reported circulating supply; Robinhood and Coinbase supply
        is our on-chain read. Ondo is per chain, so the largest single chain is shown. Backpack
        Securities supply is the mint&apos;s own, and it has no price.
      </p>
    </Section>
  );
}
