import { ArrowUpRight, ChevronRight, ExternalLink } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import {
  ageText,
  amountTitle,
  fmtAmount,
  fmtApy,
  fmtMoney,
  isOld,
  utcStamp,
} from '@/components/markets/format';
import { MarketStat } from '@/components/markets/market-stat';
import { morphoMarketUrl, PlatformLabel, PlatformMark } from '@/components/markets/platform';
import { ListLink } from '@/components/list-return';
import { BUTTON_SECONDARY } from '@/components/page-header';
import { UtilizationRing } from '@/components/utilization-ring';
import { RollNumber } from '@/components/roll-number';
import { TokenPair } from '@/components/markets/token-pair';
import { RateCurve } from '@/components/rate-curve';
import { MarketOracleCard } from '@/components/risk/price-oracles';
import { MethodNote } from '@/components/method-note';
import { MarketSkeleton } from '@/components/skeletons/market-detail';
import { Avatar, Card, CardHeader, ChainTag, CuratorMark, Pill } from '@/components/ui';
import { oldest } from '@/lib/as-of';
import { getUniverse, type VaultSummary } from '@/lib/data';
import { getMarketOracles, marketKey } from '@/lib/facts';
import {
  chainLabel,
  CHAIN_SHORT,
  date,
  EXPLORER,
  initials,
  num,
  pct,
  shortAddress,
  usd,
} from '@/lib/format';
import {
  curveFor,
  getMarket,
  MARKET_FLOOR_USD,
  TARGET_UTILIZATION,
  type MorphoMarket,
} from '@/lib/morpho';

import { pageMetadata } from '@/lib/seo';
import { productLogo } from '@/lib/logos';
import { getMarketSeo } from '@/lib/seo-data';

export async function generateMetadata({ params }: PageProps<'/markets/[id]'>): Promise<Metadata> {
  const { id } = await params;
  const s = await getMarketSeo(id).catch(() => null);
  if (!s) return { title: 'Market not found', robots: { index: false } };
  return pageMetadata({ title: s.title, description: s.description, path: `/markets/${id}` });
}

export default function MarketPage({ params }: PageProps<'/markets/[id]'>) {
  return (
    <div className="mx-auto max-w-[1600px]">
      <Suspense fallback={<MarketSkeleton />}>
        <Market params={params} />
      </Suspense>
    </div>
  );
}

const stamp = (iso: string) => `${iso.slice(0, 16).replace('T', ' ')} UTC`;

async function Market({ params }: { params: PageProps<'/markets/[id]'>['params'] }) {
  const { id } = await params;
  const found = await getMarket(id);
  if (!found) notFound();
  const { data, market: m } = found;
  const [universe, oracles] = await Promise.all([
    getUniverse(),
    getMarketOracles([{ chainId: m.chainId, marketId: m.marketId, oracle: m.oracle }]),
  ]);
  const lenders = universe.vaults
    .flatMap((v) => {
      const mv = v.morpho;
      const a = mv?.allocations.find(
        (x) => x.marketId.toLowerCase() === m.marketId.toLowerCase() && x.supplyAssets >= 0.005,
      );
      return mv && mv.chainId === m.chainId && a ? [{ v, mv, a }] : [];
    })
    .toSorted((x, y) => y.a.share - x.a.share);
  const asOf = stamp(data.snapshotAt);
  // USD amounts use Morpho's USD prices, read on their own schedule: as old as the older of the two.
  const usdAsOf = stamp(oldest(data.snapshotAt, m.usdAt ?? data.apiAt) ?? data.snapshotAt);
  const now = universe.now;
  const old = isOld(data.snapshotAt, now);
  const available = Math.max(0, m.supplyAssets - m.borrowAssets);

  const samples = curveFor(m);
  const points = (data.history?.byMarket.get(m.id) ?? []).flatMap((p) =>
    p.utilization !== null && p.borrowApy !== null
      ? [{ u: p.utilization, borrow: p.borrowApy }]
      : [],
  );
  const at = (u: number) => samples?.find((s) => Math.abs(s.utilization - u) < 1e-9);

  return (
    <div className="flex flex-col gap-6">
      <nav className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-muted">
        <ListLink base="/markets" className="hover:text-ink">
          Markets
        </ListLink>
        <ChevronRight size={14} />
        <Link
          href="/markets?venue=morpho"
          className="inline-flex items-center gap-1.5 hover:text-ink"
        >
          <PlatformMark platform="morpho" />
          Morpho
        </Link>
        <ChevronRight size={14} />
        <span className="text-ink">
          {m.collateral.symbol} / {m.loan.symbol}
        </span>
      </nav>

      <header className="flex flex-wrap items-center gap-x-5 gap-y-4">
        <div className="flex min-w-0 items-center gap-3 sm:gap-5">
          <TokenPair collateral={m.collateral} loan={m.loan} chainId={m.chainId} size={36} />
          <div>
            <h1 className="text-[26px] font-medium tracking-[-0.03em] text-ink sm:text-[34px]">
              <TokenLink t={m.collateral} /> / <TokenLink t={m.loan} />
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[14px] text-muted">
              <PlatformLabel platform="morpho" className="text-ink" />
              <span aria-hidden>·</span>
              <ChainTag label={CHAIN_SHORT[m.chainId] ?? String(m.chainId)} chainId={m.chainId} />
              <span>{chainLabel(m.chainId)}</span>
              <span aria-hidden>·</span>
              <span>
                Collateral <TokenLink t={m.collateral} />, borrow <TokenLink t={m.loan} />
              </span>
              {m.irmKind === 'adaptive-curve' ? (
                <Pill tone="muted">Adaptive curve rate model</Pill>
              ) : (
                <Pill tone="stale">Rate model not verified</Pill>
              )}
            </div>
          </div>
        </div>
        <a
          href={morphoMarketUrl(m.chainId, m.marketId)}
          target="_blank"
          rel="noopener noreferrer"
          className={`${BUTTON_SECONDARY} sm:ml-auto`}
        >
          Open on Morpho <ArrowUpRight size={15} />
        </a>
      </header>

      {m.small ? (
        <div className="rounded-2xl bg-tile px-5 py-3.5 text-[14px] text-muted">
          Under {usd(MARKET_FLOOR_USD)} supplied. On a market this small one deposit moves
          utilization to 100% and the rate model runs to meaningless APYs. The figures below are
          what the rate model gives, not a yield anyone earns at size.
        </div>
      ) : null}

      <Card className="p-4 sm:p-5 lg:p-7">
        <div className="grid grid-cols-2 gap-3 min-[1500px]:grid-cols-6 md:grid-cols-3">
          <MarketStat
            label="Supply APY"
            delay={0}
            value={fmtApy(m.supplyApy)}
            hint="Excl. incentives"
            title={`Excluding incentives. As of ${asOf}`}
          />
          <MarketStat
            label="Borrow APY"
            delay={80}
            value={fmtApy(m.borrowApy)}
            hint="Excl. incentives"
            title={`Excluding incentives. As of ${asOf}`}
          />
          <MarketStat
            label="Utilization"
            delay={160}
            value={
              m.utilization === null ? (
                '—'
              ) : (
                <span className="flex items-center gap-2.5">
                  <UtilizationRing value={m.utilization} size={32} target={TARGET_UTILIZATION} />
                  <RollNumber value={pct(m.utilization, 1)} delay={160} />
                </span>
              )
            }
            hint={`Target ${pct(TARGET_UTILIZATION, 0)}`}
            title={`Borrowed ÷ supplied. As of ${asOf}`}
          />
          <MarketStat label="LLTV" delay={240} value={pct(m.lltv, 1)} hint="Fixed at creation" />
          <MarketStat
            label="Available to borrow"
            delay={320}
            value={fmtMoney(m.liquidityUsd, available, m.loan.symbol)}
            hint={`${fmtAmount(available)} ${m.loan.symbol}`}
            title={`${amountTitle(m.liquidityUsd, available, m.loan.symbol)}. Supplied minus borrowed. As of ${m.liquidityUsd === null ? asOf : usdAsOf}`}
          />
          <MarketStat
            label="Total supplied"
            delay={400}
            value={fmtMoney(m.supplyUsd, m.supplyAssets, m.loan.symbol)}
            hint={`Borrowed ${fmtMoney(m.borrowUsd, m.borrowAssets, m.loan.symbol)}`}
            title={`${amountTitle(m.supplyUsd, m.supplyAssets, m.loan.symbol)} supplied, ${amountTitle(m.borrowUsd, m.borrowAssets, m.loan.symbol)} borrowed. As of ${m.supplyUsd === null ? asOf : usdAsOf}`}
          />
        </div>
        <p className="mt-4 text-[13px] leading-relaxed text-muted">
          <span className="text-ink">As of {utcStamp(data.snapshotAt)}</span>
          <span className={old ? 'text-stale' : undefined}>
            {' '}
            ({ageText(data.snapshotAt, now)}
            {old ? ', not refreshed since' : ''})
          </span>
          .{' '}
          {data.apiAt ? (
            <>
              Source: Morpho Blue and the rate model contract, read on-chain; USD prices from Morpho
              market data as of {utcStamp(data.apiAt)}
              {isOld(data.apiAt, now) ? (
                <span className="text-stale">
                  {' '}
                  ({ageText(data.apiAt, now)}, not refreshed since, so USD values miss any price
                  move after it)
                </span>
              ) : null}
              .
            </>
          ) : (
            'Source: Morpho market data.'
          )}{' '}
          Rates exclude incentives; Morpho shows any rewards on{' '}
          <a
            href={morphoMarketUrl(m.chainId, m.marketId)}
            target="_blank"
            rel="noopener noreferrer"
            className="text-ink underline decoration-s3 underline-offset-4 hover:decoration-ink"
          >
            its own market page
          </a>
          , and we do not track them.
        </p>
      </Card>

      <Card className="p-4 sm:p-5 lg:p-7">
        <CardHeader
          title="Rate curve"
          subtitle={`Borrow and supply APY at every utilization, from the market's rate model, as of ${asOf}.`}
        />
        <div className="mt-5">
          {samples ? (
            <RateCurve
              samples={samples.map((s) => ({
                u: s.utilization,
                borrow: s.borrowApy,
                supply: s.supplyApy,
              }))}
              target={TARGET_UTILIZATION}
              current={
                m.utilization !== null && m.borrowApy !== null && m.supplyApy !== null
                  ? { u: m.utilization, borrow: m.borrowApy, supply: m.supplyApy }
                  : null
              }
              history={points}
              historyNote={data.history ? data.history.window : null}
              label={`${m.collateral.symbol} / ${m.loan.symbol} rate curve`}
            />
          ) : (
            <p className="rounded-2xl bg-tile px-5 py-8 text-[14px] text-muted">
              {m.irmKind === 'none'
                ? 'This market has no rate model, so there is no curve.'
                : `The rate model ${shortAddress(m.irm)} is not one we have verified on-chain, so we do not draw a curve for it.`}
            </p>
          )}
        </div>

        {samples ? (
          <>
            <CurvePoints
              points={[0, 0.5, 0.8, TARGET_UTILIZATION, 0.95, 0.99, 1].flatMap((u) => {
                const s = at(u);
                return s ? [{ u, borrow: s.borrowApy, supply: s.supplyApy }] : [];
              })}
              target={TARGET_UTILIZATION}
            />
            <MethodNote
              summary="The curve keeps its shape; only its height moves over time."
              title="How the rate curve works"
              items={[
                {
                  label: 'Shape',
                  text: 'The rate is 4× the target-utilization rate at 100%, 2.5× at 95% and a quarter of it at 0%. Only its height moves, as the market adjusts the rate at target over time toward its own equilibrium.',
                },
                {
                  label: 'Ticks',
                  text: data.history
                    ? `The ticks along the bottom are the market's utilization at each hour of the last 7 days, snapshot of ${stamp(data.history.at)}.`
                    : 'No history snapshot yet, so no observed hours.',
                },
              ]}
            />
          </>
        ) : null}
      </Card>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_480px]">
        <Card className="p-4 sm:p-5 lg:p-7">
          <CardHeader
            title="Market parameters"
            subtitle="What was fixed when the market was created, and its state now"
          />
          <Facts
            m={m}
            asOf={asOf}
            apiAt={data.liquidityAt}
            apiOld={!!data.liquidityAt && isOld(data.liquidityAt, now)}
          />
        </Card>
        <LeveredYield m={m} asOf={asOf} />
      </div>

      <Lenders rows={lenders} fetchedAt={universe.morphoFetchedAt} />

      <div className="px-1 pt-4">
        <h2 className="text-[20px] font-medium tracking-[-0.02em] text-ink">Verify the data</h2>
        <p className="mt-1 text-[14px] text-muted">
          The price oracle behind this market, to check at the source.
        </p>
      </div>
      <MarketOracleCard o={oracles.get(marketKey(m.chainId, m.marketId))} />
    </div>
  );
}

/** Token symbol, linked to the product page when the token is one we track. */
function TokenLink({ t }: { t: MorphoMarket['collateral'] }) {
  return t.product ? (
    <Link
      href={`/vaults/${t.product.slug}`}
      className="underline decoration-s3 underline-offset-4 hover:decoration-ink"
    >
      {t.symbol}
    </Link>
  ) : (
    <>{t.symbol}</>
  );
}

function Lenders({
  rows,
  fetchedAt,
}: {
  rows: {
    v: Pick<VaultSummary, 'slug' | 'name' | 'curator' | 'provider'>;
    mv: { curator: { name: string }; asset: { symbol: string } };
    a: { share: number; supplyAssets: number };
  }[];
  fetchedAt: string | null;
}) {
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Morpho vaults lending into this market"
        subtitle="Vaults we track that hold a supply position here. Positions under 0.01 are left out."
      />
      {rows.length === 0 ? (
        <p className="mt-4 text-[14px] text-muted">
          None of the vaults we track currently supplies to this market.
        </p>
      ) : (
        <div className="@container mt-4">
          <table className="w-full text-[14px]">
            <thead>
              <tr className="border-y border-rule bg-wash text-left text-[13px] text-muted">
                <th className="py-2.5 pr-3 pl-3 font-medium whitespace-nowrap">Vault</th>
                <th className="hidden px-3 py-2.5 font-medium whitespace-nowrap @min-[560px]:table-cell">
                  Curator
                </th>
                <th
                  className="px-3 py-2.5 text-right font-medium whitespace-nowrap"
                  title="This position as a share of the vault's total assets"
                >
                  Share of vault
                </th>
                <th className="hidden py-2.5 pr-3 pl-3 text-right font-medium whitespace-nowrap @min-[440px]:table-cell">
                  Supplied
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ v, mv, a }) => (
                <tr key={v.slug} className="group border-b border-rule last:border-0 hover:bg-wash">
                  <td className="py-2.5 pr-3 pl-3 font-medium wrap-anywhere">
                    <span className="flex items-center gap-2">
                      <Avatar text={initials(v.name)} src={productLogo(v)} tone="soft" size={20} />
                      <Link href={`/vaults/${v.slug}`} className="hover:underline">
                        {v.name}
                      </Link>
                    </span>
                    <span className="block pl-7 text-[13px] font-normal text-muted @min-[560px]:hidden">
                      <Link
                        href={`/vaults?curator=${encodeURIComponent(mv.curator.name)}&all=1`}
                        className="hover:text-ink hover:underline"
                      >
                        {mv.curator.name}
                      </Link>
                      <span className="@min-[440px]:hidden">
                        {' · '}
                        {num(a.supplyAssets, a.supplyAssets < 100 ? 2 : 0)} {mv.asset.symbol}
                      </span>
                    </span>
                  </td>
                  <td className="hidden px-3 py-2.5 text-muted @min-[560px]:table-cell">
                    <span className="flex items-center gap-2">
                      <CuratorMark name={mv.curator.name} />
                      <Link
                        href={`/vaults?curator=${encodeURIComponent(mv.curator.name)}&all=1`}
                        className="hover:text-ink hover:underline"
                      >
                        {mv.curator.name}
                      </Link>
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap">
                    {pct(a.share, 1)}
                  </td>
                  <td className="hidden py-2.5 pr-3 pl-3 text-right font-mono whitespace-nowrap @min-[440px]:table-cell">
                    {num(a.supplyAssets, a.supplyAssets < 100 ? 2 : 0)} {mv.asset.symbol}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-[12px] text-faint">
        Source: Morpho vault data, hourly snapshot
        {fetchedAt ? ` of ${stamp(fetchedAt)}` : ''}. Share of vault is the position as a share of
        that vault&apos;s total assets.
      </p>
    </Card>
  );
}

function Facts({
  m,
  asOf,
  apiAt,
  apiOld,
}: {
  m: MorphoMarket;
  asOf: string;
  apiAt: string | null;
  apiOld: boolean;
}) {
  const explorer = EXPLORER[m.chainId];
  const addr = (a: string) => (
    <span className="inline-flex items-center gap-2">
      <Link
        href={`/address/${a}`}
        title={a}
        className="font-mono text-ink underline decoration-s3 underline-offset-4 hover:decoration-ink"
      >
        {shortAddress(a)}
      </Link>
      {explorer ? (
        <a
          href={`${explorer}${a}`}
          target="_blank"
          rel="noreferrer"
          aria-label="Open on the block explorer"
          className="inline-flex size-6 items-center justify-center text-muted hover:text-ink"
        >
          <ExternalLink size={12} />
        </a>
      ) : null}
    </span>
  );
  const fixed: Fact[] = [
    { k: 'LLTV', v: pct(m.lltv, 1) },
    { k: 'Oracle', v: addr(m.oracle) },
    {
      k: 'Rate model',
      v: m.irmKind === 'none' ? 'None' : addr(m.irm),
      note:
        m.irmKind === 'adaptive-curve'
          ? 'Verified: borrowRateView matches the adaptive curve'
          : 'Not verified, so no curve is drawn',
    },
    { k: 'Created', v: m.createdAt ? date(m.createdAt * 1000) : '—' },
  ];
  const live: Fact[] = [
    { k: 'Fee', v: pct(m.fee, 1) },
    {
      k: 'Rate at target',
      v:
        m.irmKind === 'adaptive-curve'
          ? `${fmtApy(m.borrowApyAtTarget)} at ${pct(TARGET_UTILIZATION, 0)}`
          : '—',
      note: `${(m.rateAtTarget * 1e18).toLocaleString('en-US', { maximumFractionDigits: 0 })} per second, 1e18 scale`,
    },
    {
      k: 'Interest last accrued',
      v: date(m.lastAccrualAt * 1000),
      note: `Totals projected to block ${m.indexedBlock.toLocaleString('en-US')}`,
    },
  ];
  // Reallocatable liquidity comes from Morpho market data, read on its own schedule: its own date.
  const exit = exitFacts(m, apiAt);
  return (
    <div className="@container mt-5 flex flex-col gap-6">
      <FactGroup title="Fixed at creation" facts={fixed} />
      <FactGroup title={`Current state, as of ${asOf}`} facts={apiAt ? live : [...live, ...exit]} />
      {apiAt ? (
        <FactGroup
          title={`Exit liquidity, as of ${utcStamp(apiAt)}${apiOld ? ', not refreshed since' : ''}`}
          stale={apiOld}
          facts={exit}
        />
      ) : null}
      {apiAt ? (
        <p className="text-[12px] leading-relaxed text-faint">
          Source: the fixed values are Morpho market data. The current state is read on-chain from
          Morpho Blue&rsquo;s market() and the rate model at block{' '}
          {m.indexedBlock.toLocaleString('en-US')}, with interest accrued to {asOf}. Reallocatable
          liquidity and borrow to target come from Morpho market data as of {utcStamp(apiAt)}.
        </p>
      ) : (
        <p className="text-[12px] leading-relaxed text-faint">
          Source: Morpho market data, its configuration for the fixed values and its current state
          and liquidity for the others. Totals are projected to block{' '}
          {m.indexedBlock.toLocaleString('en-US')}, the last block Morpho had indexed. The oracle
          card below is read on-chain at a later block, when this page was built, so its block
          number is higher.
        </p>
      )}
    </div>
  );
}

interface Fact {
  k: string;
  v: ReactNode;
  note?: string;
}

function FactGroup({
  title,
  facts,
  stale = false,
}: {
  title: string;
  facts: Fact[];
  stale?: boolean;
}) {
  return (
    <section>
      <h3 className={`text-[13px] ${stale ? 'text-stale' : 'text-muted'}`}>{title}</h3>
      <dl className="mt-2 grid grid-cols-1 gap-px overflow-hidden rounded-[14px] border border-rule bg-rule @min-[520px]:grid-cols-2">
        {facts.map((f) => (
          <div
            key={f.k}
            className="min-w-0 bg-surface px-4 py-3 @min-[520px]:[&:last-child:nth-child(odd)]:col-span-2"
          >
            <dt className="text-[12px] text-muted">{f.k}</dt>
            <dd className="mt-1 text-[15px] text-ink tabular-nums">{f.v}</dd>
            {f.note ? <dd className="mt-0.5 text-[12px] text-faint">{f.note}</dd> : null}
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Rates at fixed utilization points, read off the same curve. A strip on wide cards, a list on narrow. */
function CurvePoints({
  points,
  target,
}: {
  points: { u: number; borrow: number; supply: number }[];
  target: number;
}) {
  const label = (u: number) => (u === target ? 'Target' : u === 1 ? 'Full' : null);
  return (
    <div className="@container mt-6">
      <h3 className="text-[13px] text-muted">Rates read off the curve</h3>
      <div className="mt-2 overflow-hidden rounded-[14px] border border-rule">
        <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] text-[13px] @min-[640px]:hidden">
          <span className="bg-wash px-4 py-2 text-muted">Utilization</span>
          <span className="bg-wash px-4 py-2 text-right text-muted">Borrow</span>
          <span className="bg-wash px-4 py-2 text-right text-muted">Supply</span>
          {points.map((p) => (
            <div key={p.u} className="contents">
              <span className="border-t border-rule px-4 py-2 font-mono tabular-nums">
                {pct(p.u, 0)}
                {label(p.u) ? (
                  <span className="ml-2 font-sans text-faint">{label(p.u)}</span>
                ) : null}
              </span>
              <span className="border-t border-rule px-4 py-2 text-right font-mono tabular-nums">
                {fmtApy(p.borrow)}
              </span>
              <span className="border-t border-rule px-4 py-2 text-right font-mono text-accent tabular-nums">
                {fmtApy(p.supply)}
              </span>
            </div>
          ))}
        </div>
        <div
          className="hidden text-[13px] @min-[640px]:grid"
          style={{ gridTemplateColumns: `6rem repeat(${points.length}, minmax(0, 1fr))` }}
        >
          <span className="bg-wash px-4 py-2.5 text-muted">Utilization</span>
          {points.map((p) => (
            <span
              key={p.u}
              className={`px-3 py-2.5 text-right font-mono tabular-nums ${p.u === target ? 'bg-tile text-ink' : 'bg-wash text-muted'}`}
            >
              {pct(p.u, 0)}
              {label(p.u) ? (
                <span className="block font-sans text-[11px] text-faint">{label(p.u)}</span>
              ) : (
                <span className="block text-[11px]">&nbsp;</span>
              )}
            </span>
          ))}
          <span className="border-t border-rule px-4 py-2.5 text-muted">Borrow</span>
          {points.map((p) => (
            <span
              key={p.u}
              className={`border-t border-rule px-3 py-2.5 text-right font-mono tabular-nums ${p.u === target ? 'bg-wash' : ''}`}
            >
              {fmtApy(p.borrow)}
            </span>
          ))}
          <span className="border-t border-rule px-4 py-2.5 text-muted">Supply</span>
          {points.map((p) => (
            <span
              key={p.u}
              className={`border-t border-rule px-3 py-2.5 text-right font-mono text-accent tabular-nums ${p.u === target ? 'bg-wash' : ''}`}
            >
              {fmtApy(p.supply)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function exitFacts(m: MorphoMarket, apiAt: string | null): Fact[] {
  const e = m.exitLiquidity;
  const amt = (v: number | null) => {
    if (v === null) return '—';
    const usdV = m.loan.priceUsd === null ? null : v * m.loan.priceUsd;
    return `${fmtMoney(usdV, v, m.loan.symbol)} (${fmtAmount(v)} ${m.loan.symbol})`;
  };
  return [
    {
      k: 'Reallocatable liquidity',
      v: amt(e?.reallocatable ?? null),
      note: `What vault reallocations could move into this market for borrowers${apiAt ? '. Morpho market data, read on its own schedule' : ''}`,
    },
    {
      k: 'Borrow to reach target',
      v: amt(e?.borrowToTarget ?? null),
      note: `Extra borrowing that brings utilization to ${pct(TARGET_UTILIZATION, 0)}`,
    },
  ];
}

function LeveredYield({ m, asOf }: { m: MorphoMarket; asOf: string }) {
  const l = m.leverage;
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Leveraged yield"
        subtitle="Borrow the loan asset against the collateral and re-deposit, up to the LLTV"
      />
      <dl className="mt-4 grid grid-cols-[1fr_auto] gap-x-6 gap-y-2.5 text-[14px]">
        <dt className="text-muted">Max leverage, 1 ÷ (1 − LLTV)</dt>
        <dd className="text-right font-mono tabular-nums">{l.maxLeverage.toFixed(1)}×</dd>
        <dt className="text-muted">
          Collateral yield
          {l.collateralYield !== null && m.collateral.product ? (
            <>
              {' '}
              <Link
                href={`/vaults/${m.collateral.product.slug}`}
                className="text-ink underline decoration-s3 underline-offset-4 hover:decoration-ink"
              >
                ({m.collateral.product.name})
              </Link>
            </>
          ) : null}
        </dt>
        <dd className="text-right font-mono tabular-nums">
          {l.collateralYield === null ? '—' : pct(l.collateralYield)}
        </dd>
        <dt className="text-muted">Borrow APY</dt>
        <dd className="text-right font-mono tabular-nums">{fmtApy(m.borrowApy)}</dd>
        <dt className="border-t border-rule pt-2.5 font-medium text-ink">
          Net APY at max leverage
        </dt>
        <dd className="border-t border-rule pt-2.5 text-right font-mono font-medium text-ink tabular-nums">
          {l.netApyAtMax === null ? '—' : fmtApy(l.netApyAtMax)}
        </dd>
      </dl>
      {l.reason ? <p className="mt-3 text-[13px] text-muted">{l.reason}</p> : null}
      <p className="mt-4 text-[12px] leading-relaxed text-faint">
        Net APY = L × collateral yield − (L − 1) × borrow APY. Collateral yield is the
        product&rsquo;s headline net APY, the trailing figure on its product page, not a forecast.
        Borrow APY is the spot rate as of {asOf} and moves with utilization. At the LLTV a small
        price drop liquidates the position.
        {l.netApyAtMax !== null && !m.small ? (
          <>
            {' '}
            <Link
              href={`/leveraged-yield?q=${encodeURIComponent(m.collateral.symbol)}`}
              className="text-ink underline decoration-s3 underline-offset-4 hover:decoration-ink"
            >
              Loops on {m.collateral.symbol}
            </Link>{' '}
            at a leverage you pick, with the liquidation buffer and a 7-day average borrow rate.
          </>
        ) : null}
      </p>
    </Card>
  );
}
