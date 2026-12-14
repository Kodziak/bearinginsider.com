'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

export interface DeckItem {
  key: string;
  name: string;
  category: string;
  apy: string;
}

const EVERY_MS = 6000;

/**
 * The landing's featured card as a slow deck: one product per category above the T-bill, the next
 * two peeking above the front card. Every card is in the DOM, stacked in one grid cell, so the
 * deck is as tall as its tallest card and never shifts when it turns. It turns every 6 s, pauses
 * while hovered, focused, off screen or in a background tab, and not at all under reduced motion;
 * the pager turns it by hand.
 */
export function FeaturedDeck({ items, cards }: { items: DeckItem[]; cards: ReactNode[] }) {
  const n = items.length;
  const [at, setAt] = useState(0);
  const [seen, setSeen] = useState<Set<number>>(() => new Set([0]));
  const ref = useRef<HTMLDivElement>(null);
  const paused = useRef(false);
  const visible = useRef(true);

  const show = (i: number) => {
    setAt(i);
    setSeen((s) => (s.has(i) ? s : new Set(s).add(i)));
  };

  useEffect(() => {
    if (n < 2) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const el = ref.current;
    const io =
      el && typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(([e]) => {
            visible.current = !!e?.isIntersecting;
          })
        : null;
    if (el) io?.observe(el);
    const t = window.setInterval(() => {
      if (paused.current || !visible.current || document.hidden) return;
      setAt((i) => {
        const next = (i + 1) % n;
        setSeen((s) => (s.has(next) ? s : new Set(s).add(next)));
        return next;
      });
    }, EVERY_MS);
    return () => {
      window.clearInterval(t);
      io?.disconnect();
    };
  }, [n]);

  const peek = [1, 2].filter((d) => d < n).map((d) => items[(at + d) % n]!);

  return (
    <div
      ref={ref}
      onPointerEnter={() => (paused.current = true)}
      onPointerLeave={() => (paused.current = false)}
      onFocus={() => (paused.current = true)}
      onBlur={() => (paused.current = false)}
    >
      <div className="relative pt-[52px]">
        {/* The next two cards, peeking above the front one. Labels only: they are not links. */}
        {peek.toReversed().map((it, j) => {
          const depth = peek.length - j; // 2 = farthest
          return (
            <div
              key={depth}
              aria-hidden
              className={`absolute flex h-11 items-start justify-between gap-3 rounded-t-[16px] border border-b-0 border-white/10 px-4 pt-2.5 text-[13px] ${
                depth === 2
                  ? 'inset-x-8 top-0 bg-[#26282b] text-chrome-faint'
                  : 'inset-x-4 top-[26px] bg-[#2e3034] text-chrome-muted'
              }`}
            >
              <span
                key={it.key}
                className="min-w-0 truncate transition-opacity duration-300 starting:opacity-0"
              >
                {it.name} · {it.category}
              </span>
              <span
                key={`${it.key}-apy`}
                className="shrink-0 font-mono tabular-nums transition-opacity duration-300 starting:opacity-0"
              >
                {it.apy}
              </span>
            </div>
          );
        })}
        <div className="relative grid">
          {cards.map((card, i) => {
            const on = i === at;
            return (
              <div
                key={items[i]!.key}
                inert={!on}
                aria-hidden={!on}
                // Cards not yet shown hold their load animations until their turn.
                data-hold={seen.has(i) ? undefined : ''}
                className={`transition-[opacity,translate,scale] [grid-area:1/1] ${
                  on
                    ? 'translate-y-0 scale-100 opacity-100 duration-[420ms] ease-(--ease-enter)'
                    : i === (at + 1) % n
                      ? '-translate-y-[26px] scale-[0.96] opacity-0 duration-200 ease-(--ease-exit)'
                      : 'translate-y-2 scale-[0.98] opacity-0 duration-200 ease-(--ease-exit)'
                }`}
              >
                {card}
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-4 flex h-6 items-center justify-between gap-4">
        <p className="min-w-0 truncate text-[12px] text-chrome-faint">
          One product per category above the T-bill
        </p>
        {n > 1 ? (
          <div className="-mr-1.5 flex shrink-0 items-center">
            {items.map((it, i) => (
              <button
                key={it.key}
                type="button"
                aria-label={`Show ${it.name}`}
                aria-current={i === at ? 'true' : undefined}
                onClick={() => show(i)}
                className="group relative flex h-6 items-center px-1.5 before:absolute before:inset-x-0 before:-inset-y-2.5"
              >
                <span
                  className={`block h-1.5 rounded-full transition-[width,background-color] duration-300 ease-(--ease-move) ${
                    i === at ? 'w-5 bg-accent-bright' : 'w-1.5 bg-white/25 group-hover:bg-white/50'
                  }`}
                />
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
