'use client';

import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { ICON_BUTTON } from './fields';

/** A dialog: a centred window from `sm` up, the whole screen on phones. Mounted means open. */
export function Sheet({
  title,
  subtitle,
  onClose,
  children,
  narrow = false,
}: {
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  narrow?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
      className={`motion-pop mx-auto mt-0 w-full max-w-none bg-surface p-0 text-ink backdrop:bg-ink/30 max-sm:h-dvh max-sm:max-h-dvh sm:mt-[8vh] sm:max-h-[84vh] sm:overflow-hidden sm:rounded-3xl sm:border sm:border-rule sm:shadow-[0_24px_64px_rgba(20,21,23,0.18)] ${
        narrow ? 'sm:w-[min(460px,calc(100vw-32px))]' : 'sm:w-[min(760px,calc(100vw-32px))]'
      }`}
    >
      <div className="flex h-full max-h-[inherit] flex-col pb-[env(safe-area-inset-bottom)]">
        <div className="flex shrink-0 items-start justify-between gap-3 px-4 pt-4 pb-3 sm:px-6 sm:pt-5">
          <div className="min-w-0">
            <h2 className="text-[17px] font-medium tracking-[-0.01em]">{title}</h2>
            {subtitle ? <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={() => ref.current?.close()}
            className={`${ICON_BUTTON} -mt-1.5 -mr-2`}
          >
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
