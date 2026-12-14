import { MarketSkeleton } from '@/components/skeletons/market-detail';

export default function Loading() {
  return (
    <div className="mx-auto max-w-[1600px]">
      <MarketSkeleton />
    </div>
  );
}
