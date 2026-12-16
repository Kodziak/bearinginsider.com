'use client';

import { useLayoutEffect, useRef } from 'react';

interface Box {
  left: number;
  width: number;
}
/** Where the mark last stood in each group (its tab list or button group). */
const last = new WeakMap<Element, Box>();

const EASE = 'cubic-bezier(0.65, 0, 0.35, 1)';

/**
 * The pill or underline of the selected option in a switch. Render it inside the selected button
 * only, as that button's absolutely positioned child: when the selection moves, the new mark
 * slides from where the old one stood, also when it was still on its way. The group is the nearest
 * `role="group"` or `role="tablist"`. Nothing to load for it: the browser's own animation does it.
 */
export function SlidingMark({ className }: { className: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const group = el?.closest('[role="group"],[role="tablist"]');
    if (!el || !group) return;
    const box = (): Box => {
      const r = el.getBoundingClientRect();
      return { left: r.left - group.getBoundingClientRect().left, width: r.width };
    };
    const from = last.get(group);
    const to = box();
    if (from && !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      el.animate(
        [
          { transform: `translateX(${from.left - to.left}px)`, width: `${from.width}px` },
          { transform: 'none', width: `${to.width}px` },
        ],
        { duration: 200, easing: EASE },
      );
    return () => {
      last.set(group, box());
    };
  }, []);
  return <span ref={ref} aria-hidden className={className} />;
}
