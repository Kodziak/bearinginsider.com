import Link from 'next/link';
import { Section } from '@/components/equities/issuer-asset';
import type { EquityUsage } from '@/lib/equity-usage';
import { chainLabel, date, usd } from '@/lib/format';

const amount = (v: number) => (v > 0 && v < 1 ? 'under $1' : usd(v));

/**
 * Markets and vaults that take a token (or, on a stock page, any of its tokens). Renders nothing
 * when there are none.
 */
export function WhereUsed({
  usage,
  title = 'Used in DeFi',
  subtitle = 'Lending markets and vaults we track that take this token, matched by chain and contract address',
}: {
  usage: EquityUsage;
  title?: string;
  subtitle?: string;
}) {
  if (!usage.rows.length) return null;
  const asOf = usage.rows.map((r) => r.asOf).toSorted()[0]!;
  return (
    <Section title={title} subtitle={subtitle}>
      <ul className="divide-y divide-rule rounded-2xl bg-tile px-4 text-[14px]">
        {usage.rows.map((r) => (
          <li key={`${r.href}|${r.role}|${r.name}`}>
            <Link
              href={r.href}
              className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-0.5 py-2.5 hover:text-accent"
            >
              <span className="min-w-0">
                <span className="font-medium wrap-anywhere text-ink">{r.name}</span>
                <span className="block text-[12px] text-muted">
                  {r.venue} · {chainLabel(r.chainId)} · {r.role}
                  {r.wrapped ? ', as the wrapped xStock' : ''}
                </span>
              </span>
              <span className="font-mono text-[13px] text-muted tabular-nums">
                {r.suppliedUsd === null
                  ? '—'
                  : `${amount(r.suppliedUsd)} ${r.venue === 'Morpho vault' ? 'lent there' : 'supplied'}`}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[13px] text-muted">
        Figures are each venue&apos;s own snapshot, oldest as of {date(asOf)}.
        {usage.more > 0
          ? ` ${usage.more} more ${usage.more === 1 ? 'is' : 'are'} not listed; see Markets.`
          : ''}{' '}
        We match Morpho markets and vaults, Tydro and Euler by contract address, including the
        wrapped xStock Backed lists for each xStock. Markets we do not track are not shown.
      </p>
    </Section>
  );
}
