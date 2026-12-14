/**
 * Inline stand-in for a piece of text: the same words as a typical value, painted as a pulse
 * instead of ink. Because it is real text, it wraps and sizes exactly like the loaded text, which
 * is what keeps a skeleton and its content the same box.
 */
export function Ph({ children, tone = 'light' }: { children: string; tone?: 'dark' | 'light' }) {
  return (
    <span
      aria-hidden
      className={`rounded-sm text-transparent select-none ${tone === 'dark' ? 'skeleton-dark' : 'skeleton'}`}
    >
      {children}
    </span>
  );
}
