import { RollNumber } from '@/components/roll-number';
import { ExternalLink } from 'lucide-react';
import { Suspense, type ReactNode } from 'react';
import { loadNysa, NYSA_MARKET, NYSA_PRIME } from '@/lib/nysa';
import { MetricLabel } from '@/components/metric-label';
import { Card, CardHeader, ChainMark, Marked, Pill } from '@/components/ui';
import type { KaminoFacts, VaultSummary } from '@/lib/data';
import { date, EXPLORER, num, pct, shortAddress, usd } from '@/lib/format';

/**
 * Kamino (Solana) sections of the vault page. Facts, no verdicts. Addresses are
 * base58 and linked to Solscan (EXPLORER[501]); there are no EVM contract facts for these vaults.
 */

const SOLANA = 501;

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

const account = (a: string) => link(`${EXPLORER[SOLANA]}${a}`, shortAddress(a));

function Fact({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div className="min-w-0 border-b border-rule py-4 pr-3 sm:pr-4 [&:nth-child(even)]:border-l [&:nth-child(even)]:pl-3 sm:[&:nth-child(even)]:pl-5">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="mt-1 font-mono text-[15px] break-words">{value}</dd>
    </div>
  );
}

/** Kamino's API did not answer on the last run: its figures are the earlier answer, dated. */
const carriedAt = (k: KaminoFacts) => (k.api?.carried && k.api.at ? date(k.api.at) : null);
const carriedNote = (k: KaminoFacts) => {
  const at = carriedAt(k);
  return at ? `, as of ${at} (its last answer)` : '';
};
/** Holders: our scan on Solana (dated when carried from an earlier run), else Kamino's figure. */
const holdersCarried = (k: KaminoFacts) =>
  k.holdersRead ? k.holdersRead.carried : (k.api?.carried ?? false);
const holders = (k: KaminoFacts) => {
  if (k.holders === null) return '—';
  const read = k.holdersRead;
  const at = read ? (read.carried && read.at ? date(read.at) : null) : carriedAt(k);
  const via = read?.src === 'api' ? ' (Kamino’s API)' : '';
  return `${num(k.holders)}${at ? ` as of ${at}` : ''}${via}`;
};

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

const share = (a: KaminoFacts['allocations'][number]) =>
  `${a.token ?? shortAddress(a.reserve)}${a.market ? ` · ${a.market}` : ''}`;

export function KaminoExposureColumn({ k }: { k: KaminoFacts }) {
  const top = k.allocations[0];
  return (
    <Column
      n={2}
      question="What am I exposed to?"
      answer={
        k.allocations.length === 0
          ? 'Allocation not read'
          : `Lent into ${k.allocations.length} ${k.allocations.length === 1 ? 'reserve' : 'reserves'}`
      }
      chip={{ text: 'Kamino Lend reserves', tone: 'muted' }}
      rows={[
        {
          label: 'Largest reserve',
          value: top ? `${share(top)} · ${pct(top.ratio, 0)}` : '—',
          tone: top ? undefined : 'faint',
        },
        {
          label: 'Held, not lent',
          value:
            k.availableUsd === null || !k.tvlUsd
              ? '—'
              : `${usd(k.availableUsd)} · ${pct(k.availableUsd / k.tvlUsd, 1)}`,
        },
        { label: 'Vault admin', value: k.admin ? account(k.admin) : '—' },
        {
          label: 'Allocation admin',
          value: k.allocationAdmin ? account(k.allocationAdmin) : '—',
        },
      ]}
    >
      <p className="text-[13px] text-muted">
        {k.chain
          ? 'The vault’s admin sets which Kamino Lend reserves it may lend into; the split below is read from the vault account on Solana, each reserve valued at its exchange rate.'
          : 'The vault’s admin sets which Kamino Lend reserves it may lend into; the split below is the allocation Kamino’s API reports at its last daily point.'}
      </p>
    </Column>
  );
}

export function KaminoExitColumn({ k }: { k: KaminoFacts }) {
  const top = k.allocations[0];
  return (
    <Column
      n={3}
      question="How do I get out?"
      answer={
        k.availableUsd === null
          ? 'Held balance unknown'
          : k.availableUsd >= 1
            ? `Instant, ${usd(k.availableUsd)} held`
            : k.allocations.some((a) => a.ratio > 0 && a.utilization !== null && a.utilization < 1)
              ? 'Instant, from reserve liquidity'
              : `${usd(k.availableUsd)} held`
      }
      chip={{ text: 'Held in the vault now', tone: 'muted' }}
      rows={[
        {
          label: 'Largest reserve in use',
          value: top?.utilization === null || !top ? '—' : pct(top.utilization),
          tone:
            top?.utilization !== null && top && (top.utilization ?? 0) >= 0.95
              ? 'stale'
              : undefined,
        },
        { label: 'Holders', value: holders(k), tone: holdersCarried(k) ? 'stale' : undefined },
        {
          label: 'Performance fee',
          value: k.performanceFee === null ? '—' : pct(k.performanceFee, 1),
        },
        {
          label: 'Management fee',
          value: k.managementFee === null ? '—' : pct(k.managementFee, 2),
        },
      ]}
    >
      <p className="text-[13px] text-muted">
        Shares redeem for {k.asset.symbol}. The Kamino vault program pays a withdrawal from what the
        vault holds first, then from a reserve it lends to, as far as that reserve has free
        liquidity (a reserve below 100% in use has some).
      </p>
    </Column>
  );
}

const WINDOWS: [keyof KaminoFacts['apy'], string][] = [
  ['now', 'Now'],
  ['d1', '24 hours'],
  ['d7', '7 days'],
  ['d14', '14 days'],
  ['d30', '30 days'],
  ['d90', '90 days'],
  ['d180', '180 days'],
  ['d365', '365 days'],
];

async function NysaLiquidity() {
  const snapshot = await loadNysa();
  return (
    <section className="mt-6">
      <h3 className="text-[14px] font-medium">RWA Prime liquidity in USDC</h3>
      <p className="mt-1 text-[13px] text-muted">
        {link(NYSA_MARKET, 'Nysa')} {snapshot ? null : 'has no snapshot available.'}
      </p>
      {snapshot && (
        <dl className="grid grid-cols-2">
          <Fact label="Available" value={num(snapshot.available, 2)} />
          <Fact label="Buffer target" value={num(snapshot.bufferTarget, 2)} />
          <Fact label="Invested" value={num(snapshot.invested, 2)} />
          <Fact label="Borrowed" value={num(snapshot.borrowed, 2)} />
        </dl>
      )}
    </section>
  );
}

export function KaminoFactsCard({ v, k }: { v: VaultSummary; k: KaminoFacts }) {
  const base = v.yield?.base ?? v.netApy;
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <div className="text-[15px] font-medium text-accent">
        <MetricLabel id="kamino-apy">APY, realised 30 days</MetricLabel>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <span className="font-mono text-[26px] leading-none font-medium sm:text-[32px]">
          <RollNumber value={pct(base)} />
        </span>
        <span className="text-[14px] text-muted">after fees, before rewards</span>
      </div>
      <p className="mt-2 text-[14px] text-muted">
        {k.apyBasis === 'share-price' && k.realised
          ? `Growth of tokens per share over ${Math.round(k.realised.days)} days, annualised and compounded.`
          : 'Fewer than 7 days of stored history, so this is Kamino’s own 30-day APY less the rewards it states.'}
      </p>
      <dl className="mt-6 grid grid-cols-2 border-t border-rule">
        <Fact label={<MetricLabel id="tvl" />} value={usd(v.tvlUsd)} />
        <Fact label="Holders" value={holders(k)} />
        <Fact label="Deposit token" value={k.asset.symbol} />
        <Fact label="Tokens per share" value={k.tokensPerShare?.toFixed(6) ?? '—'} />
        <Fact
          label="Performance fee"
          value={k.performanceFee === null ? '—' : pct(k.performanceFee, 1)}
        />
        <Fact
          label="Management fee"
          value={k.managementFee === null ? '—' : pct(k.managementFee, 2)}
        />
        <Fact label="Interest earned to date" value={usd(k.cumulativeInterestUsd)} />
        <Fact
          label="Live since"
          value={k.createdAt ? date(k.createdAt, { day: undefined }) : '—'}
        />
        <Fact
          label="Chain"
          value={<Marked mark={<ChainMark chainId={501} name="Solana" />}>Solana</Marked>}
        />
        <Fact label="Vault account" value={account(k.address)} />
        <Fact label="Shares mint" value={k.sharesMint ? account(k.sharesMint) : '—'} />
        <Fact label="Data source" value={link(k.appUrl, 'Vault on Kamino')} />
      </dl>

      {k.address === NYSA_PRIME && (
        <Suspense fallback={null}>
          <NysaLiquidity />
        </Suspense>
      )}
      <h3 className="mt-6 text-[14px] font-medium">Kamino’s own APY windows</h3>
      <dl className="mt-2 grid grid-cols-2 gap-x-6 sm:grid-cols-4">
        {WINDOWS.map(([key, label]) => (
          <div key={key} className="border-b border-rule py-2.5">
            <dt className="text-[13px] text-muted">{label}</dt>
            <dd className="font-mono text-[14px]">{pct(k.apy[key])}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-[12px] text-muted">
        Values are Kamino’s API figures for this vault{carriedNote(k)}. Its 30-day figure can
        include farm rewards, so it can differ from the realised growth above.{' '}
        {k.chain
          ? k.holdersRead?.src === 'chain'
            ? 'TVL, tokens per share, fees and interest earned are read from the vault account on Solana; holders are the owners of a non-zero share balance or a stake in the vault’s farm, also read on Solana.'
            : 'TVL, tokens per share, fees and interest earned are read from the vault account on Solana; holders come from Kamino’s API.'
          : 'BearingInsider does not read the vault on-chain.'}{' '}
        {link(k.detailUrl, 'Kamino API response')}
      </p>
    </Card>
  );
}

export function KaminoAllocationsCard({ k }: { k: KaminoFacts }) {
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Where the vault lends"
        subtitle="Share of the vault’s assets per reserve"
      />
      {k.allocations.length === 0 ? (
        <p className="mt-4 text-[14px] text-muted">
          {k.chain
            ? 'The vault account holds nothing in a reserve now.'
            : 'Kamino’s API reported no allocation for this vault.'}
        </p>
      ) : (
        <table className="mt-4 w-full text-[14px]">
          <thead>
            <tr className="text-left text-[13px] font-normal text-muted">
              <th className="py-2 font-normal">Reserve</th>
              <th className="py-2 text-right font-normal">Share</th>
              <th className="py-2 text-right font-normal">Supply APY</th>
              <th className="hidden py-2 text-right font-normal sm:table-cell">Utilization</th>
              <th className="hidden py-2 text-right font-normal md:table-cell">Supplied</th>
            </tr>
          </thead>
          <tbody>
            {k.allocations.map((a) => (
              <tr key={a.reserve} className="border-t border-rule align-top">
                <td className="min-w-0 py-2.5">
                  <div>{a.token ?? shortAddress(a.reserve)}</div>
                  <div className="text-[12px] text-muted">
                    {a.market ?? 'Market not in the list'} · {account(a.reserve)}
                  </div>
                </td>
                <td className="py-2.5 text-right font-mono">{pct(a.ratio, 1)}</td>
                <td className="py-2.5 text-right font-mono">
                  {pct(a.supplyApy)}
                  {a.rewardsApy ? (
                    <div className="text-[12px] text-muted">+{pct(a.rewardsApy)} rewards</div>
                  ) : null}
                </td>
                <td className="hidden py-2.5 text-right font-mono sm:table-cell">
                  {pct(a.utilization, 0)}
                </td>
                <td className="hidden py-2.5 text-right font-mono md:table-cell">
                  {usd(a.totalSupplyUsd)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="mt-4 text-[13px] text-muted">
        {k.chain
          ? 'Shares, utilization, supply and market names are read from the vault, reserve and market accounts on Solana; supply APY from each reserve’s rate curve (Kamino’s API for a reserve that accrues per slot). Reward APYs are Kamino’s API figures.'
          : 'Reserve rates and utilization are from Kamino’s reserve metrics.'}{' '}
        A share under 0.01% is left out.
        {k.marketsOk ? '' : ' The market names did not load, so some reserves are unnamed.'}
      </p>
    </Card>
  );
}
