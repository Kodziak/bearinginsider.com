'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/**
 * Holds the CSS load animations inside it (rolling digits, draw-ins) until it scrolls into view.
 * Server HTML has no hold, so without JS everything still plays and ends on the real values; after
 * hydration, a block that is still below the fold is paused (`data-hold`) until it is seen.
 */
export function PlayInView({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          el.removeAttribute('data-hold');
          io.disconnect();
        } else el.setAttribute('data-hold', '');
      },
      { rootMargin: '0px 0px -10% 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
