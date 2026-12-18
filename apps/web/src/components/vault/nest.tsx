import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { NEST_REVIEWED_EXIT, nestAppUrl, nestVaultSlug, PLUME_CHAIN_ID } from '@bearing/core';
import { NEST_VAULT_LISTING } from '@bearing/registry';
import { AddressRef } from '@/components/vault/address-ref';
import { MetricLabel } from '@/components/metric-label';
import { RollNumber } from '@/components/roll-number';
import { Card, CardHeader, ChainMark, Marked, Pill } from '@/components/ui';
import type { NestFacts, VaultSummary } from '@/lib/data';
import { chainLabel, date, num, pct, usd, utcStamp } from '@/lib/format';

/**
 * Nest (Plume) sections of the vault page. Facts, no verdicts. The vault and its contracts, the
 * share price, its daily history, fees, pause flags, TVL (the share count posted on Plume) and the
 * holdings in other Nest vaults are read on chain by our indexer (`n.onchain`, `n.heldSource`); the
 * target composition, holders, deposit assets, liquidity schedule and Nest's own APY figures come
 * from Nest's public Core API (api.nest.credit/v1). The APY windows are ours, from the daily share
 * price.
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

const plume = (address: string) => <AddressRef chainId={PLUME_CHAIN_ID} address={address} />;

export function Fact({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div className="min-w-0 border-b border-rule py-4 pr-3 sm:pr-4 [&:nth-child(even)]:border-l [&:nth-child(even)]:pl-3 sm:[&:nth-child(even)]:pl-5">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="mt-1 font-mono text-[15px] break-words">{value}</dd>
    </div>
  );
}

type Row = { label: string; value: ReactNode; tone?: 'faint' };

export function Column({
  n,
  question,
  answer,
  chip,
  children,
  rows,
}: {
  n: number;
  question: string;
  answer: ReactNode;
  chip: { text: string; tone: 'up' | 'down' | 'stale' | 'muted' | 'accent' };
  children?: ReactNode;
  rows: Row[];
}) {
  return (
    <section
      id={['earn', 'exposure', 'exit'][n - 1]}
      className="scroll-mt-32 border-t border-rule px-4 py-5 first:border-t-0 max-sm:scroll-mt-20 sm:px-6 lg:border-t-0 lg:border-l lg:px-8 lg:py-7 lg:first:border-l-0"
    >
      <h2 className="flex items-center gap-3 text-[14px] font-normal text-muted">
        <span className="inline-flex size-6 items-center justify-center rounded-full bg-ink font-mono text-[12px] text-white">
          {n}
        </span>
        {question}
      </h2>
      <div className="mt-5 text-[22px] leading-8 font-medium tracking-tight">{answer}</div>
      <div className="mt-2 flex h-6 items-center">
        <Pill tone={chip.tone}>{chip.text}</Pill>
      </div>
      <div className="mt-5 min-h-[10px]">{children}</div>
      <dl className="mt-5">
        {rows.map((r) => (
          <div
            key={r.label}
            className="flex min-h-11 items-baseline justify-between gap-4 border-b border-rule py-3 text-[14px] last:border-b-0"
          >
            <dt className="text-muted">{r.label}</dt>
            <dd
              className={`min-w-0 text-right font-mono text-[14px] break-words ${r.tone ? 'text-faint' : 'text-ink'}`}
            >
              {r.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * When the fields only Nest's API has were read in an earlier run (the API failed since): said
 * next to those fields. Null when they are from this snapshot.
 */
function apiAsOf(n: NestFacts): string | null {
  if (!n.apiFetchedAt) return 'Nest’s API has not been read for this snapshot.';
  return n.apiFetchedAt < n.fetchedAt
    ? `From Nest’s API as of ${utcStamp(n.apiFetchedAt)}: it has not answered since.`
    : null;
}

/** False for a vault Nest's public list does not include (listed here from the chain alone). */
const inNestList = (n: NestFacts) => n.apiListed !== false;

/** Held Nest vaults, with their names and pages here where they have one. */
function heldLinks(n: NestFacts, listed: ReadonlyMap<string, string>) {
  return n.heldInNest
    .filter((h) => h.usd >= 1)
    .toSorted((a, b) => b.usd - a.usd)
    .map((h) => ({
      ...h,
      name: listed.get(h.slug) ?? n.composition.find((c) => c.slug === h.slug)?.name ?? h.slug,
      href: listed.has(h.slug) ? `/vaults/${nestVaultSlug(h.slug)}` : null,
    }));
}

export function NestExposureColumn({
  n,
  v,
  listed,
}: {
  n: NestFacts;
  v: VaultSummary;
  /** Nest vaults with a page here: slug to name. */
  listed: ReadonlyMap<string, string>;
}) {
  const held = heldLinks(n, listed);
  const heldVia =
    n.heldSource === 'on-chain'
      ? ' (share balances on Plume, Ethereum and Monad, read on chain)'
      : '';
  return (
    <Column
      n={2}
      question="What am I exposed to?"
      answer={
        n.composition.length
          ? `${n.composition.length} target holding${n.composition.length === 1 ? '' : 's'}`
          : held.length
            ? `${held.length} Nest vault${held.length === 1 ? '' : 's'} held`
            : 'Holdings not listed'
      }
      chip={{ text: 'Real-world assets', tone: 'muted' }}
      rows={[
        { label: 'Deposit assets', value: n.depositAssets.join(', ') || '—' },
        { label: 'Share token', value: n.symbol ?? '—', tone: n.symbol ? undefined : 'faint' },
        { label: 'Accounting chain', value: chainLabel(PLUME_CHAIN_ID) },
        ...(v.tvlHeldInListedUsd
          ? [{ label: 'Held in other listed Nest vaults', value: usd(v.tvlHeldInListedUsd) }]
          : []),
      ]}
    >
      {n.composition.length ? (
        <ul className="flex flex-col gap-1.5 text-[14px]">
          {n.composition.map((c) => (
            <li key={c.slug}>
              {listed.has(c.slug) ? (
                <Link href={`/vaults/${nestVaultSlug(c.slug)}`} className="hover:underline">
                  {c.name}
                </Link>
              ) : (
                c.name
              )}
            </li>
          ))}
        </ul>
      ) : !inNestList(n) && held.length ? (
        <ul className="flex flex-col gap-1.5 text-[14px]">
          {held.map((h) => (
            <li key={h.slug} className="flex justify-between gap-4">
              {h.href ? (
                <Link href={h.href} className="min-w-0 hover:underline">
                  {h.name}
                </Link>
              ) : (
                <span className="min-w-0">{h.name}</span>
              )}
              <span className="font-mono">{usd(h.usd)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {inNestList(n) ? (
        <p className="mt-3 text-[13px] text-muted">
          Target composition as Nest’s API lists it, not current weights.
          {apiAsOf(n) ? ` ${apiAsOf(n)}` : ''}
          {held.length
            ? ` Now held in other Nest vaults${heldVia}: ${held.map((h) => `${h.name} ${usd(h.usd)}`).join(', ')}.`
            : ''}
        </p>
      ) : (
        <p className="mt-3 text-[13px] text-muted">
          Nest’s public list does not include this vault, so no target composition is stated.
          {held.length
            ? ` Above: the shares of other Nest vaults it holds now${heldVia}, in USD.`
            : ' It holds no shares of other Nest vaults on the chains we read.'}
        </p>
      )}
    </Column>
  );
}

export function NestExitColumn({ n }: { n: NestFacts }) {
  const s = n.liquiditySchedule;
  const stated = NEST_REVIEWED_EXIT[n.slug];
  return (
    <Column
      n={3}
      question="How do I get out?"
      answer={
        stated?.days !== undefined
          ? `Typically ${stated.days} days`
          : stated
            ? 'Monthly redemptions'
            : s.length
              ? 'Instant or queued redemption'
              : 'Exit time not stated'
      }
      chip={{
        text: s.length
          ? 'Liquidity schedule stated'
          : inNestList(n)
            ? 'No schedule in the API'
            : 'Not in Nest’s list',
        tone: 'muted',
      }}
      rows={s.map((x) => ({
        label: `By ${date(x.date)}${x.businessDays !== null ? ` (${x.businessDays} business day${x.businessDays === 1 ? '' : 's'})` : ''}`,
        value: usd(x.usd),
      }))}
    >
      <p className="text-[13px] text-muted">
        {stated ? (
          <>
            {stated.basis} (
            <a href={stated.source} target="_blank" rel="noreferrer" className="hover:underline">
              source
            </a>
            ).{' '}
          </>
        ) : null}
        Nest’s docs describe two exits: instant redemption from on-chain liquidity where there is
        enough, else a queued request filled as assets are sold, with a waiting period per
        redemption window.{' '}
        {s.length
          ? 'Below: the redemptions Plume commits to fulfil by each date, cumulative, in USD, as Nest’s API states them.'
          : inNestList(n)
            ? 'Nest’s API states no liquidity schedule for this vault.'
            : 'Nest’s public list does not include this vault, so no liquidity schedule is stated.'}
        {apiAsOf(n) ? ` ${apiAsOf(n)}` : ''}
      </p>
    </Column>
  );
}

const NEST_WINDOWS = [
  ['d7', 'Rolling 7 days'],
  ['d30', 'Rolling 30 days'],
  ['sec30d', 'Month-end 30 days'],
] as const;

const yesNo = (b: boolean | null | undefined) =>
  b === null || b === undefined ? '—' : b ? 'Yes' : 'No';

/** Shares we read on Plume, Ethereum and Monad, as a clause; null before those reads were stored. */
function readSupply(o: NonNullable<NestFacts['onchain']>): string | null {
  if (!o.supply) return null;
  const parts = Object.entries(o.supply)
    .filter(([, v]) => v >= 0.5)
    .toSorted(
      ([a], [b]) => Number(b === String(PLUME_CHAIN_ID)) - Number(a === String(PLUME_CHAIN_ID)),
    )
    .map(([id, v]) => `${num(v)} on ${chainLabel(Number(id))}`);
  return parts.length ? parts.join(', ') : null;
}

/** Where the TVL figure comes from, in one or two sentences. */
function tvlNote(n: NestFacts): string {
  const o = n.onchain;
  const sym = o?.shareSymbol ?? 'shares';
  if (n.tvlSource === 'on-chain' && o?.globalShares !== null && o?.globalShares !== undefined) {
    const at = o.sharesPostedAt ?? o.lastRateUpdate;
    const read = readSupply(o);
    return `TVL is the share count across all chains that Nest’s updater posted on Plume${at ? ` at ${utcStamp(at)}` : ''} (${num(o.globalShares)} ${sym}${o.family === 'boring' ? ', on a second accountant for this vault' : ''}), times the rate, in USD at ${o.baseUsd?.source ?? 'the base asset’s USD price'}.${read ? ` Read on chain now: ${read}; other chains are not read.` : ''}`;
  }
  if (o)
    return `TVL is Nest’s API figure: no share count was posted on Plume in the last 7 days. Shares bridged to another chain are burned on Plume and minted there, so Plume’s supply (${num(o.plumeSupply)} ${sym}) leaves them out.`;
  return 'TVL is Nest’s API figure; the vault’s contracts were not read on Plume in this snapshot.';
}

export function NestFactsCard({ v, n }: { v: VaultSummary; n: NestFacts }) {
  const base = v.netApy;
  const last = n.history.at(-1);
  const o = n.onchain;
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
        {base === null
          ? 'No APY: no daily share price near 30 days back, or the newest is over 3 days old.'
          : v.apySource === 'share-price-30d'
            ? 'Change over 30 days of the share price the accountant on Plume sets, read on chain (the rate at the end of each UTC day), annualised and compounded by us.'
            : 'Change of the daily share price on Plume over 30 days, as Nest’s API reports it, annualised and compounded by us.'}
      </p>
      <dl className="mt-6 grid grid-cols-2 border-t border-rule">
        <Fact label={<MetricLabel id="tvl" />} value={usd(v.tvlUsd)} />
        <Fact label="Share price" value={last ? last[1].toFixed(6) : '—'} />
        {inNestList(n) ? (
          <>
            <Fact label="Holders" value={n.holders?.toLocaleString('en-US') ?? '—'} />
            <Fact label="Target APY (Nest)" value={n.targetApy === null ? '—' : pct(n.targetApy)} />
          </>
        ) : (
          <>
            <Fact label="In Nest’s public list" value="No" />
            <Fact label="Partner named in the token" value={partnerOf(n) ?? 'None'} />
          </>
        )}
        <Fact
          label="Accounting chain"
          value={
            <Marked mark={<ChainMark chainId={PLUME_CHAIN_ID} name={chainLabel(PLUME_CHAIN_ID)} />}>
              {chainLabel(PLUME_CHAIN_ID)}
            </Marked>
          }
        />
        <Fact label="Share token" value={plume(n.address)} />
        <Fact label="Accountant" value={n.accountant ? plume(n.accountant) : '—'} />
        <Fact label="Teller" value={n.teller ? plume(n.teller) : '—'} />
        {o ? (
          <>
            <Fact
              label="Last rate update"
              value={o.lastRateUpdate ? utcStamp(o.lastRateUpdate) : '—'}
            />
            <Fact label="Rate stated in" value={o.base.symbol ?? '—'} />
            <Fact label="Management fee" value={pct(o.managementFee)} />
            <Fact
              label="Performance fee"
              value={o.performanceFee === null ? 'None in the contract' : pct(o.performanceFee)}
            />
            {o.family === 'hub' ? <Fact label="Hurdle rate" value={pct(o.hurdleRate)} /> : null}
            <Fact label="Accountant paused" value={yesNo(o.accountantPaused)} />
            {n.teller ? <Fact label="Teller paused" value={yesNo(o.tellerPaused)} /> : null}
          </>
        ) : null}
      </dl>
      <p className="mt-3 text-[13px] text-muted">{tvlNote(n)}</p>
      {apiAsOf(n) ? (
        <p className="mt-3 text-[13px] text-muted">
          Holders, target APY and Nest’s own APY figures: {apiAsOf(n)}
        </p>
      ) : null}
      <p className="mt-3 text-[13px] text-muted">
        {inNestList(n) ? 'Share token also on' : 'Share token also on, of the chains we read'}:{' '}
        {n.chains
          .filter((c) => c !== PLUME_CHAIN_ID)
          .map(chainLabel)
          .join(', ') || 'no other chain'}
        .
      </p>

      {inNestList(n) ? <NestOwnApy n={n} /> : null}
    </Card>
  );
}

/** Nest's own APY windows from its API, beside ours. */
function NestOwnApy({ n }: { n: NestFacts }) {
  return (
    <>
      <h3 className="mt-6 text-[14px] font-medium">Nest’s own APY figures</h3>
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-4 text-[13px] sm:gap-x-6">
        <span className="py-2 text-muted">Window</span>
        <span className="py-2 text-right text-muted">NAV</span>
        <span className="py-2 text-right text-muted">Holdings</span>
        {NEST_WINDOWS.map(([k, label]) => (
          <div key={k} className="contents">
            <span className="border-t border-rule py-2.5">{label}</span>
            <span className="border-t border-rule py-2.5 text-right font-mono">
              {pct(n.navApy[k])}
            </span>
            <span className="border-t border-rule py-2.5 text-right font-mono">
              {pct(n.compositionApy[k])}
            </span>
          </div>
        ))}
      </div>
      <p className="mt-4 text-[12px] text-muted">
        NAV is Nest’s navApy, from the same share price; Holdings is its compositionApy, the
        value-weighted APY of what the vault holds now, which is an estimate rather than a return.
        Nest’s app shows the month-end NAV figure, so it can differ from the 30-day figure above.
      </p>
    </>
  );
}

/** The firm the vault's token name names, from our registry; null when none. */
const partnerOf = (n: NestFacts) => NEST_VAULT_LISTING[n.address]?.partner ?? null;

export function NestAboutCard({ n }: { n: NestFacts }) {
  if (!inNestList(n)) {
    const partner = partnerOf(n);
    return (
      <Card className="p-4 sm:p-5 lg:p-7">
        <CardHeader title="About this vault" subtitle="As its contracts on Plume state it" />
        <p className="mt-4 text-[14px] break-words text-ink">
          {n.name} ({n.symbol ?? 'vault shares'}) is a vault Nest’s deployers created on Plume, with
          a Nest accountant that sets its share price. Nest’s public vault list and app do not
          include it, so its deposit assets, holders, targets and redemption terms are not stated.
          {partner
            ? ` Its token name names ${partner}; neither Nest nor the contract says what role that firm has.`
            : ''}
        </p>
        <p className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
          <Link href={`/address/${n.address}`} className="hover:text-accent hover:underline">
            Share token contract
          </Link>
          {link(
            'https://docs.nest.credit/about/liquidity-and-redemptions',
            'Nest docs, redemptions',
          )}
        </p>
      </Card>
    );
  }
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader title="About this vault" subtitle="As Nest’s API and docs describe it" />
      <p className="mt-4 text-[14px] break-words text-ink">
        {n.name} is a Nest vault on Plume. Depositors put in{' '}
        {n.depositAssets.join(', ') || 'stablecoins'} and get {n.symbol ?? 'vault shares'}, whose
        price moves with the vault’s net asset value as Nest’s accountant updates it.
      </p>
      <p className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
        {link(nestAppUrl(n.slug), 'Vault in the Plume app')}
        {link(`https://api.nest.credit/v1/vaults/${n.slug}/details-lite`, 'Nest API response')}
        {link('https://docs.nest.credit/about/liquidity-and-redemptions', 'Nest docs, redemptions')}
      </p>
    </Card>
  );
}
