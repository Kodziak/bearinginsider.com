import { PageHeader } from '@/components/page-header';
import { WatchlistSkeleton } from '@/components/skeletons/saved-lists';
import { PAGE_HEADS } from '@/lib/page-heads';

export default function Loading() {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <PageHeader {...PAGE_HEADS.watchlist} exports={false} />
      <WatchlistSkeleton />
    </div>
  );
}
