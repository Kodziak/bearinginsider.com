'use client';

import { COMPARE_KEY, COMPARE_MAX } from '@/lib/page-heads';
import { Check, Plus } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { StableLabel } from './stable-label';

const COMPARE = ['In compare', 'Compare'];

const EVENT = 'bearing:compare-change';
const MAX = COMPARE_MAX;
const EMPTY: string[] = [];

let cache: { raw: string | null; list: string[] } = { raw: null, list: EMPTY };

/** Stable array per stored string, so useSyncExternalStore does not loop. */
function read(): string[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(COMPARE_KEY);
  } catch {
    return EMPTY;
  }
  if (raw === cache.raw) return cache.list;
  let list = EMPTY;
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed))
      list = parsed.filter((x): x is string => typeof x === 'string').slice(0, MAX);
  } catch {
    list = EMPTY;
  }
  cache = { raw, list };
  return list;
}

export function writeCompare(list: string[]) {
  write(list);
}

function write(list: string[]) {
  try {
    window.localStorage.setItem(COMPARE_KEY, JSON.stringify(list));
  } catch {
    return;
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener('storage', cb);
  };
}

export const useCompareSelection = () => useSelection();
const useSelection = () => useSyncExternalStore(subscribe, read, () => EMPTY);

/** Instances on one page share one bar: only the first mounted one draws it. */
const mounted: string[] = [];
const MOUNT_EVENT = 'bearing:compare-mount';

function usePrimary(id: string) {
  const [primary, setPrimary] = useState(false);
  useEffect(() => {
    mounted.push(id);
    const sync = () => setPrimary(mounted[0] === id);
    window.addEventListener(MOUNT_EVENT, sync);
    window.dispatchEvent(new Event(MOUNT_EVENT));
    return () => {
      mounted.splice(mounted.indexOf(id), 1);
      window.removeEventListener(MOUNT_EVENT, sync);
      window.dispatchEvent(new Event(MOUNT_EVENT));
    };
  }, [id]);
  return primary;
}

/** Adds or removes one vault from the compare list kept in localStorage (at most four). */
export function CompareToggle({
  slug,
  name,
  compact = false,
}: {
  slug: string;
  name: string;
  /** Icon-only, for table rows. */
  compact?: boolean;
}) {
  const selected = useSelection();
  const id = useId();
  const primary = usePrimary(id);
  const on = selected.includes(slug);
  const full = !on && selected.length >= MAX;
  return (
    <>
      <button
        type="button"
        aria-pressed={on}
        disabled={full}
        title={
          full
            ? `Compare holds ${MAX} vaults. Remove one first.`
            : compact
              ? on
                ? 'Remove from compare'
                : 'Add to compare'
              : undefined
        }
        onClick={() =>
          write(on ? selected.filter((s) => s !== slug) : [...selected, slug].slice(0, MAX))
        }
        className={`inline-flex items-center rounded-full border transition-[color,background-color,border-color,translate,scale] duration-150 active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-50 ${
          compact
            ? 'relative size-7 justify-center before:absolute before:-inset-2'
            : 'min-h-11 gap-1.5 px-3 text-[14px] sm:min-h-9'
        } ${
          on ? 'border-ink bg-ink text-white' : 'border-rule bg-surface text-ink hover:border-s3'
        }`}
      >
        {on ? (
          <Check
            size={15}
            aria-hidden
            className="transition-[translate,scale,opacity] duration-150 ease-enter starting:scale-90 starting:opacity-0"
          />
        ) : (
          <Plus size={15} aria-hidden />
        )}
        {compact ? (
          <span className="sr-only">{on ? 'In compare' : 'Compare'}</span>
        ) : (
          <StableLabel text={on ? 'In compare' : 'Compare'} all={COMPARE} />
        )}
        <span className="sr-only"> {name}</span>
      </button>
      {primary ? <Bar selected={selected} /> : null}
    </>
  );
}

/** Height the bar takes at the bottom of the screen; the footer pads by it so nothing hides under it. */
const BAR_SPACE = '5rem';

function Bar({ selected }: { selected: string[] }) {
  const path = usePathname();
  const shown = selected.length > 0 && !path.startsWith('/compare');
  useEffect(() => {
    if (!shown) return;
    const root = document.documentElement.style;
    root.setProperty('--compare-bar', BAR_SPACE);
    return () => {
      root.removeProperty('--compare-bar');
    };
  }, [shown]);
  if (!shown) return null;
  const one = selected.length === 1;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="pointer-events-auto flex items-center gap-3 rounded-full border border-rule bg-surface py-1.5 pr-1.5 pl-5 shadow-[0_8px_24px_rgb(20_21_23/0.16),0_1px_3px_rgb(20_21_23/0.08)] transition-[translate,scale,opacity] duration-[220ms] ease-enter starting:translate-y-3 starting:opacity-0">
        <span role="status" className="text-[14px] text-muted tabular-nums">
          {one ? (
            <>
              <span className="sm:hidden">1 selected</span>
              <span className="hidden sm:inline">1 vault selected, add one more to compare</span>
            </>
          ) : (
            `${selected.length} selected`
          )}
        </span>
        <Link
          href={`/compare?slugs=${selected.map(encodeURIComponent).join(',')}`}
          className="inline-flex min-h-11 items-center rounded-full bg-ink px-5 text-[14px] font-medium whitespace-nowrap text-white transition-transform duration-150 active:scale-[0.96]"
        >
          {one ? 'Open compare →' : `Compare ${selected.length} vaults →`}
        </Link>
        <button
          type="button"
          onClick={() => write([])}
          className="inline-flex min-h-11 items-center rounded-full px-3 text-[14px] text-muted transition-[color,translate,scale] duration-150 hover:text-ink active:scale-[0.96]"
        >
          Clear
        </button>
      </div>
    </div>
  );
}
