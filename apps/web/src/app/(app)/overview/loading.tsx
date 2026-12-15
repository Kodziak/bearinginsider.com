import { HeaderSkeleton, OverviewBodySkeleton } from '@/components/skeletons/overview';

export default function Loading() {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <HeaderSkeleton />
      <OverviewBodySkeleton />
    </div>
  );
}
