'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';

/**
 * A quick view: a chip that sets a few query keys on the current list ("Above the T-bill" sets
 * `tbill=above`, "Highest net APY" sets `sort=apy&dir=desc`). It reads the address bar, so it keeps
 * whatever else is there (view, search, category, other filters, the table sort) and shows on even
 * when the sort changed without a server render. When on, it links to the same list without its
 * keys. The href is rendered on the server too, so it works without JavaScript.
 */
export function QuickSortChip({
  label,
  base,
  set,
  className,
  onClass,
  offClass,
}: {
  label: string;
  base: string;
  /** The query keys this view sets. */
  set: Record<string, string>;
  className: string;
  onClass: string;
  offClass: string;
}) {
  const sp = useSearchParams();
  // A sort without a direction is descending (useSort), so `dir=desc` counts as set then.
  const current = (k: string) => sp.get(k) ?? (k === 'dir' && sp.get('sort') ? 'desc' : null);
  const on = Object.entries(set).every(([k, v]) => current(k) === v);
  const next = new URLSearchParams(sp.toString());
  for (const [k, v] of Object.entries(set)) {
    if (on) next.delete(k);
    else next.set(k, v);
  }
  const qs = next.toString();
  return (
    <Link
      href={qs ? `${base}?${qs}` : base}
      aria-current={on ? 'true' : undefined}
      scroll={false}
      className={`${className} ${on ? onClass : offClass}`}
    >
      {label}
    </Link>
  );
}
