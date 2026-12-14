'use client';

import { X } from 'lucide-react';
import { useRef } from 'react';
import { Marked, ProviderMark } from './ui';

export interface MethodItem {
  label: string;
  /** Provider id: shows its logo (or initials) before the label. */
  provider?: string;
  text: string;
}

/**
 * A one-line summary of how a chart is built, with the full per-source description in a modal.
 * Uses the native dialog element: focus trap, Escape and the backdrop come for free.
 */
export function MethodNote({
  summary,
  title,
  items,
  notes = [],
}: {
  summary: string;
  title: string;
  items: MethodItem[];
  notes?: string[];
}) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <p className="mt-4 text-[13px] leading-relaxed text-muted">
        {summary}{' '}
        <button
          type="button"
          onClick={() => ref.current?.showModal()}
          className="relative text-muted underline decoration-s3 underline-offset-2 transition-[color] duration-150 before:absolute before:-inset-x-2 before:-inset-y-3 hover:text-ink"
        >
          See more
        </button>
      </p>
      <dialog
        ref={ref}
        aria-label={title}
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
        className="motion-pop m-auto max-h-[85vh] w-[min(720px,calc(100vw-32px))] rounded-3xl border border-rule bg-surface p-0 text-ink shadow-[0_16px_48px_rgba(20,21,23,0.16)] backdrop:bg-ink/30"
      >
        <div className="flex items-start justify-between gap-6 border-b border-rule px-4 py-4 sm:px-7 sm:py-5">
          <h2 className="text-[17px] font-medium tracking-[-0.01em]">{title}</h2>
          <button
            type="button"
            aria-label="Close"
            onClick={() => ref.current?.close()}
            className="relative -mt-1 inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-tile text-muted transition-colors duration-150 before:absolute before:-inset-2 hover:text-ink"
          >
            <X size={18} />
          </button>
        </div>
        <div className="overflow-y-auto px-4 py-4 sm:px-7 sm:py-5">
          <dl className="flex flex-col divide-y divide-rule">
            {items.map((it) => (
              <div
                key={it.label}
                className="grid grid-cols-1 gap-1 py-3 first:pt-0 sm:grid-cols-[130px_1fr] sm:gap-4"
              >
                <dt className="text-[14px] font-medium">
                  {it.provider ? (
                    <Marked mark={<ProviderMark id={it.provider} name={it.label} />}>
                      {it.label}
                    </Marked>
                  ) : (
                    it.label
                  )}
                </dt>
                <dd className="text-[14px] leading-relaxed text-muted">{it.text}</dd>
              </div>
            ))}
          </dl>
          {notes.length ? (
            <div className="mt-4 flex flex-col gap-2 border-t border-rule pt-4 text-[13px] leading-relaxed text-muted">
              {notes.map((n) => (
                <p key={n}>{n}</p>
              ))}
            </div>
          ) : null}
        </div>
      </dialog>
    </>
  );
}
