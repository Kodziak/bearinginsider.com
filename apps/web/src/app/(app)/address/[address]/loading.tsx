import { AddressSkeleton } from '@/components/skeletons/address';

export default function Loading() {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <AddressSkeleton />
    </div>
  );
}
