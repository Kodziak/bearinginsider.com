'use client';

import { ApyWindows } from '@/components/apy-windows';
import { ChevronDown, ChevronRight, Flag, TrendingDown } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import type { VaultSummary } from '@/lib/data';
import { EXIT_LABEL, STATUS_LABEL, type TermsBySlug } from '@/lib/filters';
import {
  ISSUER_RUN,
  belowHighShort,
  CATEGORY_LABEL,
  CHAIN_SHORT,
  initials,
  pct,
  PROVIDER_NAME,
  usd,
} from '@/lib/format';
import { productLogo } from '@/lib/logos';
import { groupVaults, type VaultEntry } from '@/lib/vault-groups';
import { classify, type Classified } from '@/lib/yield-sources';
import { Sparkline } from './charts';
import { MetricLabel } from './metric-label';
import { YieldBar } from './yield-breakdown';
import { SortLabel, SortTh, useSort, type SortValue } from './sortable';
import { CompareToggle } from './compare-toggle';
import { Avatar, ChainTag, Pill, Progress } from './ui';
import { CATEGORY_COLOR, OTHER_COLOR } from '@/lib/palette';
import { Incentives, Plot, SCALE_MAX, VsTbill } from './yield-source-cells';

type Col =
  | 'product'
  | 'category'
  | 'chain'
  | 'apy'
  | 'spark'
  | 'tvl'
  | 'capacity'
  | 'data'
  | 'exit'
  | 'status'
  | 'base'
  | 'incentives'
  | 'total'
  | 'spread'
  | 'plot';

export type VaultView = 'overview' | 'yield';

const sparkChange = (v: VaultSummary) => {
  const first = v.spark[0];
  const last = v.spark.at(-1);
  return first && last !== undefined && v.spark.length > 1 ? last / first - 1 : null;
};

/** What a yield-breakdown row shows as the total, null when incentives are not tracked. */
const totalOf = (r: Classified): number | null => {
  const y = r.vault.yield;
  return r.section === 'waiting' || !y || !y.incentivesTracked ? null : y.total;
};

const OUTLIER_NOTE =
  'Outside 0 to 25%, or positive while the return since launch is negative; check the source';
const MORE = 50;

/**
 * The Vaults list. With `group` (the Vaults page) deployments of one product on several chains
 * share a row, products with no data yet sit in a collapsed group at the bottom, and `pageSize`
 * rows render at first with a "Show more" button. Sorting always runs over every row first, so
 * the order is right whatever is shown. Without `group` the table is a plain list.
 *
 * With `terms` the Data column gives way to Exit and Status, which are the two things a reader
 * checks before depositing. `view="yield"` swaps the columns for base yield, incentives, total and
 * the spread to the T-bill.
 */
export function VaultTable({
  vaults,
  terms,
  urlSync = false,
  group = false,
  view = 'overview',
  tbillApy = null,
  pageSize,
  notes,
}: {
  /** Per product: why-tags (what drives the yield) and a notable APY move, built on the server. */
  notes?: RowNotes;
  vaults: VaultSummary[];
  terms?: TermsBySlug;
  /** Keep the sort in ?sort=&dir= so a sorted view can be shared. */
  urlSync?: boolean;
  /** Merge multi-chain deployments and collapse products with no data. */
  group?: boolean;
  view?: VaultView;
  /** Ratio. Null: no benchmark, so the vs T-bill column and the reference line are left out. */
  tbillApy?: number | null;
  /** Rows shown before "Show more". Unset shows all. */
  pageSize?: number;
}) {
  const yieldView = view === 'yield';
  const { entries, noData } = useMemo(() => {
    const noData = group ? vaults.filter((v) => v.excluded === 'no-data') : [];
    const rest = group ? vaults.filter((v) => v.excluded !== 'no-data') : vaults;
    return {
      entries: groupVaults(rest, tbillApy, group),
      noData: noData.toSorted((a, b) => a.name.localeCompare(b.name)),
    };
  }, [vaults, tbillApy, group]);

  const accessors = useMemo<Record<Col, (e: VaultEntry) => SortValue>>(
    () => ({
      product: (e) => e.agg.name,
      category: (e) => CATEGORY_LABEL[e.agg.category],
      chain: (e) =>
        e.agg.chains[0] === undefined
          ? null
          : (CHAIN_SHORT[e.agg.chains[0]] ?? String(e.agg.chains[0])),
      apy: (e) => e.agg.netApy,
      spark: (e) => sparkChange(e.agg),
      tvl: (e) => e.agg.tvlUsd,
      capacity: (e) => e.agg.capacityUsed,
      data: (e) => e.agg.coverage.progress,
      exit: (e) =>
        terms?.[e.agg.slug]?.exit === 'unknown' ? null : (terms?.[e.agg.slug]?.exit ?? null),
      status: (e) => terms?.[e.agg.slug]?.status ?? null,
      base: (e) => (e.cls.section === 'waiting' ? null : (e.agg.yield?.base ?? null)),
      incentives: (e) => {
        const y = e.agg.yield;
        if (!y || e.cls.section === 'waiting' || !y.incentivesTracked) return null;
        return y.incentives.reduce((a, i) => a + (i.apy ?? 0), 0);
      },
      total: (e) => totalOf(e.cls),
      spread: (e) =>
        e.cls.section === 'waiting' || !e.cls.cmp
          ? null
          : (e.cls.cmp.totalSpread ?? e.cls.cmp.baseSpread),
      plot: (e) =>
        e.cls.section === 'waiting' ? null : (e.agg.yield?.total ?? e.agg.yield?.base ?? null),
    }),
    [terms],
  );
  // Only the columns on screen are sortable: a stale ?sort= from the other view is ignored.
  const viewAccessors = useMemo(() => {
    const keys: Col[] = yieldView
      ? ['product', 'base', 'incentives', 'total', 'spread', 'plot', 'tvl']
      : [
          'product',
          'category',
          'chain',
          'apy',
          'spark',
          'tvl',
          'capacity',
          'data',
          'exit',
          'status',
        ];
    return Object.fromEntries(keys.map((k) => [k, accessors[k]])) as Record<
      Col,
      (e: VaultEntry) => SortValue
    >;
  }, [accessors, yieldView]);
  // Always read (hooks are unconditional); only used when the sort is kept in the URL.
  const search = useSearchParams();
  const sort = useSort(entries, viewAccessors, null, {
    urlSync,
    query: urlSync ? search.toString() : '',
  });

  const [limit, setLimit] = useState(pageSize ?? Infinity);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [noDataOpen, setNoDataOpen] = useState(false);
  const toggle = (key: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const shown = sort.rows.slice(0, limit);
  const hidden = sort.rows.length - shown.length;
  const compare = yieldView && tbillApy !== null;
  const rowProps = { view, terms, tbillApy, notes } as const;

  return (
    // No sideways scroll: columns drop by the card's own width (container queries) and what they
    // held moves under the product name. Order of going: category and chain, capacity, 30d, then
    // exit, status and TVL fold into the name and APY cells on phones.
    <div className="@container">
      <table className="w-full text-[14px]">
        <thead>
          <tr className="border-y border-rule bg-wash text-left text-[13px] text-muted">
            <SortTh sort={sort} k="product" className="py-3 pr-3 pl-4 font-medium sm:pl-5 lg:pl-7">
              Product
            </SortTh>
            {yieldView ? (
              <>
                <SortTh
                  sort={sort}
                  k="base"
                  align="end"
                  metric
                  className="hidden px-3 py-3 text-right font-medium whitespace-nowrap @min-[520px]:table-cell"
                >
                  <MetricLabel id="base-yield" align="end">
                    Base
                  </MetricLabel>
                </SortTh>
                <SortTh
                  sort={sort}
                  k="incentives"
                  metric
                  className="hidden px-3 py-3 font-medium whitespace-nowrap @min-[760px]:table-cell"
                >
                  <MetricLabel id="incentives" />
                </SortTh>
                <SortTh
                  sort={sort}
                  k="total"
                  align="end"
                  metric
                  className="px-3 py-3 text-right font-medium whitespace-nowrap"
                >
                  <MetricLabel id="net-apy" align="end">
                    Total
                  </MetricLabel>
                </SortTh>
                {compare ? (
                  <SortTh
                    sort={sort}
                    k="spread"
                    align="end"
                    metric
                    className="hidden px-3 py-3 text-right font-medium whitespace-nowrap @min-[900px]:table-cell"
                  >
                    <MetricLabel id="spread-vs-tbill" align="end">
                      vs T-bill
                    </MetricLabel>
                  </SortTh>
                ) : null}
                <th
                  scope="col"
                  aria-sort={sort.ariaSort('plot')}
                  className="hidden w-[24%] px-3 py-3 font-medium whitespace-nowrap @min-[1100px]:table-cell"
                >
                  <span className="flex items-baseline justify-between">
                    <SortLabel sort={sort} k="plot">
                      <span className="whitespace-nowrap">
                        Yield, 0–{Math.round(SCALE_MAX * 100)}%
                      </span>
                    </SortLabel>
                    <span className="font-sans text-[12px] font-normal whitespace-nowrap text-faint">
                      {compare ? 'line = T-bill' : null}
                    </span>
                  </span>
                </th>
                <SortTh
                  sort={sort}
                  k="tvl"
                  align="end"
                  metric
                  className="hidden px-3 py-3 text-right font-medium @min-[640px]:table-cell"
                >
                  <MetricLabel id="tvl" align="end">
                    TVL
                  </MetricLabel>
                </SortTh>
              </>
            ) : (
              <>
                <SortTh
                  sort={sort}
                  k="category"
                  className="hidden px-3 py-3 font-medium @min-[1360px]:table-cell"
                >
                  Category
                </SortTh>
                <SortTh
                  sort={sort}
                  k="chain"
                  className="hidden px-3 py-3 font-medium @min-[1360px]:table-cell"
                >
                  Chain
                </SortTh>
                <SortTh
                  sort={sort}
                  k="apy"
                  align="end"
                  metric
                  className="px-3 py-3 text-right font-medium"
                >
                  <MetricLabel id="net-apy" align="end">
                    Net APY
                  </MetricLabel>
                </SortTh>
                <SortTh
                  sort={sort}
                  k="spark"
                  metric
                  className="hidden px-3 py-3 font-medium @min-[900px]:table-cell"
                >
                  <MetricLabel id="share-price">30d</MetricLabel>
                </SortTh>
                <SortTh
                  sort={sort}
                  k="tvl"
                  align="end"
                  metric
                  className="hidden px-3 py-3 text-right font-medium @min-[640px]:table-cell"
                >
                  <MetricLabel id="tvl" align="end">
                    TVL
                  </MetricLabel>
                </SortTh>
                {terms ? (
                  <>
                    <SortTh
                      sort={sort}
                      k="exit"
                      className="hidden px-3 py-3 font-medium @min-[640px]:table-cell"
                    >
                      Exit
                    </SortTh>
                    <SortTh
                      sort={sort}
                      k="status"
                      className="hidden px-3 py-3 font-medium @min-[760px]:table-cell"
                    >
                      Status
                    </SortTh>
                  </>
                ) : (
                  <SortTh
                    sort={sort}
                    k="data"
                    metric
                    className="hidden px-3 py-3 font-medium @min-[760px]:table-cell"
                  >
                    <MetricLabel id="coverage" align="end">
                      Data
                    </MetricLabel>
                  </SortTh>
                )}
              </>
            )}
            <th className="relative w-12 px-1 @min-[640px]:px-2">
              <span className="sr-only">Compare</span>
            </th>
            <th className="hidden w-10 @min-[640px]:table-cell" />
          </tr>
        </thead>
        <tbody>
          {shown.map((e) =>
            e.members.length === 1 ? (
              <VaultRow key={e.key} v={e.agg} cls={e.cls} {...rowProps} />
            ) : (
              <GroupRows
                key={e.key}
                entry={e}
                open={open.has(e.key)}
                onToggle={() => toggle(e.key)}
                {...rowProps}
              />
            ),
          )}
          {hidden > 0 ? (
            <tr className="border-t border-rule">
              <td colSpan={12} className="px-4 py-4 text-center sm:px-5 lg:px-7">
                <button
                  type="button"
                  onClick={() => setLimit((n) => n + MORE)}
                  className="inline-flex h-11 items-center rounded-full border border-rule px-4 text-[14px] text-ink transition-[background-color,scale] duration-150 hover:bg-wash active:scale-[0.96] lg:h-9"
                >
                  Show {Math.min(MORE, hidden)} more
                </button>
                <span className="ml-3 text-[13px] text-muted tabular-nums">
                  {shown.length} of {sort.rows.length} rows shown (products on several chains share
                  a row)
                </span>
              </td>
            </tr>
          ) : null}
        </tbody>
        {noData.length ? (
          <tbody>
            <tr className="border-t border-rule bg-wash">
              <th colSpan={12} scope="colgroup" className="p-0 text-left font-normal">
                <button
                  type="button"
                  aria-expanded={noDataOpen}
                  onClick={() => setNoDataOpen((o) => !o)}
                  className="flex min-h-11 w-full flex-wrap items-baseline gap-x-3 py-2.5 pr-3 pl-4 text-left sm:pl-5 lg:pl-7"
                >
                  <ChevronRight
                    size={14}
                    aria-hidden
                    className={`self-center text-faint transition-transform duration-150 ${noDataOpen ? 'rotate-90' : ''}`}
                  />
                  <span className="font-medium text-ink">No data yet ({noData.length})</span>
                  <span className="text-[13px] text-faint">
                    Neither TVL nor APY is known for these products yet.
                  </span>
                </button>
              </th>
            </tr>
            {noDataOpen
              ? noData.map((v) => (
                  <VaultRow key={v.slug} v={v} cls={classify(v, tbillApy)} {...rowProps} />
                ))
              : null}
          </tbody>
        ) : null}
      </table>
    </div>
  );
}

export type RowNotes = Record<
  string,
  { tags: string[]; move: { text: string; note: string | null } | null }
>;

type RowCtx = {
  view: VaultView;
  terms?: TermsBySlug;
  tbillApy: number | null;
  notes?: RowNotes;
};

/** Net APY on a fixed 0–16% track (the scale every yield plot uses), with the 3M T-bill as a tick. */
function ApyTrack({ v, tbillApy }: { v: VaultSummary; tbillApy: number | null }) {
  const apy = v.netApy ?? v.yield?.total ?? v.yield?.base ?? null;
  if (apy === null || !v.yield) return <YieldBar y={v.yield} />;
  const w = Math.max(0.02, Math.min(1, apy / SCALE_MAX));
  const tick = tbillApy !== null && tbillApy < SCALE_MAX ? tbillApy / SCALE_MAX : null;
  return (
    <span
      className="relative block w-24"
      title={tbillApy !== null ? `Tick: 3M T-bill ${pct(tbillApy)}` : undefined}
    >
      <span className="block h-1.5 w-full overflow-hidden rounded-full bg-canvas">
        <span className="block h-full [&>span]:w-full" style={{ width: `${w * 100}%` }}>
          <YieldBar y={v.yield} />
        </span>
      </span>
      {tick !== null ? (
        <span
          aria-hidden
          className="absolute -top-[3px] h-3 w-px bg-ink/60"
          style={{ left: `${tick * 100}%` }}
        />
      ) : null}
    </span>
  );
}

function GroupRows({
  entry,
  open,
  onToggle,
  ...ctx
}: { entry: VaultEntry; open: boolean; onToggle: () => void } & RowCtx) {
  return (
    <>
      <VaultRow
        v={entry.agg}
        cls={entry.cls}
        group={{ members: entry.members, open, onToggle }}
        {...ctx}
      />
      {open
        ? entry.members.map((m) => (
            <VaultRow key={m.slug} v={m} cls={classify(m, ctx.tbillApy)} child {...ctx} />
          ))
        : null}
    </>
  );
}

/** Same value on every deployment: that value. Otherwise null, and the cell says "Varies". */
function uniform<T>(members: VaultSummary[], pick: (v: VaultSummary) => T): T | null {
  const first = pick(members[0]!);
  return members.every((m) => pick(m) === first) ? first : null;
}

const address = (slug: string) => {
  const a = slug.split('-').at(-1) ?? '';
  return a.startsWith('0x') ? `${a.slice(0, 6)}…${a.slice(-4)}` : null;
};

/** A subtle flag beside an APY outside 0–25%, with a tooltip on hover, focus and tap. */
function OutlierFlag() {
  return (
    <span
      tabIndex={0}
      role="img"
      aria-label={OUTLIER_NOTE}
      className="group/flag relative inline-flex size-5 items-center justify-center rounded-full text-stale outline-offset-2 focus-visible:outline-2 focus-visible:outline-muted"
    >
      <Flag size={12} aria-hidden />
      <span
        role="tooltip"
        className="pointer-events-none absolute right-0 bottom-full z-20 mb-1 hidden rounded-lg bg-ink px-2.5 py-1.5 font-sans text-[12px] whitespace-nowrap text-surface group-hover/flag:block group-focus/flag:block"
      >
        {OUTLIER_NOTE}
      </span>
    </span>
  );
}

/** A subtle marker beside an APY whose NAV is below its 90-day high: the fact, on hover, focus and tap. */
function BelowHighFlag({ b }: { b: NonNullable<VaultSummary['belowHigh']> }) {
  const note = belowHighShort(b);
  return (
    <span
      tabIndex={0}
      role="img"
      aria-label={note}
      className="group/high relative inline-flex size-5 items-center justify-center rounded-full text-muted outline-offset-2 focus-visible:outline-2 focus-visible:outline-muted"
    >
      <TrendingDown size={12} aria-hidden />
      <span
        role="tooltip"
        className="pointer-events-none absolute right-0 bottom-full z-20 mb-1 hidden rounded-lg bg-ink px-2.5 py-1.5 font-sans text-[12px] whitespace-nowrap text-surface group-hover/high:block group-focus/high:block"
      >
        {note}
      </span>
    </span>
  );
}

function VaultRow({
  v,
  cls,
  view,
  terms,
  tbillApy,
  group,
  child = false,
  notes,
}: {
  v: VaultSummary;
  cls: Classified;
  /** Set on the row of a multi-chain product: its deployments, and whether they are shown. */
  group?: { members: VaultSummary[]; open: boolean; onToggle: () => void };
} & RowCtx & { child?: boolean }) {
  const yieldView = view === 'yield';
  const compare = tbillApy !== null;
  const members = group?.members ?? [v];
  const termOf = (m: VaultSummary) => terms?.[m.slug];
  const exit = group
    ? uniform(members, (m) => termOf(m)?.exit ?? 'unknown')
    : (termOf(v)?.exit ?? 'unknown');
  const status = group
    ? uniform(members, (m) => termOf(m)?.status ?? 'unknown')
    : (termOf(v)?.status ?? 'unknown');
  const y = v.yield;
  const waiting = cls.section === 'waiting';
  const measured = y?.incentivesTracked ?? false;
  const tint = child ? 'bg-wash/50' : '';
  // The yield view's number cells never wrap, so on a wide table the name (which may break
  // anywhere) would take all the squeeze and split mid-word. Give it a floor there.
  const nameFloor = yieldView ? '@min-[1000px]:min-w-32' : '';
  const incentives = group ? (
    y && y.incentives.length ? (
      <span className="text-[13px] text-muted">Varies by chain</span>
    ) : (
      <Incentives r={cls} />
    )
  ) : (
    <Incentives r={cls} />
  );

  return (
    <tr className={`group border-b border-rule last:border-0 hover:bg-wash ${tint}`}>
      <td className={`py-3.5 pr-3 pl-4 sm:pl-5 lg:pl-7 ${child ? 'pl-8 sm:pl-10 lg:pl-14' : ''}`}>
        {group ? (
          <button
            type="button"
            aria-expanded={group.open}
            onClick={group.onToggle}
            className="flex min-w-0 items-center gap-3 text-left"
          >
            <Avatar
              text={initials(v.name)}
              src={productLogo(v)}
              tone={v.provider === 'midas' ? 'accent' : 'soft'}
            />
            <span className={nameFloor}>
              <span className="block text-[14px] font-medium wrap-anywhere text-ink sm:text-[15px]">
                {v.name}
              </span>
              <span className="block text-[13px] text-muted">{providerLine(v)}</span>
              <span className="flex flex-wrap items-center gap-1 pt-0.5 text-[13px] text-muted">
                <ChevronDown
                  size={14}
                  aria-hidden
                  className={`text-faint transition-transform duration-150 ${group.open ? 'rotate-180' : ''}`}
                />
                {members.length} deployments
                <span className="flex flex-wrap gap-1">
                  {v.chains.map((c) => (
                    <ChainTag key={c} label={CHAIN_SHORT[c] ?? String(c)} chainId={c} />
                  ))}
                </span>
              </span>
            </span>
          </button>
        ) : child ? (
          <Link href={`/vaults/${v.slug}`} className="flex min-w-0 flex-wrap items-center gap-2">
            {v.chains.map((c) => (
              <ChainTag key={c} label={CHAIN_SHORT[c] ?? String(c)} chainId={c} />
            ))}
            <span className="font-mono text-[13px] text-muted">{address(v.slug) ?? v.slug}</span>
          </Link>
        ) : (
          <Link href={`/vaults/${v.slug}`} className="flex min-w-0 items-center gap-3">
            <Avatar
              text={initials(v.name)}
              src={productLogo(v)}
              tone={v.provider === 'midas' ? 'accent' : 'soft'}
            />
            <span className={`min-w-0 ${nameFloor}`}>
              <span className="block text-[14px] font-medium wrap-anywhere text-ink sm:text-[15px]">
                {v.name}
              </span>
              <span className="block text-[13px] text-muted">{providerLine(v)}</span>
              {yieldView ? (
                <>
                  <span className="block text-[13px] text-muted">{CATEGORY_LABEL[v.category]}</span>
                  <span className="mt-1 block @min-[760px]:hidden">
                    <Incentives r={cls} />
                  </span>
                  {compare ? (
                    <span className="mt-1 block @min-[900px]:hidden">
                      <VsTbill r={cls} start />
                    </span>
                  ) : null}
                </>
              ) : (
                <>
                  <span className="block text-[13px] text-muted @min-[1360px]:hidden">
                    {CATEGORY_LABEL[v.category]} ·{' '}
                    {v.chains.map((c) => CHAIN_SHORT[c] ?? String(c)).join(', ')}
                    {terms ? (
                      <span className="@min-[640px]:hidden">
                        {' · '}
                        {EXIT_LABEL[exit ?? 'unknown']}
                      </span>
                    ) : null}
                  </span>
                  {notes?.[v.slug] && (notes[v.slug]!.tags.length || notes[v.slug]!.move) ? (
                    <span className="mt-1 flex min-w-0 flex-wrap gap-1 [&>span]:h-auto [&>span]:min-h-6 [&>span]:max-w-full [&>span]:shrink [&>span]:py-1 [&>span]:whitespace-normal">
                      {notes[v.slug]!.move ? (
                        <Pill tone="stale" title={notes[v.slug]!.move!.note ?? undefined}>
                          {notes[v.slug]!.move!.text}
                        </Pill>
                      ) : null}
                      {notes[v.slug]!.tags.map((t) => (
                        <Pill key={t} tone="muted">
                          {t}
                        </Pill>
                      ))}
                    </span>
                  ) : null}
                </>
              )}
            </span>
          </Link>
        )}
      </td>
      {yieldView ? (
        <>
          <td className="hidden px-3 text-right font-mono whitespace-nowrap tabular-nums @min-[520px]:table-cell">
            {waiting ? (
              <span className="font-sans text-[13px] text-stale">
                {pct(v.coverage.progress, 0)} synced
              </span>
            ) : (
              pct(y?.base ?? null)
            )}
          </td>
          <td className="hidden px-3 py-3 @min-[760px]:table-cell">{incentives}</td>
          <td className="px-3 text-right font-mono whitespace-nowrap tabular-nums">
            <span className="inline-flex items-center justify-end gap-1">
              {v.apyOutlier ? <OutlierFlag /> : null}
              {v.belowHigh ? <BelowHighFlag b={v.belowHigh} /> : null}
              {waiting || !y ? (
                '—'
              ) : measured ? (
                pct(y.total)
              ) : (
                <span className="font-sans text-[13px] text-muted">not measured</span>
              )}
            </span>
            {waiting || group ? null : <ApyWindows v={v} info />}
            <span className="block font-sans text-[12px] text-muted @min-[520px]:hidden">
              {waiting ? `${pct(v.coverage.progress, 0)} synced` : `Base ${pct(y?.base ?? null)}`}
            </span>
            <span className="block font-sans text-[12px] text-muted @min-[640px]:hidden">
              {usd(v.tvlUsd)} TVL
            </span>
          </td>
          {compare ? (
            <td className="hidden px-3 text-right @min-[900px]:table-cell">
              <VsTbill r={cls} />
            </td>
          ) : null}
          <td className="relative hidden p-0 @min-[1100px]:table-cell">
            {group ? null : <Plot r={cls} tbillApy={cls.cmp ? tbillApy : null} />}
          </td>
          <td
            data-metric="tvl"
            className="hidden px-3 text-right font-mono @min-[640px]:table-cell"
          >
            {usd(v.tvlUsd)}
          </td>
        </>
      ) : (
        <>
          <td className="hidden px-3 @min-[1360px]:table-cell">
            {child ? null : (
              <Pill tone="ink" dot={CATEGORY_COLOR[v.category] ?? OTHER_COLOR}>
                {CATEGORY_LABEL[v.category]}
              </Pill>
            )}
          </td>
          <td className="hidden px-3 @min-[1360px]:table-cell">
            {child ? null : (
              <span className="flex flex-wrap gap-1">
                {v.chains.map((c) => (
                  <ChainTag key={c} label={CHAIN_SHORT[c] ?? String(c)} chainId={c} />
                ))}
              </span>
            )}
          </td>
          <td className="px-3">
            <span className="flex flex-col items-end gap-1.5">
              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                {v.apyOutlier ? <OutlierFlag /> : null}
                {v.belowHigh ? <BelowHighFlag b={v.belowHigh} /> : null}
                {pct(v.netApy)}
              </span>
              {group ? null : <ApyWindows v={v} info />}
              {group ? null : <ApyTrack v={v} tbillApy={tbillApy} />}
              <span className="font-mono text-[12px] text-muted tabular-nums @min-[640px]:hidden">
                {usd(v.tvlUsd)}
              </span>
            </span>
          </td>
          <td className="hidden px-3 @min-[900px]:table-cell">
            {group ? null : <Sparkline values={v.spark} change />}
          </td>
          <td
            data-metric="tvl"
            className="hidden px-3 text-right font-mono @min-[640px]:table-cell"
          >
            {usd(v.tvlUsd)}
          </td>
          {terms ? (
            <>
              <td className="hidden px-3 @min-[640px]:table-cell">
                {exit === null ? (
                  <TermCell label="Varies" basis="Differs by chain" muted />
                ) : (
                  <TermCell
                    label={EXIT_LABEL[exit]}
                    basis={group ? null : (termOf(v)?.exitBasis ?? null)}
                    muted={exit === 'unknown'}
                  />
                )}
              </td>
              <td className="hidden px-3 @min-[760px]:table-cell">
                {status === null ? (
                  <TermCell label="Varies" basis="Differs by chain" muted />
                ) : (
                  <TermCell
                    label={STATUS_LABEL[status]}
                    basis={group ? null : (termOf(v)?.statusBasis ?? null)}
                    tone={statusTone(status)}
                  />
                )}
                {!group && v.capacityUsed !== null ? (
                  <span
                    className="mt-1 flex items-center gap-2"
                    title="Share of the stated capacity in use"
                  >
                    <Progress value={v.capacityUsed} tone="accent" />
                    <span className="font-mono text-[12px] text-muted">
                      {pct(v.capacityUsed, 0)}
                    </span>
                  </span>
                ) : null}
              </td>
            </>
          ) : (
            <td className="hidden px-3 @min-[760px]:table-cell">
              <DataStatus vault={v} />
            </td>
          )}
        </>
      )}
      <td className="relative px-1 @min-[640px]:px-2">
        {group ? null : <CompareToggle slug={v.slug} name={v.name} compact />}
      </td>
      <td className="hidden pr-5 @min-[640px]:table-cell">
        {group ? (
          <button
            type="button"
            tabIndex={-1}
            aria-hidden
            onClick={group.onToggle}
            className="text-faint group-hover:text-ink"
          >
            <ChevronDown
              size={18}
              className={`transition-transform duration-150 ${group.open ? 'rotate-180' : ''}`}
            />
          </button>
        ) : (
          <Link href={`/vaults/${v.slug}`} aria-label={`Open ${v.name}`}>
            <ChevronRight size={18} className="text-faint group-hover:text-ink" />
          </Link>
        )}
      </td>
    </tr>
  );
}

function providerLine(v: VaultSummary): string {
  const name = PROVIDER_NAME[v.provider] ?? v.provider;
  return v.provider === 'avant'
    ? `Avant · ${v.earn?.tranche ?? 'issuer'} tranche`
    : ISSUER_RUN.has(v.provider)
      ? `${name} · issuer`
      : v.curator
        ? `${name} · ${v.curator}`
        : name;
}

function statusTone(status: string | null | undefined): 'ink' | 'muted' | 'warn' {
  if (status === 'capped' || status === 'paused' || status === 'closed') return 'warn';
  return status === 'open' ? 'ink' : 'muted';
}

/** A plain-text fact with its basis on hover. Unknown reads as faint, never as a value. */
function TermCell({
  label,
  basis,
  muted,
  tone = muted ? 'muted' : 'ink',
}: {
  label: string;
  basis: string | null;
  muted?: boolean;
  tone?: 'ink' | 'muted' | 'warn';
}) {
  const cls = tone === 'warn' ? 'text-stale' : tone === 'muted' ? 'text-faint' : 'text-ink';
  return (
    <span title={basis ?? undefined} className={`whitespace-nowrap ${cls}`}>
      {label}
    </span>
  );
}

function DataStatus({ vault }: { vault: VaultSummary }) {
  if (vault.morpho) {
    return (
      <Pill tone="muted">{vault.dataSource === 'on-chain' ? 'On-chain read' : 'Morpho API'}</Pill>
    );
  }
  if (vault.dataSource === 'accountable-api') {
    return vault.coverage.complete ? (
      <Pill tone="muted">API + on-chain</Pill>
    ) : (
      <Pill tone="muted">API snapshot</Pill>
    );
  }
  if (vault.dataSource === 'lagoon-api') return <Pill tone="muted">Lagoon API</Pill>;
  if (vault.dataSource === 'euler-api') return <Pill tone="muted">Euler API</Pill>;
  if (vault.dataSource === 'kamino-api') return <Pill tone="muted">Kamino API</Pill>;
  if (vault.dataSource === 'upshift-api') return <Pill tone="muted">Upshift API</Pill>;
  if (vault.dataSource === 'nest-api') return <Pill tone="muted">Nest API</Pill>;
  if (vault.provider === 'atoma') {
    return (
      <Pill tone="muted">
        {vault.atoma?.block
          ? `On-chain · ${vault.atoma.block.toLocaleString('en-US')}`
          : 'On-chain'}
      </Pill>
    );
  }
  if (vault.provider === 'avant') {
    return (
      <Pill tone="muted">
        {vault.earn?.block ? `On-chain · ${vault.earn.block.toLocaleString('en-US')}` : 'On-chain'}
      </Pill>
    );
  }
  return vault.coverage.complete ? (
    <Pill tone="muted">On-chain</Pill>
  ) : (
    <Pill tone="stale">Backfilling {pct(vault.coverage.progress, 0)}</Pill>
  );
}
