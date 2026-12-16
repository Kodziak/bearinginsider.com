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
import { asOfLabel } from '@/lib/as-of';
import {
  houseApyOf,
  NET_APY_METHOD_LABEL,
  NET_APY_METHOD_NOTE,
  type NetApyMethod,
} from '@/lib/house-apy';
import { productLogo } from '@/lib/logos';
import { groupVaults, weightedMean, type VaultEntry } from '@/lib/vault-groups';
import { classify, type Classified } from '@/lib/yield-sources';
import { Sparkline } from './charts';
import { HoverTip } from './hover-tip';
import { MetricLabel } from './metric-label';
import { YieldBar } from './yield-breakdown';
import { SortLabel, SortTh, useSort, type SortValue } from './sortable';
import { CompareToggle } from './compare-toggle';
import { WatchToggle } from './watch-toggle';
import { RiskCell, RiskFold, RISK_COLS } from './risk/risk-cells';
import type { RiskBySlug, RiskFacts, RiskKey } from '@/lib/risk-facts';
import { useRest } from '@/lib/use-rest';
import { unpackRisk, type PackedRisk } from '@/lib/table-rows';
import { Avatar, ChainTag, Pill, Progress } from './ui';
import { CATEGORY_COLOR, OTHER_COLOR } from '@/lib/palette';
import { Incentives, Plot, SCALE_MAX, VsTbill } from './yield-source-cells';

type Col =
  | 'product'
  | 'category'
  | 'chain'
  | 'apy'
  | 'reported'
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
  | 'plot'
  | `risk-${RiskKey}`;

export type VaultView = 'overview' | 'yield' | 'risk';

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
  vaults: givenVaults,
  terms: givenTerms,
  urlSync = false,
  group = false,
  view = 'overview',
  tbillApy = null,
  pageSize,
  notes: givenNotes,
  risk: givenRisk,
  rest,
}: VaultTableData & {
  /** Set when the rows given are only the first ones: where the whole list is and how long it is. */
  rest?: { url: string; rows: number; noData: number };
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
  // Always read (hooks are unconditional); only used when the sort is kept in the URL.
  const search = useSearchParams();
  const [limit, setLimit] = useState(pageSize ?? Infinity);
  const [noDataOpen, setNoDataOpen] = useState(false);
  // A sort, more rows or the products without data need the whole list at once.
  const needsAll = (urlSync && search.has('sort')) || limit > (pageSize ?? Infinity) || noDataOpen;
  const all = useRest<VaultTableData>(rest?.url ?? null, needsAll);
  const partial = !!rest && !all;
  const {
    vaults,
    terms,
    notes,
    risk: packed,
  } = all ?? { vaults: givenVaults, terms: givenTerms, notes: givenNotes, risk: givenRisk };
  const risk = useMemo(() => (packed ? unpackRisk(packed) : undefined), [packed]);
  const riskView = view === 'risk' && !!risk;
  const { entries, noData } = useMemo(() => {
    const noData = group ? vaults.filter((v) => v.excluded === 'no-data') : [];
    const rest = group ? vaults.filter((v) => v.excluded !== 'no-data') : vaults;
    return {
      entries: groupVaults(rest, tbillApy, group).map(withGroupHouse),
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
      apy: (e) => houseApyOf(e.agg),
      reported: (e) => e.agg.netApy,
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
      'risk-audits': (e) => riskOf(risk, e)?.audits.count ?? null,
      'risk-control': (e) => riskOf(risk, e)?.control.timelockSeconds ?? null,
      'risk-price': (e) => riskOf(risk, e)?.price.text ?? null,
      'risk-holders': (e) => riskOf(risk, e)?.holders.top10Share ?? null,
      'risk-exit': (e) => {
        const f = riskOf(risk, e)?.exit;
        return f?.known ? f.text : null;
      },
      'risk-incidents': (e) => riskOf(risk, e)?.incidents.count ?? null,
    }),
    [terms, risk],
  );
  // Only the columns on screen are sortable: a stale ?sort= from the other view is ignored.
  const viewAccessors = useMemo(() => {
    const keys: Col[] = riskView
      ? ['product', 'tvl', ...RISK_COLS.map((c) => `risk-${c.key}` as const)]
      : yieldView
        ? ['product', 'base', 'incentives', 'total', 'spread', 'plot', 'tvl']
        : [
            'product',
            'category',
            'chain',
            'apy',
            'reported',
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
  }, [accessors, yieldView, riskView]);
  const sort = useSort(entries, viewAccessors, null, {
    urlSync,
    query: urlSync ? search.toString() : '',
  });

  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (key: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const shown = sort.rows.slice(0, limit);
  const total = partial ? rest.rows : sort.rows.length;
  const hidden = total - shown.length;
  const noDataCount = partial ? rest.noData : noData.length;
  const compare = yieldView && tbillApy !== null;
  const rowProps = {
    view: riskView ? 'risk' : yieldView ? 'yield' : 'overview',
    terms,
    tbillApy,
    notes,
    risk,
  } as const;

  return (
    // No sideways scroll: columns drop by the card's own width (container queries) and what they
    // held moves under the product name. Order of going: category and chain, capacity, 30d, then
    // exit, status and TVL fold into the name and APY cells on phones.
    <div
      aria-busy={partial && needsAll}
      className={`@container transition-opacity duration-150 ${partial && needsAll ? 'opacity-60' : ''}`}
    >
      <table className="w-full text-[14px]">
        <thead>
          <tr className="border-y border-rule bg-wash text-left text-[13px] text-muted">
            <SortTh sort={sort} k="product" className="py-3 pr-3 pl-4 font-medium sm:pl-5 lg:pl-7">
              Product
            </SortTh>
            {riskView ? (
              <>
                <SortTh
                  sort={sort}
                  k="tvl"
                  align="end"
                  metric
                  className="hidden px-3 py-3 text-right font-medium @min-[1360px]:table-cell"
                >
                  <MetricLabel id="tvl" align="end">
                    TVL
                  </MetricLabel>
                </SortTh>
                {RISK_COLS.map((c) => (
                  <SortTh
                    key={c.key}
                    sort={sort}
                    k={`risk-${c.key}`}
                    align={c.align}
                    className={`${c.show} px-3 py-3 font-medium whitespace-nowrap ${c.align === 'end' ? 'text-right' : ''}`}
                  >
                    {c.label}
                  </SortTh>
                ))}
              </>
            ) : yieldView ? (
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
                  <MetricLabel id="incentives" align="end">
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
                  <HeadTip label="30-day APY" align="end">
                    {HOUSE_HEAD}
                  </HeadTip>
                </SortTh>
                <SortTh
                  sort={sort}
                  k="reported"
                  align="end"
                  metric
                  className="hidden px-3 py-3 text-right font-medium @min-[1100px]:table-cell"
                >
                  <HeadTip label="Reported" align="end">
                    {REPORTED_HEAD}
                  </HeadTip>
                </SortTh>
                <SortTh
                  sort={sort}
                  k="spark"
                  metric
                  className="hidden px-3 py-3 font-medium @min-[900px]:table-cell"
                >
                  <HeadTip label="30d">{SPARK_HEAD}</HeadTip>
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
                      metric
                      className="hidden px-3 py-3 font-medium @min-[760px]:table-cell"
                    >
                      <HeadTip label="Status">{STATUS_HEAD}</HeadTip>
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
                  {shown.length} of {total} rows shown (products on several chains share a row)
                </span>
              </td>
            </tr>
          ) : null}
        </tbody>
        {noDataCount ? (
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
                  <span className="font-medium text-ink">No data yet ({noDataCount})</span>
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

/** The rows and what the cells read beside them. /list-data/vaults answers the same shape. */
export interface VaultTableData {
  vaults: VaultSummary[];
  terms?: TermsBySlug;
  /** Per product: why-tags (what drives the yield) and a notable APY move, built on the server. */
  notes?: RowNotes;
  /** Risk facts (lib/risk-facts.ts), packed by packRisk. The risk view shows them. */
  risk?: PackedRisk;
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
  risk?: RiskBySlug;
};

/**
 * Risk facts of a table entry. A multi-chain row shows a fact once when every deployment has the
 * same one, else "Varies by chain" (the deployment rows below have each).
 */
function riskOf(risk: RiskBySlug | undefined, e: VaultEntry): RiskFacts | null {
  if (!risk) return null;
  const list = e.members.flatMap((m) => (risk[m.slug] ? [risk[m.slug]!] : []));
  if (list.length === 0) return null;
  if (list.length === 1 || list.length < e.members.length) return list[0]!;
  return mergeRisk(list);
}

function mergeRisk(list: RiskFacts[]): RiskFacts {
  const first = list[0]!;
  const out = { ...first };
  for (const k of RISK_COLS.map((c) => c.key)) {
    if (list.every((r) => r[k].text === first[k].text)) continue;
    (out as Record<RiskKey, unknown>)[k] = {
      ...first[k],
      text: 'Varies by chain',
      detail: 'Differs between the deployments; each deployment row below has its own.',
      count: null,
      top10Share: null,
      timelockSeconds: null,
    };
  }
  return out;
}

/** House APY on a fixed 0–16% track (the scale every yield plot uses), with the 3M T-bill as a tick. */
function ApyTrack({ v, tbillApy }: { v: VaultSummary; tbillApy: number | null }) {
  const apy = houseApyOf(v);
  if (apy === null || !v.yield) return null;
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
  risk,
}: {
  v: VaultSummary;
  cls: Classified;
  /** Set on the row of a multi-chain product: its deployments, and whether they are shown. */
  group?: { members: VaultSummary[]; open: boolean; onToggle: () => void };
} & RowCtx & { child?: boolean }) {
  const yieldView = view === 'yield';
  const compare = tbillApy !== null;
  const members = group?.members ?? [v];
  const rf =
    view === 'risk' && risk ? riskOf(risk, { members, agg: v } as unknown as VaultEntry) : null;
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
              {view === 'risk' ? (
                <>
                  <span className="block text-[13px] text-muted">
                    {CATEGORY_LABEL[v.category]} ·{' '}
                    {v.chains.map((c) => CHAIN_SHORT[c] ?? String(c)).join(', ')}
                    <span className="@min-[1360px]:hidden"> · {usd(v.tvlUsd)} TVL</span>
                  </span>
                </>
              ) : yieldView ? (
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
        {/* Outside the link: the facts open their reasons on tap. */}
        {rf ? <RiskFold r={rf} /> : null}
      </td>
      {view === 'risk' ? (
        <>
          <td
            data-metric="tvl"
            className="hidden px-3 text-right font-mono @min-[1360px]:table-cell"
          >
            {usd(v.tvlUsd)}
          </td>
          {RISK_COLS.map((c) => (
            <td
              key={c.key}
              className={`${c.show} px-3 py-3 align-middle ${c.align === 'end' ? 'text-right' : ''}`}
            >
              {rf ? <RiskCell k={c.key} f={rf[c.key]} align={c.align} /> : null}
            </td>
          ))}
        </>
      ) : yieldView ? (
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
            {waiting || group ? null : v.netApyMethod && v.netApyMethod !== 'house' ? (
              <>
                <span className="mt-1 hidden justify-end @min-[520px]:flex">
                  <MethodBadge method={v.netApyMethod} />
                </span>
                {/* Phones: the badge as plain text that may wrap, so the cell keeps its width. */}
                <span className="block font-sans text-[12px] whitespace-normal text-muted @min-[520px]:hidden">
                  {NET_APY_METHOD_LABEL[v.netApyMethod]}
                </span>
              </>
            ) : (
              <ApyWindows v={v} info />
            )}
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
                {houseOutlier(v) ? <OutlierFlag /> : null}
                {v.belowHigh && houseApyOf(v) !== null ? <BelowHighFlag b={v.belowHigh} /> : null}
                {houseApyOf(v) === null ? (
                  <span className="font-sans text-[13px] text-faint">No 30-day</span>
                ) : (
                  pct(houseApyOf(v))
                )}
              </span>
              {group || v.netApyMethod !== 'house' ? null : <ApyWindows v={v} info />}
              {group ? null : <ApyTrack v={v} tbillApy={tbillApy} />}
              {/* The Reported column folds in here below 1100px. */}
              <span className="@min-[1100px]:hidden">
                <Reported v={v} fold />
              </span>
              <span className="font-mono text-[12px] text-muted tabular-nums @min-[640px]:hidden">
                {usd(v.tvlUsd)}
              </span>
            </span>
          </td>
          <td className="hidden px-3 text-right @min-[1100px]:table-cell">
            <Reported v={v} />
          </td>
          <td className="hidden px-3 @min-[900px]:table-cell">
            <Spark v={v} group={!!group} />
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
                    title="TVL as a share of the deposit cap the vault states"
                  >
                    <Progress value={v.capacityUsed} tone="accent" />
                    <span className="text-[12px] whitespace-nowrap text-muted">
                      <span className="font-mono">{pct(v.capacityUsed, 0)}</span> of cap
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
        {group ? null : (
          // Stacked, so the two 44px tap areas never overlap and the column stays one icon wide.
          <span className="flex flex-col items-center gap-4 @min-[1100px]:flex-row">
            <WatchToggle slug={v.slug} name={v.name} compact />
            <CompareToggle slug={v.slug} name={v.name} compact />
          </span>
        )}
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
  if (vault.dataSource === 'ember-api') return <Pill tone="muted">Ember API</Pill>;
  if (vault.dataSource === 'wildcat-onchain') return <Pill tone="muted">On-chain</Pill>;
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

const HOUSE_HEAD =
  'Realised change of the product’s own share price or NAV over about 30 days, compounded to a year, after the fees taken in that price, rewards not included. One method for every product, so this column ranks and sorts. A product without such a price series shows no figure here; its provider’s own figure is under Reported.';
const REPORTED_HEAD =
  'The net APY the provider reports, with how it is measured: spot rate, a 7-day window, under 30 days, out of date, or as the provider states it. Not comparable across badges, so it never ranks. Blank where the reported figure is the 30-day APY itself.';
const SPARK_HEAD =
  'Daily share price or NAV over the last 30 days, from the product’s own series (on-chain reads, or the provider’s daily price history). A dash says why there is none.';
const STATUS_HEAD =
  'Whether the product takes deposits now: open, capped, paused or closed, from the provider’s data. The percentage under it is the share of the deposit cap in use: TVL divided by the cap the vault states (Euler supply cap, Accountable capacity, Atoma maximum assets).';

/** A column title with its definition in a popover (hover, focus or tap). */
function HeadTip({
  label,
  children,
  align = 'start',
}: {
  label: string;
  children: string;
  align?: 'start' | 'end';
}) {
  return (
    <HoverTip
      align={align}
      wide
      isolate
      buttonClassName="underline decoration-s3 decoration-dotted underline-offset-4 transition-colors duration-150 hover:decoration-faint"
      trigger={label}
      content={children}
    />
  );
}

/** How a reported figure is measured, as a short badge with its meaning on hover, focus or tap. */
function MethodBadge({ method }: { method: NetApyMethod }) {
  return (
    <HoverTip
      align="end"
      isolate
      ariaLabel={`${NET_APY_METHOD_LABEL[method]}: ${NET_APY_METHOD_NOTE[method]}`}
      trigger={<Pill tone="muted">{NET_APY_METHOD_LABEL[method]}</Pill>}
      content={NET_APY_METHOD_NOTE[method]}
    />
  );
}

/**
 * The provider-reported figure and its method badge. Blank (with a note for readers of the markup)
 * when it is the 30-day APY itself. `fold`: the narrow form inside the APY cell.
 */
function Reported({ v, fold = false }: { v: VaultSummary; fold?: boolean }) {
  if (v.netApy === null || !v.netApyMethod || v.netApyMethod === 'house')
    return fold ? null : (
      <span className="text-[13px] text-faint">
        {v.netApy === null ? '—' : <span className="sr-only">Same as the 30-day APY</span>}
      </span>
    );
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
      {v.apyOutlier ? <OutlierFlag /> : null}
      <span className={`font-mono tabular-nums ${fold ? 'text-[12px] text-muted' : ''}`}>
        {fold ? 'Reported ' : ''}
        {pct(v.netApy)}
      </span>
      <MethodBadge method={v.netApyMethod} />
    </span>
  );
}

/** The house APY is outside 0 to 25%, or the product's reported figure is flagged and is the house one. */
const houseOutlier = (v: VaultSummary) => {
  const h = houseApyOf(v);
  if (h === null) return false;
  return h < 0 || h > 0.25 || (v.netApyMethod === 'house' && !!v.apyOutlier);
};

/** Why a product has no 30-day sparkline, in a few words. */
function noSparkReason(v: VaultSummary): string {
  if (v.provider === 'upshift')
    return 'Upshift’s API gives no daily price history and we do not read its share price yet.';
  if (v.provider === 'avant')
    return 'Avant has two share-price reads 7 days apart, not a daily series.';
  if (!v.coverage.complete) return 'History is still being indexed.';
  if (v.provider === 'midas') return 'No NAV update on record in the last 30 days.';
  return 'No daily share price stored for this product in the last 30 days.';
}

/** The 30d sparkline. A multi-chain row draws its largest deployment; no series is a dash that says why. */
function Spark({ v, group }: { v: VaultSummary; group: boolean }) {
  if (v.spark.length > 1)
    return (
      <span
        className="block"
        title={group ? 'Largest deployment, last 30 days' : undefined}
        aria-label={v.houseApy ? `Share price, 30 days to ${asOfLabel(v.houseApy.toT)}` : undefined}
      >
        <Sparkline values={v.spark} change />
      </span>
    );
  return (
    <HoverTip
      isolate
      ariaLabel={`No 30-day series: ${noSparkReason(v)}`}
      trigger={<span className="text-faint">—</span>}
      content={noSparkReason(v)}
    />
  );
}

/**
 * A multi-chain row's house APY: the TVL-weighted mean over the deployments that have one, dated by
 * the oldest window among them (groupVaults weights netApy only). Its method badge only when every
 * deployment measures its reported figure the same way.
 */
function withGroupHouse(e: VaultEntry): VaultEntry {
  if (e.members.length < 2) return e;
  const have = e.members.flatMap((m) => (m.houseApy ? [m.houseApy] : []));
  const apy = weightedMean(e.members, (m) => m.houseApy?.apy ?? null);
  const first = e.members[0]!.netApyMethod;
  return {
    ...e,
    agg: {
      ...e.agg,
      houseApy:
        apy === null || have.length === 0
          ? null
          : {
              apy,
              days: Math.min(...have.map((h) => h.days)),
              fromT: Math.min(...have.map((h) => h.fromT)),
              toT: Math.min(...have.map((h) => h.toT)),
            },
      netApyMethod: e.members.every((m) => m.netApyMethod === first) ? first : 'reported',
    },
  };
}
