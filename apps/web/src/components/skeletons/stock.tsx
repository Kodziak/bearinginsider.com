import { Bone, TextBone } from '../skeleton';
import { PAD, RowBones, Sized, SizedCard } from './parts';

/** One stock and its tokens while it loads: the heading, the figures and the table of tokens. */
export function StockSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <Sized h={[154, 130, 113, 113]} className="flex flex-col gap-4">
        <TextBone w={180} size={14} />
        <span aria-hidden className="flex items-center gap-4">
          <Bone className="size-12 shrink-0" />
          <span className="flex min-w-0 flex-1 flex-col gap-2.5">
            <Bone className="h-8 w-[min(100%,320px)]" />
            <Bone className="h-4 w-48 max-w-full" />
          </span>
        </span>
      </Sized>
      <SizedCard label="Loading the stock's figures" h={[377, 360, 234, 234]} className={PAD}>
        <div aria-hidden className="grid grid-cols-2 gap-6 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <span key={i} className="flex flex-col gap-3">
              <Bone className="h-3 w-24" />
              <Bone className="h-7 w-28 max-w-full" />
            </span>
          ))}
        </div>
      </SizedCard>
      <SizedCard label="Loading its tokens" h={[403, 315, 334, 334]}>
        <div className={PAD}>
          <TextBone w={160} size={17} />
        </div>
        <RowBones n={4} h={[104, 80, 72, 72]} />
      </SizedCard>
    </div>
  );
}
