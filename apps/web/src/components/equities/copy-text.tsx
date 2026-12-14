'use client';

import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

/** A shortened identifier that shows the full value on hover and copies it on click or tap. */
export function CopyText({ value, text, what }: { value: string; text: string; what: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      title={value}
      aria-label={`Copy ${what.toLowerCase()} ${value}`}
      onClick={() => {
        void navigator.clipboard?.writeText(value).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
      className="inline-flex min-h-11 items-center gap-1.5 rounded-full font-mono text-[12px] text-muted hover:text-ink active:scale-[0.96] sm:min-h-0"
    >
      {text}
      {done ? <Check size={12} aria-hidden /> : <Copy size={12} aria-hidden />}
    </button>
  );
}
