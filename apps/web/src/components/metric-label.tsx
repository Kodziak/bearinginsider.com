'use client';

import { metric, type MetricId } from '@bearing/core/metrics';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { HoverTip } from '@/components/hover-tip';
import { METHODOLOGY_PUBLIC } from '@/lib/site';

/**
 * A label with a dotted underline. Hover, focus or a tap opens a popover with the definition and a
 * link to the methodology.
 */
export function MetricLabel({
  id,
  children,
  align = 'start',
  className = '',
}: {
  id: MetricId;
  /** Overrides the dictionary label, for example a shorter column title. */
  children?: ReactNode;
  /** Which edge of the label the popover lines up with. Use 'end' for right-aligned columns. */
  align?: 'start' | 'end';
  className?: string;
}) {
  const m = metric(id);
  return (
    <HoverTip
      align={align}
      className={className}
      buttonClassName="underline decoration-s3 decoration-dotted underline-offset-4 transition-colors duration-150 hover:decoration-faint"
      trigger={children ?? m.label}
      content={
        <>
          <span className="block">{m.definition}</span>
          {METHODOLOGY_PUBLIC ? (
            <Link
              href={`/methodology#${m.id}`}
              className="mt-2 inline-block text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink"
            >
              How we compute it →
            </Link>
          ) : null}
        </>
      }
    />
  );
}
