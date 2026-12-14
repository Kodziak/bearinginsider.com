import {
  METHODOLOGY_CHANGELOG,
  METHODOLOGY_VERSION,
  METRIC_GROUPS,
  METRICS,
  SOURCE_LABEL,
  type Metric,
} from '@bearing/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { METHODOLOGY_PUBLIC } from '@/lib/site';
import { PageHeader } from '@/components/page-header';
import { Card } from '@/components/ui';
import { date } from '@/lib/format';
import { pageMetadata } from '@/lib/seo';

export const metadata: Metadata = pageMetadata({
  title: 'Methodology: how every number is defined',
  description:
    'How APY, TVL, incentives and T-bill comparisons are defined, sourced and gated on BearingInsider, with the data source behind each figure.',
  path: '/methodology',
});

const PRINCIPLES = [
  {
    title: 'Facts only',
    body: 'We show what a source reported, or what we can compute from it by a rule written on this page. Nothing is estimated to fill a gap.',
  },
  {
    title: 'No interpolation',
    body: 'A missing day stays missing, and the chart or table says so. We never draw a line between two points to suggest a value we did not observe.',
  },
  {
    title: 'Coverage gating',
    body: 'On-chain numbers that depend on history stay hidden until the indexer has read the whole history of the product. A half-read history would show drops that never happened.',
  },
  {
    title: 'Sources and as-of time',
    body: 'Each number has a source: on-chain data from our own indexer (Ethereum, Arbitrum, Monad and Ink, including the Tydro pool and its Aave oracle), the Accountable API, the Morpho API, the Lagoon API (vault list, share price and performance), Euler’s Data API (lending vaults, rates, caps, collaterals, labels and rewards), the Upshift API (vault list, TVL, strategist and realised APY), the Nest API (Plume vaults: list, TVL and daily share price, from which we compute the APY), the Merkl API, Avant’s and Atoma’s APIs as cross-checks, the U.S. Treasury, or a derivation from those. Where a page shows a source line, it carries the time the data was read. The dictionary below names the source for every metric.',
  },
  {
    title: 'Categories',
    body: 'A category says where a product’s yield comes from, in the issuer’s own words where it gives them. Midas: the category in its marketplace (Asset-Backed Credit is shown as private credit, Market Neutral Crypto and Crypto Basis Trade as basis and market-neutral, Fixed Income as T-bills for mTBILL and fixed income otherwise, Lending as lending), read 2026-12-05; Midas products that midas.app does not list are not shown. Accountable: the loan type its API reports (open-term, fixed-term and early-exit loans are private credit, yield strategies are DeFi strategy, looping is leveraged yield). Morpho vaults supply to over-collateralised Morpho markets, so they are lending. Avant describes its protocol as market-neutral strategies. Atoma runs hedged perpetual-venue strategies, shown as basis. Lagoon vaults take the strategy category their curator set in Lagoon, mapped to ours. Upshift vaults take the type label Upshift gives them (DeFi Yield is shown as DeFi strategy, Lending as lending, anything else as other). Euler vaults are lending: Euler’s labels describe each product as a lending and borrowing market, and only vaults that lend against collateral are listed. A category is a label, not a rating.',
  },
  {
    title: 'Versioned definitions',
    body: 'Definitions change only with a new methodology version and a changelog entry, so a number can be traced to the rule that produced it.',
  },
];

const FACT_DEFS = [
  {
    title: 'Contract facts',
    body: 'Things we read from the chain or from Sourcify about a contract: the standards it answers (ERC-20, ERC-4626, ERC-7540, ERC-165), whether it is a proxy and who can upgrade it, who holds each role (owner, curator, guardian), whether it is paused, and whether its source is public on Sourcify. Each is read at a block, shown with that block number, and linked to the contract on the explorer.',
  },
  {
    title: 'What an address is',
    body: 'An address that holds power is described by what it is on-chain: a Safe multisig with its threshold and owner count (for example 4 of 7), a timelock with its minimum delay, a contract with its own owner, or a single key (an address with no code). This is a description, not a judgement of whether that setup is adequate.',
  },
  {
    title: 'Could not read',
    body: '"Could not read" means the call or request failed, so we do not know. It is different from a value that is absent, which is shown as "No paused() function" or "Not a proxy". We never hide a failed read.',
  },
  {
    title: 'Oracles and feeds',
    body: 'For each Morpho market we read the oracle contract and classify it from its immutables: price feeds (one or more feed contracts), vault exchange rate (a vault and no feed), fixed price (neither), or unknown type (it does not answer the standard getters). For a feed we show its description, latest answer and the time of its last update. Feed age is the time between that update and the block we read at. Heartbeats are not stored on-chain, so we do not say whether an update is late.',
  },
  {
    title: 'Events: incidents and changes',
    body: 'An event is one recorded occurrence for a product, with a date, a title, a source and a transaction link where one exists. An incident is a NAV fall of 0.25% or more in a single update, a share price drop in Morpho vault history, an APY drop in the Accountable API above the thresholds in the code, or a paused Accountable loan. A change is everything else: smaller NAV moves, pauses and unpauses of Midas contracts (Midas pauses single functions as routine operations), fee, limit, cap, curator, timelock and allocation changes.',
  },
  {
    title: 'Coverage of events',
    body: "On-chain events are complete from each contract's deployment block. Events from the Accountable and Morpho APIs are changes seen between two hourly snapshots, so they exist only from the first snapshot we stored, and are dated to within the hour. Morpho share price drops use the vault's 90-day daily history. A product with no events has none that match these rules in the covered period.",
  },
  {
    title: 'Documented incidents',
    body: 'A separate list on the incidents page, curated by hand from public sources. An incident is included only when a primary source or a reputable outlet that we fetched confirms the event. Claims a party makes about itself are labelled "as stated by" that party, estimates are labelled as estimates, and dates inferred from an article are marked. Partly confirmed or unconfirmed events are not shown. Each entry shows the date we verified it. Links to products and curators follow what the source names; a curator mention on a vault page does not mean that vault was affected.',
  },
  {
    title: 'No ratings',
    body: 'BearingInsider does not score, grade or rate products, curators or contracts, and does not call anything safe or risky. These pages list facts with their sources so a reader can judge.',
  },
];

export default function MethodologyPage() {
  if (!METHODOLOGY_PUBLIC) notFound();
  return (
    <div className="mx-auto max-w-[1600px]">
      <PageHeader
        exports={false}
        title="Methodology"
        subtitle={`What each number on BearingInsider means, how it is computed and where it comes from. Version ${METHODOLOGY_VERSION}.`}
      />

      <div className="mt-6 grid gap-10 sm:mt-8 xl:grid-cols-[220px_minmax(0,1fr)]">
        <nav
          aria-label="On this page"
          className="hidden xl:sticky xl:top-8 xl:block xl:max-h-[calc(100dvh-64px)] xl:self-start xl:overflow-y-auto xl:pr-2"
        >
          <ul className="flex flex-col gap-0.5 text-[14px]">
            <li>
              <NavLink href="#principles">Data principles</NavLink>
            </li>
            {METRIC_GROUPS.map((g) => (
              <li key={g.id} className="mt-3">
                <NavLink href={`#group-${g.id}`} strong>
                  {g.label}
                </NavLink>
                <ul className="mt-0.5 flex flex-col gap-0.5">
                  {METRICS.filter((m) => m.group === g.id).map((m) => (
                    <li key={m.id}>
                      <NavLink href={`#${m.id}`} indent>
                        {m.label}
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
            <li className="mt-3">
              <NavLink href="#events" strong>
                Facts and events
              </NavLink>
            </li>
            <li className="mt-3">
              <NavLink href="#changelog" strong>
                Changelog
              </NavLink>
            </li>
          </ul>
        </nav>

        <div className="min-w-0">
          <Card className="px-4 py-2 sm:px-6 lg:px-8">
            <div className="max-w-[666px]">
              <section id="principles" className="scroll-mt-8 py-8">
                <h2 className="text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]">
                  Data principles
                </h2>
                <dl className="mt-5 flex flex-col gap-5">
                  {PRINCIPLES.map((p) => (
                    <div key={p.title}>
                      <dt className="text-[16px] font-medium text-ink">{p.title}</dt>
                      <dd className="mt-1 text-[15px] leading-relaxed text-muted">{p.body}</dd>
                    </div>
                  ))}
                </dl>
              </section>

              {METRIC_GROUPS.map((g) => (
                <section
                  key={g.id}
                  id={`group-${g.id}`}
                  aria-labelledby={`group-${g.id}-title`}
                  className="scroll-mt-8 border-t border-rule pt-8"
                >
                  <h2
                    id={`group-${g.id}-title`}
                    className="text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]"
                  >
                    {g.label}
                  </h2>
                  <p className="mt-1 text-[15px] text-muted">{g.blurb}</p>
                  {METRICS.filter((m) => m.group === g.id).map((m) => (
                    <MetricEntry key={m.id} m={m} />
                  ))}
                </section>
              ))}

              <section id="events" className="scroll-mt-8 border-t border-rule py-8">
                <h2 className="text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]">
                  Facts and events
                </h2>
                <p className="mt-1 text-[15px] text-muted">
                  How the contract facts, oracle facts and the{' '}
                  <Link
                    href="/incidents"
                    className="text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink"
                  >
                    incidents feed
                  </Link>{' '}
                  are defined.
                </p>
                <dl className="mt-5 flex flex-col gap-5">
                  {FACT_DEFS.map((p) => (
                    <div key={p.title}>
                      <dt className="text-[16px] font-medium text-ink">{p.title}</dt>
                      <dd className="mt-1 text-[15px] leading-relaxed text-muted">{p.body}</dd>
                    </div>
                  ))}
                </dl>
              </section>

              <section id="changelog" className="scroll-mt-8 border-t border-rule py-8">
                <h2 className="text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]">
                  Changelog
                </h2>
                <ol className="mt-5 flex flex-col gap-5">
                  {METHODOLOGY_CHANGELOG.map((c) => (
                    <li key={c.version}>
                      <div className="flex flex-wrap items-baseline gap-x-3">
                        <span className="font-mono text-[15px] text-ink">{c.version}</span>
                        <time dateTime={c.date} className="text-[14px] text-muted">
                          {date(c.date)}
                        </time>
                      </div>
                      <ul className="mt-1 list-disc pl-5 text-[15px] text-muted">
                        {c.changes.map((x) => (
                          <li key={x}>{x}</li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ol>
              </section>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function NavLink({
  href,
  children,
  strong,
  indent,
}: {
  href: string;
  children: string;
  strong?: boolean;
  indent?: boolean;
}) {
  return (
    <a
      href={href}
      className={`block rounded-full px-2 py-1 transition-colors duration-150 hover:text-ink ${
        strong ? 'font-medium text-ink' : 'text-muted'
      } ${indent ? 'pl-3 text-[13px]' : ''}`}
    >
      {children}
    </a>
  );
}

function MetricEntry({ m }: { m: Metric }) {
  return (
    <article id={m.id} className="scroll-mt-8 border-t border-rule py-7 first-of-type:mt-6">
      <h3 className="text-[19px] font-medium tracking-[-0.02em] text-ink">
        <a href={`#${m.id}`} className="hover:underline">
          {m.label}
        </a>
      </h3>
      <p className="mt-2 text-[15px] leading-relaxed text-ink">{m.definition}</p>

      <h4 className="mt-5 text-[13px] text-muted">Formula</h4>
      <pre className="mt-1 overflow-x-auto overscroll-x-contain rounded-2xl bg-tile px-4 py-3 font-mono text-[13px] leading-relaxed whitespace-pre-wrap text-ink">
        {m.formula}
      </pre>

      <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-0.5 text-[14px] sm:grid-cols-[auto_1fr] sm:gap-y-1">
        <dt className="text-muted">Unit</dt>
        <dd className="mb-1.5 text-ink sm:mb-0">{m.unit}</dd>
        {m.window ? (
          <>
            <dt className="text-muted">Window</dt>
            <dd className="mb-1.5 text-ink sm:mb-0">{m.window}</dd>
          </>
        ) : null}
      </dl>

      <h4 className="mt-5 text-[13px] text-muted">Sources</h4>
      <ul className="mt-1 flex flex-col gap-2 text-[14px] leading-relaxed">
        {m.sources.map((s) => (
          <li key={`${s.kind}-${s.scope}`}>
            <span className="font-medium text-ink">{s.scope}</span>
            <span className="text-muted"> · {SOURCE_LABEL[s.kind]}. </span>
            <span className="text-muted">{s.detail}</span>
          </li>
        ))}
      </ul>

      <h4 className="mt-5 text-[13px] text-muted">Caveats</h4>
      <ul className="mt-1 list-disc pl-5 text-[14px] leading-relaxed text-muted">
        {m.caveats.map((c) => (
          <li key={c} className="mt-1 first:mt-0">
            {c}
          </li>
        ))}
      </ul>
    </article>
  );
}
