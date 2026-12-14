/**
 * A formatted number whose digits roll into place once, on load.
 *
 * The real text stays in the flow, transparent, so width, baseline, copy and screen readers all get
 * the actual value; an aria-hidden 0–9 strip (CSS generated content, not DOM text) rolls to it. No JS: the CSS in
 * globals.css (`.roll-strip`) runs as soon as the HTML streams in, and reduced motion shows the
 * final digits with no roll.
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
      {[...value].map((ch, k) => {
        if (ch < '0' || ch > '9') return <span key={k}>{ch}</span>;
        const d = Number(ch);
        const n = i++;
        return (
          <span key={k} className="relative inline-block">
            <span className="text-transparent">{ch}</span>
            <span aria-hidden className="absolute inset-0 overflow-hidden">
              <span
                className="roll-strip block"
                style={{ ['--d' as string]: d, ['--i' as string]: n }}
              />
            </span>
          </span>
        );
      })}
    </span>
  );
}
