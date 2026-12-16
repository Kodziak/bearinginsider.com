import { PageHeader } from '@/components/page-header';
import Link from 'next/link';
import { Bone, TextBone } from '../skeleton';
import { PAD, PanelBone, RowBones, Sized, SizedCard } from './parts';

/** The subtitle line box of the Overview header (it holds live counts), 3 lines on a phone. */
export function OverviewSubtitleBone() {
  return (
    <Sized h={[23, 24, 24, 24]} inline>
      <TextBone w="60%" size={16} />
    </Sized>
  );
}

/** "What changed" card on the Overview. */
export function RecentChangesSkeleton() {
  return (
    <SizedCard
      label="Loading recent changes"
      h={[766, 735, 910, 910]}
      className="p-4 sm:p-5 lg:p-6"
    >
      <span className="flex items-start justify-between gap-4">
        <h2 className="text-[17px] font-medium tracking-[-0.01em] text-ink">What changed</h2>
        <Link href="/changes" className="text-[14px] text-accent hover:underline">
          See all changes
        </Link>
      </span>
      <div aria-hidden className="mt-4 flex flex-col gap-5">
        {[0, 1, 2, 3].map((k) => (
          <div key={k}>
            <Bone className="h-3 w-40" />
            {[0, 1, 2].map((i) => (
              <span key={i} className="flex items-center justify-between gap-3 py-3">
                <Bone className="h-3.5" style={{ width: `${48 + ((i + k) % 3) * 10}%` }} />
                <Bone className="h-3.5 w-16 shrink-0" />
              </span>
            ))}
          </div>
        ))}
      </div>
    </SizedCard>
  );
}

/** "30-day APY by category" card, two thirds of the row on xl. */
export function CategorySkeleton() {
  return (
    <PanelBone
      label="Loading net APY by category"
      title="30-day APY by category"
      h={[1010, 712, 716, 743]}
      rows={6}
      className="xl:col-span-2"
    />
  );
}

/** "Start from an asset you hold" card. */
export function StartFromAssetSkeleton() {
  return (
    <SizedCard label="Loading assets" h={[291, 195, 143, 138]} className={PAD}>
      <div aria-hidden className="flex flex-1 flex-col justify-center gap-3">
        <Bone className="h-4 w-52" />
        <Bone className="h-3 w-64 max-w-full" />
      </div>
    </SizedCard>
  );
}

/** Everything under the Overview header, at the loaded heights. */
export function OverviewBodySkeleton() {
  return (
    <>
      <SizedCard label="Loading headline numbers" h={[299, 186, 165, 186]} className={PAD}>
        <div className="grid grid-cols-2 gap-x-6 gap-y-6 md:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <span key={i} aria-hidden className="flex flex-col gap-3 pt-1">
              <Bone className="h-3 w-24" />
              <Bone className="h-7 w-28" />
              <Bone className="h-2.5 w-20" />
            </span>
          ))}
        </div>
      </SizedCard>
      <StartFromAssetSkeleton />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <PanelBone
          label="Loading the highest 30-day APYs"
          title="Highest 30-day APY"
          h={[1003, 882, 910, 910]}
          rows={10}
        />
        <RecentChangesSkeleton />
      </div>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <CategorySkeleton />
        <PanelBone
          label="Loading the TVL breakdown"
          title="Measured TVL by provider, chain or category"
          h={[713, 601, 587, 743]}
          rows={6}
        />
      </div>
      <PanelBone
        label="Loading the yield landscape"
        title="Yield landscape"
        h={[847, 761, 661, 669]}
        chart
      />
      <SizedCard label="Loading the league table" h={[1400, 1400, 1400, 1400]}>
        <div className="px-4 pt-5 sm:px-5 lg:px-7">
          <h2 className="text-[17px] font-medium tracking-[-0.01em] text-ink">League table</h2>
        </div>
        <RowBones n={14} h={[80, 80, 80, 80]} cols={3} />
      </SizedCard>
    </>
  );
}

export function HeaderSkeleton() {
  return <PageHeader title="Overview" exports={false} subtitle={<OverviewSubtitleBone />} />;
}
