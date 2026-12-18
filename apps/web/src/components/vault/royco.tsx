import { ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  BLOCKHOUSE_REGIONS_DOC,
  BLOCKHOUSE_TRANCHES_DOC,
  BLOCKHOUSE_VAULT_PAGE,
  BLOCKHOUSE_WITHDRAW_DOC,
  ROYCO_ENTRYPOINT_DOC,
  ROYCO_KEY_ADDRESSES,
  ROYCO_SENIOR_IMPLEMENTATION_SOURCE,
  blockhouseSlug,
  roycoTrancheRole,
} from '@bearing/core';
import Link from 'next/link';
import { AddressRef } from '@/components/vault/address-ref';
import { Column, Fact } from '@/components/vault/nest';
import { MetricLabel } from '@/components/metric-label';
import { RollNumber } from '@/components/roll-number';
import { Card, CardHeader, ChainMark, Marked } from '@/components/ui';
import type { RoycoFacts, VaultSummary } from '@/lib/data';
import { chainLabel, pct, usd } from '@/lib/format';

/**
 * Blockhouse's Senior and Junior tranches: Royco tranche tokens over Bedrock shares. Facts read
 * from the tranche, the market (kernel) and the EntryPoint; the APY is ours, from the NAV per share.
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

const BEDROCK = blockhouseSlug('bedrock');
const tokens = (n: number | null, symbol = '') =>
  n === null ? '—' : `${n.toLocaleString('en-US', { maximumFractionDigits: 0 })} ${symbol}`.trim();
/** Seconds as minutes, hours or days. */
const delay = (sec: number | null | undefined) =>
  sec == null
    ? '—'
    : sec >= 86_400
      ? `${Math.round((sec / 86_400) * 10) / 10} ${sec === 86_400 ? 'day' : 'days'}`
      : sec >= 3_600
        ? `${Math.round(sec / 3_600)} hours`
        : `${Math.round(sec / 60)} minutes`;
/**
 * What the market's oracle does with an old Bedrock price, said where the NAV is: Bedrock's price
 * changes only when a cycle settles, and the oracle refuses one older than its limit.
 */
function staleNote(r: RoycoFacts): string | null {
  const m = r.market;
  if (m?.priceMaxAgeSec == null) return null;
  const limit = delay(m.priceMaxAgeSec);
  return m.priceStale
    ? `The market’s oracle refuses Bedrock’s price now: it is older than ${limit}. NAV and the price per token cannot be read until the Bedrock cycle settles.`
    : `The market’s oracle refuses a Bedrock price older than ${limit}. Bedrock’s price changes only when a cycle settles, so in a longer cycle the tranche has no readable NAV until it does.`;
}

const DAY = 86_400_000;
const day = (t: number) =>
  new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
/**
 * The run of recorded gap days that covers 30 days back, if any: the days the tranche's NAV reads
 * reverted (the oracle refused Bedrock's price as too old then).
 */
function unreadSpan(r: RoycoFacts): string | null {
  const gaps = new Set(r.historyGaps ?? []);
  const target = Date.parse(r.fetchedAt) - 30 * DAY;
  const near = [...gaps].find((g) => Math.abs(g - target) <= 3 * DAY);
  if (near === undefined) return null;
  let from = near;
  let to = near;
  while (gaps.has(from - DAY)) from -= DAY;
  while (gaps.has(to + DAY)) to += DAY;
  return `No APY: the tranche’s NAV could not be read 30 days back. Its reads reverted from ${day(from - DAY)} to ${day(to - DAY)}, while Bedrock’s price was older than the market oracle’s limit.`;
}

const side = (kind: 'senior' | 'junior') => (kind === 'junior' ? 'Junior' : 'Senior');

export function RoycoExposureColumn({ r }: { r: RoycoFacts }) {
  const m = r.market;
  return (
    <Column
      n={2}
      question="What am I exposed to?"
      answer={`The ${side(r.kind)} share of Bedrock vault shares`}
      chip={{ text: r.kind === 'junior' ? 'First loss' : 'Protected by Junior', tone: 'muted' }}
      rows={[
        {
          label: 'Holds',
          value: (
            <Link href={`/vaults/${BEDROCK}`} className="hover:text-accent hover:underline">
              {r.collateral.symbol}
            </Link>
          ),
        },
        { label: 'Claim on Bedrock shares', value: tokens(r.collateralAssets) },
        {
          label: 'Junior share of the market',
          value: m?.coverage == null ? '—' : pct(m.coverage),
        },
        {
          label: 'Minimum Junior share',
          value: m?.minCoverage == null ? '—' : pct(m.minCoverage),
        },
        {
          label: 'Coverage used',
          value: m?.coverageUtilization == null ? '—' : pct(m.coverageUtilization),
        },
        { label: 'Market', value: <AddressRef chainId={r.chainId} address={r.kernel} /> },
      ]}
    >
      <p className="text-[13px] text-muted">
        The tranche is {roycoTrancheRole(r.kind)}. What both tranches hold is the{' '}
        <Link href={`/vaults/${BEDROCK}`} className="text-ink hover:text-accent hover:underline">
          Bedrock vault
        </Link>
        ’s share token, so the credit risk is that vault’s facility.
      </p>
    </Column>
  );
}

export function RoycoExitColumn({ r }: { r: RoycoFacts }) {
  const q = r.requests;
  const paused = r.paused === true || r.market?.paused === true || r.market?.entryPointPaused;
  return (
    <Column
      n={3}
      question="How do I get out?"
      answer="Request, wait, then redeem into Bedrock shares"
      chip={
        paused
          ? { text: 'Paused on the contract', tone: 'stale' }
          : r.market?.priceStale
            ? { text: 'Oracle price too old', tone: 'stale' }
            : q && !q.enabled
              ? { text: 'Requests off', tone: 'stale' }
              : { text: 'Requests on', tone: 'muted' }
      }
      rows={[
        { label: 'Redemption delay', value: delay(q?.redemptionDelaySec) },
        { label: 'Deposit delay', value: delay(q?.depositDelaySec) },
        {
          label: 'Wait for an oracle update',
          value: q === null ? '—' : q.gateByOracleUpdate ? 'Yes' : 'No',
        },
        { label: 'Oldest Bedrock price taken', value: delay(r.market?.priceMaxAgeSec) },
        { label: 'Redeemed as', value: r.collateral.symbol },
        { label: 'EntryPoint', value: <AddressRef chainId={r.chainId} address={r.entryPoint} /> },
      ]}
    >
      <p className="text-[13px] text-muted">
        A redemption is requested through Royco’s {link(ROYCO_ENTRYPOINT_DOC, 'EntryPoint')}, priced
        when it is made and executable after the delay. It pays Bedrock shares, which then leave
        through the Bedrock vault: a request between cycles, paid when the next cycle completes (
        {link(BLOCKHOUSE_WITHDRAW_DOC, 'Blockhouse docs')}).
      </p>
      {staleNote(r) ? <p className="mt-2 text-[13px] text-muted">{staleNote(r)}</p> : null}
    </Column>
  );
}

export function RoycoFactsCard({ v, r }: { v: VaultSummary; r: RoycoFacts }) {
  const m = r.market;
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <div className="text-[15px] font-medium text-accent">
        <MetricLabel id="net-apy">APY, realized 30 days</MetricLabel>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <span className="font-mono text-[26px] leading-none font-medium sm:text-[32px]">
          <RollNumber value={pct(v.netApy)} />
        </span>
        <span className="text-[14px] text-muted">change of the NAV per share</span>
      </div>
      <p className="mt-2 text-[14px] text-muted">
        {v.netApy !== null
          ? 'Change of the NAV per tranche token in USDC over 30 days, annualised and compounded by us.'
          : v.apyMissing === 'price-unchanged'
            ? `No APY: the NAV per share has not changed in the last 30 days, we hold ${r.history.length} days of it. It moves when a Bedrock cycle settles.`
            : (unreadSpan(r) ??
              'No APY: no price was read near 30 days back, or the newest is over 3 days old.')}
      </p>
      {r.market?.priceStale ? <p className="mt-2 text-[14px] text-stale">{staleNote(r)}</p> : null}
      <dl className="mt-6 grid grid-cols-2 border-t border-rule">
        <Fact label={<MetricLabel id="tvl" />} value={usd(v.tvlUsd)} />
        <Fact label="NAV in USDC" value={r.navUsdc === null ? '—' : tokens(r.navUsdc, 'USDC')} />
        <Fact
          label="NAV per token, USDC"
          value={r.sharePrice === null ? '—' : r.sharePrice.toFixed(6)}
        />
        <Fact
          label="Bedrock shares per token"
          value={r.collateralPerShare === null ? '—' : r.collateralPerShare.toFixed(6)}
        />
        <Fact label="Tokens outstanding" value={tokens(r.totalSupply)} />
        <Fact
          label="Deposits it takes now"
          value={
            r.maxDeposit === null
              ? r.missing.includes('maxDeposit')
                ? '—'
                : 'No bound'
              : tokens(r.maxDeposit, 'Bedrock shares')
          }
        />
        <Fact label="Senior NAV" value={m?.seniorNav == null ? '—' : tokens(m.seniorNav, 'USDC')} />
        <Fact label="Junior NAV" value={m?.juniorNav == null ? '—' : tokens(m.juniorNav, 'USDC')} />
        <Fact
          label="Bedrock share price (market oracle)"
          value={m?.collateralPrice == null ? '—' : m.collateralPrice.toFixed(6)}
        />
        <Fact label="Yield share Senior pays Junior" value="Not read" />
      </dl>

      <h3 className="mt-6 text-[14px] font-medium">Contracts</h3>
      <ul className="mt-2 text-[14px]">
        {[
          [`${side(r.kind)} tranche token`, r.address],
          ['Royco market (kernel)', r.kernel],
          ['EntryPoint (requests)', r.entryPoint],
          ...(m ? [['Accountant', m.accountant]] : []),
        ].map(([label, address]) => (
          <li key={address} className="border-t border-rule py-3">
            <div className="flex items-baseline justify-between gap-4">
              <Marked mark={<ChainMark chainId={r.chainId} name={chainLabel(r.chainId)} />}>
                {label}
              </Marked>
            </div>
            <div className="mt-1 text-[13px] text-muted">
              <AddressRef chainId={r.chainId} address={address!} />
            </div>
          </li>
        ))}
      </ul>
      {r.missing.length ? (
        <p className="mt-4 text-[12px] text-muted">Not read: {r.missing.join(', ')}.</p>
      ) : null}
    </Card>
  );
}

export function RoycoAboutCard({ r }: { r: RoycoFacts }) {
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader title="About this tranche" subtitle="From the contracts and Blockhouse’s pages" />
      <p className="mt-4 text-[14px] text-ink">
        {r.name} is the {side(r.kind).toLowerCase()} tranche of a Royco market on{' '}
        {chainLabel(r.chainId)} whose only collateral is the{' '}
        <Link href={`/vaults/${BEDROCK}`} className="hover:text-accent hover:underline">
          Bedrock vault
        </Link>
        ’s share token. Blockhouse offers it as the “{side(r.kind)}” position of its Systematic
        Trading vault: a USDC deposit goes into Bedrock first, then the Bedrock shares are requested
        into the tranche. The tranche’s TVL is already in the Bedrock vault’s, so totals count it
        once.
      </p>
      <p className="mt-4 text-[13px] text-muted">
        The tranche implementation matches Royco’s published addresses and is verified source (
        {link(ROYCO_SENIOR_IMPLEMENTATION_SOURCE, 'Sourcify')} for the senior one). Blockhouse
        states that Pareto requires a Keyring check and that the vault is not offered to US persons.
      </p>
      <p className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
        {link(BLOCKHOUSE_VAULT_PAGE, 'Vault page')}
        {link(BLOCKHOUSE_TRANCHES_DOC, 'Senior and Junior')}
        {link(BLOCKHOUSE_REGIONS_DOC, 'Regional availability')}
        {link(ROYCO_KEY_ADDRESSES, 'Royco addresses')}
      </p>
    </Card>
  );
}
