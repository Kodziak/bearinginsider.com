'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useSyncExternalStore, type ReactNode } from 'react';

// The last query of a list page (filters, search, sort), per tab, so a detail page's breadcrumb
// goes back to the list the reader came from. Only the query string is kept.
const PREFIX = 'bearing:list:';
const EVENT = 'bearing:list-change';

function read(base: string): string {
  try {
    const q = window.sessionStorage.getItem(PREFIX + base);
    return q && q.startsWith('?') ? q : '';
  } catch {
    return '';
  }
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}

/** Put on a list page (inside Suspense): keeps its current query, following the address bar. */
export function RememberListQuery({ base }: { base: string }) {
  const sp = useSearchParams();
  const qs = sp.toString();
  useEffect(() => {
    try {
      if (qs) window.sessionStorage.setItem(PREFIX + base, `?${qs}`);
      else window.sessionStorage.removeItem(PREFIX + base);
    } catch {
      return;
    }
    window.dispatchEvent(new Event(EVENT));
  }, [base, qs]);
  return null;
}

/**
 * A link back to a list page. The server and the first render link to the plain list; after
 * hydration it carries the query the list last had in this tab, if any.
 */
export function ListLink({
  base,
  className,
  children,
}: {
  base: string;
  className?: string;
  children: ReactNode;
}) {
  const qs = useSyncExternalStore(
    subscribe,
    () => read(base),
    () => '',
  );
  return (
    <Link href={base + qs} className={className}>
      {children}
    </Link>
  );
}
