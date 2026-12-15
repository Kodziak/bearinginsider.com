import Link from 'next/link';
import { BUTTON_SECONDARY, PageHeader } from '@/components/page-header';
import { PAGE_HEADS } from '@/lib/page-heads';
import { TableCardSkeleton } from './parts';

export function EquitiesHeader() {
  return (
    <PageHeader
      {...PAGE_HEADS.equities}
      exports={false}
      actions={
        <Link href="/equities/actions" className={BUTTON_SECONDARY}>
          Corporate actions
        </Link>
      }
    />
  );
}

export function EquitiesSkeleton() {
  return (
    <TableCardSkeleton
      label="Loading tokenized equities"
      h={[1800, 1500, 1400, 1300]}
      filter={[200, 120, 96, 96]}
      rowH={[104, 80, 72, 72]}
    />
  );
}
