'use client';

import { LazyMotion, domMax, m, useReducedMotion } from 'motion/react';
import { useId, useState, type ReactNode } from 'react';

export interface Panel {
  key: string;
  label: string;
  content: ReactNode;
}

/**
 * A segmented switch over server-rendered panels. Every panel stays in the HTML (the inactive ones
 * are `hidden`), so the content is crawlable and switching needs no fetch.
 */
export function SegmentedPanels({ panels, label }: { panels: Panel[]; label: string }) {
  const [active, setActive] = useState(panels[0]?.key);
  const uid = useId();
  const reduced = useReducedMotion();
  if (!panels.length) return null;
  return (
    <LazyMotion features={domMax}>
      {panels.length > 1 ? (
        <div role="group" aria-label={label} className="inline-flex rounded-full bg-tile p-1">
          {panels.map((p) => (
            <button
              key={p.key}
              type="button"
              aria-pressed={p.key === active}
              aria-controls={`${uid}-${p.key}`}
              onClick={() => setActive(p.key)}
              className={`relative h-9 rounded-full px-3 text-[13px] transition-[color,scale] duration-150 active:scale-[0.96] lg:h-8 ${
                p.key === active ? 'text-ink' : 'text-muted hover:text-ink'
              }`}
            >
              {p.key === active ? (
                <m.span
                  layoutId={`seg-${uid}`}
                  aria-hidden
                  className="absolute inset-0 rounded-full border border-rule bg-surface"
                  transition={
                    reduced ? { duration: 0 } : { duration: 0.2, ease: [0.65, 0, 0.35, 1] }
                  }
                />
              ) : null}
              <span className="relative">{p.label}</span>
            </button>
          ))}
        </div>
      ) : (
        <h3 className="mb-2 text-[14px] font-medium text-ink">{panels[0]!.label}</h3>
      )}
      {panels.map((p) => (
        <div
          key={p.key}
          id={`${uid}-${p.key}`}
          hidden={p.key !== active}
          className={panels.length > 1 ? 'mt-4' : undefined}
        >
          {p.content}
        </div>
      ))}
    </LazyMotion>
  );
}
