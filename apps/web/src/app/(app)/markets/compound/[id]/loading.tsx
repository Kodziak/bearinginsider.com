import { CometSkeleton } from '@/components/markets/comet-skeleton';

export default function Loading() {
  return (
    <div className="mx-auto max-w-[1600px]">
      <CometSkeleton />
    </div>
  );
}
