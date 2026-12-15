'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { VIEW_PARAMS } from './history-range';

/**
 * "Remove from comparison": a link to the comparison without one vault. It keeps the chart view
 * the address bar holds now (ranges, start), which the charts change without a navigation.
 */
export function RemoveLink({ slugs, className }: { slugs: string[]; className?: string }) {
  const sp = useSearchParams();
  const view = VIEW_PARAMS.flatMap((k) => {
    const x = sp.get(k);
    return x ? [`&${k}=${encodeURIComponent(x)}`] : [];
  }).join('');
  return (
    <Link href={`/compare?slugs=${slugs.join(',')}${view}`} className={className}>
      Remove from comparison
    </Link>
  );
}
