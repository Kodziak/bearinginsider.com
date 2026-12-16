import { CurvanceSkeleton } from '@/components/markets/curvance-skeleton';

export default function Loading() {
  return (
    <div className="mx-auto max-w-[1600px]">
      <CurvanceSkeleton />
    </div>
  );
}
