import { ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  PARETO_ADDRESS_LIST,
  PARETO_CHECKED_AT,
  PARETO_FEES_DOC,
  PARETO_IMPLEMENTATION_SOURCE,
  PARETO_LIQUIDITY_DOC,
  PARETO_LIVE_VAULTS,
  PARETO_RATE_BASIS,
  paretoEpochState,
} from '@bearing/core';
import { AddressRef } from '@/components/vault/address-ref';
import { Column, Fact } from '@/components/vault/nest';
import { MetricLabel } from '@/components/metric-label';
import { RollNumber } from '@/components/roll-number';
import { Card, CardHeader, ChainMark, Marked } from '@/components/ui';
import type { ParetoFacts, VaultSummary } from '@/lib/data';
import { chainLabel, date, pct, usd } from '@/lib/format';

/**
 * Pareto sections of the vault page. Facts, source and as-of; no verdicts. Every value is read
 * from the vault contracts at the block named in the card; the APY is ours, from the change of the
 * share price. The stated rate is the one set for the epoch and is shown apart, labelled as such.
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
const day = (ms: number) => date(new Date(ms).toISOString());
/** Fees go down to 0.05% or none: two decimals, and "None" for zero. */
const fee = (r: number | null) => (r === null ? '—' : r === 0 ? 'None' : pct(r));
const amount = (n: number, symbol: string) =>
  `${n.toLocaleString('en-US', { maximumFractionDigits: symbol === 'WBTC' ? 4 : 0 })} ${symbol}`;
const lengthOf = (sec: number | null) =>
  sec === null ? '—' : `${Math.round((sec / 86_400) * 10) / 10} days`;

/** Where the epoch is, as a sentence and a chip tone. */
function epochText(p: ParetoFacts, now: number): { text: string; tone: 'muted' | 'stale' | 'up' } {
  const state = paretoEpochState(p, now);
  const end = p.epoch.endsAt ? day(Date.parse(p.epoch.endsAt)) : null;
  if (state === 'defaulted') return { text: 'Borrower defaulted (contract flag)', tone: 'stale' };
  if (state === 'running')
    return { text: end ? `Epoch runs until ${end}` : 'Epoch running', tone: 'muted' };
  if (state === 'overdue')
    return {
      text: `Epoch still running; its end date, ${end}, has passed`,
      tone: 'stale',
    };
  if (state === 'between') return { text: 'Between epochs', tone: 'up' };
  return { text: 'Epoch state not read', tone: 'muted' };
}

export function ParetoExposureColumn({ p }: { p: ParetoFacts }) {
  return (
    <Column
      n={2}
      question="What am I exposed to?"
      answer={`A credit facility to ${p.borrower.name}`}
      chip={{ text: `Curator ${p.curator}`, tone: 'muted' }}
      rows={[
        {
          label: 'Borrower',
          value: p.borrower.address ? (
            <span className="inline-flex flex-wrap items-baseline justify-end gap-x-2">
              <span>{p.borrower.name}</span>
              <AddressRef chainId={p.chainId} address={p.borrower.address} />
            </span>
          ) : (
            p.borrower.name
          ),
        },
        ...(p.vertical ? [{ label: 'Borrower vertical', value: p.vertical }] : []),
        { label: 'Deposit token', value: p.asset.symbol },
        {
          label: 'Share token (AA)',
          value: <AddressRef chainId={p.chainId} address={p.token} />,
        },
        {
          label: 'Junior (BB) tranche supply',
          value:
            p.juniorSupply === null ? '—' : p.juniorSupply === 0 ? 'None' : String(p.juniorSupply),
        },
      ]}
    >
      <p className="text-[13px] text-muted">
        The deposits of the vault are lent to this one borrower for each epoch. The borrower’s name
        is from {link(PARETO_LIVE_VAULTS, 'Pareto’s live-vaults page')}, which ties it to this
        vault’s token ({PARETO_CHECKED_AT}); the borrower address is read from the strategy
        contract. What the borrower does with the money is not shown by the contracts, and nothing
        here is read from the borrower’s side.
      </p>
    </Column>
  );
}

export function ParetoExitColumn({ p, now }: { p: ParetoFacts; now: number }) {
  const state = epochText(p, now);
  const early = p.earlyExit;
  return (
    <Column
      n={3}
      question="How do I get out?"
      answer="Request between epochs, claim after the next epoch settles"
      chip={{ text: state.text, tone: state.tone }}
      rows={[
        { label: 'Epoch length', value: lengthOf(p.epoch.durationSec) },
        { label: 'Buffer after an epoch', value: lengthOf(p.epoch.bufferSec) },
        {
          label: 'Withdrawal requests open now',
          value: p.requestsOpen === null ? '—' : p.requestsOpen ? 'Yes' : 'No',
        },
        {
          label: 'Deposits while an epoch runs',
          value: p.midEpochDeposits === null ? '—' : p.midEpochDeposits ? 'Allowed' : 'Not allowed',
        },
        {
          label: 'Early exit',
          value:
            early === null
              ? '—'
              : early.enabled
                ? `On, if the rate falls by more than ${early.aprDropPp ?? '—'} pp`
                : 'Off',
        },
        ...(p.queue
          ? [
              {
                label: 'Withdrawal queue',
                value: <AddressRef chainId={p.chainId} address={p.queue} />,
              },
            ]
          : []),
      ]}
    >
      <p className="text-[13px] text-muted">
        While an epoch runs the vault contract reports <span className="font-mono">paused</span> as
        true. That is the normal cycle, not an incident. Pareto describes the exit in{' '}
        {link(PARETO_LIQUIDITY_DOC, 'its liquidity page')}: a request between epochs is claimed once
        the next epoch has settled. The terms above are read from the contract at block{' '}
        {p.block.toLocaleString('en-US')}.
      </p>
    </Column>
  );
}

export function ParetoFactsCard({ v, p }: { v: VaultSummary; p: ParetoFacts }) {
  const base = v.netApy;
  const last = p.history.at(-1);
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
          ? `Change of the share price in ${p.asset.symbol} over 30 days, annualised and compounded by us.`
          : v.apyMissing === 'price-unchanged'
            ? `No APY: the share price has not changed in the last 30 days${last ? `, we hold ${p.history.length} days of it` : ''}. It moves when an epoch settles.`
            : 'No APY: no share price was read near 30 days back, or the newest is over 3 days old.'}
      </p>
      <dl className="mt-6 grid grid-cols-2 border-t border-rule">
        <Fact label={<MetricLabel id="tvl" />} value={usd(v.tvlUsd)} />
        <Fact
          label={`Value in ${p.asset.symbol}`}
          value={p.tvlAsset === null ? '—' : amount(p.tvlAsset, p.asset.symbol)}
        />
        <Fact
          label="Stated rate (set for the epoch)"
          value={p.statedApr === null ? '—' : pct(p.statedApr, 2)}
        />
        <Fact
          label="Interest of the last epoch"
          value={p.lastEpochInterest === null ? '—' : amount(p.lastEpochInterest, p.asset.symbol)}
        />
        <Fact
          label={`Share price, ${p.asset.symbol}`}
          value={p.sharePrice === null ? '—' : p.sharePrice.toFixed(6)}
        />
        <Fact label="Performance fee" value={fee(p.performanceFee)} />
        <Fact
          label="Management fee"
          value={
            p.managementFee === null ? 'Not in this contract' : `${fee(p.managementFee)} a year`
          }
        />
        <Fact
          label="Deposit limit"
          value={p.limit === null ? 'None' : amount(p.limit, p.asset.symbol)}
        />
        <Fact
          label="Wallet check"
          value={
            p.wallet.keyring ? (
              <AddressRef chainId={p.chainId} address={p.wallet.keyring} />
            ) : (
              'None set'
            )
          }
        />
        <Fact label="Rate type (Pareto docs)" value={p.rate ?? 'Not stated'} />
      </dl>

      <p className="mt-4 text-[13px] text-muted">
        {PARETO_RATE_BASIS}
        {p.statedApr === 0
          ? ' The stated rate of this vault reads 0 on the contract; the interest recorded for the last epoch is shown above.'
          : ''}
      </p>

      <h3 className="mt-6 text-[14px] font-medium">Contracts</h3>
      <ul className="mt-2 text-[14px]">
        {[
          ['Vault (deposits, requests and claims)', p.address],
          ['AA tranche token (share)', p.token],
          ['Strategy', p.strategy],
        ].map(([label, address]) => (
          <li key={address} className="border-t border-rule py-3">
            <div className="flex items-baseline justify-between gap-4">
              <Marked mark={<ChainMark chainId={p.chainId} name={chainLabel(p.chainId)} />}>
                {label}
              </Marked>
            </div>
            <div className="mt-1 text-[13px] text-muted">
              <AddressRef chainId={p.chainId} address={address!} />
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-[12px] text-muted">
        Source: the vault contracts on {chainLabel(p.chainId)}, read at block{' '}
        {p.block.toLocaleString('en-US')} ({utc(p.blockAt)}); USD at the Chainlink{' '}
        {p.asset.symbol === 'WBTC' ? 'BTC' : p.asset.symbol} / USD price
        {p.assetUsd ? ` read ${utc(p.assetUsd.at)}` : ''}.
        {p.missing.length ? ` Not read: ${p.missing.join(', ')}.` : ''}
      </p>
    </Card>
  );
}

export function ParetoAboutCard({ p }: { p: ParetoFacts }) {
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader title="About this vault" subtitle="From the contracts and Pareto’s docs" />
      <p className="mt-4 text-[14px] text-ink">
        {p.name} is a Pareto credit vault on {chainLabel(p.chainId)}. Depositors put in{' '}
        {p.asset.symbol} between epochs and hold AA tranche tokens; the vault lends the deposits to{' '}
        {p.borrower.name} for the epoch at the rate set for it, and the token price steps up when
        the epoch settles.
      </p>
      <p className="mt-4 text-[13px] text-muted">
        The vault list follows Pareto’s published address list; no contract lists the vaults.{' '}
        {p.managementFee === null ? (
          'This vault runs an older implementation of the contract, without a management fee.'
        ) : (
          <>
            The vault contract is verified source ({link(PARETO_IMPLEMENTATION_SOURCE, 'Sourcify')}
            ).
          </>
        )}
      </p>
      <p className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
        {link(PARETO_LIVE_VAULTS, 'Live vaults')}
        {link(PARETO_ADDRESS_LIST, 'Contract addresses')}
        {link(PARETO_FEES_DOC, 'Fees')}
      </p>
    </Card>
  );
}
