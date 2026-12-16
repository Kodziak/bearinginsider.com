import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { WILDCAT_DOCS, wildcatCapacityUsed, wildcatReserveHeld } from '@bearing/core';
import { AddressRef } from '@/components/vault/address-ref';
import { Column, Fact } from '@/components/vault/nest';
import { MetricLabel } from '@/components/metric-label';
import { RollNumber } from '@/components/roll-number';
import { Card, CardHeader, ChainMark, Marked } from '@/components/ui';
import type { VaultSummary, WildcatFacts } from '@/lib/data';
import { chainLabel, date, pct, usd } from '@/lib/format';

/**
 * Wildcat sections of the vault page. Facts, source and as-of; no verdicts. Every value is read
 * from the market contract at one block. Lender supply (what the borrower owes lenders) and the
 * reserves the market holds are two figures with their own names and are never added.
 */

const link = (href: string, text: ReactNode) => (
  <a
    href={href}
    target="_blank"
    rel="noreferrer"
    className="inline-flex items-center gap-1.5 hover:text-accent hover:underline"
  >
    {text} <ExternalLink size={13} />
  </a>
);

const utc = (iso: string) => `${iso.slice(0, 16).replace('T', ' ')} UTC`;
const amount = (n: number, symbol: string) =>
  `${n.toLocaleString('en-US', { maximumFractionDigits: n >= 1000 ? 0 : 2 })} ${symbol}`;

/** A period in seconds as days, hours or minutes. */
export function wildcatDuration(seconds: number): string {
  if (seconds % 86_400 === 0) {
    const d = seconds / 86_400;
    return `${d} ${d === 1 ? 'day' : 'days'}`;
  }
  if (seconds % 3_600 === 0) {
    const h = seconds / 3_600;
    return `${h} ${h === 1 ? 'hour' : 'hours'}`;
  }
  return `${Math.round(seconds / 60)} minutes`;
}

const ACCESS_TEXT = {
  open: 'Credential needed, issued to any address that is not sanctioned',
  credential: 'Credential needed, issued by providers that do not serve an arbitrary address',
} as const;

function accessText(w: WildcatFacts): string {
  if (w.access.mode === null) return 'Not read';
  if (!w.access.depositRequiresAccess) return 'Deposits need no credential';
  return ACCESS_TEXT[w.access.mode];
}

/** The state of the market in one line, with since when for a delinquent one. */
function stateText(w: WildcatFacts): string {
  if (w.isClosed) return 'Closed by the borrower';
  if (!w.isDelinquent) return 'Open';
  return w.delinquentSince ? `Delinquent since ${date(w.delinquentSince)}` : 'Delinquent';
}

export function WildcatExposureColumn({ w, v }: { w: WildcatFacts; v: VaultSummary }) {
  const { reserve, share } = wildcatReserveHeld(w);
  return (
    <Column
      n={2}
      question="What am I exposed to?"
      answer="A loan to one borrower"
      chip={{
        text: w.isDelinquent
          ? w.delinquentSince
            ? `Delinquent since ${date(w.delinquentSince)}`
            : 'Delinquent'
          : w.isClosed
            ? 'Closed by the borrower'
            : share === null
              ? 'No supply'
              : `Reserves held: ${pct(share, 1)} of supply`,
        tone: w.isDelinquent ? 'down' : 'muted',
      }}
      rows={[
        {
          label: 'Borrower',
          value: <AddressRef chainId={w.chainId} address={w.borrower} />,
        },
        {
          label: 'Lender supply',
          value: amount(w.supply, w.asset.symbol),
        },
        {
          label: 'Reserves held',
          value: amount(reserve, w.asset.symbol),
        },
        { label: 'Reserve ratio required', value: pct(w.reserveRatio, 1) },
        ...(w.pendingWithdrawals > 0
          ? [
              {
                label: 'Withdrawals queued',
                value: amount(w.pendingWithdrawals, w.asset.symbol),
              },
            ]
          : []),
        { label: 'Asset', value: w.asset.symbol },
      ]}
    >
      <p className="text-[13px] text-muted">
        Lender supply is what the borrower owes lenders, interest included. The market holds{' '}
        {amount(reserve, w.asset.symbol)} of it as reserves; the borrower holds the rest and posts
        no collateral. The two figures are never added.
        {v.tvlUsd === null ? null : ' The headline size is lender supply.'}
      </p>
    </Column>
  );
}

export function WildcatExitColumn({ w }: { w: WildcatFacts }) {
  const cycle = wildcatDuration(w.withdrawalCycleSeconds);
  const end = w.access.fixedTermEnd ? Date.parse(w.access.fixedTermEnd) : null;
  // The page is rendered at load time; a term end in the past no longer blocks requests.
  const locked = end !== null && end > Date.parse(w.fetchedAt);
  return (
    <Column
      n={3}
      question="How do I get out?"
      answer={
        locked
          ? `Withdrawals open ${date(w.access.fixedTermEnd!)}`
          : `Request, paid after the ${cycle} cycle`
      }
      chip={{
        text: locked ? 'Fixed term' : w.isDelinquent ? 'Delinquent' : 'Queue',
        tone: w.isDelinquent ? 'down' : 'muted',
      }}
      rows={[
        { label: 'Withdrawal cycle', value: cycle },
        ...(locked
          ? [{ label: 'No withdrawal requests before', value: date(w.access.fixedTermEnd!) }]
          : []),
        ...(w.pendingWithdrawals > 0
          ? [{ label: 'Withdrawals queued', value: amount(w.pendingWithdrawals, w.asset.symbol) }]
          : []),
        ...(w.unclaimed > 0
          ? [{ label: 'Set aside, not yet claimed', value: amount(w.unclaimed, w.asset.symbol) }]
          : []),
        {
          label: 'Minimum deposit',
          value:
            w.access.minimumDeposit === null
              ? '—'
              : amount(w.access.minimumDeposit, w.asset.symbol),
        },
        {
          label: 'Token transfers',
          value:
            w.access.transfersDisabled === null
              ? '—'
              : w.access.transfersDisabled
                ? 'Disabled'
                : 'Allowed',
        },
      ]}
    >
      <p className="text-[13px] text-muted">
        A withdrawal is a request. At the end of the cycle the market pays requests in order from
        the reserves it holds; what is left unpaid carries to the next cycle.
        {w.reserveRatio > 0
          ? ` The borrower must keep ${pct(w.reserveRatio, 1)} of the supply as reserves.`
          : ' This market requires no reserves.'}
      </p>
    </Column>
  );
}

export function WildcatFactsCard({ v, w }: { v: VaultSummary; w: WildcatFacts }) {
  const { reserve } = wildcatReserveHeld(w);
  const base = v.netApy;
  const used = wildcatCapacityUsed(w);
  const house = v.houseApy;
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <div className="text-[15px] font-medium text-accent">
        <MetricLabel id="wildcat-borrower-rate">APY, rate the borrower set</MetricLabel>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <span className="font-mono text-[26px] leading-none font-medium sm:text-[32px]">
          <RollNumber value={pct(base)} />
        </span>
        <span className="text-[14px] text-muted">stated, not earned</span>
      </div>
      <p className="mt-2 text-[14px] text-muted">
        {base !== null
          ? `The borrower’s annual rate of ${pct(w.apr)}, compounded per second. Lenders earn it while the borrower pays.`
          : w.isClosed
            ? `No APY: the borrower has closed the market. The rate stored in the contract is ${pct(w.apr)}.`
            : `No APY: the market is delinquent. The rate the borrower set is ${pct(w.apr)}.`}
        {house
          ? ` Over the last ${house.days} days the scale factor grew by an annualised ${pct(house.apy)}.`
          : ` The realised figure, the change of the scale factor, appears once we hold about 30 days of readings (${w.history.length} so far).`}
      </p>
      {w.isDelinquent ? (
        <p className="mt-3 text-[14px]">
          {stateText(w)}. The contract’s isDelinquent flag is set: the market holds less than it
          must, which is the reserve ratio plus the withdrawals it already owes
          {w.delinquentSince
            ? `; we found the day by reading the market’s state at past blocks (block ${w.delinquentSinceBlock?.toLocaleString('en-US')})`
            : ''}
          . Once a market has been delinquent longer than its grace period of{' '}
          {wildcatDuration(w.graceSeconds)}, Wildcat’s docs say a penalty rate of{' '}
          {pct(w.delinquencyFee)} a year is added to what lenders accrue.
        </p>
      ) : null}
      <dl className="mt-6 grid grid-cols-2 border-t border-rule">
        <Fact
          label={<MetricLabel id="wildcat-lender-supply">Lender supply</MetricLabel>}
          value={usd(v.tvlUsd)}
        />
        <Fact
          label="Reserves held"
          value={usd(
            w.heldUsd === null || w.held <= 0 ? w.heldUsd : w.heldUsd * (reserve / w.held),
          )}
        />
        <Fact label="State" value={stateText(w)} />
        <Fact label="Rate the borrower set" value={pct(w.apr)} />
        <Fact label="Penalty rate when delinquent" value={pct(w.delinquencyFee)} />
        <Fact label="Grace period" value={wildcatDuration(w.graceSeconds)} />
        <Fact label="Protocol fee, paid by the borrower" value={pct(w.protocolFee)} />
        <Fact label="Reserve ratio required" value={pct(w.reserveRatio, 1)} />
        <Fact
          label="Deposit cap"
          value={
            w.capacity > 0
              ? `${amount(w.supply, w.asset.symbol)} of ${amount(w.capacity, w.asset.symbol)}${used === null ? '' : ` (${pct(used, 0)})`}`
              : 'Closed to deposits'
          }
        />
        <Fact label="Scale factor" value={w.scaleFactor.toFixed(6)} />
        <Fact label="Who can deposit" value={accessText(w)} />
        <Fact
          label="Hooks"
          value={
            w.access.policy
              ? `${w.access.policy}${w.access.template === 'fixed-term' ? ', fixed term' : ''}`
              : '—'
          }
        />
        <Fact label="Deployed" value={w.createdAt ? date(w.createdAt) : '—'} />
        <Fact label="Last accrual" value={utc(w.lastAccrual)} />
      </dl>

      <h3 className="mt-6 text-[14px] font-medium">Contracts</h3>
      <ul className="mt-2 text-[14px]">
        <li className="border-t border-rule py-3">
          <div className="flex items-baseline justify-between gap-4">
            <Marked mark={<ChainMark chainId={w.chainId} name={chainLabel(w.chainId)} />}>
              Market and token on {chainLabel(w.chainId)}
            </Marked>
          </div>
          <div className="mt-1 text-[13px] text-muted">
            <AddressRef chainId={w.chainId} address={w.address} />
          </div>
        </li>
        <li className="border-t border-rule py-3">
          <div className="flex items-baseline justify-between gap-4">
            <span>Borrower</span>
          </div>
          <div className="mt-1 text-[13px] text-muted">
            <AddressRef chainId={w.chainId} address={w.borrower} />
          </div>
        </li>
      </ul>
      <p className="mt-4 text-[12px] text-muted">
        Source: the market contract on {chainLabel(w.chainId)}, read at one block and taken{' '}
        {utc(w.fetchedAt)}. The USD figures use the {w.asset.symbol} price in the same run. The
        penalty rate and the protocol fee are as Wildcat’s docs describe them.
      </p>
    </Card>
  );
}

export function WildcatAboutCard({ w, siblings }: { w: WildcatFacts; siblings: VaultSummary[] }) {
  const sameBorrower = siblings.filter((s) => s.wildcat?.borrower === w.borrower);
  const sameAsset = siblings
    .filter((s) => s.wildcat && s.wildcat.asset.address === w.asset.address)
    .slice(0, 5);
  const list = (items: VaultSummary[]) => (
    <ul className="mt-2 text-[14px]">
      {items.map((s) => (
        <li
          key={s.slug}
          className="flex min-h-11 items-center justify-between gap-4 border-t border-rule py-2"
        >
          <Link href={`/vaults/${s.slug}`} className="min-w-0 break-words hover:underline">
            {s.name}
          </Link>
          <span className="shrink-0 font-mono text-muted">{usd(s.tvlUsd)}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="About this market"
        subtitle="As the contract and Wildcat’s docs describe it"
      />
      <p className="mt-4 text-[14px] text-ink">
        A Wildcat market lends one asset ({w.asset.symbol}) to one borrower at a rate the borrower
        sets. The market token rebases: its balance grows with the scale factor, so one token is
        always one {w.asset.symbol} owed.
      </p>
      {sameBorrower.length ? (
        <>
          <h3 className="mt-5 text-[14px] font-medium">Other markets of the same borrower</h3>
          {list(sameBorrower)}
        </>
      ) : null}
      {sameAsset.length ? (
        <>
          <h3 className="mt-5 text-[14px] font-medium">Other {w.asset.symbol} markets</h3>
          {list(sameAsset)}
        </>
      ) : null}
      <p className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
        <Link href="/providers/wildcat" className="hover:text-accent hover:underline">
          Wildcat on BearingInsider
        </Link>
        {link(WILDCAT_DOCS, 'Wildcat docs')}
      </p>
    </Card>
  );
}
