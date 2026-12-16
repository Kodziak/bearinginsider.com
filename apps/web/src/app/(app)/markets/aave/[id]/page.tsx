import { RollNumber } from '@/components/roll-number';
import { ArrowUpRight, ChevronRight, ExternalLink } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { productSlugForToken } from '@/lib/morpho';
import { notFound } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { PointsCalculator } from '@/components/points-calculator';
import {
  bestEModeLtv,
  eModeLtvText,
  flagsOf,
  fmtApy,
  ageText,
  isOld,
  pointsLabel,
  POINTS_NOTE,
  reserveNotes,
  utcStamp,
} from '@/components/markets/format';
import { PLATFORM_SHORT, PlatformLabel, PlatformMark } from '@/components/markets/platform';
import { ListLink } from '@/components/list-return';
import { BUTTON_SECONDARY } from '@/components/page-header';
import { ReserveHistory } from '@/components/markets/reserve-history';
import { tydroStatus } from '@/components/markets/unified';
import { getTbill } from '@/lib/benchmarks';
import { ReserveUtilization } from '@/components/markets/reserve-table';
import { RateCurve } from '@/components/rate-curve';
import { AaveReserveSkeleton } from '@/components/skeletons/aave-reserve';
import { TokenMark } from '@/components/token-mark';
import { Card, CardHeader, ChainTag, Pill } from '@/components/ui';
import {
  aaveCurve,
  getAaveMarkets,
  getReserve,
  getReserveHistory,
  TYDRO_KEY,
  type AaveReserveRow,
} from '@/lib/aave';
import { getCompound } from '@/lib/compound';
import { getUniverse } from '@/lib/data';
import { CHAIN_SHORT, chainLabel, EXPLORER, num, pct, shortAddress, usd } from '@/lib/format';
import { pageMetadata } from '@/lib/seo';
import { getReserveSeo } from '@/lib/seo-data';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const s = await getReserveSeo(id).catch(() => null);
  if (!s) return { title: 'Reserve not found', robots: { index: false } };
  return pageMetadata({ path: `/markets/aave/${id}`, title: s.title, description: s.description });
}

export default function ReservePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="mx-auto max-w-[1600px]">
      <Suspense fallback={<AaveReserveSkeleton />}>
        <Reserve params={params} />
      </Suspense>
    </div>
  );
}

const MERKL_NOTE = 'Live Merkl campaign APR, a simple rate, not included in the APY';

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

function capRow(
  r: AaveReserveRow,
  cap: number | null,
  used: number,
  what: string,
): [string, ReactNode] {
  if (cap === null) return [`${what} cap`, 'None'];
  return [`${what} cap`, `${num(cap)} ${r.symbol} · ${pct(used / cap, 0)} used`];
}

async function Reserve({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [hit, u] = await Promise.all([getReserve(id), getUniverse()]);
  if (!hit) notFound();
  const { data, reserve: r } = hit;
  const [history, tbill, pools, compound] = await Promise.all([
    getReserveHistory(r.chainId, r.asset, r.marketKey),
    getTbill().catch(() => null),
    getAaveMarkets(),
    getCompound(),
  ]);
  // The T-bill is a USD benchmark: drawn only on a dollar stablecoin reserve.
  const usdReserve = /USD|DAI|GHO/i.test(r.symbol);
  const samples = r.small ? null : aaveCurve(r);
  const m = data.market;
  const flags = flagsOf(r);
  const productSlug = productSlugForToken(r.chainId, r.asset);
  const product = productSlug ? u.vaults.find((v) => v.slug === productSlug) : undefined;
  const notes = reserveNotes(r);
  const status = tydroStatus(r, flags);
  const blockAt = new Date(m.blockTimestamp * 1000).toISOString();
  const old = isOld(blockAt, u.now);
  const tydro = r.platform === 'tydro';
  // "Tydro", "Aave v3 Core", "SparkLend": the pool this reserve sits in, in running text.
  const venue = data.name;
  const venueHref = `/markets?venue=${r.platform}`;
  const appUrl = data.appUrl;
  // We store reserve history for Tydro only (aave_reserve_samples has no market column yet).
  const hasHistory = tydro || history.length > 0;
  const same = (a: string) => a.toLowerCase() === r.asset.toLowerCase();
  // What the data shows about this asset elsewhere on the site, each labelled by the relationship.
  const used: { key: string; href: string; name: string; relation: string }[] = [
    ...(product
      ? [
          {
            key: `p-${product.slug}`,
            href: `/vaults/${product.slug}`,
            name: product.name,
            relation: `This token is ${product.name}, a product we track`,
          },
        ]
      : []),
    ...u.vaults
      .filter(
        (v) =>
          v.earn &&
          v.slug !== product?.slug &&
          v.chains[0] === r.chainId &&
          same(v.earn.assetAddress),
      )
      .map((v) => ({
        key: `e-${v.slug}`,
        href: `/vaults/${v.slug}`,
        name: v.name,
        relation: `Deposits ${r.symbol} and earns through Tydro`,
      })),
    ...u.vaults
      .filter((v) => v.euler && v.euler.chainId === r.chainId && same(v.euler.asset.address))
      .toSorted((a, b) => (b.tvlUsd ?? 0) - (a.tvlUsd ?? 0))
      .slice(0, 8)
      .map((v) => ({
        key: `u-${v.slug}`,
        href: `/vaults/${v.slug}`,
        name: v.name,
        relation: `Euler lending vault for ${r.symbol}, a separate market for the same asset`,
      })),
    // The same asset in the other pools on this chain, and the Compound market lending it.
    ...pools
      .filter((p) => p.key !== data.key && p.market.chainId === r.chainId)
      .flatMap((p) => p.reserves.filter((x) => same(x.asset)).map((x) => ({ p, x })))
      .map(({ p, x }) => ({
        key: `a-${x.id}`,
        href: `/markets/aave/${x.id}`,
        name: `${x.symbol} on ${p.name}`,
        relation: `The same asset in another pool: ${usd(x.totalSuppliedUsd)} supplied`,
      })),
    ...(compound?.markets ?? [])
      .filter((c) => c.chainId === r.chainId && same(c.base.address))
      .map((c) => ({
        key: `c-${c.id}`,
        href: `/markets/compound/${c.id}`,
        name: `${c.base.symbol} on Compound v3`,
        relation: `Compound market lending the same asset`,
      })),
  ];

  return (
    <div className="flex flex-col gap-6">
      <nav className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-muted">
        <ListLink base="/markets" className="hover:text-ink">
          Markets
        </ListLink>
        <ChevronRight size={14} />
        <Link href={venueHref} className="inline-flex items-center gap-1.5 hover:text-ink">
          <PlatformMark platform={r.platform} />
          {tydro ? 'Tydro' : PLATFORM_SHORT[r.platform]}
        </Link>
        <ChevronRight size={14} />
        <span className="inline-flex items-center gap-1.5 text-ink">
          <TokenMark chain={r.chainId} address={r.asset} symbol={r.symbol} size={16} />
          {r.symbol}
        </span>
      </nav>

      <header className="flex flex-wrap items-center gap-x-5 gap-y-4">
        <div className="flex min-w-0 items-center gap-3 sm:gap-4">
          <span className="sm:hidden">
            <TokenMark chain={r.chainId} address={r.asset} symbol={r.symbol} size={36} />
          </span>
          <span className="hidden sm:block">
            <TokenMark chain={r.chainId} address={r.asset} symbol={r.symbol} size={48} />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              <h1 className="text-[26px] font-medium tracking-[-0.03em] sm:text-[34px]">
                {r.symbol} reserve
              </h1>
              <ChainTag label={CHAIN_SHORT[r.chainId] ?? String(r.chainId)} chainId={r.chainId} />
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px] text-muted sm:text-[16px]">
              <PlatformLabel platform={r.platform} className="text-ink" />
              {r.platform === 'aave' || data.key === 'tydro-euro' ? (
                <span className="text-ink">{data.name}</span>
              ) : null}
              <span>{chainLabel(r.chainId)}</span>
              {product ? (
                <Link
                  href={`/vaults/${product.slug}`}
                  className="text-ink underline decoration-s3 underline-offset-4 hover:decoration-ink"
                >
                  {product.name} product page
                </Link>
              ) : null}
              {status ? (
                <Pill
                  tone={status.tone === 'off' ? 'stale' : 'muted'}
                  title={notes.newBorrows ?? undefined}
                >
                  {status.label}
                </Pill>
              ) : null}
            </p>
          </div>
        </div>
        <a
          href={appUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={`${BUTTON_SECONDARY} sm:ml-auto`}
        >
          Open on {tydro ? 'Tydro' : PLATFORM_SHORT[r.platform]} <ArrowUpRight size={15} />
        </a>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
        {(
          [
            [
              'Supply APY',
              r.small ? '—' : fmtApy(r.supplyApy),
              <>
                What lenders earn, variable rate.{' '}
                {r.incentivesApr ? (
                  <span title={MERKL_NOTE}>
                    +{fmtApy(r.incentivesApr)} Merkl APR, not in the APY
                  </span>
                ) : r.supplyPoints.length ? (
                  <span title={POINTS_NOTE}>+ Merkl points, not in the APY</span>
                ) : data.incentivesRead ? (
                  'No live Merkl campaign'
                ) : (
                  'Incentives not read for this pool'
                )}
              </>,
            ],
            [
              'Borrow APY',
              r.small ? '—' : fmtApy(r.borrowApy),
              <>
                {status?.tone === 'off'
                  ? `${status.label}: what loans already open pay, variable rate. No new borrows at it.`
                  : 'What borrowers pay, variable rate.'}{' '}
                {r.incentivesBorrowApr ? (
                  <span title="Live Merkl campaign APR for borrowers">
                    +{fmtApy(r.incentivesBorrowApr)} Merkl APR, not in the APY
                  </span>
                ) : r.borrowPoints.length ? (
                  <span title={POINTS_NOTE}>+ Merkl points, not in the APY</span>
                ) : null}
              </>,
            ],
            [
              'Utilization',
              <div key="u" className="[&>span]:justify-start">
                <ReserveUtilization r={r} />
              </div>,
              'Bar marks the optimal utilization',
            ],
            ['Total supplied', usd(r.totalSuppliedUsd), `${num(r.totalSupplied, 0)} ${r.symbol}`],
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
          . Source: read on-chain from {data.name}&apos;s pool. Rates exclude incentives.
          {data.carried ? (
            <span className="text-stale">
              {' '}
              The latest read of this pool failed, so these figures are from this earlier block.
            </span>
          ) : null}
        </p>
      </div>
      {r.small ? (
        <p className="text-[13px] text-muted">
          Under {usd(10_000)} supplied: rates are not shown. On a few dollars one deposit moves
          utilization to its limit and the rate model gives APYs that mean nothing.
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="p-4 sm:p-5 lg:p-7">
          <CardHeader title="Supply and borrow" />
          <Rows
            rows={[
              [
                'Total supplied',
                `${num(r.totalSupplied, 2)} ${r.symbol} · ${usd(r.totalSuppliedUsd)}`,
              ],
              [
                'Total borrowed',
                `${num(r.totalBorrowed, 2)} ${r.symbol} · ${usd(r.totalBorrowedUsd)}`,
              ],
              ['Available liquidity', `${num(r.availableLiquidity, 2)} ${r.symbol}`],
              capRow(r, r.supplyCap, r.totalSupplied, 'Supply'),
              capRow(r, r.borrowCap, r.totalBorrowed, 'Borrow'),
              [
                'Oracle price',
                `$${r.priceUsd.toLocaleString('en-US', { maximumSignificantDigits: 6 })}`,
              ],
            ]}
          />
        </Card>
        <Card className="p-4 sm:p-5 lg:p-7">
          <CardHeader title="Risk parameters" subtitle="As stored in the pool configuration" />
          <Rows
            rows={[
              [
                'Loan to value (LTV)',
                r.ltv === 0 && bestEModeLtv(r)
                  ? `${pct(r.ltv, 2)} (${eModeLtvText(bestEModeLtv(r)!)})`
                  : r.ltv === 0
                    ? `${pct(r.ltv, 2)}, backs no new borrows`
                    : pct(r.ltv, 2),
              ],
              ['Liquidation threshold', pct(r.liquidationThreshold, 2)],
              ['Liquidation bonus', r.liquidationBonus ? pct(r.liquidationBonus, 2) : '—'],
              ['Reserve factor', pct(r.reserveFactor, 2)],
              ['Usable as collateral', r.usageAsCollateralEnabled ? 'Yes' : 'No'],
              [
                'Borrowing',
                r.borrowingEnabled
                  ? 'Enabled'
                  : r.eModes?.some((e) => e.borrowable)
                    ? 'Off in the base configuration, allowed in e-mode'
                    : notes.newBorrows
                      ? notes.newBorrows
                      : 'Disabled',
              ],
              [
                'Status',
                flags.filter((f) => ['Frozen', 'Paused', 'Inactive'].includes(f)).join(', ') ||
                  'Active',
              ],
            ]}
          />
        </Card>
      </div>

      {r.eModes?.length ? (
        <Card className="p-4 sm:p-5 lg:p-7">
          <CardHeader
            title="E-mode categories"
            subtitle={
              data.key === TYDRO_KEY
                ? 'Tydro sets the base LTV to 0 and enables collateral and borrowing per category, read on-chain from the Tydro pool'
                : `Categories that raise the LTV for correlated assets, read on-chain from the ${data.name} pool`
            }
          />
          <Rows
            rows={r.eModes.map((e) => [
              e.label,
              `${[e.collateral ? 'Collateral' : null, e.borrowable ? 'Borrowable' : null]
                .filter(Boolean)
                .join(
                  ' and ',
                )} · LTV ${pct(e.ltv, 0)} · liquidation ${pct(e.liquidationThreshold, 0)} · bonus ${pct(e.liquidationBonus, 1)}`,
            ])}
          />
          <p className="mt-4 text-[13px] text-muted">
            A user enters one category, then borrows a borrowable asset of it against collateral of
            it, up to the category LTV. Outside a category the base LTV above applies.
          </p>
        </Card>
      ) : null}

      <Card className="p-4 sm:p-5 lg:p-7">
        <CardHeader
          title="Rate model"
          subtitle="Variable borrow and supply APY at every utilization, from this reserve's rate model and reserve factor"
        />
        {samples && r.irm ? (
          <div className="mt-5">
            <RateCurve
              samples={samples}
              target={r.irm.optimalUsageRatio}
              targetName="Optimal"
              current={{ u: r.utilization, borrow: r.borrowApy, supply: r.supplyApy }}
              history={[]}
              historyNote={null}
              label={`${r.symbol} rate curve`}
            />
          </div>
        ) : null}
        {r.irm ? (
          <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-rule pt-4 text-[14px] sm:grid-cols-3 lg:grid-cols-5">
            {(
              [
                ['Optimal utilization', pct(r.irm.optimalUsageRatio, 1)],
                ['Base rate', pct(r.irm.baseVariableBorrowRate, 2)],
                ['Slope 1, up to optimal', pct(r.irm.variableRateSlope1, 2)],
                ['Slope 2, above optimal', pct(r.irm.variableRateSlope2, 2)],
                [
                  'Strategy contract',
                  <Addr key="a" chainId={r.chainId} address={r.irm.strategy} />,
                ],
              ] satisfies [string, ReactNode][]
            ).map(([k, v]) => (
              <div key={k} className="flex min-w-0 flex-col gap-1">
                <dt className="text-[12px] text-muted">{k}</dt>
                <dd className="font-mono text-ink tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="mt-4 text-[14px] text-muted">
            No rate strategy was readable for this reserve.
          </p>
        )}
        {r.irm && r.irm.variableRateSlope1 === 0 ? (
          <p className="mt-3 text-[13px] text-muted">
            The slope up to the optimal is 0%, so the borrow rate stays flat at{' '}
            {pct(r.irm.baseVariableBorrowRate, 2)} until utilization reaches{' '}
            {pct(r.irm.optimalUsageRatio, 0)}, then rises.
          </p>
        ) : null}
      </Card>

      {used.length ? (
        <Card className="p-4 sm:p-5 lg:p-7">
          <CardHeader
            title="Where this is used"
            subtitle={`Products and vaults we track that hold, deposit or lend ${r.symbol}`}
          />
          <ul className="mt-4 divide-y divide-rule text-[14px]">
            {used.map((x) => (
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
          <p className="mt-3 text-[13px] text-muted">
            More on the venue:{' '}
            <Link
              href={tydro ? '/providers/tydro' : venueHref}
              className="text-ink underline decoration-s3 underline-offset-4 hover:decoration-ink"
            >
              {tydro ? 'Tydro' : `${PLATFORM_SHORT[r.platform]} markets`}
            </Link>
            . Vaults that lend into {venue} on their own are not listed unless they appear here.
          </p>
        </Card>
      ) : (
        <p className="px-1 text-[13px] text-muted">
          None of the products we track is this token, deposits it through {venue}, or is a lending
          vault for it on {chainLabel(r.chainId)}. More on the venue:{' '}
          <Link
            href={tydro ? '/providers/tydro' : venueHref}
            className="text-ink underline decoration-s3 underline-offset-4 hover:decoration-ink"
          >
            {tydro ? 'Tydro' : `${PLATFORM_SHORT[r.platform]} markets`}
          </Link>
          .
        </p>
      )}

      {hasHistory ? (
        <Card className="p-4 sm:p-5 lg:p-7">
          <CardHeader
            title="History"
            subtitle="Samples of this reserve on-chain: daily early on, hourly since"
          />
          <div className="mt-5">
            <ReserveHistory
              points={history}
              optimal={r.irm?.optimalUsageRatio ?? null}
              hideApy={r.small}
              tbill={usdReserve && tbill ? tbill.apy : null}
              now={history.at(-1)?.t ?? u.now}
            />
          </div>
          <p className="mt-4 text-[13px] text-muted">
            Source: read on-chain from {venue}&apos;s pool at each sample. USD uses the pool&apos;s
            own oracle price at that time.
            {history.length ? ` Last sample ${utcStamp(history.at(-1)!.t)}.` : ''}
          </p>
        </Card>
      ) : (
        <p className="px-1 text-[13px] text-muted">
          History: we store samples of Tydro reserves only so far, so this page has the rates at the
          block above and no series.
        </p>
      )}

      {data.incentivesRead ? (
        <Card className="p-4 sm:p-5 lg:p-7">
          <CardHeader
            title="Incentives"
            subtitle="Reward campaigns on Merkl, not included in the APY"
          />
          <Rows
            rows={[
              ['Supplier APR', r.incentivesApr ? pct(r.incentivesApr, 2) : 'No live campaign'],
              [
                'Borrower APR',
                r.incentivesBorrowApr ? pct(r.incentivesBorrowApr, 2) : 'No live campaign',
              ],
              ['Supplier points', pointsLabel(r.supplyPoints) || 'No live campaign'],
              ['Borrower points', pointsLabel(r.borrowPoints) || 'No live campaign'],
            ]}
          />
          <p className="mt-3 text-[13px] text-muted">{POINTS_NOTE}</p>
          {r.supplyPoints.length || r.borrowPoints.length ? (
            <PointsCalculator
              rows={[
                ...r.supplyPoints.map((p) => ({ label: `Supplier ${p.name}, implied APY`, ...p })),
                ...r.borrowPoints.map((p) => ({
                  label: `Borrower ${p.name}, implied APR offset`,
                  ...p,
                })),
              ]}
            />
          ) : null}
          <p className="mt-3 text-[13px] text-muted">
            Source: Merkl API (api.merkl.xyz), live campaigns on {chainLabel(r.chainId)}. A reserve
            with no row there has none we can see; rewards outside Merkl are not tracked.
          </p>
        </Card>
      ) : (
        <p className="px-1 text-[13px] text-muted">
          Incentives: reward campaigns are not read for {data.name}, so any reward this reserve pays
          is not shown here and not in the APY.
        </p>
      )}

      <div className="px-1 pt-4">
        <h2 className="text-[20px] font-medium tracking-[-0.02em] text-ink">Verify the data</h2>
        <p className="mt-1 text-[14px] text-muted">
          The contracts and price feeds behind this page, to check at the source.
        </p>
      </div>
      <Card className="p-4 sm:p-5 lg:p-7">
        <CardHeader title="Contracts and oracle" subtitle={`On ${chainLabel(r.chainId)}`} />
        <Rows
          rows={[
            ['Underlying asset', <Addr key="1" chainId={r.chainId} address={r.asset} />],
            ['aToken (supply receipt)', <Addr key="2" chainId={r.chainId} address={r.aToken} />],
            [
              'Variable debt token',
              <Addr key="3" chainId={r.chainId} address={r.variableDebtToken} />,
            ],
            [
              'Oracle source (price feed)',
              <Addr key="4" chainId={r.chainId} address={r.oracleSource} />,
            ],
            ['Aave oracle', <Addr key="5" chainId={r.chainId} address={m.oracle} />],
            ['Pool', <Addr key="6" chainId={r.chainId} address={m.pool} />],
            ...(tydro
              ? []
              : ([
                  [
                    'Pool addresses provider',
                    <Addr key="7" chainId={r.chainId} address={m.addressesProvider} />,
                  ],
                ] satisfies [string, ReactNode][])),
          ]}
        />
        {data.sourceUrl ? (
          <p className="mt-3 text-[13px] text-muted">
            Pool addresses from the{' '}
            <a
              href={data.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="text-ink underline decoration-s3 underline-offset-4 hover:decoration-ink"
            >
              {r.platform === 'spark' ? 'Spark address registry' : 'Aave address book'}
            </a>
            , checked on-chain on {data.checkedAt}: the addresses provider returns this pool.
          </p>
        ) : null}
      </Card>

      <section className="text-[13px] leading-relaxed text-muted">
        <h2 className="text-[14px] font-medium text-ink">Sources and definitions</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            Everything above except incentives is read on-chain at block{' '}
            {m.blockNumber.toLocaleString('en-US')} ({utcStamp(blockAt)}) from {venue}&apos;s pool
            and its price oracle.
          </li>
          <li>
            APY is the pool’s annual rate compounded per second. It is the rate at the block, not an
            average.
          </li>
        </ul>
      </section>
    </div>
  );
}
