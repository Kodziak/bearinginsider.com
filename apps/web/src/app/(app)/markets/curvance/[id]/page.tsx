import { ChevronRight, ExternalLink } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { CurvanceSkeleton } from '@/components/markets/curvance-skeleton';
import { ageText, fmtApy, isOld, utcStamp } from '@/components/markets/format';
import { PlatformLabel, PlatformMark } from '@/components/markets/platform';
import { curvanceStateNote, curvanceStatus } from '@/components/markets/unified';
import { ListLink } from '@/components/list-return';
import { TokenMark } from '@/components/token-mark';
import { Card, CardHeader, ChainTag, Pill } from '@/components/ui';
import { getAaveMarkets } from '@/lib/aave';
import { CURVANCE_ADDRESS_SOURCE } from '@bearing/core';
import { getCurvanceRow, marketMatured } from '@/lib/curvance';
import { getUniverse } from '@/lib/data';
import { CHAIN_SHORT, chainLabel, EXPLORER, num, pct, shortAddress, usd } from '@/lib/format';
import { productSlugForToken } from '@/lib/morpho';
import { fit, pageMetadata } from '@/lib/seo';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const hit = await getCurvanceRow(id).catch(() => null);
  if (!hit) return { title: 'Market not found', robots: { index: false } };
  const r = hit.row;
  const chain = chainLabel(r.chainId);
  const rates = !r.small && r.state !== 'paused' && r.state !== 'matured';
  return pageMetadata({
    path: `/markets/curvance/${id}`,
    title: fit(
      [
        `${r.label} on Curvance (${chain}): supply and borrow rates`,
        `${r.label} on Curvance (${chain}): lending rates`,
      ],
      61,
    ),
    description: `${r.token.asset.symbol} market on Curvance on ${chain}, borrowed against ${r.collateral.asset.symbol}, read on-chain.${rates ? ` Supply APY ${pct(r.token.supplyApy)}, borrow APY ${pct(r.token.borrowApy)}` : ' Rates not shown'}${r.suppliedUsd ? `, ${usd(r.suppliedUsd)} supplied` : ''}. Collateral limits, liquidation and contracts.`,
  });
}

export default function CurvancePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="mx-auto max-w-[1600px]">
      <Suspense fallback={<CurvanceSkeleton />}>
        <Curvance params={params} />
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

const day = (unix: number) => new Date(unix * 1000).toISOString().slice(0, 10);
const link = 'text-ink underline decoration-s3 underline-offset-4 hover:decoration-ink';

async function Curvance({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [hit, u, pools] = await Promise.all([getCurvanceRow(id), getUniverse(), getAaveMarkets()]);
  if (!hit) notFound();
  const { data, row: r } = hit;
  const t = r.token;
  const c = r.collateral;
  const m = r.market;
  const sym = t.asset.symbol;
  const blockAt = new Date(data.blockTimestamp * 1000).toISOString();
  const old = isOld(blockAt, u.now);
  const status = curvanceStatus(r);
  const note = curvanceStateNote(r);
  const showRates = !r.small && r.state !== 'paused' && r.state !== 'matured';
  const same = (a: string) => a.toLowerCase() === t.asset.address.toLowerCase();
  const matured = marketMatured(m, u.now);
  // The other lend token of this market (five markets lend both sides), if any.
  const otherLend = c.role === 'lend' ? data.rows.find((x) => x.token === c) : undefined;
  const siblings = data.rows.filter(
    (x) => x.id !== r.id && x.token.asset.address.toLowerCase() === t.asset.address.toLowerCase(),
  );
  const storedStale = t.storedRateEnd * 1000 < data.blockTimestamp * 1000 - 6 * 3_600_000;
  const slugOf = (address: string) => productSlugForToken(r.chainId, address);
  const related = [
    ...siblings.slice(0, 6).map((x) => ({
      key: `s-${x.id}`,
      href: `/markets/curvance/${x.id}`,
      name: `${x.label} on Curvance`,
      relation: `The same asset lent against other collateral: ${x.suppliedUsd === null ? 'no USD price' : `${usd(x.suppliedUsd)} supplied`}`,
    })),
    ...(otherLend
      ? [
          {
            key: `o-${otherLend.id}`,
            href: `/markets/curvance/${otherLend.id}`,
            name: `${otherLend.label} on Curvance`,
            relation: `The collateral token of this market is also lent out here: ${otherLend.suppliedUsd === null ? 'no USD price' : `${usd(otherLend.suppliedUsd)} supplied`}`,
          },
        ]
      : []),
    ...t.vaultHeld.flatMap((v) => {
      const slug = slugOf(v.vault);
      return slug
        ? [
            {
              key: `v-${slug}`,
              href: `/vaults/${slug}`,
              name: u.vaults.find((x) => x.slug === slug)?.name ?? 'Curvance Earn vault',
              relation: `Earn vault holding ${num(v.assets, 0)} ${sym} in this market, already in supplied`,
            },
          ]
        : [];
    }),
    ...pools
      .filter((p) => p.market.chainId === r.chainId)
      .flatMap((p) => p.reserves.filter((x) => same(x.asset)).map((x) => ({ p, x })))
      .map(({ p, x }) => ({
        key: `a-${x.id}`,
        href: `/markets/aave/${x.id}`,
        name: `${x.symbol} on ${p.name}`,
        relation: `The same asset in an Aave v3 style pool: ${usd(x.totalSuppliedUsd)} supplied`,
      })),
    ...[t.asset.address, c.asset.address].flatMap((a) => {
      const slug = slugOf(a);
      const v = slug ? u.vaults.find((x) => x.slug === slug) : undefined;
      return v
        ? [
            {
              key: `p-${v.slug}`,
              href: `/vaults/${v.slug}`,
              name: v.name,
              relation: 'A product we track, used in this market',
            },
          ]
        : [];
    }),
    {
      key: 'prov',
      href: '/providers/curvance',
      name: 'Curvance',
      relation: 'Provider page: audits, incidents, changes and its Earn vault',
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <nav className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-muted">
        <ListLink base="/markets" className="hover:text-ink">
          Markets
        </ListLink>
        <ChevronRight size={14} />
        <Link
          href="/markets?venue=curvance"
          className="inline-flex items-center gap-1.5 hover:text-ink"
        >
          <PlatformMark platform="curvance" />
          Curvance
        </Link>
        <ChevronRight size={14} />
        <span className="inline-flex items-center gap-1.5 text-ink">
          <TokenMark chain={r.chainId} address={t.asset.address} symbol={sym} size={16} />
          {r.label}
        </span>
      </nav>

      <header className="flex flex-wrap items-center gap-x-5 gap-y-4">
        <div className="flex min-w-0 items-center gap-3 sm:gap-4">
          <span className="sm:hidden">
            <TokenMark chain={r.chainId} address={t.asset.address} symbol={sym} size={36} />
          </span>
          <span className="hidden sm:block">
            <TokenMark chain={r.chainId} address={t.asset.address} symbol={sym} size={48} />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              <h1 className="text-[26px] font-medium tracking-[-0.03em] sm:text-[34px]">
                {r.label} market
              </h1>
              <ChainTag label={CHAIN_SHORT[r.chainId] ?? String(r.chainId)} chainId={r.chainId} />
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px] text-muted sm:text-[16px]">
              <PlatformLabel platform="curvance" className="text-ink" />
              <span>
                Lend {sym}, borrowed against {c.asset.symbol}
              </span>
              <span>{chainLabel(r.chainId)}</span>
              {status ? <Pill tone="stale">{status.label}</Pill> : null}
            </p>
          </div>
        </div>
      </header>

      {note ? (
        <Card className="p-4 text-[14px] sm:p-5 lg:p-6">
          <p className="text-ink">{note}</p>
          {r.state === 'paused' ? (
            <p className="mt-2 text-[13px] text-muted">
              This market is not in the supplied totals on the lists and is not offered in routes or
              leveraged yield. We read the pause flags from the market manager; the incident is on
              the{' '}
              <Link href="/providers/curvance" className={link}>
                Curvance provider page
              </Link>
              . We do not state whether the market has bad debt.
            </p>
          ) : null}
        </Card>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
        {(
          [
            [
              'Supply APY',
              showRates ? fmtApy(t.supplyApy) : '—',
              showRates
                ? `What lenders earn now, variable. The same rate is ${pct(t.supplyApr, 2)} APR. Incentives not read.`
                : r.small
                  ? `Under ${usd(10_000)} supplied: rates are not shown.`
                  : 'Not offered while the market is closed.',
            ],
            [
              'Borrow APY',
              showRates ? fmtApy(t.borrowApy) : '—',
              showRates
                ? `What borrowers pay now, variable. The same rate is ${pct(t.borrowApr, 2)} APR.`
                : 'Not shown while the market is closed or small.',
            ],
            [
              'Utilization',
              t.utilization === null ? '—' : pct(t.utilization, 1),
              'Borrowed over deposited, as the rate model counts it',
            ],
            [
              'Total supplied',
              r.suppliedUsd === null ? num(t.totalAssets, 0) : usd(r.suppliedUsd),
              `${num(t.totalAssets, 0)} ${sym} deposited, including what is lent out`,
            ],
          ] satisfies [string, ReactNode, ReactNode][]
        ).map(([label, value, hint]) => (
          <Card key={label} className="min-w-0 p-4 sm:p-5 lg:p-6">
            <div className="text-[14px] text-muted">{label}</div>
            <div className="mt-3 text-[26px] leading-none font-medium tracking-[-0.02em] tabular-nums sm:text-[30px] xl:text-[34px]">
              {value}
            </div>
            <div className="mt-3 text-[13px] text-muted">{hint}</div>
          </Card>
        ))}
      </div>
      <p className="text-[13px] leading-relaxed text-muted">
        <span className="text-ink">
          As of {utcStamp(blockAt)}, block {data.blockNumber.toLocaleString('en-US')}
        </span>
        <span className={old ? 'text-stale' : undefined}>
          {' '}
          ({ageText(blockAt, u.now)}
          {old ? ', not refreshed since' : ''})
        </span>
        . Source: read on-chain from Curvance&rsquo;s market manager and cToken contracts. Rates are
        the rate model&rsquo;s rate now, without incentives.
        {r.carried ? (
          <span className="text-stale">
            {' '}
            The latest read of this market failed, so these figures are from this earlier block.
          </span>
        ) : null}
      </p>
      {r.small ? (
        <p className="text-[13px] text-muted">
          Under {usd(10_000)} supplied: rates are not shown. On a few dollars one deposit moves
          utilization to its limit and the rate model gives APYs that mean nothing.
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="p-4 sm:p-5 lg:p-7">
          <CardHeader title="Supply and borrow" subtitle={`In ${sym}, the token lenders deposit`} />
          <Rows
            rows={[
              ['Total supplied', amount(t.totalAssets, sym, t.totalAssetsUsd)],
              ['Total borrowed', amount(t.debt, sym, t.debtUsd)],
              [
                m.redeemPaused
                  ? 'Held, not lent out (withdrawals paused)'
                  : 'Available to withdraw or borrow',
                t.liquidity === null ? 'Not readable' : amount(t.liquidity, sym, t.liquidityUsd),
              ],
              ['Debt cap', t.debtCap > 0 ? `${num(t.debtCap, 0)} ${sym}` : 'None set'],
              ['Room under the cap', `${num(r.borrowRoom, 0)} ${sym}`],
              ['Interest kept by the protocol', pct(t.interestFee, 0)],
              [
                'Deposited by Curvance Earn vaults',
                t.vaultHeld.length
                  ? `${num(
                      t.vaultHeld.reduce((a, v) => a + v.assets, 0),
                      0,
                    )} ${sym}${r.vaultHeldUsd === null ? '' : ` · ${usd(r.vaultHeldUsd)}`}, inside supplied`
                  : 'None',
              ],
              [
                'USD price',
                t.asset.priceUsd === null
                  ? 'None from the oracle'
                  : `$${t.asset.priceUsd.toLocaleString('en-US', { maximumSignificantDigits: 6 })}`,
              ],
            ]}
          />
          <p className="mt-3 text-[13px] text-muted">
            USD price from Curvance&rsquo;s OracleManager, read on-chain at the same block.
          </p>
        </Card>
        <Card className="p-4 sm:p-5 lg:p-7">
          <CardHeader
            title="Rate"
            subtitle="Current rate from the rate model, and what the token has stored"
          />
          <Rows
            rows={[
              ['Borrow APR now', t.borrowApr === null ? '—' : pct(t.borrowApr, 2)],
              ['Borrow APY now', t.borrowApy === null ? '—' : pct(t.borrowApy, 2)],
              ['Supply APR now', t.supplyApr === null ? '—' : pct(t.supplyApr, 2)],
              ['Supply APY now', t.supplyApy === null ? '—' : pct(t.supplyApy, 2)],
              [
                'Borrow APR stored',
                `${pct(t.storedBorrowApr, 2)}, set for the period ending ${utcStamp(t.storedRateEnd * 1000)}`,
              ],
              ['Interest compounds every', `${num(t.accrualPeriod / 60, 0)} minutes`],
            ]}
          />
          <p className="mt-3 text-[13px] text-muted">
            The contract stores a rate only when someone touches the token
            {storedStale ? ', and nobody has for a while, so the stored one is old' : ''}. The rate
            above is the rate model&rsquo;s rate for today&rsquo;s deposits and debt. APY is the APR
            compounded every {num(t.accrualPeriod / 60, 0)} minutes; supply is borrow times
            utilization, less the protocol&rsquo;s share. Incentive rewards are not read and not
            included.
          </p>
        </Card>
      </div>

      <Card className="p-4 sm:p-5 lg:p-7">
        <CardHeader
          title="Collateral"
          subtitle={`${c.asset.symbol}, the other token of this isolated market, and what it can borrow`}
        />
        <Rows
          rows={[
            [
              'Collateral token',
              <span key="c" className="inline-flex items-center gap-2">
                <TokenMark
                  chain={r.chainId}
                  address={c.asset.address}
                  symbol={c.asset.symbol}
                  size={16}
                />
                {c.asset.symbol} ({c.symbol})
              </span>,
            ],
            [
              'Role of the collateral token',
              c.role === 'lend'
                ? 'Also lent out in this market'
                : 'Collateral only: earns nothing, not in supplied',
            ],
            [
              'Posted as collateral',
              amount(c.collateralPosted, c.asset.symbol, c.collateralPostedUsd),
            ],
            [
              'Collateral cap',
              c.collateralCap > 0
                ? `${num(c.collateralCap * c.exchangeRate, 0)} ${c.asset.symbol}`
                : 'Closed: takes no new collateral',
            ],
            ['Max LTV', pct(c.maxLtv, 0)],
            [
              'Liquidation starts at',
              `${pct(c.liquidationLtv, 1)} LTV, hard level ${pct(c.hardLiquidationLtv, 1)}`,
            ],
            [
              'Liquidator bonus',
              `${pct(c.liquidationBonus, 1)}, up to ${pct(c.liquidationBonusMax, 1)} in an auction`,
            ],
            ['Close factor', pct(c.closeFactor, 0)],
            [
              'Hold after posting or borrowing',
              `${num(m.holdPeriod / 60, 0)} minutes before redemption`,
            ],
            [
              'New collateral and borrows',
              r.borrowable ? 'Open' : 'Closed: collateral cap, borrow cap or a pause stops them',
            ],
            [
              'Maturity',
              m.expiry === null
                ? 'None'
                : `${day(m.expiry)}${matured ? ', matured: not offered as open' : ''}`,
            ],
          ]}
        />
        <p className="mt-3 text-[13px] text-muted">
          A borrower can borrow up to the max LTV of the collateral&rsquo;s value; from the
          liquidation level the position can be liquidated and the liquidator keeps the bonus.
          Collateral-only tokens earn no interest and are shown here, not counted as supplied. The
          collateral cap is read in shares and shown in {c.asset.symbol} at today&rsquo;s exchange
          rate.{' '}
          {!m.redeemPaused && !m.liquidationPaused
            ? ''
            : 'Redemptions or liquidations are paused in this market.'}
        </p>
      </Card>

      <Card className="p-4 sm:p-5 lg:p-7">
        <CardHeader
          title="Related markets and products"
          subtitle={`Where ${sym} is lent here and elsewhere, products this market uses, and the provider`}
        />
        <ul className="mt-4 divide-y divide-rule text-[14px]">
          {related.map((x) => (
            <li
              key={x.key}
              className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6"
            >
              <Link href={x.href} className={`font-medium ${link}`}>
                {x.name}
              </Link>
              <span className="text-muted sm:text-right">{x.relation}</span>
            </li>
          ))}
        </ul>
      </Card>
      <p className="px-1 text-[13px] text-muted">
        History: we store no series of Curvance market rates yet, so this page has the rates at the
        block above. Incentives: not read. More:{' '}
        <Link href="/markets?venue=curvance" className={link}>
          all Curvance markets
        </Link>
        .
      </p>

      <div className="px-1 pt-4">
        <h2 className="text-[20px] font-medium tracking-[-0.02em] text-ink">Verify the data</h2>
        <p className="mt-1 text-[14px] text-muted">
          The contracts behind this page, to check at the source.
        </p>
      </div>
      <Card className="p-4 sm:p-5 lg:p-7">
        <CardHeader title="Contracts" subtitle={`On ${chainLabel(r.chainId)}`} />
        <Rows
          rows={[
            ['Central registry', <Addr key="1" chainId={r.chainId} address={data.registry} />],
            ['Market manager', <Addr key="2" chainId={r.chainId} address={m.manager} />],
            [`${t.symbol} (lend token)`, <Addr key="3" chainId={r.chainId} address={t.address} />],
            [
              `${c.symbol} (collateral token)`,
              <Addr key="4" chainId={r.chainId} address={c.address} />,
            ],
            [`${sym}`, <Addr key="5" chainId={r.chainId} address={t.asset.address} />],
            [`${c.asset.symbol}`, <Addr key="6" chainId={r.chainId} address={c.asset.address} />],
            ['Oracle manager', <Addr key="7" chainId={r.chainId} address={data.oracleManager} />],
          ]}
        />
        <p className="mt-3 text-[13px] text-muted">
          The registry address is from{' '}
          <a href={CURVANCE_ADDRESS_SOURCE.url} target="_blank" rel="noreferrer" className={link}>
            Curvance&rsquo;s contract address page
          </a>
          , checked on-chain on {CURVANCE_ADDRESS_SOURCE.checkedAt}. Market managers and the oracle
          manager are read from the registry.
        </p>
      </Card>

      <section className="text-[13px] leading-relaxed text-muted">
        <h2 className="text-[14px] font-medium text-ink">Sources and definitions</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            Everything above is read on-chain at block {data.blockNumber.toLocaleString('en-US')} (
            {utcStamp(blockAt)}) from the market manager, the cTokens, the rate model and the oracle
            manager. The contract source is not verified on an explorer we can read; the calls were
            checked against Curvance&rsquo;s public contract repository.
          </li>
          <li>
            Supplied counts what lenders deposited in {sym}, including what is lent out. The
            collateral token of an isolated market is counted only when it is also lent out, and
            then in its own market.
          </li>
          <li>
            The APY is the rate model&rsquo;s per-second rate compounded every accrual period. It is
            the rate at the block, not an average, and excludes incentives.
          </li>
        </ul>
      </section>
    </div>
  );
}
