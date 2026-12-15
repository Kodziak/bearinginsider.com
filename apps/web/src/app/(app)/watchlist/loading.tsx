import { PageHeader } from '@/components/page-header';
import { LoadingCard, TableBone } from '@/components/skeleton';
import { PAGE_HEADS } from '@/lib/page-heads';

export default function Loading() {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <PageHeader {...PAGE_HEADS.watchlist} exports={false} />
      <LoadingCard label="Loading your watchlist">
        <TableBone rows={5} />
      </LoadingCard>
    </div>
  );
}
