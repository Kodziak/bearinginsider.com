import { ChangesHeader, ChangesSkeleton } from '@/components/skeletons/changes';

export default function Loading() {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <ChangesHeader />
      <ChangesSkeleton />
    </div>
  );
}
