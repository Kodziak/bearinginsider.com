import { EquitiesHeader, EquitiesSkeleton } from '@/components/skeletons/equities';

export default function Loading() {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <EquitiesHeader />
      <EquitiesSkeleton />
    </div>
  );
}
