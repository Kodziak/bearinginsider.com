import Link from 'next/link';
import { Suspense } from 'react';
import { RecentChangesSkeleton } from '@/components/skeletons/overview';
import { Avatar, Card, CardHeader } from '@/components/ui';
import { getChanges, topTvlMoves } from '@/lib/changes';
import { getUniverse } from '@/lib/data';
import { date, initials, pct, signedUsd } from '@/lib/format';
import type { ApyMove } from '@/lib/changes';
import { productLogo } from '@/lib/logos';
import { apyRankable } from '@/lib/rankable';
import { PROVIDERS } from '@/lib/providers';

/** Only products at least this large get an APY move on the Overview. */
const APY_MIN_TVL = 10_000_000;

/** Compact "what changed" card for the Overview. Fails quietly: the page works without it. */
export function RecentChanges() {
  return (
    <Suspense fallback={<RecentChangesSkeleton />}>
      <Body />
    </Suspense>
  );
}

async function Body() {
  let c;
  let u;
  try {
    u = await getUniverse();
    c = await getChanges(u);
  } catch {
    return null;
  }
  const bySlug = new Map(u.vaults.map((v) => [v.slug, v]));
  const mark = (slug: string, name: string) => {
    const v = bySlug.get(slug);
    return <Avatar text={initials(name)} src={v ? productLogo(v) : null} tone="soft" size={20} />;
  };
  const added = c.newProducts.slice(0, 3);
  const moves = topTvlMoves(c, 7, 3).flatMap((m) => (m.d7 ? [{ ...m, d7: m.d7 }] : []));
  // lib/changes ranks APY moves by size; keep the large, rankable products among them.
  const apyMoves = c.apy
    .flatMap((m) => {
      const v = u.vaults.find((x) => x.slug === m.slug);
      return v && v.tvlUsd !== null && v.tvlUsd >= APY_MIN_TVL && apyRankable(v) ? [m] : [];
    })
    .slice(0, 3);
  const withFlow = u.vaults.filter((v) => (v.netFlows30dUsd ?? 0) !== 0);
  const inflows = withFlow
    .filter((v) => v.netFlows30dUsd! > 0)
    .toSorted((a, b) => b.netFlows30dUsd! - a.netFlows30dUsd!)
    .slice(0, 2);
  const outflows = withFlow
    .filter((v) => v.netFlows30dUsd! < 0)
    .toSorted((a, b) => a.netFlows30dUsd! - b.netFlows30dUsd!)
    .slice(0, 2);
  const flows = [...inflows, ...outflows];
  const Row = ({
    slug,
    name,
    value,
    title,
    note,
  }: {
    slug: string;
    name: string;
    value: string;
    title?: string;
    note?: string | null;
  }) => (
    <li className="py-2 text-[14px]">
      <div className="flex justify-between gap-3">
        <Link
          href={`/vaults/${slug}`}
          className="flex min-w-0 items-center gap-2 text-ink hover:underline"
          title={title}
        >
          {mark(slug, name)}
          <span className="min-w-0 truncate">{name}</span>
        </Link>
        <span className="shrink-0 font-mono text-muted tabular-nums">{value}</span>
      </div>
      {note ? <p className="mt-0.5 pl-7 text-[12px] leading-snug text-muted">{note}</p> : null}
    </li>
  );
  return (
    <Card className="flex min-w-0 flex-col p-4 sm:p-5 lg:p-6">
      <CardHeader
        title="What changed"
        aside={
          <Link href="/changes" className="text-[14px] text-accent hover:underline">
            See all changes
          </Link>
        }
      />
      <div className="mt-4 flex flex-col gap-5">
        <Section title="Largest APY moves, 30-day to 7-day rate, above $10M TVL">
          {apyMoves.length === 0 ? (
            <Empty>No notable APY moves in this period</Empty>
          ) : (
            apyMoves.map((m) => (
              <Row
                key={m.slug}
                slug={m.slug}
                name={m.name}
                title={m.basis}
                value={`${pct(m.long, 1)} to ${pct(m.short, 1)}`}
                note={moveNote(m)}
              />
            ))
          )}
        </Section>
        <Section title={`Recently added, last ${c.newWindowDays} days`}>
          {added.length === 0 ? (
            <Empty>No new products in this period</Empty>
          ) : (
            added.map((p) => <Row key={p.slug} slug={p.slug} name={p.name} value={date(p.since)} />)
          )}
        </Section>
        {flows.length ? (
          <Section
            title={`Biggest inflows and outflows, 30 days (${[...new Set(withFlow.map((v) => PROVIDERS[v.provider].name))].join(', ')} only)`}
          >
            {flows.map((v) => (
              <Row
                key={v.slug}
                slug={v.slug}
                name={v.name}
                value={signedUsd(v.netFlows30dUsd)}
                title="Minted minus burned tokens over 30 days at each day's NAV"
              />
            ))}
          </Section>
        ) : null}
        <Section title="Largest TVL moves, 7 days">
          {moves.map((m) => (
            <Row key={m.slug} slug={m.slug} name={m.name} value={signedUsd(m.d7.abs)} />
          ))}
        </Section>
      </div>
    </Card>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-[13px] text-muted">{title}</h3>
      <ul className="mt-2">{children}</ul>
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <li className="py-2 text-[14px] text-muted">{children}</li>;
}

/** Moves this large get a line on what moved the NAV. Ratio points. */
export const NOTE_MIN_CHANGE = 0.05;

/** A short fact on what moved a NAV-priced product's APY: one day's jump, or a spread-out change. */
export function moveNote(m: ApyMove): string | null {
  const w = m.nav7d;
  if (!w || Math.abs(m.change) < NOTE_MIN_CHANGE || w.change === 0) return null;
  const verb = w.change > 0 ? 'rose' : 'fell';
  const day = (t: number) => date(t, { year: undefined });
  const total = `${pct(Math.abs(w.change), 2)} since ${day(w.from)}`;
  if (w.step && w.updates > 1 && Math.abs(w.step.change) >= 0.6 * Math.abs(w.change))
    return `NAV ${verb} ${total}, ${pct(Math.abs(w.step.change), 2)} of it on ${day(w.step.at)}`;
  if (w.updates === 1) return `NAV ${verb} ${total}, in one update`;
  return `NAV ${verb} ${total}, across ${w.updates} updates`;
}
