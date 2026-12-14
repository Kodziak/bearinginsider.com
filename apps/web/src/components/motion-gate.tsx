'use client';

import { useEffect } from 'react';

/** Everything that plays a load animation (see "Load motion" in globals.css). */
const ANIMATED =
  '.roll-strip,.anim-sweep,.scale-sweep,.anim-pop,.scale-draw-pin,.anim-grow-x,.anim-grow-y,.anim-fade,.anim-ring,.spark-draw';

/**
 * Holds load animations that arrive below the fold until their card scrolls into view, so a chart
 * halfway down the page draws when it is seen, not while it is off screen. It watches the page
 * for streamed-in content too: a MutationObserver callback runs before the next paint, so a block
 * that streams in below the fold is held before its first frame. The unit held is the card
 * (`section`), so a ruler and its pins resume together and stay in sync.
 *
 * Held animations are paused through the Web Animations API, not with an attribute: streamed
 * content is often still waiting to hydrate, and any attribute we add to it would not match the
 * server HTML React hydrates against.
 */
export function MotionGate() {
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const seen = new WeakSet<Element>();
    const held = new WeakMap<Element, Animation[]>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          for (const a of held.get(e.target) ?? []) a.play();
          held.delete(e.target);
          io.unobserve(e.target);
        }
      },
      { rootMargin: '0px 0px -10% 0px' },
    );
    const scan = (root: Document | Element) => {
      const found =
        root instanceof Element && root.matches(ANIMATED)
          ? [root]
          : [...root.querySelectorAll(ANIMATED)];
      for (const el of found) {
        const block = el.closest('section') ?? el.parentElement;
        if (!block || seen.has(block)) continue;
        seen.add(block);
        if (block.getBoundingClientRect().top < window.innerHeight * 0.9) continue;
        const anims = block
          .getAnimations({ subtree: true })
          .filter(
            (a) =>
              a.playState === 'running' &&
              a.effect instanceof KeyframeEffect &&
              a.effect.target?.matches(ANIMATED),
          );
        if (anims.length === 0) continue;
        for (const a of anims) a.pause();
        held.set(block, anims);
        io.observe(block);
      }
    };
    scan(document);
    const mo = new MutationObserver((records) => {
      for (const r of records) for (const n of r.addedNodes) if (n instanceof Element) scan(n);
    });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      mo.disconnect();
      io.disconnect();
    };
  }, []);
  return null;
}
