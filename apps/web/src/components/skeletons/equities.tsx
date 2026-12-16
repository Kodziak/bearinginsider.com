import Link from 'next/link';
import { BUTTON_SECONDARY, PageHeader } from '@/components/page-header';
import { PAGE_HEADS } from '@/lib/page-heads';
import { TextBone } from '../skeleton';
import { PAD, SizedCard, TableCardSkeleton, TextBlock } from './parts';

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
    <>
      <SizedCard
        label="Loading how supply and TVL are counted"
        h={[947, 517, 434, 455]}
        className={PAD}
      >
        <TextBone w={220} size={17} />
        <TextBlock h={[640, 320, 260, 280]} lines={10} size={14} className="mt-4" />
      </SizedCard>
      <TableCardSkeleton
        label="Loading tokenized equities"
        h={[1800, 1500, 1400, 1300]}
        filter={[200, 120, 96, 96]}
        rowH={[104, 80, 72, 72]}
      />
    </>
  );
}
