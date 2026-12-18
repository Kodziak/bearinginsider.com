import { afterLastRebase, curatedIncidentsForProduct, emberOnchainFee } from '@bearing/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { ComparePicker, type PickItem } from '@/components/compare-picker';
import { HistoryChart, type HistorySeries } from '@/components/compare/history-chart';
import { readAlign, readRange } from '@/components/compare/history-range';
import { RemoveLink } from '@/components/compare/remove-link';
import { SERIES_COLORS } from '@/lib/palette';
import { PageHeader } from '@/components/page-header';
import { COMPARE_MAX, PAGE_HEADS } from '@/lib/page-heads';
import { CompareLoading } from '@/components/skeletons/saved-lists';
import {
  Avatar,
  Card,
  CardHeader,
  ChainMark,
  CuratorMark,
  Marked,
  ProviderMark,
} from '@/components/ui';
import { getUniverse, type ApySource, type Universe, type VaultSummary } from '@/lib/data';
import { getProductEvents, providerCoverage } from '@/lib/events';
import { getProductFacts, type ProductFacts } from '@/lib/facts';
import { STATUS_LABEL, accessLabel } from '@/lib/filters';
import {
  CATEGORY_LABEL,
  chainLabel,
  date,
  initials,
  ISSUER_RUN,
  pct,
  PROVIDER_NAME,
  usd,
} from '@/lib/format';
import { getTerms } from '@/lib/terms';
import { getRiskFactsFor } from '@/lib/risk-facts.server';
import type { RiskFact } from '@/lib/risk-facts';
import { statedApy } from '@/lib/house-apy';
import { productLogo } from '@/lib/logos';
import { listedOf } from '@/lib/overview';
import { getReturns, type ReturnsReady } from '@/lib/returns';
import { getVaultDetail, type VaultDetail } from '@/lib/vault';

export const metadata: Metadata = {
  title: 'Compare vaults',
  robots: { index: false, follow: true },
};

const MAX = COMPARE_MAX;
const DAY = 86_400_000;

const APY_SOURCE: Record<ApySource, string> = {
  'nav-30d': 'annualised 30-day NAV change',
  'accountable-api': 'net APY as the Accountable API reports it',
  'morpho-api': 'Morpho API, realized share-price APY after fees, no rewards',
  'morpho-onchain': 'realized 30-day share-price APY after fees, read on-chain, no rewards',
  'share-price-7d': 'annualised 7-day share-price change',
  'share-price-30d': 'annualised 30-day share-price change',
  'lagoon-api': 'Lagoon 30-day share-price rate, compounded',
  'euler-api': 'supply rate now, from the interest rate model',
  'euler-onchain': 'supply rate now, from the interest rate model, read on-chain',
  'kamino-api': 'Kamino’s own 30-day APY less the rewards it states',
  'kamino-share-price': '30-day tokens-per-share growth, annualised, from daily reads of the vault',
  'upshift-api': 'Upshift realised APY over its default window (7 or 30 days)',
  'nest-api': 'Realised 30d APY from Nest’s daily share price on Plume',
  'ember-api': 'Realised 30d APY from Ember’s daily share price',
  'wildcat-onchain': 'Rate the borrower set, compounded over a year, read from the market contract',
};

export default function ComparePage({ searchParams }: PageProps<'/compare'>) {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <PageHeader {...PAGE_HEADS.compare} exports={false} />
      <Suspense fallback={<CompareLoading max={MAX} />}>
        <Compare searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

interface Col {
  v: VaultSummary;
  detail: VaultDetail | null;
  facts: ProductFacts | null;
  /** Documented incidents that name the product, dated in the last 90 days. */
  incidents90d: number;
  /** Rule-detected events (unverified) in the last 90 days. Null when the read failed. */
  detected90d: number | null;
  curated: number;
  terms: Awaited<ReturnType<typeof getTerms>>[string] | undefined;
  /** Our own windows from the price series, as on the vault page. Null when not ready. */
  returns: ReturnsReady | null;
  /** Risk facts (lib/risk-facts.ts), the same as the vault page and the Vaults table. */
  risk: Awaited<ReturnType<typeof getRiskFactsFor>> | null;
}

async function Compare({ searchParams }: { searchParams: PageProps<'/compare'>['searchParams'] }) {
  const sp = await searchParams;
  const raw = Array.isArray(sp.slugs) ? sp.slugs[0] : sp.slugs;
  const named = [
    ...new Set(
      (raw ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
  const asked = named.slice(0, MAX);
  const dropped = named.length - asked.length;
  const u = await getUniverse();
  const vaults = asked.flatMap((s) => u.vaults.find((v) => v.slug === s) ?? []);
  const unknown = asked.filter((s) => !vaults.some((v) => v.slug === s));
  const picker = (
    <ComparePicker
      items={pickItems(u, vaults)}
      selected={vaults.map((v) => v.slug)}
      max={MAX}
      explicit={raw !== undefined}
    />
  );

  const notes = (
    <>
      {unknown.length ? (
        <p className="text-[14px] text-muted">
          Not found: {unknown.join(', ')}.{' '}
          {vaults.length
            ? 'They are left out.'
            : 'The link may be old, or the product is no longer tracked. Pick vaults below.'}
        </p>
      ) : null}
      {dropped > 0 ? (
        <p className="text-[14px] text-muted">
          A comparison holds {MAX} vaults; the last {dropped} in the link{' '}
          {dropped === 1 ? 'is' : 'are'} left out.
        </p>
      ) : null}
    </>
  );

  if (vaults.length === 0)
    return (
      <>
        {notes}
        {picker}
      </>
    );

  const terms = await getTerms(u);
  const cols: Col[] = await Promise.all(
    vaults.map(async (v): Promise<Col> => {
      const [detail, facts, events] = await Promise.all([
        getVaultDetail(v.slug).catch(() => null),
        getProductFacts(v.slug).catch(() => null),
        getProductEvents(v.slug, 300).catch(() => null),
      ]);
      const [r, risk] = await Promise.all([
        detail ? getReturns(v.slug, detail).catch(() => null) : null,
        getRiskFactsFor(
          v,
          u,
          terms,
          // The page's own holders when the detail loaded, else the batched read.
          detail
            ? detail.holders
              ? { count: detail.holders.count, top10Share: detail.holders.top10Share }
              : null
            : undefined,
        ).catch(() => null),
      ]);
      return {
        risk,
        v,
        detail,
        returns: r?.status === 'ready' ? r : null,
        facts,
        incidents90d: curatedIncidentsForProduct(v.slug).filter(
          (i) => Date.parse(`${i.date}T00:00:00Z`) >= u.now - 90 * DAY,
        ).length,
        detected90d: events
          ? events.filter((e) => e.category === 'detected' && Date.parse(e.at) >= u.now - 90 * DAY)
              .length
          : null,
        curated: curatedIncidentsForProduct(v.slug).length,
        terms: terms[v.slug],
      };
    }),
  );

  const rows = buildRows(cols);
  const colored = cols.map((c, i) => ({ c, color: SERIES_COLORS[i % SERIES_COLORS.length]! }));
  const priceLines: HistorySeries[] = colored.map(({ c, color }) => ({
    slug: c.v.slug,
    name: c.v.name,
    color,
    points: levelSeries(c),
  }));
  const apyLines: HistorySeries[] = priceLines.map((s) => ({ ...s, points: rollingApy(s.points) }));
  const units = [...new Set(cols.map((c) => c.v.denomination))];

  return (
    <>
      {notes}
      {picker}

      <Card>
        {/* No sideways scroll: wide, it is a grid with one column per vault. Narrow, each fact stacks
            its values, one per vault with the vault's name above, so every number stays on screen. */}
        <div className="@container">
          <table className="block w-full text-[14px] @min-[880px]:table @min-[880px]:table-fixed">
            <colgroup>
              <col className="@min-[880px]:w-[150px]" />
              {cols.map((c) => (
                <col key={c.v.slug} />
              ))}
            </colgroup>
            <thead className="block @min-[880px]:table-header-group">
              <tr className="block border-b border-rule bg-wash text-left @min-[880px]:table-row">
                <th className="hidden py-3 pr-3 pl-4 align-top text-[13px] font-medium text-muted sm:pl-5 lg:pl-7 @min-[880px]:table-cell">
                  Vault
                </th>
                {cols.map((c) => (
                  <th
                    key={c.v.slug}
                    scope="col"
                    className="block px-4 py-3 text-left align-top font-medium wrap-anywhere sm:px-5 @min-[880px]:table-cell @min-[880px]:px-3 @min-[880px]:sm:px-3"
                  >
                    <Link
                      href={`/vaults/${c.v.slug}`}
                      className="flex items-center gap-2.5 text-ink hover:text-accent"
                    >
                      <Avatar
                        text={initials(c.v.name)}
                        src={productLogo(c.v)}
                        tone="soft"
                        size={28}
                      />
                      <span className="min-w-0">{c.v.name}</span>
                    </Link>
                    <RemoveLink
                      slugs={vaults.filter((x) => x.slug !== c.v.slug).map((x) => x.slug)}
                      className="mt-1 inline-flex min-h-11 items-center text-[13px] font-normal text-muted hover:text-ink sm:min-h-0"
                    />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="block @min-[880px]:table-row-group">
              {rows.map((r) => (
                <tr
                  key={r.label}
                  className="block border-b border-rule align-top last:border-0 @min-[880px]:table-row"
                >
                  <th
                    scope="row"
                    className="block px-4 pt-3 text-left text-[13px] font-medium text-muted sm:px-5 lg:pl-7 @min-[880px]:table-cell @min-[880px]:py-3 @min-[880px]:pr-3 @min-[880px]:pl-5"
                  >
                    {r.label}
                  </th>
                  {r.cells.map((cell, i) => (
                    <td
                      key={cols[i]!.v.slug}
                      className="block px-4 py-2 wrap-anywhere text-ink sm:px-5 @min-[880px]:table-cell @min-[880px]:px-3 @min-[880px]:py-3"
                    >
                      <span className="block text-[12px] text-muted @min-[880px]:hidden">
                        {cols[i]!.v.name}
                      </span>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t border-rule px-4 py-4 text-[13px] text-muted sm:px-5 lg:px-7">
          Add up to {MAX} vaults. Figures are each vault’s own, with the method shown under each
          value; where two vaults measure a number differently, the difference is the point. Holders
          and top-10 share come from indexed Transfer events and exist only for vaults whose share
          token we index.
        </p>
      </Card>

      <Card>
        <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
          <CardHeader
            title="Share price or NAV, indexed to 100"
            subtitle="Each line is rebased to 100 on a shared first day, or on its own first day when vaults differ in age"
          />
        </div>
        <div className="px-4 pb-5 sm:px-5 lg:px-7">
          <HistoryChart
            series={priceLines}
            mode="index"
            now={u.now}
            param="range"
            initialRange={readRange(sp.range)}
            initialAlign={readAlign(sp.start)}
            label="Share price or NAV of the selected vaults, indexed to 100"
          />
        </div>
        <p className="border-t border-rule px-4 py-4 text-[13px] text-muted sm:px-5 lg:px-7">
          Daily NAV (Midas) or share price (vaults) from each vault’s own series, as on its page.
          {units.length > 1
            ? ` These vaults are priced in different units (${units.join(', ')}); each line is indexed in its own unit, so levels compare growth, not dollar value.`
            : ''}{' '}
          A vault without a usable series is named in the legend and not drawn.
        </p>
      </Card>

      <Card>
        <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
          <CardHeader
            title="APY history"
            subtitle="Rolling 30-day change of the share price or NAV, annualised"
          />
        </div>
        <div className="px-4 pb-5 sm:px-5 lg:px-7">
          <HistoryChart
            series={apyLines}
            mode="apy"
            now={u.now}
            param="apyRange"
            initialRange={readRange(sp.apyRange)}
            label="Rolling 30-day annualised APY of the selected vaults"
          />
        </div>
        <p className="border-t border-rule px-4 py-4 text-[13px] text-muted sm:px-5 lg:px-7">
          The same measure as the 30-day APY in the table, at every date in the price series. The
          net APY as reported can differ, because each provider states it by its own method. A point
          needs a price about 30 days earlier; vaults with a shorter or sparser history start later.
          Rewards are not included.
        </p>
      </Card>
    </>
  );
}

const DAY_MS = 86_400_000;

/** A vault's daily price level; Midas NAV is cut at its last re-denomination, as on the vault page. */
function levelSeries(c: Col): { day: number; v: number }[] {
  const raw = c.detail?.priceSeries ?? [];
  if (c.v.provider !== 'midas') return raw;
  return afterLastRebase(raw.map((p) => ({ t: p.day, nav: p.v }))).series.map((p) => ({
    day: p.t,
    v: p.nav,
  }));
}

/** Trailing 30-day annualised change at each point that has a price 30 to 37 days before it. */
function rollingApy(points: { day: number; v: number }[]): { day: number; v: number }[] {
  const out: { day: number; v: number }[] = [];
  let j = 0;
  for (const p of points) {
    while (j + 1 < points.length && points[j + 1]!.day <= p.day - 30 * DAY_MS) j++;
    const base = points[j]!;
    const span = (p.day - base.day) / DAY_MS;
    if (span < 30 || span > 37 || base.v <= 0) continue;
    const apy = (p.v / base.v) ** (365 / span) - 1;
    if (Number.isFinite(apy)) out.push({ day: p.day, v: apy });
  }
  return out;
}

const Sub = ({ children }: { children: ReactNode }) => (
  <span className="mt-0.5 block text-[12px] leading-snug text-muted">{children}</span>
);
const Dash = () => <span className="text-faint">—</span>;
const Val = ({ children }: { children: ReactNode }) => (
  <span className="font-mono tabular-nums">{children}</span>
);

function buildRows(cols: Col[]): { label: string; cells: ReactNode[] }[] {
  const row = (label: string, f: (c: Col) => ReactNode) => ({ label, cells: cols.map(f) });
  return [
    row('Provider', (c) => {
      const name = PROVIDER_NAME[c.v.provider] ?? c.v.provider;
      return <Marked mark={<ProviderMark id={c.v.provider} name={name} />}>{name}</Marked>;
    }),
    row('Curator', (c) =>
      ISSUER_RUN.has(c.v.provider) ? (
        <span className="text-muted">Issued by {PROVIDER_NAME[c.v.provider] ?? c.v.provider}</span>
      ) : c.v.curator ? (
        <Marked mark={<CuratorMark name={c.v.curator} />}>
          <Link
            href={`/vaults?curator=${encodeURIComponent(c.v.curator)}&all=1`}
            className="hover:text-accent hover:underline"
          >
            {c.v.curator}
          </Link>
        </Marked>
      ) : (
        <Dash />
      ),
    ),
    row('Category', (c) => CATEGORY_LABEL[c.v.category] ?? c.v.category),
    row('Chains', (c) => (
      <span className="flex flex-wrap gap-x-3 gap-y-1">
        {c.v.chains.map((id) => (
          <Marked key={id} mark={<ChainMark chainId={id} name={chainLabel(id)} />}>
            {chainLabel(id)}
          </Marked>
        ))}
      </span>
    )),
    row('30-day APY', (c) => {
      const h = c.v.houseApy;
      return h ? (
        <>
          <Val>{pct(h.apy)}</Val>
          <Sub>
            Realised change over {Math.round(h.days)} days to {date(h.toT)}, after fees, no rewards.
            The same method for every vault
          </Sub>
        </>
      ) : (
        <>
          <Dash />
          <Sub>No price change over 27 to 33 days ending in the last week</Sub>
        </>
      );
    }),
    row('Net APY, as reported', (c) =>
      c.v.netApy === null ? (
        <Dash />
      ) : (
        <>
          <Val>{pct(c.v.netApy)}</Val>
          {c.v.apySource ? <Sub>{APY_SOURCE[c.v.apySource]}</Sub> : null}
        </>
      ),
    ),
    row('APY, 7 days', (c) => {
      const v = c.v;
      const accOc = v.accountable?.onchain;
      if (accOc && accOc.apy7d !== null && accOc.window7dDays !== null)
        return (
          <>
            <Val>{pct(accOc.apy7d)}</Val>
            <Sub>
              Share-price change over {Math.round(accOc.window7dDays)} days, read on-chain,
              annualised
            </Sub>
          </>
        );
      const x = v.accountable?.apy7d ?? v.lagoon?.apr7d ?? null;
      const own = c.returns?.apy7 ?? null;
      if (x === null && own)
        return (
          <>
            <Val>{pct(own.apy)}</Val>
            <Sub>
              {c.returns!.measure} change over {Math.round(own.actualDays)} days to {date(own.toT)},
              annualised
            </Sub>
          </>
        );
      return x === null ? (
        <Dash />
      ) : (
        <>
          <Val>{pct(x)}</Val>
          <Sub>{v.accountable ? 'Accountable API' : 'Lagoon linear net APR'}</Sub>
        </>
      );
    }),
    row('Return since inception or first reading', (c) => {
      const x = c.v.lagoon?.returnSinceInception ?? null;
      const own = c.returns?.periodic.sinceInception ?? null;
      if (x === null && own)
        return (
          <>
            <Val>{pct(own.ret)}</Val>
            <Sub>
              {c.returns!.measure} change {date(own.fromT)} – {date(own.toT)}, not annualised
            </Sub>
          </>
        );
      return x === null ? (
        <Dash />
      ) : (
        <>
          <Val>{pct(x)}</Val>
          <Sub>Lagoon share price change, not annualised</Sub>
        </>
      );
    }),
    row('TVL', (c) =>
      c.v.tvlUsd !== null ? (
        <Val>{usd(c.v.tvlUsd)}</Val>
      ) : (
        <>
          <Dash />
          <Sub>
            {c.v.tvlGap === 'backfill'
              ? 'History not complete yet'
              : c.v.tvlGap === 'no-nav'
                ? 'No NAV on record'
                : c.v.tvlGap === 'no-price'
                  ? 'No USD price for the quote unit'
                  : 'Not stated'}
          </Sub>
        </>
      ),
    ),
    row('Holders', (c) =>
      c.detail?.holders ? (
        <Val>{c.detail.holders.count.toLocaleString('en-US')}</Val>
      ) : (
        <>
          <Dash />
          <Sub>Share token not indexed</Sub>
        </>
      ),
    ),
    row('Top 10 holders’ share', (c) => <Risk f={c.risk?.holders} />),
    row('Exit', (c) => <Risk f={c.risk?.exit} />),
    row('Access', (c) =>
      c.terms ? (
        <>
          {accessLabel(c.terms.access)}
          {c.terms.accessBasis ? <Sub>{c.terms.accessBasis}</Sub> : null}
        </>
      ) : (
        <Dash />
      ),
    ),
    row('Deposit status', (c) =>
      c.terms ? (
        <>
          {STATUS_LABEL[c.terms.status]}
          {c.terms.statusBasis ? <Sub>{c.terms.statusBasis}</Sub> : null}
        </>
      ) : (
        <Dash />
      ),
    ),
    row('Fees', (c) => <Fees c={c} />),
    row('Capacity used', (c) =>
      c.v.capacityUsed === null ? (
        <Dash />
      ) : (
        <>
          <Val>{pct(c.v.capacityUsed, 0)}</Val>
          <Sub>Of the deposit cap the source states</Sub>
        </>
      ),
    ),
    row('Price or NAV source', (c) => <Risk f={c.risk?.price} />),
    row('Admin and timelock', (c) => <Risk f={c.risk?.control} />),
    row('Contract control', (c) => <Control facts={c.facts} />),
    row('Audits', (c) => <Risk f={c.risk?.audits} />),
    row('Incidents', (c) => (
      <>
        <Risk f={c.risk?.incidents} />
        <Sub>
          {c.incidents90d} dated in the last 90 days.{' '}
          {c.curated > 0 ? (
            <Link href="/incidents" className="text-accent hover:underline">
              See the incidents
            </Link>
          ) : null}
        </Sub>
      </>
    )),
    row('Detected, unverified, last 90 days', (c) => {
      const cov = providerCoverage(c.v.provider);
      return (
        <>
          <Val>{c.detected90d ?? '—'}</Val> found by rules
          <Sub>
            {cov
              ? `Automatic rules for ${PROVIDER_NAME[c.v.provider]}. Not verified, not incidents.`
              : `${PROVIDER_NAME[c.v.provider]} is not covered by detection, so 0 says nothing.`}
          </Sub>
        </>
      );
    }),
  ];
}

/** A risk fact: its text and the detail. "Not recorded" says why. */
function Risk({ f }: { f: RiskFact | undefined }) {
  if (!f) return <Dash />;
  return (
    <>
      <span className={f.known ? 'text-ink' : 'text-faint'}>{f.text}</span>
      <Sub>{f.detail}</Sub>
    </>
  );
}

function Fees({ c }: { c: Col }) {
  const v = c.v;
  const parts: [string, number | null][] = v.morpho
    ? [
        ['Performance', v.morpho.performanceFee],
        ['Management', v.morpho.managementFee],
      ]
    : v.lagoon
      ? [
          ['Management', v.lagoon.fees.management],
          ['Performance', v.lagoon.fees.performance],
          ['Protocol', v.lagoon.fees.protocol],
          ['Entry', v.lagoon.fees.entry],
          ['Exit', v.lagoon.fees.exit],
        ]
      : v.euler
        ? [['Interest fee', v.euler.interestFee]]
        : v.accountable
          ? [['Performance', v.accountable.performanceFee]]
          : v.kamino
            ? [
                ['Performance', v.kamino.performanceFee],
                ['Management', v.kamino.managementFee],
              ]
            : v.pareto
              ? [
                  ['Performance', v.pareto.performanceFee],
                  ['Management', v.pareto.managementFee],
                ]
              : v.concrete
                ? [
                    ['Performance', v.concrete.performanceFee],
                    ['Management', v.concrete.managementFee],
                  ]
                : v.wildcat
                  ? [['Protocol, paid by the borrower', v.wildcat.protocolFee]]
                  : v.ember
                    ? [
                        ['Performance', v.ember.performanceFee],
                        // Read on-chain when every open chain was read and they agree.
                        [
                          'Management',
                          emberOnchainFee(v.ember.chains, (x) => x.managementFee) ??
                            v.ember.managementFee,
                        ],
                        [
                          'Redemption',
                          emberOnchainFee(v.ember.chains, (x) => x.redemptionFee) ??
                            v.ember.redemptionFee,
                        ],
                      ]
                    : v.upshift?.onchain?.fees
                      ? [
                          ['Management', v.upshift.onchain.fees.management],
                          ['Performance', v.upshift.onchain.fees.performance],
                          ['Withdrawal', v.upshift.onchain.fees.withdrawal],
                          ['Instant redemption', v.upshift.onchain.fees.instantRedemption],
                        ]
                      : [];
  const shown = parts.filter(([, x]) => x !== null) as [string, number][];
  const instant = c.detail?.config.find((x) => x.event === 'SetInstantFee');
  if (shown.length === 0 && !instant && v.onchain?.product.fees)
    return <Sub>{v.onchain.product.fees.basis}</Sub>;
  if (v.royco)
    return (
      <>
        <Dash />
        <Sub>
          Tranche fee not read (the market’s accountant is not verified source); Royco’s docs state
          0% for Senior and Junior tranches. The Bedrock vault’s performance fee is in the price of
          the shares it holds.
        </Sub>
      </>
    );
  if (shown.length === 0 && !instant)
    return (
      <>
        <Dash />
        <Sub>Not stated by the source we read</Sub>
      </>
    );
  return (
    <>
      {shown.map(([k, x]) => (
        <span key={k} className="block">
          {k} <Val>{pct(x, 2)}</Val>
        </span>
      ))}
      {instant ? (
        <span className="block">
          Instant redemption fee <Val>{instant.value}</Val>
        </span>
      ) : null}
      <Sub>
        {v.morpho
          ? 'Morpho API'
          : v.lagoon
            ? v.lagoon.onchain
              ? 'Vault contract'
              : 'Lagoon API'
            : v.euler
              ? v.euler.onchainAt
                ? 'Euler vault contract'
                : 'Euler API'
              : v.accountable
                ? 'Accountable API'
                : v.kamino
                  ? v.kamino.chain
                    ? 'Vault account on Solana'
                    : 'Kamino API'
                  : v.pareto || v.concrete || v.upshift
                    ? 'Vault contract'
                    : v.ember
                      ? emberOnchainFee(v.ember.chains, (x) => x.managementFee) !== null &&
                        emberOnchainFee(v.ember.chains, (x) => x.redemptionFee) !== null
                        ? 'Performance fee: Ember API. Others: vault contracts'
                        : 'Ember API'
                      : v.wildcat
                        ? 'Market contract'
                        : 'Redemption vault contract'}
      </Sub>
    </>
  );
}

function Control({ facts }: { facts: ProductFacts | null }) {
  const contracts = facts?.contracts ?? [];
  if (contracts.length === 0)
    return (
      <>
        <Dash />
        <Sub>No contract facts read yet</Sub>
      </>
    );
  const withCode = contracts.filter((r) => r.facts.kind !== 'morpho-oracle');
  const upgradeable = withCode.filter(
    (r) =>
      (r.facts.kind === 'vault' || r.facts.kind === 'token') &&
      r.facts.proxy.pattern !== 'none' &&
      r.facts.proxy.pattern !== 'unknown',
  ).length;
  const controllers = new Set(
    withCode.flatMap((r) =>
      r.facts.kind === 'vault' || r.facts.kind === 'token'
        ? r.facts.controllers.map((x) => x.address.toLowerCase())
        : [],
    ),
  );
  const paused = withCode.filter(
    (r) => (r.facts.kind === 'vault' || r.facts.kind === 'token') && r.facts.paused === true,
  ).length;
  const timelocks = [...(facts?.admins.values() ?? [])].filter((a) => a.facts.timelock).length;
  return (
    <>
      <span className="block">
        <Val>{withCode.length}</Val> contracts read
      </span>
      <span className="block">
        <Val>{upgradeable}</Val> behind an upgradeable proxy
      </span>
      <span className="block">
        <Val>{controllers.size}</Val> controller {controllers.size === 1 ? 'address' : 'addresses'}
        {timelocks ? `, ${timelocks} timelocked` : ''}
      </span>
      {paused ? <span className="block">{paused} reporting paused</span> : null}
      <Sub>Read from the chain, six-hourly. The vault page has each address.</Sub>
    </>
  );
}

/**
 * Every listed vault, largest first, with what the picker shows and searches. Selected vaults
 * under the TVL floor are added too, so their chips show a name and not a slug.
 */
function pickItems(u: Universe, selected: VaultSummary[]): PickItem[] {
  const listed = listedOf(u);
  return [...listed, ...selected.filter((v) => !listed.includes(v))]
    .toSorted((a, b) => (b.tvlUsd ?? 0) - (a.tvlUsd ?? 0))
    .map((v) => {
      const provider = PROVIDER_NAME[v.provider] ?? v.provider;
      const chains = v.chains.map(chainLabel);
      const category = CATEGORY_LABEL[v.category] ?? v.category;
      return {
        slug: v.slug,
        name: v.name,
        meta: [provider, chains.join(', '), category].filter(Boolean).join(' · '),
        haystack: [v.name, provider, v.curator ?? '', ...chains, category, v.slug]
          .join(' ')
          .toLowerCase(),
        apy: pct(statedApy(v)),
        tvl: usd(v.tvlUsd),
        logo: productLogo(v),
      };
    });
}
