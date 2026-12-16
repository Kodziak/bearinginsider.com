'use client';

import { useState, type ReactNode } from 'react';
import { parseNumber, plain } from './text';

export const INPUT =
  'h-11 w-full min-w-0 rounded-full border border-rule bg-surface px-4 text-[16px] text-ink tabular-nums placeholder:text-faint md:h-10 md:text-[14px]';
export const SMALL_BUTTON =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-rule bg-surface px-3.5 text-[13px] text-ink transition-[border-color,color,scale] duration-150 hover:border-s3 active:scale-[0.96] disabled:text-faint md:min-h-9';
export const ICON_BUTTON =
  'inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted transition-[background-color,color,scale] duration-150 hover:bg-tile hover:text-ink active:scale-[0.96] disabled:text-s3 disabled:hover:bg-transparent md:size-9';

/**
 * A number field. What is typed stays as typed; the value goes out whenever it reads as a number
 * in range, and a change from outside (undo, another box) replaces the text.
 */
export function NumberField({
  value,
  onChange,
  label,
  suffix,
  placeholder,
  min = 0,
  max = Infinity,
  empty,
  digits,
  className = INPUT,
  autoFocus,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  label: string;
  suffix?: string;
  placeholder?: string;
  min?: number;
  max?: number;
  /** Clearing the field sends null. */
  empty?: boolean;
  digits?: number;
  className?: string;
  autoFocus?: boolean;
}) {
  const shown = value === null ? '' : plain(value, digits);
  const [text, setText] = useState(shown);
  const [seen, setSeen] = useState(shown);
  if (seen !== shown) {
    setSeen(shown);
    if (parseNumber(text) !== value) setText(shown);
  }
  return (
    <span className="relative flex min-w-0 flex-1 items-center">
      <input
        aria-label={label}
        value={text}
        inputMode="decimal"
        autoComplete="off"
        placeholder={placeholder}
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- opened by the reader to type in
        autoFocus={autoFocus}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setText(e.target.value);
          const v = parseNumber(e.target.value);
          if (v !== null) {
            if (v >= min && v <= max) onChange(v);
          } else if (empty && !e.target.value.trim()) onChange(null);
        }}
        onBlur={() => setText(shown)}
        className={`${className} ${suffix ? 'pr-14' : ''}`}
      />
      {suffix ? (
        <span className="pointer-events-none absolute right-4 max-w-[90px] truncate text-[13px] text-muted">
          {suffix}
        </span>
      ) : null}
    </span>
  );
}

/** Two or three choices that stay visible. */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  full = false,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  full?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={`flex shrink-0 rounded-full bg-tile p-1 ${full ? 'w-full' : ''}`}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={`flex h-11 min-w-11 items-center justify-center rounded-full border px-3 text-[13px] whitespace-nowrap transition-[color,background-color,border-color,scale] duration-150 active:scale-[0.96] md:h-8 ${
            full ? 'flex-1' : ''
          } ${
            o.value === value
              ? 'border-rule bg-surface text-ink'
              : 'border-transparent text-muted hover:text-ink'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] text-muted">{label}</span>
      {children}
      {hint ? <span className="text-[12px] text-muted">{hint}</span> : null}
    </div>
  );
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2 text-[13px]">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 text-right wrap-anywhere text-ink tabular-nums">{children}</dd>
    </div>
  );
}
