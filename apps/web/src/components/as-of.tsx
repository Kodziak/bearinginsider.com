import type { ReactNode } from 'react';
import { utcStamp } from '@/lib/format';

/** One line under a list or table: where the numbers come from and when they were read. */
export function AsOf({
  source,
  at,
  children,
  className = '',
}: {
  source: ReactNode;
  at: string | number | Date | null | undefined;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <p className={`text-[13px] leading-5 text-muted ${className}`}>
      Source {source}
      {at ? <>, as of {utcStamp(at)}</> : null}.{children ? <> {children}</> : null}
    </p>
  );
}
