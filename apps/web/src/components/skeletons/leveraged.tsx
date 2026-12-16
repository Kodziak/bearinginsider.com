import { Bone, TextBone } from '../skeleton';
import { RowBones, Sized, SizedCard, TextBlock } from './parts';

/** Leverage controls and the table under them (the part that waits on the URL). */
export function LeverageTableSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading leveraged markets">
      <Sized h={[488, 325, 219, 219]} className="px-4 py-4 sm:px-5 lg:px-7">
        <span aria-hidden className="flex flex-wrap gap-2">
          {Array.from({ length: 5 }, (_, i) => (
            <Bone key={i} className="h-11 w-[calc(50%-4px)] sm:w-28" />
          ))}
        </span>
      </Sized>
      <RowBones n={18} h={[380, 160, 145, 160]} />
    </div>
  );
}

/** The whole content block: a summary row, the controls and table, then the methodology link. */
export function LeveragedSkeleton() {
  return (
    <>
      <SizedCard label="Loading leveraged markets" h={[7743, 3426, 2963, 3256]}>
        <Sized
          h={[127, 80, 55, 55]}
          className="flex flex-wrap items-baseline gap-x-8 gap-y-1 border-b border-rule px-4 py-4 sm:px-5 lg:px-7"
        >
          <TextBone w={110} size={14} />
          <TextBone w={150} size={14} />
          <TextBone w={170} size={14} className="max-w-full" />
        </Sized>
        <LeverageTableSkeleton />
      </SizedCard>
      <TextBlock h={[20, 20, 20, 20]} lines={1} />
    </>
  );
}
