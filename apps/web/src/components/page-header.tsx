import { Download } from 'lucide-react';
import type { ReactNode } from 'react';

/** Pill buttons used in page heads. Primary is ink; pine is never a button colour. */
export const BUTTON =
  'inline-flex h-11 items-center gap-2 rounded-full px-5 text-[14px] font-medium transition-[background-color,border-color,translate,scale] duration-150 active:scale-[0.96]';
export const BUTTON_PRIMARY = `${BUTTON} bg-ink text-white hover:bg-[#2b2e33]`;
export const BUTTON_SECONDARY = `${BUTTON} border border-rule bg-surface text-ink hover:border-s3`;

export function PageHeader({
  title,
  accent,
  subtitle,
  exports = true,
  actions,
}: {
  title: ReactNode;
  /** A short phrase set in the serif italic after the title, e.g. "of tokenized yield". */
  accent?: ReactNode;
  subtitle?: ReactNode;
  /** Show the vault CSV link (only on pages that list vaults). */
  exports?: boolean;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <h1 className="text-[30px] leading-[1.05] font-medium tracking-[-0.03em] text-ink sm:text-[36px] lg:text-[42px]">
          {title}
          {accent ? (
            <>
              {' '}
              <span className="font-serif font-normal tracking-[-0.01em] text-muted italic">
                {accent}
              </span>
            </>
          ) : null}
        </h1>
        {subtitle ? (
          <p className="mt-2.5 text-[15px] text-muted sm:text-[16px]">{subtitle}</p>
        ) : null}
      </div>
      {exports || actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          {actions}
          {exports ? (
            // oxlint-disable-next-line next/no-html-link-for-pages -- CSV download route, not a page
            <a href="/vaults.csv" download className={BUTTON_PRIMARY}>
              <Download size={16} /> Export CSV
            </a>
          ) : null}
        </div>
      ) : null}
    </header>
  );
}
