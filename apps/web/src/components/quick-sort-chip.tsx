'use client';

import Link from 'next/link';
import { useUrlSort, type SortDir } from './sortable';

/**
 * A quick view that is a sort ("Highest net APY"). The sort lives in the address bar and changes
 * without a server render, so this chip reads it on the client to show whether it is on. When on,
 * it links to the same list without the sort.
 */
export function QuickSortChip({
  label,
  sortKey,
  dir,
  href,
  offHref,
  className,
  onClass,
  offClass,
}: {
  label: string;
  sortKey: string;
  dir: SortDir;
  href: string;
  offHref: string;
  className: string;
  onClass: string;
  offClass: string;
}) {
  const s = useUrlSort();
  const on = s.key === sortKey && (s.dir ?? 'desc') === dir;
  return (
    <Link
      href={on ? offHref : href}
      aria-current={on ? 'true' : undefined}
      scroll={false}
      className={`${className} ${on ? onClass : offClass}`}
    >
      {label}
    </Link>
  );
}
