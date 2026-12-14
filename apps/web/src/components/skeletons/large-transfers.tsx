import { Bone, TextBone } from '../skeleton';
import { CARD, SizedCard, type H4 } from './parts';

/** Measured on the loaded block (see large-transfers.tsx) at 390, 820, 1180 and 1440. */
const HEIGHT: H4 = [1007, 910, 894, 894];

/** Stand-in for `LargeTransfers`: same card, real title, tab and row bones in the same box. */
export function LargeTransfersSkeleton({ days = 7 }: { days?: 7 | 30 }) {
  return (
    <SizedCard label="Loading largest mints and redemptions" h={HEIGHT} className={CARD}>
      <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
        <h2 className="text-[17px] font-medium tracking-[-0.01em] text-ink">
          Largest mints and redemptions
        </h2>
        <p className="mt-0.5 text-[13px] text-muted">
          Share tokens minted or burned in the last {days} days, the ten biggest per size, across
          the indexed products
        </p>
      </div>
      <div
        aria-hidden
        className="flex h-12 items-center gap-3 border-b border-rule px-4 sm:gap-6 sm:px-5 lg:px-7"
      >
        {[70, 85, 80, 50].map((w, i) => (
          <Bone key={i} className="h-3.5" style={{ width: w }} />
        ))}
      </div>
      <div aria-hidden className="h-[45px] bg-wash" />
      {Array.from({ length: 10 }, (_, i) => (
        <div
          key={i}
          className="flex h-16 shrink-0 items-center gap-3 border-t border-rule px-4 sm:px-5 lg:px-7"
        >
          <Bone className="size-7 shrink-0" />
          <span className="flex min-w-0 flex-1 flex-col gap-2">
            <Bone className="h-3 w-[45%] max-w-[220px]" />
            <Bone className="h-2.5 w-[30%] max-w-[140px]" />
          </span>
          <Bone className="h-3 w-16" />
        </div>
      ))}
      <TextBone w="70%" size={13} className="mx-4 mt-4 sm:mx-5 lg:mx-7" />
    </SizedCard>
  );
}
