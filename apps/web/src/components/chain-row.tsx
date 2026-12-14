'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { ChainTag } from './ui';

export interface ChainRef {
  label: string;
  /** Chain id, or `ton` / `tron` / 501 (Solana) for the logo; null shows the name only. */
  id: number | string | null;
}

const GAP = 4;
/** Width kept for the "+N" button. */
const MORE_W = 40;

/**
 * Chain pills on one line. What does not fit collapses into a "+N" button that shows the rest.
 * Widths are measured from an invisible copy, so the line never wraps or scrolls.
 */
export function ChainRow({ chains }: { chains: ChainRef[] }) {
  const box = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(chains.length);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    const el = box.current;
    const pr = probe.current;
    if (!el || !pr) return;
    const measure = () => {
      const avail = el.clientWidth;
      const widths = [...pr.children].map((c) => (c as HTMLElement).offsetWidth);
      const total = widths.reduce((s, w) => s + w, 0) + GAP * (widths.length - 1);
      if (total <= avail) return setFit(widths.length);
      let used = MORE_W;
      let n = 0;
      for (const w of widths) {
        if (used + w + GAP > avail) break;
        used += w + GAP;
        n++;
      }
      setFit(Math.max(1, n));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [chains]);

  const shown = open ? chains : chains.slice(0, fit);
  const hidden = chains.length - fit;
  return (
    <div ref={box} className="relative min-w-0">
      {/* Clipped so the full-length copy never widens the page. */}
      <div aria-hidden className="pointer-events-none invisible absolute inset-0 overflow-hidden">
        <div ref={probe} className="flex w-max gap-1">
          {chains.map((c) => (
            <ChainTag key={c.label} label={c.label} chainId={c.id} onTile />
          ))}
        </div>
      </div>
      <div className={`flex gap-1 ${open ? 'flex-wrap' : 'flex-nowrap overflow-hidden'}`}>
        {shown.map((c) => (
          <ChainTag key={c.label} label={c.label} chainId={c.id} onTile />
        ))}
        {hidden > 0 ? (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-label={open ? 'Show fewer chains' : `Show ${hidden} more chains`}
            className="relative inline-flex h-5 shrink-0 items-center rounded-full bg-surface px-2 font-mono text-[11px] text-muted transition-colors before:absolute before:-inset-x-1 before:-inset-y-3 before:content-[''] hover:text-ink"
          >
            {open ? 'Less' : `+${hidden}`}
          </button>
        ) : null}
      </div>
    </div>
  );
}
