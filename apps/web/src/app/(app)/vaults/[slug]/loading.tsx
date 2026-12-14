import { VaultSkeleton } from '@/components/skeletons/vault-detail';

export default function Loading() {
  return (
    <div className="mx-auto max-w-[1600px]">
      <VaultSkeleton />
    </div>
  );
}
