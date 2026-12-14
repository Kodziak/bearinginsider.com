export interface SectionLink {
  id: string;
  label: string;
}

/**
 * In-page anchors for a long vault page. Wraps onto more rows on a phone instead of scrolling
 * sideways, and sticks under the top bar from 640px up.
 */
export function SectionIndex({ items }: { items: SectionLink[] }) {
  return (
    <nav
      aria-label="On this page"
      className="z-20 -mx-1 rounded-2xl border border-rule bg-surface/95 px-1 backdrop-blur sm:sticky sm:top-14 lg:top-16"
    >
      <ul className="flex flex-wrap items-center gap-x-1 text-[14px]">
        {items.map((s) => (
          <li key={s.id}>
            <a
              href={`#${s.id}`}
              className="inline-flex min-h-11 items-center rounded-full px-3 text-muted transition-colors duration-150 hover:text-ink"
            >
              {s.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
