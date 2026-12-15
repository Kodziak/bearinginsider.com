import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { txUrl } from '@/components/risk/format';
import { Avatar, ChainTag } from '@/components/ui';
import { coverageLabel, KIND_LABEL, observedTitle, SOURCE_NAME } from '@/components/events/format';
import type { ProductEvent } from '@/lib/events';
import { explorerUrl } from '@/components/risk/format';
import { CHAIN_SHORT, date, initials, shortAddress } from '@/lib/format';

const NO_LABELS: Record<string, string> = {};
const ADDRESS_IN_TEXT = /0x[0-9a-fA-F]{40}/g;

/** Addresses of an event's details, lowercase, for matching the shortened form in its title. */
function detailAddresses(e: ProductEvent): string[] {
  const out = new Set<string>();
  const walk = (v: unknown, depth: number) => {
    if (typeof v === 'string') {
      for (const m of v.match(ADDRESS_IN_TEXT) ?? []) out.add(m.toLowerCase());
    } else if (depth < 3 && v && typeof v === 'object') {
      for (const x of Object.values(v)) walk(x, depth + 1);
    }
  };
  walk(e.details, 0);
  return [...out];
}

/**
 * The stored title with each shortened address followed by what is known about it, as a link to
 * the explorer. An address with no recorded fact stays shortened, still linked.
 */
function Title({ e, labels }: { e: ProductEvent; labels: Record<string, string> }) {
  const known = e.chainId === null ? [] : detailAddresses(e);
  const bySuffix = new Map(known.map((a) => [shortAddress(a), a]));
  if (bySuffix.size === 0) return <>{e.title}</>;
  const pattern = new RegExp(`(${[...bySuffix.keys()].join('|')})`, 'g');
  return (
    <>
      {e.title.split(pattern).map((part, i) => {
        const address = bySuffix.get(part);
        if (!address) return part;
        const url = explorerUrl(e.chainId!, address);
        const label = labels[`${e.chainId}:${address}`];
        return (
          <span key={i}>
            {url ? (
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                title={address}
                className="font-mono text-ink hover:underline"
              >
                {part}
              </a>
            ) : (
              <span className="font-mono">{part}</span>
            )}
            {label ? ` (${label})` : ''}
          </span>
        );
      })}
    </>
  );
}

function FeedRow({
  e,
  trackedSince,
  product,
  labels,
}: {
  e: ProductEvent;
  trackedSince: string | null;
  product: { name: string; href: string; logo: string | null };
  labels: Record<string, string>;
}) {
  const tx = e.txHash ? txUrl(e.chainId, e.txHash) : null;
  return (
    <li className="flex flex-col gap-1 border-t border-rule py-3.5 first:border-t-0 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <p className={`text-[12px] ${e.category === 'incident' ? 'text-down' : 'text-muted'}`}>
          {KIND_LABEL[e.kind] ?? e.kind}
          {e.category === 'detected' ? (
            <span className="text-faint"> · Detected, unverified</span>
          ) : null}
        </p>
        <Link
          href={product.href}
          className="mt-1 flex items-center gap-2 text-[15px] font-medium text-ink hover:underline"
        >
          <Avatar text={initials(product.name)} src={product.logo} tone="soft" size={20} />
          {product.name}
        </Link>
        <p className="mt-0.5 text-[14px] text-muted">
          <Title e={e} labels={labels} />
        </p>
        {e.merged ? (
          <p className="mt-0.5 text-[13px] text-faint">
            {e.merged.count} updates between {date(e.merged.from)} and {date(e.merged.to)}
          </p>
        ) : null}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-faint">
          <span>{SOURCE_NAME[e.source] ?? e.source}</span>
          <span aria-hidden>·</span>
          <span title={observedTitle(e)}>{coverageLabel(e, trackedSince)}</span>
          {e.chainId !== null ? (
            <ChainTag label={CHAIN_SHORT[e.chainId] ?? String(e.chainId)} chainId={e.chainId} />
          ) : null}
          {e.txHash ? (
            tx ? (
              <a
                href={tx}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-muted hover:text-ink hover:underline"
              >
                {shortAddress(e.txHash)}
                <ExternalLink size={11} />
              </a>
            ) : (
              <span className="font-mono">{shortAddress(e.txHash)}</span>
            )
          ) : null}
        </div>
      </div>
      <time
        dateTime={e.at}
        title={`${e.at.slice(0, 16).replace('T', ' ')} UTC`}
        className="shrink-0 font-mono text-[12px] text-faint tabular-nums sm:pt-0.5"
      >
        {/* The day heading carries the date on screen; a row read alone still has it. */}
        <span className="sr-only">{date(e.at)}, </span>
        {e.at.slice(11, 16)} UTC
      </time>
    </li>
  );
}

/** Events grouped by UTC day, newest first as given. */
export function EventFeed({
  events,
  trackedSince,
  nameOf,
  logoOf,
  labels = NO_LABELS,
}: {
  events: ProductEvent[];
  trackedSince: string | null;
  nameOf: (slug: string) => string;
  /** Product mark by slug; initials when it returns null. */
  logoOf?: (slug: string) => string | null;
  /** "chainId:address" to what is known about it (see getAddressLabels). */
  labels?: Record<string, string>;
}) {
  const days: { day: string; rows: ProductEvent[] }[] = [];
  for (const e of events) {
    const day = e.at.slice(0, 10);
    const last = days.at(-1);
    if (last && last.day === day) last.rows.push(e);
    else days.push({ day, rows: [e] });
  }
  return (
    <div className="flex flex-col gap-5">
      {days.map((g) => (
        <section key={g.day}>
          <h3 className="text-[13px] text-muted">{date(`${g.day}T00:00:00Z`)}</h3>
          <ul className="mt-1">
            {g.rows.map((e) => (
              <FeedRow
                key={e.id}
                e={e}
                trackedSince={trackedSince}
                labels={labels}
                product={{
                  name: nameOf(e.productSlug),
                  href: `/vaults/${e.productSlug}`,
                  logo: logoOf?.(e.productSlug) ?? null,
                }}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
