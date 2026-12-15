/**
 * Neutral stand-in characters for a sample string: digits become figure spaces (a digit's width,
 * no glyph), letters become "n" or "N", spaces and punctuation stay. Close to the sample's width
 * and wrapping, with no fake figures or words for a crawler, link preview or AI reader to read.
 */
export const phMask = (s: string) =>
  s.replace(/\d/g, ' ').replace(/[A-Z]/g, 'N').replace(/[a-z]/g, 'n');

/**
 * Inline stand-in for a piece of text, painted as a pulse instead of ink. The sample is given as a
 * typical value, but no DOM text is rendered: a masked copy (phMask) is drawn as CSS generated
 * content, so the span wraps and sizes like the loaded text while the served HTML holds no
 * template text (docs/DESIGN.md, Loading).
 */
export function Ph({ children, tone = 'light' }: { children: string; tone?: 'dark' | 'light' }) {
  return (
    <span
      aria-hidden
      data-ph={phMask(children)}
      className={`rounded-sm text-transparent select-none before:content-[attr(data-ph)] ${tone === 'dark' ? 'skeleton-dark' : 'skeleton'}`}
    />
  );
}
