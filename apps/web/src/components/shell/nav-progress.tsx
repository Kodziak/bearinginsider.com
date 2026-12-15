'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';

/** A navigation faster than this shows nothing: a bar that blinks is noise. */
const DELAY_MS = 150;
/** A navigation that never lands (offline, an error) must not leave the bar running. */
const GIVE_UP_MS = 20_000;

/**
 * A thin bar along the top while a clicked link is loading. Pages with a loading.tsx switch at once
 * and rarely show it; it covers detail pages and links that only change the query. A link handled in
 * place (filters, the token picker) has already moved the URL when the delay ends, so it shows none.
 */
export function NavProgress() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const here = `${pathname}?${search}`;
  /** The URL the bar started from; it ends as soon as the page shows another one. */
  const [from, setFrom] = useState<string | null>(null);

  useEffect(() => {
    let delay: ReturnType<typeof setTimeout> | undefined;
    let giveUp: ReturnType<typeof setTimeout> | undefined;
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a');
      if (!a?.href || a.target || a.hasAttribute('download')) return;
      const to = new URL(a.href);
      if (to.origin !== location.origin || /\.[a-z]+$/.test(to.pathname)) return;
      const same = () => location.pathname === to.pathname && location.search === to.search;
      if (same()) return;
      const started = location.pathname + location.search;
      clearTimeout(delay);
      clearTimeout(giveUp);
      delay = setTimeout(() => {
        // Already there, or handled in place.
        if (same() || location.pathname + location.search !== started) return;
        setFrom(`${location.pathname}?${new URLSearchParams(location.search)}`);
        giveUp = setTimeout(() => setFrom(null), GIVE_UP_MS);
      }, DELAY_MS);
    };
    document.addEventListener('click', onClick, true);
    return () => {
      clearTimeout(delay);
      clearTimeout(giveUp);
      document.removeEventListener('click', onClick, true);
    };
  }, []);

  // Landed: forget the start, or going Back to it would show the bar again.
  useEffect(() => () => setFrom(null), [here]);

  if (from === null || from !== here) return null;
  return (
    <div
      role="status"
      aria-label="Loading the page"
      className="pointer-events-none fixed inset-x-0 top-0 z-50 h-[3px]"
    >
      <div className="nav-progress h-full origin-left bg-accent-bright" />
    </div>
  );
}
