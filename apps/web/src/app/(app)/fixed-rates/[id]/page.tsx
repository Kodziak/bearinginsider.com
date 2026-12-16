import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { Card, CardHeader, ChainTag } from '@/components/ui';
import { addressHref } from '@/lib/address-href';
import { asOfLabel, oldest } from '@/lib/as-of';
import { getTbill, tbillIsStale } from '@/lib/benchmarks';
import { getUniverse } from '@/lib/data';
import { chainLabel, date, EXPLORER, num, pct, shortAddress, signed, usd } from '@/lib/format';
import {
  PENDLE_DEPLOYMENTS_SOURCE,
  PENDLE_MATH_SOURCE,
  PENDLE_REDEEM_SOURCE,
  daysLabel,
  fixedRateRows,
  parseFixedRateId,
  ratesAreStale,
} from '@/lib/fixed-rates';
import { getPendleSnapshot, trackedByAddress } from '@/lib/fixed-rates.server';
import { pageMetadata } from '@/lib/seo';

async function rowOf(id: string) {
  const key = parseFixedRateId(id);
  const [found, universe, tbillRaw] = await Promise.all([
    getPendleSnapshot(),
    getUniverse(),
    getTbill().catch(() => null),
  ]);
  if (!key || !found) return null;
  const tbill = tbillRaw ? { apy: tbillRaw.apy, date: tbillRaw.date } : null;
  const row = fixedRateRows(found.snapshot, tbill, trackedByAddress(universe.vaults)).find(
    (r) => r.chainId === key.chainId && r.market.market.toLowerCase() === key.market,
  );
  if (!row) return null;
  const chain = found.snapshot.chains.find((c) => c.chainId === row.chainId)!;
  return { row, chain, tbillRaw, now: universe.now };
}

export async function generateMetadata({
  params,
}: PageProps<'/fixed-rates/[id]'>): Promise<Metadata> {
  const { id } = await params;
  const found = await rowOf(id);
  const name = found?.row.market.ptSymbol ?? 'Principal token';
  return pageMetadata({
    path: `/fixed-rates/${id}`,
    title: found
      ? `${name} on ${chainLabel(found.row.chainId)}: fixed rate to expiry`
      : `${name}: fixed rate to expiry`,
    description: found
      ? `${name} on ${chainLabel(found.row.chainId)}: ${pct(found.row.fixedRate)} fixed rate to expiry at the last trade, expiry ${date(found.row.expiryIso, { year: 'numeric' })}, read from the chain at block ${found.chain.blockNumber}.`
      : 'A Pendle principal token: fixed rate to expiry, read from the chain.',
  });
}

function Fact({
  label,
  value,
  note,
}: {
  label: string;
  value: React.ReactNode;
  note?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-rule py-3 last:border-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
      <dt className="text-[14px] text-muted">{label}</dt>
      <dd className="text-[14px] text-ink sm:text-right">
        <span className="font-mono wrap-anywhere tabular-nums">{value}</span>
        {note ? <span className="mt-0.5 block text-[12px] text-muted">{note}</span> : null}
      </dd>
    </div>
  );
}

function Address({ chainId, address }: { chainId: number; address: string }) {
  const explorer = EXPLORER[chainId];
  return (
    <>
      <Link href={addressHref(address)} className="underline-offset-2 hover:underline">
        {shortAddress(address)}
      </Link>
      {explorer ? (
        <>
          {' · '}
          <a
            href={`${explorer}${address}`}
            className="font-sans text-[13px] text-muted underline-offset-2 hover:underline"
            rel="noreferrer"
            target="_blank"
          >
            explorer
          </a>
        </>
      ) : null}
    </>
  );
}

export default async function FixedRatePage({ params }: PageProps<'/fixed-rates/[id]'>) {
  const { id } = await params;
  const found = await rowOf(id);
  if (!found) notFound();
  const { row, chain, tbillRaw, now } = found;
  const m = row.market;
  const blockAt = chain.blockTime;
  const spreadAt = tbillRaw ? oldest(blockAt, tbillRaw.date) : null;
  const scale = 10 ** m.asset.decimals;
  const totalPt = Number(m.raw.totalPt) / scale;
  const syAsAsset = (Number(m.raw.totalSy) * Number(m.raw.syExchangeRate)) / 1e18 / scale;
  return (
    <div className="mx-auto flex max-w-[1100px] flex-col gap-6">
      <nav className="text-[13px] text-muted">
        <Link href="/fixed-rates" className="hover:text-ink">
          Fixed rates
        </Link>{' '}
        / {m.ptSymbol ?? 'Principal token'}
      </nav>
      <PageHeader
        title={<span className="wrap-anywhere">{m.ptSymbol ?? 'Principal token'}</span>}
        exports={false}
        subtitle={`Pendle principal token on ${row.underlying}, redeems in ${row.assetSymbol} on ${date(row.expiryIso, { year: 'numeric' })}`}
      />
      <Card className="p-4 sm:p-5 lg:p-7">
        <CardHeader
          title="Rate and expiry"
          subtitle={`Read on-chain at ${chainLabel(row.chainId)} block ${num(chain.blockNumber)}, ${asOfLabel(blockAt)}`}
          aside={<ChainTag label={chainLabel(row.chainId)} chainId={row.chainId} />}
        />
        <dl className="mt-3">
          <Fact
            label="Fixed rate to expiry"
            value={pct(row.fixedRate)}
            note={
              <>
                Implied by the last trade, as of {asOfLabel(blockAt)}
                {ratesAreStale(blockAt, now) ? <span className="text-stale"> (stale)</span> : null}.
                A quote, not a realised return.
              </>
            }
          />
          <Fact
            label="vs 3-month T-bill"
            value={
              row.spreadPp === null ? (
                '—'
              ) : (
                <span className={row.spreadPp > 0 ? 'text-accent' : 'text-muted'}>
                  {signed(row.spreadPp, 2, ' pp')}
                </span>
              )
            }
            note={
              tbillRaw ? (
                <>
                  T-bill {pct(tbillRaw.apy)} APY, Treasury quote of {asOfLabel(tbillRaw.date)};
                  spread as of {asOfLabel(spreadAt)}
                  {tbillIsStale(tbillRaw.date, now) ? (
                    <span className="text-stale"> (stale quote)</span>
                  ) : null}
                </>
              ) : (
                'No T-bill quote stored'
              )
            }
          />
          <Fact
            label="PT price"
            value={`${num(m.ptPrice ?? 0, 4)} ${row.assetSymbol}`}
            note="Per PT at the last trade; it rises to 1 at expiry"
          />
          <Fact
            label="Expiry"
            value={date(row.expiryIso, {
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
              timeZone: 'UTC',
              timeZoneName: 'short',
            })}
            note={`${daysLabel(row.daysLeft)} after ${asOfLabel(blockAt)}`}
          />
        </dl>
      </Card>

      <Card className="p-4 sm:p-5 lg:p-7">
        <CardHeader title="Pool" subtitle={`As of ${asOfLabel(row.liquidityAt)}`} />
        <dl className="mt-3">
          <Fact
            label="Pool liquidity"
            value={usd(row.liquidityUsd)}
            note={
              m.assetUsd
                ? `${num(m.liquidityAsset ?? 0)} ${row.assetSymbol} × ${usd(m.assetUsd.price)} (${m.assetUsd.source}, ${asOfLabel(m.assetUsd.at)})`
                : null
            }
          />
          <Fact
            label="PT in the pool"
            value={`${num(totalPt)} PT`}
            note={`Valued at the PT price: ${num(totalPt * (m.ptPrice ?? 0))} ${row.assetSymbol}`}
          />
          <Fact
            label="SY in the pool"
            value={`${num(syAsAsset)} ${row.assetSymbol}`}
            note="The pool’s SY tokens at the SY contract’s own exchange rate"
          />
        </dl>
      </Card>

      <Card className="p-4 sm:p-5 lg:p-7">
        <CardHeader title="Exit" />
        <div className="mt-3 flex flex-col gap-2 text-[14px] text-muted">
          <p>
            At expiry one PT redeems for one {row.assetSymbol} of value, paid in the market’s SY
            token; no YT is needed after expiry (
            <a
              href={PENDLE_REDEEM_SOURCE}
              className="underline-offset-2 hover:underline"
              rel="noreferrer"
              target="_blank"
            >
              redeemPY in PendleYieldToken
            </a>
            ). The SY is then redeemed for the tokens it accepts.
          </p>
          <p>
            Before expiry a PT can only be sold in this market’s pool, at the pool price, so the
            exit price depends on the rate at that time and on pool liquidity.
          </p>
        </div>
      </Card>

      <Card className="p-4 sm:p-5 lg:p-7">
        <CardHeader
          title="Contracts"
          subtitle={`${chainLabel(row.chainId)}. Each links to what Bearing knows about the address.`}
        />
        <dl className="mt-3">
          <Fact label="Market" value={<Address chainId={row.chainId} address={m.market} />} />
          <Fact
            label="Principal token (PT)"
            value={<Address chainId={row.chainId} address={m.pt} />}
          />
          <Fact label="Yield token (YT)" value={<Address chainId={row.chainId} address={m.yt} />} />
          <Fact
            label="SY"
            value={<Address chainId={row.chainId} address={m.sy} />}
            note={m.syName ?? undefined}
          />
          {m.yieldToken ? (
            <Fact
              label="Underlying token"
              value={<Address chainId={row.chainId} address={m.yieldToken} />}
              note={
                row.tracked ? (
                  <Link
                    href={`/vaults/${row.tracked.slug}`}
                    className="underline-offset-2 hover:underline"
                  >
                    {row.tracked.name} on Bearing
                  </Link>
                ) : (
                  (m.yieldTokenSymbol ?? undefined)
                )
              }
            />
          ) : null}
          {m.asset.address !== '0x0000000000000000000000000000000000000000' ? (
            <Fact
              label="Accounting asset"
              value={<Address chainId={row.chainId} address={m.asset.address} />}
              note={
                m.asset.wraps
                  ? `${m.asset.symbol}: Pendle’s 18-decimal wrapper of ${row.assetSymbol}, one to one`
                  : row.assetSymbol
              }
            />
          ) : (
            <Fact
              label="Accounting asset"
              value={row.assetSymbol}
              note="The chain’s native asset"
            />
          )}
        </dl>
      </Card>

      <p className="text-[13px] text-muted">
        Source: the market’s stored last ln implied rate, pool totals and expiry, and the SY’s
        exchange rate and asset info, read at {chainLabel(row.chainId)} block{' '}
        {num(chain.blockNumber)} ({asOfLabel(blockAt)}).{' '}
        <a
          href={PENDLE_MATH_SOURCE}
          className="underline-offset-2 hover:underline"
          rel="noreferrer"
          target="_blank"
        >
          Market maths
        </a>
        ,{' '}
        <a
          href={PENDLE_DEPLOYMENTS_SOURCE}
          className="underline-offset-2 hover:underline"
          rel="noreferrer"
          target="_blank"
        >
          factory addresses
        </a>
        .{' '}
        <Link href="/fixed-rates" className="underline-offset-2 hover:underline">
          All fixed rates
        </Link>
      </p>
    </div>
  );
}
