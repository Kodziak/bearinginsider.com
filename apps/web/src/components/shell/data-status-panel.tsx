'use client';

import { ChevronUp } from 'lucide-react';
import { useId, useState } from 'react';

export interface SourceRow {
  label: string;
  /** "12 min ago", "3 days ago" or a plain note. */
  age: string;
  /** Exact time for the tooltip. */
  title?: string;
  stale: boolean;
}

/**
 * The 96px status block as a disclosure. The list opens above it (the sidebar block is anchored to
 * the bottom), so the block itself never moves. 150ms, none under reduced motion.
 */
export function DataStatusPanel({
  headline,
  tone,
  updated,
  chains,
  chainsTitle,
  delayed,
  rows,
}: {
  headline: string;
  tone: 'live' | 'stale';
  updated: string;
  chains: string;
  chainsTitle: string;
  delayed: string | null;
  rows: SourceRow[];
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="flex flex-col">
      <div
        id={id}
        inert={!open}
        className={`grid transition-[grid-template-rows,opacity] duration-150 ease-out motion-reduce:transition-none ${
          open ? 'mb-2 grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
        }`}
      >
        <div className="min-h-0 overflow-hidden rounded-xl border border-chrome-rule">
          <p className="px-3 pt-2.5 pb-1 text-[11px] leading-4 text-chrome-faint">
            Last update of each source
          </p>
          <ul className="px-3 pb-2.5 text-[11px] leading-4">
            {rows.map((r) => (
              <li
                key={r.label}
                title={r.title}
                className="flex items-baseline justify-between gap-3 py-0.5"
              >
                <span className="min-w-0 truncate text-chrome-muted">{r.label}</span>
                <span
                  className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap ${r.stale ? 'text-gold' : 'text-chrome-faint'}`}
                >
                  {r.stale ? (
                    <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-gold" />
                  ) : null}
                  {r.age}
                  {r.stale ? <span className="sr-only"> (delayed)</span> : null}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="flex h-[96px] w-full flex-col gap-1 overflow-hidden rounded-xl border border-chrome-rule px-3 py-2.5 text-left text-[11px] leading-4 whitespace-nowrap transition-colors duration-150 hover:bg-chrome-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-bright"
      >
        <span className="flex items-center gap-1.5 text-[12px] text-chrome-muted">
          <span
            aria-hidden
            className={`size-1.5 shrink-0 rounded-full ${tone === 'live' ? 'live-dot bg-accent-bright' : 'bg-stale'}`}
          />
          <span role="status">{headline}</span>
          <ChevronUp
            aria-hidden
            size={13}
            className={`ml-auto shrink-0 transition-transform duration-150 motion-reduce:transition-none ${open ? '' : 'rotate-180'}`}
          />
        </span>
        <span className="truncate text-chrome-faint">{updated}</span>
        <span className="truncate text-chrome-faint" title={chainsTitle}>
          {chains}
        </span>
        {delayed ? (
          <span className="flex min-w-0 items-center gap-1.5 text-chrome-faint">
            <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-gold" />
            <span className="truncate">{delayed}</span>
          </span>
        ) : null}
      </button>
    </div>
  );
}
