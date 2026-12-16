'use client';

import { Star } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { StableLabel } from './stable-label';
import { parseWatch, WATCH_KEY, WATCH_MAX } from '@/lib/watchlist';

const WATCH = ['Watching', 'Watch'];
const EVENT = 'bearing:watchlist-change';
const EMPTY: string[] = [];

let cache: { raw: string | null; list: string[] } = { raw: null, list: EMPTY };

/** Stable array per stored string, so useSyncExternalStore does not loop. */
function read(): string[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(WATCH_KEY);
  } catch {
    return EMPTY;
  }
  if (raw === cache.raw) return cache.list;
  let list = EMPTY;
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed))
      list = parseWatch(parsed.filter((x): x is string => typeof x === 'string'));
  } catch {
    list = EMPTY;
  }
  cache = { raw, list };
  return list;
}

export function writeWatch(list: string[]) {
  try {
    window.localStorage.setItem(WATCH_KEY, JSON.stringify(list));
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

/** The stored list; null on the server and until the browser has read it. */
export const useWatchlist = () =>
  useSyncExternalStore<string[] | null>(subscribe, read, () => null);

/** Saves or removes one product in the watchlist kept in this browser (no account). */
export function WatchToggle({
  slug,
  name,
  compact = false,
}: {
  slug: string;
  name: string;
  /** Icon-only, for table rows. */
  compact?: boolean;
}) {
  const list = useWatchlist() ?? EMPTY;
  const on = list.includes(slug);
  const full = !on && list.length >= WATCH_MAX;
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={full}
      title={
        full
          ? `The watchlist holds ${WATCH_MAX} products. Remove one first.`
          : compact
            ? on
              ? 'Remove from watchlist'
              : 'Add to watchlist'
            : undefined
      }
      onClick={() => writeWatch(on ? list.filter((s) => s !== slug) : [...list, slug])}
      className={`inline-flex items-center rounded-full border border-rule bg-surface text-ink transition-[color,background-color,border-color,translate,scale] duration-150 hover:border-s3 active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-50 ${
        compact
          ? 'relative size-7 justify-center before:absolute before:-inset-2'
          : 'min-h-11 gap-1.5 px-3 text-[14px] sm:min-h-9'
      }`}
    >
      <Star size={15} aria-hidden className={on ? 'fill-ink' : ''} />
      {compact ? (
        <span className="sr-only">{on ? 'Watching' : 'Watch'}</span>
      ) : (
        <StableLabel text={on ? 'Watching' : 'Watch'} all={WATCH} />
      )}
      <span className="sr-only"> {name}</span>
    </button>
  );
}
