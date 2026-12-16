import { PageHeader } from '@/components/page-header';
import { StrategiesLoading } from '@/components/strategies/workspace';
import { PAGE_HEADS } from '@/lib/page-heads';

export default function Loading() {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <PageHeader {...PAGE_HEADS.strategies} exports={false} />
      <StrategiesLoading />
    </div>
  );
}
