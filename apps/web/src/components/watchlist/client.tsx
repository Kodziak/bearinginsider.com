'use client';

import { Check, Copy, Rss } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from '@/components/page-header';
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
  const [start, setStart] = useState<string | null>(null);
  const key = list?.join(',') ?? null;
  const url = shown.join(',');
  useEffect(() => {
    if (key === null) return;
    const follow = url === '' || start === url;
    if (key === url) setStart(url);
    else if (follow) {
      setStart(key);
      router.replace(watchlistPath(parseWatch(key)), { scroll: false });
    }
  }, [key, url, start, router]);
  return null;
}

/** Shown when the address lists products this browser's list does not hold. */
export function SaveShared({ shown }: { shown: string[] }) {
  const list = useWatchlist();
  const missing = list ? shown.filter((s) => !list.includes(s)) : [];
  if (!list || missing.length === 0) return null;
  return (
    <button
      type="button"
      className={BUTTON_SECONDARY}
      onClick={() => writeWatch(parseWatch([...list, ...shown]))}
    >
      Save {missing.length === 1 ? '1 product' : `${missing.length} products`} to my list
    </button>
  );
}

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
        <span role="status">{copied ? 'Copied' : 'Copy feed address'}</span>
      </button>
      <a href={url} className={BUTTON_SECONDARY}>
        <Rss size={15} aria-hidden /> Open feed
      </a>
    </div>
  );
}
