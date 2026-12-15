import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { deriveTerms } from '@bearing/core';
import { MetricLabel } from '@/components/metric-label';
import { RollNumber } from '@/components/roll-number';
import { Card, CardHeader, ChainMark, Marked } from '@/components/ui';
import { AddressRef } from '@/components/vault/address-ref';
import { Column, Fact } from '@/components/vault/nest';
import type { OnchainFacts, VaultSummary } from '@/lib/data';
import { chainLabel, date, num, pct, usd } from '@/lib/format';
import { houseApyOf } from '@/lib/house-apy';

/**
 * Sections of the vault page for savings tokens read on-chain (Sky, Ethena, Spark, Maple, Fluid,
 * Circle, Centrifuge). Every value is a contract read at one block; what the protocol's docs say
 * links to them. Facts, source and as-of; no verdicts.
 */

const A = 'text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink';

/** Some config sources carry a note after the address; link only the address. */
const urlIn = (s: string) => /https?:\/\/[^\s;,)]+/.exec(s)?.[0] ?? null;

function Source({ source, children }: { source: string; children: ReactNode }) {
  const href = urlIn(source);
  return href ? (
    <a href={href} target="_blank" rel="noreferrer" className={A}>
      {children}
    </a>
  ) : (
    <>{children}</>
  );
}

const amount = (v: number, unit: string) =>
  `${v >= 1e9 ? `${num(v / 1e9, 2)}B` : v >= 1e6 ? `${num(v / 1e6, 1)}M` : v >= 1e3 ? `${num(v / 1e3, 1)}K` : num(v, 2)} ${unit}`;

function cooldownText(s: number): string {
  if (s === 0) return 'None set now';
  if (s % 86_400 === 0) return `${s / 86_400} ${s === 86_400 ? 'day' : 'days'}`;
  return `${num(s / 3_600, 1)} hours`;
}

export function OnchainExposureColumn({ o }: { o: OnchainFacts }) {
  const p = o.product;
  return (
    <Column
      n={2}
      question="What am I exposed to?"
      answer={p.asset.address ? `${p.asset.symbol}, held through ${p.symbol}` : p.name}
      chip={{ text: 'Category from the issuer’s docs', tone: 'muted' }}
      rows={[
        ...(p.asset.address ? [{ label: 'Deposit asset', value: p.asset.symbol }] : []),
        { label: 'Chain counted', value: chainLabel(p.chainId) },
        ...o.holdsListed.map((h) => ({
          label: 'Holds shares of',
          value: (
            <>
              <Link href={`/vaults/${h.slug}`} className="hover:underline">
                {h.name}
              </Link>{' '}
              {usd(h.usd)}
            </>
          ),
        })),
        ...(o.heldBy ?? [])
          .filter((h) => h.usd)
          .map((h) => ({ label: `Held by ${h.label.split(' (')[0]}`, value: usd(h.usd) })),
      ]}
    >
      <p className="text-[13px] text-muted">
        {p.category.basis} (<Source source={p.category.source}>source</Source>).
      </p>
      {o.holdsListed.length ? (
        <p className="mt-2 text-[13px] text-muted">
          Those dollars are already in the other product’s TVL, so totals count them once.
        </p>
      ) : null}
    </Column>
  );
}

const EXIT_ANSWER: Record<string, string> = {
  instant: 'Withdraw at any time',
  daily: 'Within a day',
  weekly: 'Up to a week',
  monthly: 'Up to a month',
};

export function OnchainExitColumn({
  v,
  o,
  now,
}: {
  v: VaultSummary;
  o: OnchainFacts;
  now: number;
}) {
  const p = o.product;
  const terms = deriveTerms(v, { now });
  return (
    <Column
      n={3}
      question="How do I get out?"
      answer={EXIT_ANSWER[terms.exit] ?? 'Exit terms not on record'}
      chip={
        o.liquidity
          ? { text: 'Liquidity read from contract', tone: 'accent' }
          : { text: 'From the issuer’s docs', tone: 'muted' }
      }
      rows={[
        ...(o.liquidity
          ? [
              {
                label:
                  p.liquidity?.kind === 'asset-balance'
                    ? 'Idle cash in the vault'
                    : 'Withdrawable now',
                value: amount(o.liquidity.assets, p.asset.symbol),
              },
            ]
          : []),
        ...(o.cooldownSeconds !== null
          ? [{ label: 'Cooldown in the contract', value: cooldownText(o.cooldownSeconds) }]
          : []),
        ...(o.queuedShares !== null
          ? [{ label: 'Shares in the withdrawal queue', value: num(o.queuedShares, 0) }]
          : []),
        ...(terms.access !== 'unknown'
          ? [
              {
                label: 'Access',
                value:
                  terms.access === 'permissionless'
                    ? 'Permissionless'
                    : terms.access === 'kyc'
                      ? 'KYC required'
                      : 'Gated',
              },
            ]
          : []),
      ]}
    >
      <p className="text-[13px] text-muted">
        {terms.exitBasis
          ? `${terms.exitBasis.replace(/\.$/, '')}.`
          : 'The documents we read do not state how or when holders can redeem.'}
        {terms.accessBasis ? ` ${terms.accessBasis.replace(/\.$/, '')}.` : ''}
      </p>
      {o.liquidity ? <p className="mt-2 text-[13px] text-muted">{o.liquidity.label}.</p> : null}
    </Column>
  );
}

export function OnchainFactsCard({ v, o }: { v: VaultSummary; o: OnchainFacts }) {
  const p = o.product;
  const apy = houseApyOf(v);
  const ref = (address: string) => <AddressRef chainId={p.chainId} address={address} />;
  const supplyUnit = p.symbol;
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <div className="text-[15px] font-medium text-accent">
        <MetricLabel id="house-apy">30-day APY</MetricLabel>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <span className="font-mono text-[26px] leading-none font-medium sm:text-[32px]">
          <RollNumber value={pct(apy)} />
        </span>
        <span className="text-[14px] text-muted">after fees in the price</span>
      </div>
      <p className="mt-2 text-[14px] text-muted">
        {apy === null
          ? 'No 30-day APY: fewer than 27 days of this token’s price have been read.'
          : `Change of the price read on-chain over ${num(v.houseApy!.days, 0)} days, annualised and compounded by us.`}
        {p.rewardsInPrice
          ? ' The price also carries any reward programme the protocol pays into it.'
          : ''}
      </p>
      <dl className="mt-6 grid grid-cols-2 border-t border-rule">
        <Fact
          label={<MetricLabel id="tvl" />}
          value={v.tvlUsd === null ? amount(o.tvlAsset ?? 0, p.asset.symbol) : usd(v.tvlUsd)}
        />
        <Fact label="Supply" value={amount(o.totalSupply ?? 0, supplyUnit)} />
        <Fact
          label={p.price.kind === 'oracle' ? 'Price' : 'Share price'}
          value={o.sharePrice === null ? '—' : `${o.sharePrice.toFixed(6)} ${p.asset.symbol}`}
        />
        <Fact label="Price as of" value={o.priceAt ? date(o.priceAt) : '—'} />
        {o.currentRate ? (
          <Fact
            label={`Rate now, ${o.currentRate.kind === 'apr' ? 'APR' : 'APY'}`}
            value={pct(o.currentRate.value)}
          />
        ) : null}
        {o.rewardsApr !== null && o.rewardsApr !== undefined ? (
          <Fact label="Reward rate now, APR" value={pct(o.rewardsApr)} />
        ) : null}
        {p.asset.address && o.assetUsd ? (
          <Fact label={`${p.asset.symbol} price`} value={`$${o.assetUsd.price.toFixed(4)}`} />
        ) : null}
        <Fact
          label="Chain"
          value={
            <Marked mark={<ChainMark chainId={p.chainId} name={chainLabel(p.chainId)} />}>
              {chainLabel(p.chainId)}
            </Marked>
          }
        />
        <Fact label="Share token" value={ref(p.address)} />
        {p.price.kind === 'oracle' ? (
          <Fact label="Price oracle" value={ref(p.price.oracle)} />
        ) : p.price.kind === 'centrifuge-vault' ? (
          <Fact label="Centrifuge vault" value={ref(p.price.vault)} />
        ) : null}
        {p.queue ? <Fact label="Withdrawal queue" value={ref(p.queue.address)} /> : null}
      </dl>
      <p className="mt-4 text-[12px] text-muted">
        Contract reads at {chainLabel(p.chainId)} block {num(o.block ?? 0, 0)}
        {o.blockTime ? `, ${date(o.blockTime)}` : ''}.
        {o.assetUsd && p.asset.address
          ? ` USD price: ${o.assetUsd.source}, ${date(o.assetUsd.at)}.`
          : ''}
        {v.tvlUsd === null
          ? ` No USD price for ${p.asset.symbol} is read, so the TVL is in ${p.asset.symbol} and stays out of the totals.`
          : ''}
        {o.currentRate
          ? ` Rate now: ${o.currentRate.label}; a current rate, not the 30-day APY.`
          : ''}
      </p>
    </Card>
  );
}

export function OnchainAboutCard({ o }: { o: OnchainFacts }) {
  const p = o.product;
  const addressHref = urlIn(p.addressSource.url);
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader title="What is counted" subtitle="Which supply is in the TVL, and the sources" />
      <p className="mt-4 text-[14px] break-words text-ink">{p.supplyRule}</p>
      {p.overlapNote ? <p className="mt-3 text-[14px] text-muted">{p.overlapNote}</p> : null}
      {p.fees ? (
        <p className="mt-3 text-[14px] text-muted">
          Fees: {p.fees.basis} (<Source source={p.fees.source}>source</Source>).
        </p>
      ) : null}
      {p.pause ? (
        <p className="mt-3 text-[14px] text-muted">
          Pause: {p.pause.basis} (<Source source={p.pause.source}>source</Source>).
        </p>
      ) : null}
      <p className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
        {[
          [p.docsUrl, 'Product docs'],
          ...(addressHref
            ? [[addressHref, `Contract address list, ${date(p.addressSource.checkedAt)}`]]
            : []),
        ].map(([href, text]) => (
          <a
            key={text}
            href={href}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 hover:text-accent hover:underline"
          >
            {text} <ExternalLink size={13} />
          </a>
        ))}
      </p>
    </Card>
  );
}
