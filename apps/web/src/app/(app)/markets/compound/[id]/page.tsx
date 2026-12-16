import { RollNumber } from '@/components/roll-number';
import { ArrowUpRight, ChevronRight, ExternalLink } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { ageText, fmtApy, isOld, utcStamp } from '@/components/markets/format';
import { PlatformLabel, PlatformMark } from '@/components/markets/platform';
import { cometStatus } from '@/components/markets/unified';
import { ListLink } from '@/components/list-return';
import { BUTTON_SECONDARY } from '@/components/page-header';
import { RateCurve } from '@/components/rate-curve';
import { CometSkeleton } from '@/components/markets/comet-skeleton';
import { TokenMark } from '@/components/token-mark';
import { Card, CardHeader, ChainTag, Pill } from '@/components/ui';
import { getAaveMarkets } from '@/lib/aave';
import { cometCurve, getComet, type CometRow } from '@/lib/compound';
import { getUniverse } from '@/lib/data';
import { CHAIN_SHORT, chainLabel, EXPLORER, num, pct, shortAddress, usd } from '@/lib/format';
import { productSlugForToken } from '@/lib/morpho';
import { fit, pageMetadata } from '@/lib/seo';

/** Compound's app, per chain: the market list there (we have verified no per-market deep link). */
const APP_URL = 'https://app.compound.finance';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const hit = await getComet(id).catch(() => null);
  if (!hit) return { title: 'Market not found', robots: { index: false } };
  const m = hit.market;
  const chain = chainLabel(m.chainId);
  return pageMetadata({
    path: `/markets/compound/${id}`,
    title: fit(
      [
        `${m.label} on Compound v3 (${chain}): supply and borrow rates`,
        `${m.label} on Compound v3 (${chain}): lending rates`,
      ],
      61,
    ),
    description: `${m.base.symbol} market on Compound v3 on ${chain}, read on-chain. Supply APY ${pct(m.supplyApy)}, borrow APY ${pct(m.borrowApy)}${m.totalSuppliedUsd ? `, ${usd(m.totalSuppliedUsd)} supplied` : ''}. Collateral factors, caps and rate model.`,
  });
}

export default function CometPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="mx-auto max-w-[1600px]">
      <Suspense fallback={<CometSkeleton />}>
        <Comet params={params} />
      </Suspense>
    </div>
  );
}

function Addr({ chainId, address }: { chainId: number; address: string }) {
  const base = EXPLORER[chainId];
  return (
    <span className="inline-flex items-center gap-2">
      <Link
        href={`/address/${address}`}
        title={address}
        className="font-mono text-[13px] text-ink underline decoration-s3 underline-offset-4 hover:decoration-ink"
      >
        {shortAddress(address)}
      </Link>
      {base ? (
        <a
          href={`${base}${address}`}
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
}

function Rows({ rows }: { rows: [label: ReactNode, value: ReactNode][] }) {
  return (
    <dl className="mt-4 divide-y divide-rule text-[14px]">
      {rows.map(([k, v], i) => (
        <div
          key={i}
          className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6"
        >
          <dt className="text-muted">{k}</dt>
          <dd className="font-mono break-words tabular-nums sm:text-right">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const amount = (v: number, symbol: string, usdValue: number | null) =>
  `${num(v, 2)} ${symbol}${usdValue === null ? '' : ` · ${usd(usdValue)}`}`;

function Collateral({ m }: { m: CometRow }) {
  const rows = m.collaterals.toSorted(
    (a, b) => (b.totalSuppliedUsd ?? 0) - (a.totalSuppliedUsd ?? 0),
  );
  return (
    <ul className="mt-4 divide-y divide-rule text-[14px]">
      {rows.map((c) => {
        const slug = productSlugForToken(m.chainId, c.asset);
        const closed = c.supplyCap === 0;
        const used = c.supplyCap > 0 ? c.totalSupplied / c.supplyCap : null;
        return (
          <li key={c.asset} className="flex flex-col gap-1 py-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-2 font-medium text-ink">
                <TokenMark chain={m.chainId} address={c.asset} symbol={c.symbol} size={16} />
                {slug ? (
                  <Link
                    href={`/vaults/${slug}`}
                    className="underline decoration-s3 underline-offset-4 hover:decoration-ink"
                  >
                    {c.symbol}
                  </Link>
                ) : (
                  <Link
                    href={`/address/${c.asset}`}
                    className="underline decoration-s3 underline-offset-4 hover:decoration-ink"
                  >
                    {c.symbol}
                  </Link>
                )}
              </span>
              {closed ? (
                <Pill tone="stale" title="Supply cap 0: the market takes no new supply of it">
                  No new supply
                </Pill>
              ) : null}
              {c.borrowCollateralFactor === 0 ? (
                <Pill tone="muted" title="Borrow collateral factor 0: it backs no new borrows">
                  Backs no new borrows
                </Pill>
              ) : null}
              <span className="font-mono text-muted tabular-nums sm:ml-auto">
                {amount(c.totalSupplied, c.symbol, c.totalSuppliedUsd)} posted
              </span>
            </div>
            <p className="font-mono text-[13px] text-muted tabular-nums">
              Borrow {pct(c.borrowCollateralFactor, 0)} · liquidation{' '}
              {pct(c.liquidateCollateralFactor, 0)} · penalty {pct(c.liquidationPenalty, 1)} · cap{' '}
              {closed
                ? '0'
                : `${num(c.supplyCap, 0)} ${c.symbol}${used === null ? '' : ` (${pct(used, 0)} used)`}`}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

async function Comet({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [hit, u, pools] = await Promise.all([getComet(id), getUniverse(), getAaveMarkets()]);
  if (!hit) notFound();
  const { market: m } = hit;
  const sym = m.base.symbol;
  const blockAt = new Date(m.blockTimestamp * 1000).toISOString();
  const old = isOld(blockAt, u.now);
  const status = cometStatus(m);
  const samples = m.small ? null : cometCurve(m);
  const same = (a: string) => a.toLowerCase() === m.base.address.toLowerCase();
  // The same base asset in the Aave style pools on this chain, and tracked collateral products.
  const related = [
    ...pools
      .filter((p) => p.market.chainId === m.chainId)
      .flatMap((p) => p.reserves.filter((r) => same(r.asset)).map((r) => ({ p, r })))
      .map(({ p, r }) => ({
        key: `a-${r.id}`,
        href: `/markets/aave/${r.id}`,
        name: `${r.symbol} on ${p.name}`,
        relation: `The same asset in an Aave v3 style pool: ${usd(r.totalSuppliedUsd)} supplied`,
      })),
    ...m.collaterals.flatMap((c) => {
      const slug = productSlugForToken(m.chainId, c.asset);
      const v = slug ? u.vaults.find((x) => x.slug === slug) : undefined;
      return v
        ? [
            {
              key: `p-${v.slug}`,
              href: `/vaults/${v.slug}`,
              name: v.name,
              relation: `A product we track, accepted here as collateral`,
            },
          ]
        : [];
    }),
  ];
  const pausedList = m.paused
    ? (Object.entries(m.paused) as [string, boolean][]).filter(([, v]) => v).map(([k]) => k)
    : null;

  return (
    <div className="flex flex-col gap-6">
      <nav className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-muted">
        <ListLink base="/markets" className="hover:text-ink">
          Markets
        </ListLink>
        <ChevronRight size={14} />
        <Link
          href="/markets?venue=compound"
          className="inline-flex items-center gap-1.5 hover:text-ink"
        >
          <PlatformMark platform="compound" />
          Compound
        </Link>
        <ChevronRight size={14} />
        <span className="inline-flex items-center gap-1.5 text-ink">
          <TokenMark chain={m.chainId} address={m.base.address} symbol={sym} size={16} />
          {sym}
        </span>
      </nav>

      <header className="flex flex-wrap items-center gap-x-5 gap-y-4">
        <div className="flex min-w-0 items-center gap-3 sm:gap-4">
          <span className="sm:hidden">
            <TokenMark chain={m.chainId} address={m.base.address} symbol={sym} size={36} />
          </span>
          <span className="hidden sm:block">
            <TokenMark chain={m.chainId} address={m.base.address} symbol={sym} size={48} />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              <h1 className="text-[26px] font-medium tracking-[-0.03em] sm:text-[34px]">
                {m.label} market
              </h1>
              <ChainTag label={CHAIN_SHORT[m.chainId] ?? String(m.chainId)} chainId={m.chainId} />
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px] text-muted sm:text-[16px]">
              <PlatformLabel platform="compound" className="text-ink" />
              <span>
                {m.name} ({m.symbol})
              </span>
              <span>{chainLabel(m.chainId)}</span>
              {status ? <Pill tone="stale">{status.label}</Pill> : null}
            </p>
          </div>
        </div>
        <a
          href={APP_URL}
          target="_blank"
          rel="noopener noreferrer"
          className={`${BUTTON_SECONDARY} sm:ml-auto`}
        >
          Open on Compound <ArrowUpRight size={15} />
        </a>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
        {(
          [
            [
              'Supply APY',
              m.small ? '—' : fmtApy(m.supplyApy),
              `What lenders earn, variable. Compound shows it as ${pct(m.supplyApr, 2)} APR. COMP rewards not read.`,
            ],
            [
              'Borrow APY',
              m.small ? '—' : fmtApy(m.borrowApy),
              `What borrowers pay, variable. Compound shows it as ${pct(m.borrowApr, 2)} APR.`,
            ],
            [
              'Utilization',
              pct(m.utilization, 1),
              m.irm ? `Borrow rate kink at ${pct(m.irm.borrowKink, 0)}` : 'Borrowed over supplied',
            ],
            [
              'Total supplied',
              m.totalSuppliedUsd === null ? `${num(m.totalSupplied, 0)}` : usd(m.totalSuppliedUsd),
              `${num(m.totalSupplied, 0)} ${sym} lent; collateral not counted`,
            ],
          ] satisfies [string, ReactNode, ReactNode][]
        ).map(([label, value, hint], i) => (
          <Card key={label} className="min-w-0 p-4 sm:p-5 lg:p-6">
            <div className="text-[14px] text-muted">{label}</div>
            <div className="mt-3 text-[26px] leading-none font-medium tracking-[-0.02em] tabular-nums sm:text-[30px] xl:text-[34px]">
              {typeof value === 'string' && /\d/.test(value) ? (
                <RollNumber value={value} delay={i * 80} />
              ) : (
                value
              )}
            </div>
            <div className="mt-3 text-[13px] text-muted">{hint}</div>
          </Card>
        ))}
      </div>
      <div className="flex flex-col gap-1.5 text-[13px] leading-relaxed text-muted">
        <p>
          <span className="text-ink">
            As of {utcStamp(blockAt)}, block {m.blockNumber.toLocaleString('en-US')}
          </span>
          <span className={old ? 'text-stale' : undefined}>
            {' '}
            ({ageText(blockAt, u.now)}
            {old ? ', not refreshed since' : ''})
          </span>
          . Source: read on-chain from the Comet contract. Rates exclude COMP rewards.
          {m.carried ? (
            <span className="text-stale">
              {' '}
              The latest read of this market failed, so these figures are from this earlier block.
            </span>
          ) : null}
        </p>
      </div>
      {m.small ? (
        <p className="text-[13px] text-muted">
          Under {usd(10_000)} supplied: rates are not shown. On a few dollars one deposit moves
          utilization to its limit and the rate model gives APYs that mean nothing.
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="p-4 sm:p-5 lg:p-7">
          <CardHeader title="Supply and borrow" subtitle={`In ${sym}, the market's base asset`} />
          <Rows
            rows={[
              ['Total supplied', amount(m.totalSupplied, sym, m.totalSuppliedUsd)],
              ['Total borrowed', amount(m.totalBorrowed, sym, m.totalBorrowedUsd)],
              ['Available liquidity', amount(m.availableLiquidity, sym, m.liquidityUsd)],
              [
                'Smallest borrow',
                // Tiny on some markets (0.000001 WETH on Arbitrum): significant digits, not two decimals.
                `${m.baseBorrowMin.toLocaleString('en-US', { maximumSignificantDigits: 4 })} ${sym}`,
              ],
              [
                'Collateral posted',
                `${usd(m.collateralUsd)} over ${m.collaterals.length} assets, not lent`,
              ],
              [
                'USD price',
                m.base.priceUsd === null
                  ? 'None'
                  : `$${m.base.priceUsd.toLocaleString('en-US', { maximumSignificantDigits: 6 })}`,
              ],
            ]}
          />
          <p className="mt-3 text-[13px] text-muted">USD price from {m.base.priceSource}.</p>
        </Card>
        <Card className="p-4 sm:p-5 lg:p-7">
          <CardHeader title="Market parameters" subtitle="As stored in the Comet configuration" />
          <Rows
            rows={[
              [
                'Highest borrow collateral factor',
                m.openCollateral.length
                  ? pct(Math.max(...m.openCollateral.map((c) => c.borrowCollateralFactor)), 0)
                  : '—',
              ],
              [
                'Collateral open to new borrows',
                `${m.openCollateral.length} of ${m.collaterals.length}`,
              ],
              ['Protocol reserves', m.reserves === null ? '—' : `${num(m.reserves, 2)} ${sym}`],
              [
                'Target reserves',
                m.targetReserves === null ? '—' : `${num(m.targetReserves, 0)} ${sym}`,
              ],
              [
                'Status',
                pausedList === null
                  ? 'Not readable'
                  : pausedList.length
                    ? `Paused: ${pausedList.join(', ')}`
                    : 'Nothing paused',
              ],
            ]}
          />
        </Card>
      </div>

      <Card className="p-4 sm:p-5 lg:p-7">
        <CardHeader
          title="Collateral"
          subtitle="Each asset borrowers can post: borrow and liquidation collateral factors, liquidation penalty and supply cap"
        />
        <Collateral m={m} />
        <p className="mt-3 text-[13px] text-muted">
          A borrower can borrow up to the borrow factor of the collateral&rsquo;s value; past the
          liquidation factor the position can be absorbed, losing the penalty. Collateral earns no
          interest and is not lent out. A cap of 0 takes no new supply.
        </p>
      </Card>

      <Card className="p-4 sm:p-5 lg:p-7">
        <CardHeader
          title="Rate model"
          subtitle="Supply and borrow APY at every utilization, from the Comet's two kinked curves"
        />
        {samples && m.irm ? (
          <div className="mt-5">
            <RateCurve
              samples={samples}
              target={m.irm.borrowKink}
              targetName="Kink"
              current={{ u: m.utilization, borrow: m.borrowApy, supply: m.supplyApy }}
              history={[]}
              historyNote={null}
              label={`${sym} rate curve`}
            />
          </div>
        ) : null}
        {m.irm ? (
          <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-rule pt-4 text-[14px] sm:grid-cols-4">
            {(
              [
                ['Borrow kink', pct(m.irm.borrowKink, 1)],
                ['Borrow base', pct(m.irm.borrowBase, 2)],
                ['Borrow slope, to kink', pct(m.irm.borrowSlopeLow, 2)],
                ['Borrow slope, above', pct(m.irm.borrowSlopeHigh, 2)],
                ['Supply kink', pct(m.irm.supplyKink, 1)],
                ['Supply base', pct(m.irm.supplyBase, 2)],
                ['Supply slope, to kink', pct(m.irm.supplySlopeLow, 2)],
                ['Supply slope, above', pct(m.irm.supplySlopeHigh, 2)],
              ] satisfies [string, ReactNode][]
            ).map(([k, v]) => (
              <div key={k} className="flex min-w-0 flex-col gap-1">
                <dt className="text-[12px] text-muted">{k}</dt>
                <dd className="font-mono text-ink tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="mt-4 text-[14px] text-muted">The rate model was not readable.</p>
        )}
        <p className="mt-3 text-[13px] text-muted">
          Slopes and bases are yearly simple rates (APR); the chart compounds them per second like
          the headline APYs.
        </p>
      </Card>

      {related.length ? (
        <Card className="p-4 sm:p-5 lg:p-7">
          <CardHeader
            title="Related markets and products"
            subtitle={`Where ${sym} is lent elsewhere, and tracked products this market accepts`}
          />
          <ul className="mt-4 divide-y divide-rule text-[14px]">
            {related.map((x) => (
              <li
                key={x.key}
                className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6"
              >
                <Link
                  href={x.href}
                  className="font-medium text-ink underline decoration-s3 underline-offset-4 hover:decoration-ink"
                >
                  {x.name}
                </Link>
                <span className="text-muted sm:text-right">{x.relation}</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      <p className="px-1 text-[13px] text-muted">
        History: we store no samples of Compound markets yet, so this page has the rates at the
        block above and no series. Incentives: COMP rewards are not read. More:{' '}
        <Link
          href="/markets?venue=compound"
          className="text-ink underline decoration-s3 underline-offset-4 hover:decoration-ink"
        >
          all Compound v3 markets
        </Link>
        .
      </p>

      <div className="px-1 pt-4">
        <h2 className="text-[20px] font-medium tracking-[-0.02em] text-ink">Verify the data</h2>
        <p className="mt-1 text-[14px] text-muted">
          The contracts and price feeds behind this page, to check at the source.
        </p>
      </div>
      <Card className="p-4 sm:p-5 lg:p-7">
        <CardHeader title="Contracts and price feeds" subtitle={`On ${chainLabel(m.chainId)}`} />
        <Rows
          rows={[
            ['Comet (market)', <Addr key="1" chainId={m.chainId} address={m.comet} />],
            ['Base asset', <Addr key="2" chainId={m.chainId} address={m.base.address} />],
            ['Base price feed', <Addr key="3" chainId={m.chainId} address={m.base.priceFeed} />],
          ]}
        />
        <p className="mt-3 text-[13px] text-muted">
          Comet address from{' '}
          <a
            href={m.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="text-ink underline decoration-s3 underline-offset-4 hover:decoration-ink"
          >
            Compound&rsquo;s deployment file
          </a>
          , checked on-chain on {m.checkedAt}: baseToken(), symbol() and decimals() match.
        </p>
      </Card>

      <section className="text-[13px] leading-relaxed text-muted">
        <h2 className="text-[14px] font-medium text-ink">Sources and definitions</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            Everything above is read on-chain at block {m.blockNumber.toLocaleString('en-US')} (
            {utcStamp(blockAt)}) from the Comet contract and its price feeds.
          </li>
          <li>
            Compound&rsquo;s app states APR. The APY here is the same per-second rate compounded per
            second, the conversion used for every lending market on this site. It is the rate at the
            block, not an average.
          </li>
        </ul>
      </section>
    </div>
  );
}
