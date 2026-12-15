import { ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';
import { AddressRef } from '@/components/vault/address-ref';
import { MetricLabel } from '@/components/metric-label';
import { RollNumber } from '@/components/roll-number';
import { Card, CardHeader, ChainMark, Marked, Pill } from '@/components/ui';
import { UPSHIFT_REVIEWED_LAG } from '@bearing/core';
import type { UpshiftFacts, VaultSummary } from '@/lib/data';
import { chainLabel, date, pct, usd } from '@/lib/format';

/**
 * Upshift sections of the vault page. Facts, source and as-of; no verdicts. Every value is the one
 * Upshift's REST API states for the vault; BearingInsider does not read these vaults on-chain. Fees are
 * left out because the API gives them without a unit or period (see packages/core/src/upshift.ts).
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

const contract = (u: UpshiftFacts) => <AddressRef chainId={u.chainId} address={u.address} />;

const utc = (iso: string) => `${iso.slice(0, 16).replace('T', ' ')} UTC`;

/** Seconds as days, hours or minutes. */
function duration(seconds: number): string {
  if (seconds === 0) return 'None';
  if (seconds % 86_400 === 0) return `${seconds / 86_400} ${seconds === 86_400 ? 'day' : 'days'}`;
  if (seconds % 3_600 === 0) return `${seconds / 3_600} ${seconds === 3_600 ? 'hour' : 'hours'}`;
  return `${Math.round(seconds / 60)} min`;
}

const TYPE_NOTE = 'Upshift’s own label for the vault';

function Fact({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div className="min-w-0 border-b border-rule py-4 pr-3 sm:pr-4 [&:nth-child(even)]:border-l [&:nth-child(even)]:pl-3 sm:[&:nth-child(even)]:pl-5">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="mt-1 font-mono text-[15px] break-words">{value}</dd>
    </div>
  );
}

type Row = { label: string; value: ReactNode; tone?: 'faint' | 'stale' };
const ROW_TONE = { faint: 'text-faint', stale: 'text-stale' };

function Column({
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
              className={`min-w-0 text-right font-mono text-[14px] break-words ${r.tone ? ROW_TONE[r.tone] : 'text-ink'}`}
            >
              {r.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const strategists = (u: UpshiftFacts) => (u.strategists.length ? u.strategists.join(', ') : null);

export function UpshiftExposureColumn({ u }: { u: UpshiftFacts }) {
  const who = strategists(u);
  return (
    <Column
      n={2}
      question="What am I exposed to?"
      answer={who ? `Run by ${who}` : 'Strategist not named'}
      chip={{ text: u.publicType ?? 'No type stated', tone: 'muted' }}
      rows={[
        { label: 'Type', value: u.publicType ?? '—', tone: u.publicType ? undefined : 'faint' },
        {
          label: 'Deposit token',
          value: u.depositSymbol ?? '—',
          tone: u.depositSymbol ? undefined : 'faint',
        },
        {
          label: 'Receipt token',
          value: u.receiptSymbol ?? '—',
          tone: u.receiptSymbol ? undefined : 'faint',
        },
        { label: 'Chain', value: chainLabel(u.chainId) },
      ]}
    >
      <p className="text-[13px] text-muted">
        {TYPE_NOTE}. The strategist is the name Upshift’s API gives for the vault; the API does not
        list what the vault holds, so there is no allocation here.
      </p>
    </Column>
  );
}

export function UpshiftExitColumn({ u }: { u: UpshiftFacts }) {
  const ir = u.instantRedeem;
  const stellar = u.kind === 'stellar';
  const lag = UPSHIFT_REVIEWED_LAG[u.address.toLowerCase()];
  return (
    <Column
      n={3}
      question="How do I get out?"
      answer={
        stellar
          ? '24 hours in Upshift’s app, instant in its docs'
          : lag?.days !== undefined
            ? `${lag.days}-day withdrawal period`
            : 'Exit time not stated'
      }
      chip={
        stellar
          ? { text: 'Two sources differ', tone: 'muted' }
          : lag
            ? { text: `Contract read, ${date(lag.checkedAt)}`, tone: 'muted' }
            : { text: 'Not in the API', tone: 'muted' }
      }
      rows={[
        {
          label: 'Display buffer on the withdrawal period',
          value: u.withdrawalMarginSec === null ? '—' : duration(u.withdrawalMarginSec),
          tone: u.withdrawalMarginSec === null ? 'faint' : undefined,
        },
        {
          label: 'RWA instant redeem',
          value: ir
            ? `${ir.paused ? 'Paused' : 'On'}${ir.outputAsset ? `, pays ${ir.outputAsset}` : ''}`
            : 'Not configured',
          tone: ir ? undefined : 'faint',
        },
        {
          label: 'KYC required',
          value: u.requiresKyc === null ? '—' : u.requiresKyc ? 'Yes' : 'No',
          tone: u.requiresKyc === null ? 'faint' : undefined,
        },
      ]}
    >
      <p className="text-[13px] text-muted">
        {stellar ? (
          <>
            Upshift’s docs: Stellar vaults redeem instantly, up to the vault’s local balance; a
            holder whose share is larger than that waits for the operator to return capital.
            Upshift’s app states 24 hours for this vault (checked Dec 15, 2026).{' '}
          </>
        ) : lag ? (
          <>
            The vault contract’s lagDuration() read {lag.days} days on {date(lag.checkedAt)};
            Upshift processes claimable redemptions daily.{' '}
          </>
        ) : null}
        Upshift’s docs describe an EVM vault redemption as a request that becomes claimable after
        the vault’s withdrawal period, which is set on-chain per vault. The API does not give that
        period; its buffer field is only a margin added to it for display
        {ir
          ? `, and the instant redeem it lists swaps ${ir.redeemableAssets.length ? ir.redeemableAssets.join(', ') : 'RWA tokens'} into ${ir.outputAsset ?? 'its output asset'} for RWA holders, which is not a depositor exit`
          : ''}
        .
      </p>
    </Column>
  );
}

const WINDOWS: [keyof UpshiftFacts['apySimple'], string, number][] = [
  ['d1', '1 day', 1],
  ['d7', '7 days', 7],
  ['d30', '30 days', 30],
];

export function UpshiftFactsCard({ v, u }: { v: VaultSummary; u: UpshiftFacts }) {
  const base = v.yield?.base ?? v.netApy;
  const basis = u.netApyBasis === 'compound' ? 'compounded' : 'simple';
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <div className="text-[15px] font-medium text-accent">
        <MetricLabel id="upshift-apy">
          APY, realised {u.netApyWindowDays ?? u.defaultHorizonDays ?? 30} days
        </MetricLabel>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <span className="font-mono text-[26px] leading-none font-medium sm:text-[32px]">
          <RollNumber value={pct(base)} />
        </span>
        <span className="text-[14px] text-muted">before rewards</span>
      </div>
      <p className="mt-2 text-[14px] text-muted">
        {base === null
          ? 'No APY: Upshift gives none for this vault, or every window is exactly zero, or the vault is younger than its window.'
          : `Upshift’s realised APY over ${u.netApyWindowDays} days, ${basis}${u.netApyWindowStated ? '' : '. Upshift states no default window for this vault, so this is its 30-day figure'}. The API does not say whether fees are deducted.`}
      </p>
      <dl className="mt-6 grid grid-cols-2 border-t border-rule">
        <Fact label={<MetricLabel id="tvl" />} value={usd(v.tvlUsd)} />
        <Fact label="TVL as of" value={u.asOf ? utc(u.asOf) : '—'} />
        <Fact label="Strategist" value={strategists(u) ?? '—'} />
        <Fact label="Type" value={u.publicType ?? '—'} />
        <Fact
          label="KYC"
          value={u.requiresKyc === null ? '—' : u.requiresKyc ? 'Required' : 'Not required'}
        />
        <Fact label="Live since" value={u.startDate ? date(u.startDate) : '—'} />
        <Fact
          label="Chain"
          value={
            <Marked mark={<ChainMark chainId={u.chainId} name={chainLabel(u.chainId)} />}>
              {chainLabel(u.chainId)}
            </Marked>
          }
        />
        <Fact label="Deposit token" value={u.depositSymbol ?? '—'} />
        <Fact label="Receipt token" value={u.receiptSymbol ?? '—'} />
        <Fact label="Contract" value={contract(u)} />
        <Fact
          label="Operator-entered APY"
          value={
            u.reportedApy
              ? `${pct(u.reportedApy.apy)}${u.reportedApy.updatedAt ? ` · set ${date(u.reportedApy.updatedAt)}` : ''}`
              : '—'
          }
        />
        <Fact label="Data source" value={link(u.detailUrl, 'Upshift API')} />
      </dl>

      <h3 className="mt-6 text-[14px] font-medium">Upshift’s APY windows</h3>
      <dl className="mt-2 grid grid-cols-3 gap-x-6">
        {WINDOWS.map(([key, label]) => (
          <div key={key} className="border-b border-rule py-2.5">
            <dt className="text-[13px] text-muted">{label}</dt>
            <dd className="font-mono text-[14px]">{pct(u.apyCompound[key] ?? u.apySimple[key])}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-[12px] text-muted">
        Values are Upshift’s API figures for this vault, recomputed by Upshift at{' '}
        {u.asOf ? utc(u.asOf) : 'a time it does not state'}; the TVL is its tvl field, which equals
        latest_reported_tvl, in USD. The operator-entered APY is a figure the vault’s operator types
        in, often long out of date; it is a cross-check and not used. Fees are not shown: the API
        gives fee fields without a unit or period. BearingInsider does not read the vault on-chain.
      </p>
    </Card>
  );
}

export function UpshiftAboutCard({ u }: { u: UpshiftFacts }) {
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader title="About this vault" subtitle="As Upshift describes it" />
      <p className="mt-4 text-[14px] break-words text-ink">
        {u.description ?? 'Upshift’s API gives no description for this vault.'}
      </p>
      {u.rewards.length ? (
        <p className="mt-3 text-[13px] text-muted">
          Rewards Upshift lists: {u.rewards.map((r) => r.name).join(', ')}.
        </p>
      ) : null}
      <p className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
        {link(u.detailUrl, 'Upshift API response')}
        {link('https://app.upshift.finance/', 'Upshift app')}
      </p>
    </Card>
  );
}
