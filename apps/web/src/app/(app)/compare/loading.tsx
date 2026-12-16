import { PageHeader } from '@/components/page-header';
import { CompareLoading } from '@/components/skeletons/saved-lists';
import { COMPARE_MAX, PAGE_HEADS } from '@/lib/page-heads';

export default function Loading() {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <PageHeader {...PAGE_HEADS.compare} exports={false} />
      <CompareLoading max={COMPARE_MAX} />
    </div>
  );
}
