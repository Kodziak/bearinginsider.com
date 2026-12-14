import Link from 'next/link';
import { Section } from '@/components/equities/issuer-asset';
import type { EquityUsage } from '@/lib/equity-usage';
import { chainLabel, date, usd } from '@/lib/format';

/** Markets and vaults that take this token. Renders nothing when there are none. */
export function WhereUsed({ usage }: { usage: EquityUsage }) {
  if (!usage.rows.length) return null;
  const asOf = usage.rows.map((r) => r.asOf).toSorted()[0]!;
  return (
    <Section
      title="Where this is used"
      subtitle="Lending markets and vaults that list this token, matched by chain and token address"
    >
      <ul className="divide-y divide-rule rounded-2xl bg-tile px-4 text-[14px]">
        {usage.rows.map((r) => (
          <li key={r.href}>
            <Link
              href={r.href}
              className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-0.5 py-2.5 hover:text-accent"
            >
              <span className="min-w-0">
                <span className="font-medium wrap-anywhere text-ink">{r.name}</span>
                <span className="block text-[12px] text-muted">
                  {r.venue} · {chainLabel(r.chainId)} · {r.role}
                </span>
              </span>
              <span className="font-mono text-[13px] text-muted tabular-nums">
                {r.suppliedUsd === null ? '—' : `${usd(r.suppliedUsd)} supplied`}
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
        Not every market is covered: we list those on Morpho, Tydro and Euler.
      </p>
    </Section>
  );
}
