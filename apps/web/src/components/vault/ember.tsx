import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  SUI_CHAIN_ID,
  emberAppUrl,
  emberExitDays,
  emberLastMove,
  emberOnchainFee,
  emberVaultSlug,
} from '@bearing/core';
import { AddressRef } from '@/components/vault/address-ref';
import { Column, Fact } from '@/components/vault/nest';
import { MetricLabel } from '@/components/metric-label';
import { RollNumber } from '@/components/roll-number';
import { Card, CardHeader, ChainMark, Marked } from '@/components/ui';
import {
  emberOnchainSeries,
  emberUsesOnchain,
  type EmberFacts,
  type VaultSummary,
} from '@/lib/data';
import { chainLabel, date, pct, usd, utcStamp } from '@/lib/format';

/**
 * Ember sections of the vault page. Facts, no verdicts. Values come from Ember's public Vaults
 * API, except where a vault lives on a chain we read (Ethereum, Monad, Base, Sui): there the share
 * price series (EVM), TVL per chain, cap, pause flags and the management and redemption fees are
 * contract or vault-object reads (`e.onchain`, `chains[].onchain`). The APY is ours,
 * from the daily share price. Ember's target APY is shown as a target, never as a yield.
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

const day = (ms: number) => date(new Date(ms).toISOString());
const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
/** Fees go down to 0.05%, which two decimals keep. */
const fee = (r: number | null) => (r === null ? '—' : r === 0 ? 'None' : pct(r));
const amount = (n: number) =>
  n.toLocaleString('en-US', { maximumFractionDigits: n >= 1000 ? 0 : 2 });

/**
 * Management and redemption fees: read from the contracts (EVM) and vault objects (Sui) when every
 * chain the vault is open on was read and they agree, else Ember's API figure.
 */
function fees(e: EmberFacts) {
  const management = emberOnchainFee(e.chains, (c) => c.managementFee);
  const redemption = emberOnchainFee(e.chains, (c) => c.redemptionFee);
  return {
    management: management ?? e.managementFee,
    managementOnchain: management !== null,
    redemption: redemption ?? e.redemptionFee,
    redemptionOnchain: redemption !== null,
  };
}

/** Where a read was taken: a block on an EVM chain, a checkpoint on Sui. */
const readAt = (chainId: number, n: number) =>
  `${chainId === SUI_CHAIN_ID ? 'checkpoint' : 'block'} ${n}`;

/** Shares of other vaults, largest first, with the page of each vault that has one here. */
function held(e: EmberFacts, listed: Map<string, string>) {
  return e.heldInEmber
    .filter((h) => h.usd >= 1)
    .toSorted((a, b) => b.usd - a.usd)
    .map((h) => ({
      key: h.symbol ?? 'unnamed',
      usd: h.usd,
      name:
        h.symbol === null
          ? 'Ember vaults the report does not name'
          : (listed.get(h.symbol) ?? h.symbol),
      href: h.symbol && listed.has(h.symbol) ? `/vaults/${emberVaultSlug(h.symbol)}` : null,
    }));
}

export function EmberExposureColumn({
  e,
  v,
  listed,
}: {
  e: EmberFacts;
  v: VaultSummary;
  /** Receipt symbol to vault name, for the Ember vaults listed here. */
  listed: Map<string, string>;
}) {
  const inEmber = held(e, listed);
  // Ember itself is told by vault below, with links.
  const protocols = (e.capital?.protocols ?? []).filter(
    (p) => p.usd >= 1 && !/^ember( protocol)?$/i.test(p.name),
  );
  return (
    <Column
      n={2}
      question="What am I exposed to?"
      answer={e.strategy ?? 'Strategy not stated'}
      chip={{
        text: e.managers.length ? `Run by ${e.managers.join(' and ')}` : 'Manager not named',
        tone: 'muted',
      }}
      rows={[
        { label: 'Deposit token', value: e.deposit.symbol || '—' },
        { label: 'Share token', value: e.symbol },
        ...(v.tvlHeldInListedUsd
          ? [{ label: 'Held in other Ember vaults', value: usd(v.tvlHeldInListedUsd) }]
          : []),
        ...(e.capital?.navUsd ? [{ label: 'Assets reported', value: usd(e.capital.navUsd) }] : []),
      ]}
    >
      {protocols.length + inEmber.length ? (
        <ul className="flex flex-col gap-1.5 text-[14px]">
          {inEmber.map((h) => (
            <li key={h.key} className="flex justify-between gap-4">
              <span className="min-w-0 break-words">
                {h.href ? (
                  <Link href={h.href} className="hover:underline">
                    {h.name}
                  </Link>
                ) : (
                  h.name
                )}
              </span>
              <span className="shrink-0 font-mono text-muted">{usd(h.usd)}</span>
            </li>
          ))}
          {protocols.slice(0, 8).map((p) => (
            <li key={p.name} className="flex justify-between gap-4">
              <span className="min-w-0 break-words">{p.name}</span>
              <span className="shrink-0 font-mono text-muted">{usd(p.usd)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mt-3 text-[13px] text-muted">
        {e.capital
          ? `Positions by place, from Ember’s proof of capital report. Net of what is borrowed there; balances kept in wallets and at custodians are not in the list.`
          : 'Ember publishes no proof of capital report for this vault, so there are no positions here.'}
      </p>
    </Column>
  );
}

export function EmberExitColumn({ e }: { e: EmberFacts }) {
  const n = emberExitDays(e);
  const f = fees(e);
  const stated = e.withdrawalText ?? (e.withdrawalDays === null ? null : days(e.withdrawalDays));
  return (
    <Column
      n={3}
      question="How do I get out?"
      answer={
        e.withdrawalsDisabled
          ? 'Withdrawals disabled'
          : stated === null
            ? 'Exit time not stated'
            : e.withdrawalText
              ? e.withdrawalText
              : `${stated} after the request`
      }
      chip={{
        text: e.withdrawalsDisabled
          ? 'Tag in Ember’s API'
          : e.instant
            ? 'Instant exit offered'
            : stated === null
              ? 'Not in the API'
              : 'Period stated by Ember',
        tone: e.withdrawalsDisabled ? 'stale' : 'muted',
      }}
      rows={[
        {
          label: 'Withdrawal period',
          value: stated ?? '—',
          tone: stated === null ? 'faint' : undefined,
        },
        { label: 'Redemption fee', value: fee(f.redemption) },
        ...(e.instant
          ? [
              { label: 'Instant exit fee', value: fee(e.instant.fee) },
              { label: 'Held back until settlement', value: pct(e.instant.holdback, 0) },
              ...(e.instant.availableUsd === null
                ? []
                : [{ label: 'Instant capacity now', value: usd(e.instant.availableUsd) }]),
            ]
          : []),
      ]}
    >
      <p className="text-[13px] text-muted">
        {e.withdrawalsDisabled
          ? 'Ember tags this vault “Withdrawal Disabled”. The period below is the one its API still states.'
          : 'A withdrawal is a request in a queue that the vault’s operator processes at the share price.'}
        {e.instant && !e.withdrawalsDisabled
          ? ' Ember Atomic can buy the shares at once, for the fee below, while it has capacity.'
          : ''}
        {n !== null && n > 31 ? ' That is longer than a month.' : ''}
        {e.withdrawalAllowlist ? ' Ember’s API marks withdrawals as restricted.' : ''}
        {f.redemptionOnchain
          ? ' The redemption fee is read from the vault on each chain.'
          : ' The redemption fee is Ember’s API figure.'}
      </p>
    </Column>
  );
}

const pausedText = (d: boolean | null, w: boolean | null) =>
  d && w
    ? 'deposits and withdrawals paused'
    : d
      ? 'deposits paused'
      : w
        ? 'withdrawals paused'
        : null;

export function EmberFactsCard({ v, e }: { v: VaultSummary; e: EmberFacts }) {
  const base = v.netApy;
  const chainSeries = emberUsesOnchain(e);
  const history = chainSeries ? emberOnchainSeries(e) : e.history;
  const main = chainSeries
    ? e.chains.find((c) => c.chainId === e.onchain!.chainId && c.address === e.onchain!.address)
        ?.onchain
    : null;
  // The head read when the series is on-chain (the series itself stops at the last 00:00 UTC).
  const last: [number, number] | undefined =
    main?.sharePrice != null ? [Date.parse(main.blockAt), main.sharePrice] : history.at(-1);
  const moved = emberLastMove(history);
  const chainTvl = v.fieldSources?.tvl.includes('on-chain') ?? false;
  const read = e.chains.filter((c) => c.onchain);
  const f = fees(e);
  const allowList = e.chains.some((c) => c.status === 'active' && c.onchain?.depositAllowList);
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
          ? `Change of the daily share price in ${e.deposit.symbol} over 30 days, ${chainSeries ? `read on-chain on ${chainLabel(e.onchain!.chainId)} once a day, ` : ''}annualised and compounded by us.`
          : v.apyMissing === 'price-unchanged'
            ? `No APY: the share price has not changed in the last 30 days${moved ? `, the last change was on ${day(moved)}` : ` nor in the ${history.length} days we hold`}.`
            : `No APY: ${chainSeries ? 'the share price read on-chain' : 'Ember’s API'} gave no share price near 30 days back, or the newest is over 3 days old.`}
      </p>
      <dl className="mt-6 grid grid-cols-2 border-t border-rule">
        <Fact label={<MetricLabel id="tvl" />} value={usd(v.tvlUsd)} />
        <Fact label="Depositors" value={e.depositors?.toLocaleString('en-US') ?? '—'} />
        <Fact
          label={`Share price, ${e.deposit.symbol}`}
          value={last ? (last[1] >= 100 ? last[1].toFixed(2) : last[1].toFixed(6)) : '—'}
        />
        <Fact label="Price last changed" value={moved ? day(moved) : 'Not in our 120 days'} />
        <Fact label="Price updates" value={e.priceUpdates ?? '—'} />
        <Fact label="Target APY (Ember)" value={e.targetApy === null ? '—' : pct(e.targetApy)} />
        <Fact label="Performance fee" value={fee(e.performanceFee)} />
        <Fact label="Management fee" value={fee(f.management)} />
        <Fact label="Created" value={e.createdAt ? date(e.createdAt) : '—'} />
        <Fact
          label="Access"
          value={
            e.kycRequired
              ? 'KYC required'
              : e.isPrivate
                ? 'Private'
                : allowList
                  ? 'Deposit allow-list'
                  : 'Not stated'
          }
        />
      </dl>

      <h3 className="mt-6 text-[14px] font-medium">Where it is deployed</h3>
      <ul className="mt-2 text-[14px]">
        {e.chains.map((c) => {
          const o = c.onchain ?? null;
          // The rows add up to the headline: contract reads when the TVL is theirs, else Ember's.
          const ours = chainTvl && o !== null;
          const total = ours ? o.totalAssets : c.totalAssets;
          const cap = ours ? o.cap : c.cap;
          const halted = o ? pausedText(o.depositsPaused, o.withdrawalsPaused) : null;
          return (
            <li key={c.chainId} className="border-t border-rule py-3">
              <div className="flex items-baseline justify-between gap-4">
                <Marked mark={<ChainMark chainId={c.chainId} name={chainLabel(c.chainId)} />}>
                  {chainLabel(c.chainId)}
                  {c.status && c.status !== 'active' ? `, ${c.status} in Ember’s API` : ''}
                  {halted ? `, ${halted} in the contract` : ''}
                </Marked>
                <span className="shrink-0 font-mono">{usd(ours ? o.tvlUsd : c.tvlUsd)}</span>
              </div>
              <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[13px] text-muted">
                <AddressRef chainId={c.chainId} address={c.address} />
                {cap !== null && total !== null ? (
                  <span>
                    {amount(total)} of {amount(cap)} {e.deposit.symbol} cap
                  </span>
                ) : null}
              </div>
              <div className="mt-1 text-[12px] text-faint">
                {o === null
                  ? 'Ember’s API; we do not read this chain'
                  : ours
                    ? `Read on-chain at ${readAt(c.chainId, o.block)}, ${utcStamp(o.blockAt)}`
                    : `Ember’s API at ${utcStamp(e.fetchedAt)}. ${c.chainId === SUI_CHAIN_ID ? 'Vault object' : 'Contract'} at ${readAt(c.chainId, o.block)}, ${utcStamp(o.blockAt)}: ${o.totalAssets === null ? 'no total' : `${amount(o.totalAssets)} ${e.deposit.symbol}`}${o.cap === null ? '' : ` of ${amount(o.cap)} cap`}`}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-[12px] text-muted">
        {read.length
          ? `${chainSeries ? 'Share price and APY are read on-chain. ' : read.some((c) => c.chainId !== SUI_CHAIN_ID) ? 'The share price and APY are Ember’s API series until 30 days are read on-chain. ' : 'The share price series and APY are Ember’s API figures: we read the Sui vault now, not its past prices. '}${chainTvl ? 'The TVL is the sum of the vaults’ total assets read on-chain times the coin’s USD price. ' : 'The TVL is Ember’s figure: the vault also lives on a chain we do not read, or its coin has no USD price. '}${f.managementOnchain ? 'The management fee is read on-chain. ' : ''}Depositors, the performance fee, the withdrawal period, the target and the proof of capital are Ember’s API figures. `
          : 'Every figure is from Ember’s API: the vault lives on chains we do not read. '}
        The target is Ember’s own figure and not a measurement.
      </p>
    </Card>
  );
}

export function EmberAboutCard({ e }: { e: EmberFacts }) {
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader title="About this vault" subtitle="As Ember’s API describes it" />
      {e.description ? (
        <p className="mt-4 text-[14px] break-words whitespace-pre-line text-ink">{e.description}</p>
      ) : (
        <p className="mt-4 text-[14px] text-muted">Ember’s API gives no description.</p>
      )}
      {e.deprecated ? (
        <p className="mt-4 text-[14px] text-muted">Ember tags this vault “Deprecated”.</p>
      ) : null}
      <p className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
        {link(emberAppUrl(e.symbol), 'Vault in the Ember app')}
        {link(`https://vaults.api.prod.ember.so/api/v2/vaults/poc/${e.id}`, 'Proof of capital')}
        {link('https://learn.ember.so/ember-protocol/core-concepts', 'Ember docs')}
      </p>
    </Card>
  );
}
