'use client';

import { useEffect, useState } from 'react';

/** One download per address for the page's life; a failed one can be tried again. */
const loads = new Map<string, Promise<unknown>>();

const load = (url: string) => {
  let p = loads.get(url);
  if (!p) {
    p = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`${url} answered ${r.status}`);
      return r.json() as Promise<unknown>;
    });
    p.catch(() => loads.delete(url));
    loads.set(url, p);
  }
  return p;
};

const SIGNS = ['pointermove', 'pointerdown', 'touchstart', 'scroll', 'keydown', 'focusin'] as const;

/**
 * The rest of a long list. The page carries only the rows it shows; the others are fetched at the
 * reader's first sign of life (a move, a touch, a scroll, a key), so they are there by the time a
 * sort or a filter needs them and a page that is only glanced at never downloads them. `now`
 * fetches at once. Null until they are here.
 */
export function useRest<T>(url: string | null, now: boolean): T | null {
  const [got, setGot] = useState<{ url: string; data: T } | null>(null);
  const data = got && got.url === url ? got.data : null;
  const have = data !== null;
  useEffect(() => {
    if (!url || have) return;
    let live = true;
    const go = () => {
      stop();
      load(url).then(
        (d) => {
          if (live) setGot({ url, data: d as T });
        },
        // Offline or a failed request: the next sign asks again.
        () => {
          if (live) listen();
        },
      );
    };
    const stop = () => SIGNS.forEach((s) => window.removeEventListener(s, go, true));
    const listen = () =>
      SIGNS.forEach((s) => window.addEventListener(s, go, { capture: true, passive: true }));
    if (now) go();
    else listen();
    return () => {
      live = false;
      stop();
    };
  }, [url, now, have]);
  return data;
}
