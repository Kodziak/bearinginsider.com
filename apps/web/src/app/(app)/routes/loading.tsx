import { PageHeader } from '@/components/page-header';
import { RoutesSkeleton } from '@/components/skeletons/routes';
import { PAGE_HEADS } from '@/lib/page-heads';

export default function Loading() {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <PageHeader {...PAGE_HEADS.routes} exports={false} />
      <RoutesSkeleton />
    </div>
  );
}
