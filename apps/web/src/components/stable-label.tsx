/**
 * A label that changes, in the width of its longest wording, so the button around it and everything
 * beside it stay where they are.
 */
export function StableLabel({
  text,
  all,
  live = false,
}: {
  text: string;
  /** Every wording the label can have. */
  all: readonly string[];
  /** Say the new wording when it changes. */
  live?: boolean;
}) {
  return (
    <span className="grid">
      <span aria-live={live ? 'polite' : undefined} className="[grid-area:1/1]">
        {text}
      </span>
      {all
        .filter((t) => t !== text)
        .map((t) => (
          <span key={t} aria-hidden className="invisible [grid-area:1/1]">
            {t}
          </span>
        ))}
    </span>
  );
}
