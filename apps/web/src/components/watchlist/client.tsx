'use client';

import { Check, Copy, Rss } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from '@/components/page-header';
import { StableLabel } from '@/components/stable-label';
import { useWatchlist, writeWatch } from '@/components/watch-toggle';
import { parseWatch, watchlistPath } from '@/lib/watchlist';

/**
 * Opens the list saved in this browser when the address names none, and keeps the address in step
 * with the list while the reader removes products. A shared address with other products is left as
 * it is: `SaveShared` offers to save it.
 */
export function WatchSync({ shown }: { shown: string[] }) {
  const list = useWatchlist();
  const router = useRouter();
  // The address last seen equal to the saved list: only then does the address follow the list.
  const inStep = useRef<string | null>(null);
  const key = list?.join(',') ?? null;
  const url = shown.join(',');
  useEffect(() => {
    if (key === null) return;
    const follow = url === '' || inStep.current === url;
    if (key === url) inStep.current = url;
    else if (follow) {
      inStep.current = key;
      router.replace(watchlistPath(parseWatch(key)), { scroll: false });
    }
  }, [key, url, router]);
  return null;
}

/**
 * Shown when the address lists products this browser's list does not hold. It is in the HTML, hidden
 * until the script in <head> (saved-lists-boot.tsx) has compared the two, so it does not push the rows
 * down once React runs.
 */
export function SaveShared({ shown }: { shown: string[] }) {
  const list = useWatchlist();
  if (list && shown.every((s) => list.includes(s))) return null;
  return (
    <button
      type="button"
      className={`${BUTTON_SECONDARY} ${list ? '' : 'watch-save'}`}
      onClick={() => writeWatch(parseWatch([...(list ?? []), ...shown]))}
    >
      Save to my list
    </button>
  );
}

const COPY = ['Copied', 'Copy feed address'];

/** Copies the feed address, for pasting into an RSS reader. */
export function FeedLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <button
        type="button"
        className={BUTTON_PRIMARY}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {
            setCopied(false);
          }
        }}
      >
        {copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
        <StableLabel live text={copied ? 'Copied' : 'Copy feed address'} all={COPY} />
      </button>
      <a href={url} className={BUTTON_SECONDARY}>
        <Rss size={15} aria-hidden /> Open feed
      </a>
    </div>
  );
}
