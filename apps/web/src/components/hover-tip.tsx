'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/**
 * A trigger button with a popover under it. Hover or focus opens it, a tap pins it open (touch has
 * no hover), Escape or a tap elsewhere closes it. The popover is absolutely positioned, so it never
 * moves surrounding layout, and it stays in the DOM (hidden) so the trigger can point at it with
 * aria-describedby.
 */
export function HoverTip({
  trigger,
  content,
  align = 'start',
  className = '',
  buttonClassName = '',
  ariaLabel,
  isolate = false,
  wide = false,
}: {
  trigger: ReactNode;
  content: ReactNode;
  /** Which edge of the trigger the popover lines up with. Use 'end' for right-aligned columns. */
  align?: 'start' | 'end';
  className?: string;
  buttonClassName?: string;
  ariaLabel?: string;
  /** Keep the trigger's click from reaching a surrounding link or button. */
  isolate?: boolean;
  /** A wider popover for a few lines of explanation. */
  wide?: boolean;
}) {
  const tipId = useId();
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  // Touch has no hover and iOS does not focus buttons on tap, so a tap pins the popover open.
  const [pinned, setPinned] = useState(false);
  const open = hover || focus || pinned;
  const wrap = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const [shift, setShift] = useState(0);

  // Keep the popover inside the viewport on narrow screens.
  useLayoutEffect(() => {
    if (!tip.current || !wrap.current) return;
    // Measure from the anchor and offsetWidth, not the popover's rect: the enter animation scales
    // it, which would make the rect a few pixels too narrow.
    const a = wrap.current.getBoundingClientRect();
    const w = tip.current.offsetWidth;
    const vw = document.documentElement.clientWidth;
    const left = align === 'end' ? a.right - w : a.left;
    const right = left + w;
    setShift(right > vw - 8 ? vw - 8 - right : left < 8 ? 8 - left : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!pinned) return;
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setPinned(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [pinned]);

  // Escape works wherever focus is, including when the popover is open from a mouse hover only.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setHover(false);
      setFocus(false);
      setPinned(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <span
      ref={wrap}
      className={`relative inline-block ${className}`}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocus(false);
      }}
    >
      <button
        type="button"
        aria-describedby={tipId}
        aria-label={ariaLabel}
        onClick={(e) => {
          // Inside a link or a sortable header, the tap only opens the popover.
          if (isolate) {
            e.preventDefault();
            e.stopPropagation();
          }
          setPinned((p) => !p);
        }}
        className={`cursor-pointer rounded-sm text-left outline-offset-2 focus-visible:outline-2 focus-visible:outline-muted ${buttonClassName}`}
      >
        {trigger}
      </button>
      <span
        id={tipId}
        ref={tip}
        role="tooltip"
        style={shift ? (align === 'end' ? { right: -shift } : { left: shift }) : undefined}
        data-open={open ? '' : undefined}
        className={`motion-popover absolute top-full z-50 ${wide ? 'w-[min(24rem,calc(100vw-16px))]' : 'w-[min(18rem,calc(100vw-16px))]'} pt-2 text-left text-[13px] leading-snug font-normal tracking-normal text-wrap whitespace-normal normal-case ${
          align === 'end' ? 'right-0' : 'left-0'
        }`}
      >
        <span className="block rounded-2xl border border-rule bg-surface px-4 py-3.5 text-[13px] leading-relaxed text-ink shadow-[0_8px_24px_rgba(20,21,23,0.10)]">
          {content}
        </span>
      </span>
    </span>
  );
}
