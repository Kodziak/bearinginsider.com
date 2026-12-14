'use client';

import { ChevronDown, ChevronsUpDown, ChevronUp } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useMemo, useState, type MouseEvent, type ReactNode } from 'react';

/** What a column sorts by. Null, undefined, NaN and '' always sort last, whatever the direction. */
export type SortValue = number | string | null | undefined;
export type SortDir = 'asc' | 'desc';

export interface Sort<K extends string> {
  key: K | null;
  dir: SortDir;
  toggle: (key: K) => void;
  ariaSort: (key: K) => 'ascending' | 'descending' | undefined;
}

/** ?sort and ?dir of the address bar. Next's search params follow both links and replaceState. */
export function useUrlSort(): { key: string | null; dir: SortDir | null } {
  const sp = useSearchParams();
  const key = sp.get('sort');
  const dir = sp.get('dir');
  return { key, dir: dir === 'asc' || dir === 'desc' ? dir : null };
}

const missing = (v: SortValue): v is null | undefined =>
  v === null ||
  v === undefined ||
  v === '' ||
  v === '—' ||
  (typeof v === 'number' && Number.isNaN(v));

function compare(a: SortValue, b: SortValue): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * Click-to-sort state for one table. Without an initial sort the rows keep their incoming order.
 * First click on a numeric column sorts descending, on a text column ascending; a second click
 * flips. There is no third "unsorted" state. Empty values stay at the bottom in both directions.
 */
export function useSort<T, K extends string>(
  rows: T[],
  accessors: Record<K, (row: T) => SortValue>,
  initial: { key: K; dir?: SortDir } | null = null,
  /** `query`: the address-bar query (useSearchParams) when the sort is kept in the URL. */
  options: { urlSync?: boolean; query?: string } = {},
): { rows: T[] } & Sort<K> {
  const urlSync = options.urlSync ?? false;
  const [picked, setPicked] = useState<{ key: K | null; dir: SortDir } | null>(null);
  // Optional shareable state: ?sort=key&dir=asc|desc, passed in from useSearchParams and written
  // with replaceState(null, ...). Next syncs that into useSearchParams (a non-null state that is
  // Next's own would not be), so links that set ?sort and the header clicks share one state: no
  // server round trip and no scroll jump.
  const query = options.query ?? '';
  const fromUrl = useMemo(() => {
    const q = new URLSearchParams(query);
    const key = q.get('sort');
    if (!key || !Object.hasOwn(accessors, key)) return null;
    const dir = q.get('dir');
    return { key: key as K, dir: dir === 'asc' || dir === 'desc' ? dir : ('desc' as SortDir) };
  }, [query, accessors]);
  const defaultKey = initial?.key ?? null;
  const defaultDir = initial?.dir ?? 'desc';
  const state = useMemo<{ key: K | null; dir: SortDir }>(
    // With urlSync the address bar is the one source, so a link that sets ?sort (the quick
    // views) reorders the table too.
    () => (urlSync ? fromUrl : (picked ?? fromUrl)) ?? { key: defaultKey, dir: defaultDir },
    [urlSync, picked, fromUrl, defaultKey, defaultDir],
  );

  const sorted = useMemo(() => {
    const { key, dir } = state;
    if (key === null) return rows;
    const get = accessors[key];
    const sign = dir === 'asc' ? 1 : -1;
    return rows
      .map((row, i) => ({ row, i, v: get(row) }))
      .toSorted((x, y) => {
        const xm = missing(x.v);
        const ym = missing(y.v);
        if (xm || ym) return xm && ym ? x.i - y.i : xm ? 1 : -1;
        return sign * compare(x.v, y.v) || x.i - y.i;
      })
      .map((e) => e.row);
  }, [rows, accessors, state]);

  const toggle = (key: K) => {
    let next: { key: K | null; dir: SortDir };
    if (state.key === key) next = { key, dir: state.dir === 'asc' ? 'desc' : 'asc' };
    else {
      const first = rows.map(accessors[key]).find((v) => !missing(v));
      next = { key, dir: typeof first === 'string' ? 'asc' : 'desc' };
    }
    setPicked(next);
    if (urlSync && next.key !== null) {
      const url = new URL(window.location.href);
      url.searchParams.set('sort', next.key);
      url.searchParams.set('dir', next.dir);
      window.history.replaceState(null, '', url);
    }
  };

  const ariaSort = (key: K) =>
    state.key === key ? (state.dir === 'asc' ? 'ascending' : 'descending') : undefined;

  return { rows: sorted, key: state.key, dir: state.dir, toggle, ariaSort };
}

const FOCUS = 'rounded-full outline-offset-2 focus-visible:outline-2 focus-visible:outline-muted';

function SortIcon({ dir, active }: { dir: SortDir; active: boolean }) {
  if (!active) return <ChevronsUpDown size={13} aria-hidden className="shrink-0 text-faint" />;
  const Icon = dir === 'asc' ? ChevronUp : ChevronDown;
  return <Icon size={13} aria-hidden className="shrink-0 text-ink" />;
}

/**
 * The clickable content of a column header. Right-aligned columns put the icon before the label so
 * the numbers keep their edge.
 *
 * Plain labels become one button. With `metric`, children is a <MetricLabel>, which already owns a
 * button (the definition popover trigger) and buttons cannot nest. Then the icon is its own button
 * and the wrapper listens for clicks bubbling up from the label, so clicking the label text sorts
 * while hover and focus still open the popover. Clicks inside the popover itself are ignored so its
 * methodology link works.
 */
export function SortLabel<K extends string>({
  sort,
  k,
  align = 'start',
  metric = false,
  children,
}: {
  sort: Sort<K>;
  k: K;
  align?: 'start' | 'end';
  metric?: boolean;
  children: ReactNode;
}) {
  const active = sort.key === k;
  const icon = <SortIcon dir={sort.dir} active={active} />;
  const tone = active ? 'text-ink' : 'text-muted hover:text-ink';
  const base = `inline-flex items-center gap-1 transition-colors duration-150 ${tone}`;

  if (!metric) {
    return (
      <button type="button" onClick={() => sort.toggle(k)} className={`${base} ${FOCUS}`}>
        {align === 'end' ? icon : null}
        {children}
        {align === 'end' ? null : icon}
      </button>
    );
  }

  const onClick = (e: MouseEvent<HTMLSpanElement>) => {
    if ((e.target as HTMLElement).closest('[role="tooltip"]')) return;
    sort.toggle(k);
  };
  const iconButton = (
    <button type="button" aria-label="Sort by this column" className={`inline-flex ${FOCUS}`}>
      {icon}
    </button>
  );
  return (
    // The wrapper only forwards clicks from the two real buttons inside it.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events
    <span onClick={onClick} className={`${base} cursor-pointer`}>
      {align === 'end' ? iconButton : null}
      {children}
      {align === 'end' ? null : iconButton}
    </span>
  );
}

/** A <th> carrying aria-sort and a sort control. Pass the th's own classes in className. */
export function SortTh<K extends string>({
  sort,
  k,
  align = 'start',
  metric = false,
  className = '',
  title,
  children,
}: {
  sort: Sort<K>;
  k: K;
  align?: 'start' | 'end';
  metric?: boolean;
  className?: string;
  title?: string;
  children: ReactNode;
}) {
  return (
    <th scope="col" aria-sort={sort.ariaSort(k)} title={title} className={className}>
      <SortLabel sort={sort} k={k} align={align} metric={metric}>
        {children}
      </SortLabel>
    </th>
  );
}
