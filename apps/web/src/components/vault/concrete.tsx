import { ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  CONCRETE_AUDITS,
  CONCRETE_CHECKED_AT,
  CONCRETE_DOCS,
  CONCRETE_FEES_DOC,
  CONCRETE_IMPLEMENTATION_SOURCE,
  CONCRETE_INITMINTABLE_SOURCE,
  CONCRETE_NOT_READ,
  CONCRETE_WITHDRAW_DOC,
  concretePriceMoved,
} from '@bearing/core';
import { AddressRef } from '@/components/vault/address-ref';
import { Column, Fact } from '@/components/vault/nest';
import { MetricLabel } from '@/components/metric-label';
import { RollNumber } from '@/components/roll-number';
import { Card, CardHeader, ChainMark, Marked } from '@/components/ui';
import type { ConcreteFacts, VaultSummary } from '@/lib/data';
import { chainLabel, pct, usd } from '@/lib/format';

/**
 * Concrete sections of the vault page. Facts, source and as-of; no verdicts. Every value is read
 * from the vault contract at the block named in the card; the APY is ours, from the change of the
 * share price, and is left out where the price has not changed.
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
const fee = (r: number | null) => (r === null ? '—' : r === 0 ? 'None' : pct(r, 2));
const amount = (n: number | null, symbol: string) =>
  n === null
    ? '—'
    : `${n.toLocaleString('en-US', { maximumFractionDigits: n >= 1000 ? 0 : n >= 1 ? 2 : 6 })} ${symbol}`;
const seconds = (s: number | null) => {
  if (s === null) return '—';
  if (s >= 86_400) return `${Math.round((s / 86_400) * 10) / 10} days`;
  if (s >= 3600) return `${Math.round((s / 3600) * 10) / 10} hours`;
  return `${s} seconds`;
};

const ACCESS_TEXT: Record<ConcreteFacts['access']['state'], string> = {
  open: 'Open: no gate in the vault contract',
  whitelist: 'Deposit hook rejects addresses not on its list',
  role: 'Deposit hook requires a role',
  paused: 'Paused',
  closed: 'Closed: deposit limit is 0',
  full: 'Full: the deposit limit is reached',
  unknown: 'Access not established',
};

/** True when the price read on each of the days held did not change. */
const priceFixed = (c: ConcreteFacts) =>
  c.history.length >= 2 && !concretePriceMoved(c.history, c.history.length);

export function ConcreteExposureColumn({ c }: { c: ConcreteFacts }) {
  return (
    <Column
      n={2}
      question="What am I exposed to?"
      answer={`Strategies that the vault allocates ${c.asset.symbol} to`}
      chip={{
        text: `${c.strategies.length} ${c.strategies.length === 1 ? 'strategy' : 'strategies'}`,
        tone: 'muted',
      }}
      rows={[
        { label: 'Deposit asset', value: c.asset.symbol },
        {
          label: 'Asset address',
          value: <AddressRef chainId={c.chainId} address={c.asset.address} />,
        },
        {
          label: 'Share token (the vault)',
          value: <AddressRef chainId={c.chainId} address={c.address} />,
        },
        ...c.strategies.map((s, i) => ({
          label: `Strategy ${i + 1}`,
          value: (
            <span className="inline-flex flex-wrap items-baseline justify-end gap-x-2">
              <span>{amount(s.allocated, c.asset.symbol)}</span>
              <AddressRef chainId={c.chainId} address={s.address} />
            </span>
          ),
        })),
      ]}
    >
      <p className="text-[13px] text-muted">
        The contract states the amount allocated to each strategy, not what the strategy holds. A
        strategy that reports its value off-chain moves the vault’s total assets by what it reports,
        within the change limit below.
      </p>
      {c.strategies.some((s) => s.accounting) ? (
        <dl className="mt-3 text-[13px]">
          {c.strategies.map((s, i) =>
            s.accounting ? (
              <div key={s.address} className="border-t border-rule py-2">
                <dt className="text-muted">Strategy {i + 1}, reported value</dt>
                <dd className="mt-0.5 text-ink">
                  Last update {s.accounting.lastUpdate ? utc(s.accounting.lastUpdate) : 'not read'};
                  valid for {seconds(s.accounting.validitySec)}; one update moves the value by at
                  most{' '}
                  {s.accounting.maxChangeBps === null
                    ? '—'
                    : pct(s.accounting.maxChangeBps / 10_000, 2)}
                  , at least {seconds(s.accounting.cooldownSec)} apart.
                </dd>
              </div>
            ) : null,
          )}
        </dl>
      ) : null}
    </Column>
  );
}

export function ConcreteExitColumn({ c }: { c: ConcreteFacts }) {
  const e = c.exit;
  const w = c.limits;
  return (
    <Column
      n={3}
      question="How do I get out?"
      answer="Exit terms are read from the contract; the queue is by epoch"
      chip={{
        text:
          e.queueActive === null
            ? 'Queue not read'
            : e.queueActive
              ? 'Withdrawal queue on'
              : 'Withdrawal queue off',
        tone: 'muted',
      }}
      rows={[
        {
          label: 'Withdrawal queue',
          value: e.queueActive === null ? '—' : e.queueActive ? 'On' : 'Off',
        },
        ...(e.epochId !== null
          ? [
              {
                label: 'Latest epoch',
                value: `${e.epochId}${e.epochState ? `, ${e.epochState}` : ''}`,
              },
            ]
          : []),
        ...(e.requestedShares !== null
          ? [
              {
                label: 'Shares requested this epoch',
                value: e.requestedShares.toLocaleString('en-US', { maximumFractionDigits: 2 }),
              },
            ]
          : []),
        {
          label: 'Withdrawal limit',
          value:
            w.withdrawUnlimited === null
              ? '—'
              : w.withdrawUnlimited
                ? 'None'
                : amount(w.withdrawMax, c.asset.symbol),
        },
        { label: 'Minimum withdrawal', value: amount(w.withdrawMin, c.asset.symbol) },
        {
          label: 'Hook on exit',
          value: e.exitHook ? 'Yes, who may exit is not established here' : 'None set',
        },
        ...(c.hooks?.lockSeconds
          ? [{ label: 'Deposit lock (hook)', value: seconds(c.hooks.lockSeconds) }]
          : []),
      ]}
    >
      <p className="text-[13px] text-muted">
        Concrete describes the exit in {link(CONCRETE_WITHDRAW_DOC, 'its withdrawal page')}. The
        contract shows whether the queue is on and which epoch it is in; it does not show when a
        request will be paid. Read at block {c.block.toLocaleString('en-US')}.
      </p>
    </Column>
  );
}

export function ConcreteFactsCard({ v, c }: { v: VaultSummary; c: ConcreteFacts }) {
  const base = v.netApy;
  const fixed = priceFixed(c);
  const l = c.limits;
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <div className="text-[15px] font-medium text-accent">
        <MetricLabel id="net-apy">APY, realized 30 days</MetricLabel>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <span className="font-mono text-[26px] leading-none font-medium sm:text-[32px]">
          <RollNumber value={pct(base)} />
        </span>
        <span className="text-[14px] text-muted">after fees in the price</span>
      </div>
      <p className="mt-2 text-[14px] text-muted">
        {base !== null
          ? `Change of the share price in ${c.asset.symbol} over 30 days, annualised and compounded by us.`
          : v.apyMissing === 'price-unchanged'
            ? `No APY: the share price has not changed over the ${c.history.length} days we hold${fixed ? ' (every day read at the same value)' : ''}. It follows the value the strategy reports, which has not moved it.`
            : 'No APY: the share price history is too short, or the newest read is over 3 days old.'}
      </p>
      <dl className="mt-6 grid grid-cols-2 border-t border-rule">
        <Fact
          label={<MetricLabel id="tvl" />}
          value={v.tvlUsd === null ? 'No USD price' : usd(v.tvlUsd)}
        />
        <Fact
          label={`Total assets in ${c.asset.symbol}`}
          value={
            c.totalAssets === null ? 'Accounting expired' : amount(c.totalAssets, c.asset.symbol)
          }
        />
        <Fact
          label={`Share price, ${c.asset.symbol}`}
          value={c.sharePrice === null ? '—' : c.sharePrice.toFixed(6)}
        />
        <Fact label="Access" value={ACCESS_TEXT[c.access.state]} />
        <Fact label="Performance fee" value={fee(c.performanceFee)} />
        <Fact
          label="Management fee"
          value={
            c.managementFee === null
              ? '—'
              : `${fee(c.managementFee)}${c.managementFee ? ' a year' : ''}`
          }
        />
        <Fact
          label="Deposit limit (total assets)"
          value={
            l.depositUnlimited === null
              ? '—'
              : l.depositUnlimited
                ? 'None'
                : amount(l.depositMax, c.asset.symbol)
          }
        />
        <Fact label="Minimum deposit" value={amount(l.depositMin, c.asset.symbol)} />
        <Fact
          label="Paused"
          value={c.paused === null ? 'Not readable on this version' : c.paused ? 'Yes' : 'No'}
        />
        <Fact
          label="Deposit hook"
          value={
            c.hooks?.target ? (
              <AddressRef chainId={c.chainId} address={c.hooks.target} />
            ) : (
              'None set'
            )
          }
        />
      </dl>

      <p className="mt-4 text-[13px] text-muted">
        Access: {c.access.basis}
        {fixed
          ? ` The share price read the same on each of the ${c.history.length} days we hold, so there is no measured yield.`
          : ''}
        {c.accountingExpired
          ? ' The strategy’s accounting has expired, so total assets cannot be read.'
          : ''}
      </p>
      {c.noUsdReason ? <p className="mt-2 text-[13px] text-muted">USD: {c.noUsdReason}</p> : null}

      <h3 className="mt-6 text-[14px] font-medium">Contracts</h3>
      <ul className="mt-2 text-[14px]">
        {[
          ['Vault and share token', c.address],
          ...c.strategies.map((s, i) => [`Strategy ${i + 1}`, s.address]),
        ].map(([label, address]) => (
          <li key={address} className="border-t border-rule py-3">
            <div className="flex items-baseline justify-between gap-4">
              <Marked mark={<ChainMark chainId={c.chainId} name={chainLabel(c.chainId)} />}>
                {label}
              </Marked>
            </div>
            <div className="mt-1 text-[13px] text-muted">
              <AddressRef chainId={c.chainId} address={address!} />
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-[12px] text-muted">
        Source: the vault contract on {chainLabel(c.chainId)}, read at block{' '}
        {c.block.toLocaleString('en-US')} ({utc(c.blockAt)})
        {c.assetUsd ? `; USD at ${c.assetUsd.source}, read ${utc(c.assetUsd.at)}` : ''}.
        {c.missing.length ? ` Not read: ${c.missing.join(', ')}.` : ''}
      </p>
    </Card>
  );
}

export function ConcreteAboutCard({ c }: { c: ConcreteFacts }) {
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader title="About this vault" subtitle="From the contract and Concrete’s docs" />
      <p className="mt-4 text-[14px] text-ink">
        {c.name} is a Concrete Earn V2 vault on {chainLabel(c.chainId)}: an ERC-4626 vault that
        takes {c.asset.symbol} and issues {c.symbol} shares. The vault’s total assets are its cached
        amount plus what its strategies report.
      </p>
      <p className="mt-4 text-[13px] text-muted">
        The vault list is a fixed list made on {CONCRETE_CHECKED_AT} from the factory contracts, for
        vaults above $100,000. {CONCRETE_NOT_READ.v1Note} The vault code is verified source (
        {link(
          c.version === 5 && c.key === 'delta-weeth'
            ? CONCRETE_INITMINTABLE_SOURCE
            : CONCRETE_IMPLEMENTATION_SOURCE,
          'Sourcify',
        )}
        ); strategy contracts are not always verified.
      </p>
      <p className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
        {link(CONCRETE_DOCS, 'Docs')}
        {link(CONCRETE_FEES_DOC, 'Fees')}
        {link(CONCRETE_AUDITS, 'Audit reports')}
      </p>
    </Card>
  );
}
