import type { CSSProperties } from 'react';
import { Card } from './ui';

/**
 * Loading placeholders shaped like the content they stand in for. Rule (docs/DESIGN.md, "Loading"):
 * a skeleton takes the same box as the loaded content at every width, so nothing moves when the
 * data arrives. Static text (titles, labels) renders for real; only data-dependent parts pulse.
 */
export function Bone({
  className = '',
  style,
  dark = false,
}: {
  className?: string;
  style?: CSSProperties;
  dark?: boolean;
}) {
  return (
    <span
      aria-hidden
      data-skeleton
      className={`block rounded-full ${dark ? 'skeleton-dark' : 'skeleton'} ${className}`}
      style={style}
    />
  );
}

/** A line of text: height matches the line box of the given font size. */
export function TextBone({
  w = '60%',
  size = 14,
  className = '',
}: {
  w?: string | number;
  size?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={`flex items-center ${className}`}
      style={{ height: Math.round(size * 1.5) }}
    >
      <Bone style={{ width: w, height: Math.round(size * 0.75) }} />
    </span>
  );
}

/** Table rows: a name cell (avatar + two lines) and N number cells, `rows` tall. */
export function TableBone({
  rows = 8,
  cols = 4,
  rowH = 64,
}: {
  rows?: number;
  cols?: number;
  rowH?: number;
}) {
  return (
    <div aria-hidden>
      <div className="h-11 border-y border-rule bg-wash" />
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className="flex items-center gap-4 border-b border-rule px-4 last:border-0 sm:px-5 lg:px-7"
          style={{ height: rowH }}
        >
          <Bone className="size-9 shrink-0" />
          <span className="flex min-w-0 flex-1 flex-col gap-2">
            <Bone className="h-3 w-[45%] max-w-[220px]" />
            <Bone className="h-2.5 w-[30%] max-w-[140px]" />
          </span>
          {Array.from({ length: cols }, (_, j) => (
            <Bone key={j} className={`h-3 w-16 ${j > 0 ? 'hidden sm:block' : ''}`} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** A card holding a skeleton, with an accessible busy label. */
export function LoadingCard({
  label,
  className = '',
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className={className}>
      <div role="status" aria-busy="true" aria-label={label}>
        {children}
      </div>
    </Card>
  );
}
