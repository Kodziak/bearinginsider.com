import { RollNumber } from '@/components/roll-number';
import type { ReactNode } from 'react';

/** One cell of the stat strip: label, value, one-line hint. Same height in every cell. */
export function MarketStat({
  label,
  value,
  hint,
  title,
  delay = 0,
}: {
  label: string;
  value: ReactNode;
  hint: string;
  /** Full text for the hint when it is truncated. */
  title?: string;
  /** Roll-in start delay in ms. */
  delay?: number;
}) {
  return (
    <div className="min-w-0 rounded-2xl bg-tile px-4 py-3.5" title={title ?? hint}>
      <div className="truncate text-[13px] text-muted">{label}</div>
      <div className="mt-1.5 flex h-8 items-center text-[22px] font-medium tracking-[-0.02em] text-ink tabular-nums">
        {typeof value === 'string' && /\d/.test(value) ? (
          <RollNumber value={value} delay={delay} />
        ) : (
          value
        )}
      </div>
      <div className="mt-1 truncate font-mono text-[12px] text-faint">{hint}</div>
    </div>
  );
}
