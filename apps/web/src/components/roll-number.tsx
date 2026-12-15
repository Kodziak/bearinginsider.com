/**
 * A formatted number whose digits roll into place once, on load.
 *
 * The value is in the DOM once, as one contiguous string in a visually hidden span, so crawlers,
 * screen readers, copy and find-in-page get "$16.6M", not split characters. The visible copy is
 * aria-hidden and holds no DOM text: each character is CSS generated content (`data-c`), which
 * keeps width and baseline, and each digit carries a 0–9 strip (`.roll-strip`, also generated
 * content) that rolls to it. No JS: the CSS in globals.css runs as soon as the HTML streams in, and
 * reduced motion shows the final digits with no roll.
 */
export function RollNumber({
  value,
  delay = 0,
  className = '',
}: {
  value: string;
  /** Extra start delay in ms, to sequence several numbers. */
  delay?: number;
  className?: string;
}) {
  // Nothing to roll ("—", "Unknown"): plain text.
  if (!/\d/.test(value)) return <span className={className}>{value}</span>;
  let i = 0;
  return (
    <span className={className} style={{ ['--delay' as string]: `${delay}ms` }}>
      <span className="sr-only">{value}</span>
      <span aria-hidden className="whitespace-pre">
        {[...value].map((ch, k) => {
          if (ch < '0' || ch > '9')
            return <span key={k} data-c={ch} className="before:content-[attr(data-c)]" />;
          const d = Number(ch);
          const n = i++;
          return (
            <span key={k} className="relative inline-block">
              <span data-c={ch} className="text-transparent before:content-[attr(data-c)]" />
              <span className="absolute inset-0 overflow-hidden">
                <span
                  className="roll-strip block"
                  style={{ ['--d' as string]: d, ['--i' as string]: n }}
                />
              </span>
            </span>
          );
        })}
      </span>
    </span>
  );
}
