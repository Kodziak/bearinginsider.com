import { ProviderSkeleton } from '@/components/skeletons/provider-detail';

export default function Loading() {
  return (
    <div className="mx-auto max-w-[1600px]">
      <ProviderSkeleton />
    </div>
  );
}
