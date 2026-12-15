import type { ReactNode } from 'react';
import Link from 'next/link';
import { Avatar, Chip } from '@/components/ui';
import { CATEGORY_LABEL, chainLabel, initials, pct, usd } from '@/lib/format';
import { Ph } from '@/components/landing/placeholder';
import { RollNumber } from '@/components/roll-number';
import { DECK_ROW, DECK_RULE, DECK_RULE_CLASS } from './deck-rule';
import type { VaultSummary } from '@/lib/data';
import { houseApyOf } from '@/lib/house-apy';
import { PROVIDERS } from '@/lib/providers';

/** The product's own 30-day share-price line, in pine: it is the product's series. */
function Line({ values }: { values: number[] }) {
  const w = 400;
  const h = 72;
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const d = values
    .map(
      (v, i) =>
        `${i ? 'L' : 'M'}${((i / (values.length - 1)) * w).toFixed(1)} ${(h - 4 - ((v - min) / span) * (h - 8)).toFixed(1)}`,
    )
    .join(' ');
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      className="h-[72px] w-full"
      aria-hidden
    >
      <path
        d={d}
        pathLength={1}
        className="spark-draw"
        fill="none"
        stroke="var(--color-accent)"
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-t border-rule py-2.5 text-[13px]">
      <dt className="text-muted">{k}</dt>
      <dd className="min-w-0 truncate text-right font-mono text-ink tabular-nums">{v}</dd>
    </div>
  );
}

export function FeaturedCard({
  v,
  logo,
  tbill,
  holders,
  exit,
  source,
  asOf,
  stale = false,
}: {
  v: VaultSummary;
  logo: string | null;
  tbill: number;
  holders: number | null;
  exit: string | null;
  source: string;
  /** "Dec 11, 2026": the oldest reading behind the card's figures. */
  asOf: string;
  /** asOf is older than the site's stale age: shown in the stale tone. */
  stale?: boolean;
}) {
  // The deck only holds products with a house APY (featuredDeck), the one comparable method.
  const apy = houseApyOf(v)!;
  const spread = (apy - tbill) * 100;
  return (
    <Link
      href={`/vaults/${v.slug}`}
      className="block rounded-[20px] bg-surface p-5 text-ink transition-transform duration-150 active:scale-[0.99] lg:p-6"
    >
      <div className="flex items-start gap-3">
        <Avatar text={initials(v.name)} src={logo} tone="soft" size={36} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[17px] leading-tight font-medium">{v.name}</div>
          <div className="truncate text-[13px] text-muted">
            {PROVIDERS[v.provider].name}
            {v.chains[0] ? ` · ${chainLabel(v.chains[0])}` : ''}
          </div>
        </div>
        <Chip>{CATEGORY_LABEL[v.category] ?? v.category}</Chip>
      </div>
      <div className="mt-5 flex items-end justify-between gap-3">
        <span className="text-[13px] text-muted">30-day APY</span>
        <span className="text-right">
          <span className="block text-[32px] leading-none font-medium tracking-[-0.02em] tabular-nums">
            <RollNumber value={pct(apy)} delay={150} />
          </span>
          <span className="mt-1.5 block font-mono text-[12px] text-accent tabular-nums">
            +{spread.toFixed(2)} pp over 3M T-bill
          </span>
        </span>
      </div>
      <div className="mt-3">
        <Line values={v.spark} />
      </div>
      <dl className="mt-3">
        <Row k="TVL" v={<RollNumber value={usd(v.tvlUsd)} delay={250} />} />
        <Row k="Holders" v={holders === null ? '—' : String(holders)} />
        <Row k="Exit" v={exit ?? '—'} />
        <Row
          k="Source"
          v={<span className={stale ? 'text-stale' : undefined}>{`${source} · ${asOf}`}</span>}
        />
      </dl>
    </Link>
  );
}

function PhRow({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-center justify-between gap-4 border-t border-rule py-2.5 text-[13px]">
      <dt className="text-muted">{k}</dt>
      <dd className="min-w-0 truncate text-right font-mono tabular-nums">
        <Ph>{v}</Ph>
      </dd>
    </div>
  );
}

/** Loading stand-in with the card's box: same markup, placeholder text, a flat bone for the line. */
export function FeaturedCardSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading featured product"
      className="block rounded-[20px] bg-surface p-5 text-ink lg:p-6"
    >
      <div className="flex items-start gap-3">
        <span aria-hidden className="skeleton size-10 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[17px] leading-tight font-medium">
            <Ph>Product name</Ph>
          </div>
          <div className="truncate text-[13px] text-muted">
            <Ph>Provider · Chain</Ph>
          </div>
        </div>
        <Chip>
          <Ph>Category</Ph>
        </Chip>
      </div>
      <div className="mt-5 flex items-end justify-between gap-3">
        <span className="text-[13px] text-muted">30-day APY</span>
        <span className="text-right">
          <span className="block text-[32px] leading-none font-medium tracking-[-0.02em] tabular-nums">
            <Ph>0.00%</Ph>
          </span>
          <span className="mt-1.5 block font-mono text-[12px] tabular-nums">
            <Ph>+0.00 pp over 3M T-bill</Ph>
          </span>
        </span>
      </div>
      <div className="mt-3">
        <span aria-hidden className="skeleton block h-[72px] w-full rounded-md" />
      </div>
      <dl className="mt-3">
        <PhRow k="TVL" v="$000.0M" />
        <PhRow k="Holders" v="000" />
        <PhRow k="Exit" v="Instant" />
        <PhRow k="Source" v="On-chain · Dec 00, 0000" />
      </dl>
    </div>
  );
}

/** The deck's loading stand-in: room for the two cards peeking above, the card, and the pager row. */
export function FeaturedDeckSkeleton() {
  return (
    <div className="pt-[52px]">
      <FeaturedCardSkeleton />
      <div className={DECK_ROW}>
        <p className={DECK_RULE_CLASS}>{DECK_RULE}</p>
        <span className="h-6 w-[76px] shrink-0" />
      </div>
    </div>
  );
}
