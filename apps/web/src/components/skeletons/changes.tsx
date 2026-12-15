import { Rss } from 'lucide-react';
import Link from 'next/link';
import { BUTTON_SECONDARY, PageHeader } from '@/components/page-header';
import { CardHeader } from '@/components/ui';
import { TVL_FLOOR_USD } from '@/lib/data';
import { APY_MOVE_MIN_TVL_USD } from '@/lib/changes-constants';
import { usd } from '@/lib/format';
import { PAGE_HEADS } from '@/lib/page-heads';
import { TextBone } from '../skeleton';
import { RowBones, SizedCard, TextBlock, type H4 } from './parts';

const HEAD = 'px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6';

function Section({
  label,
  title,
  subtitle,
  h,
  rowH,
  head = true,
}: {
  label: string;
  title: string;
  subtitle: React.ReactNode;
  h: H4;
  rowH: H4;
  head?: boolean;
}) {
  return (
    <SizedCard label={label} h={h}>
      <div className={HEAD}>
        <CardHeader title={title} subtitle={subtitle} />
      </div>
      <RowBones n={16} h={rowH} cols={3} headH={head ? 47 : 0} lead={head} />
    </SizedCard>
  );
}

/** What /changes shows while its data loads: the same five blocks at the same heights. */
export function ChangesSkeleton() {
  const tvlSub = `Products with TVL of ${usd(TVL_FLOOR_USD)} or more, by size of the change in dollars`;
  return (
    <>
      <Section
        label="Loading recently launched products"
        title="Recently launched products"
        subtitle={<TextBone w={260} size={13} />}
        h={[901, 626, 590, 590]}
        rowH={[103, 67, 64, 64]}
      />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Section
          label="Loading the largest TVL moves over 7 days"
          title="Largest TVL moves, 7 days"
          subtitle={tvlSub}
          h={[1444, 1092, 1096, 1159]}
          rowH={[86, 64, 64, 66]}
        />
        <Section
          label="Loading the largest TVL moves over 30 days"
          title="Largest TVL moves, 30 days"
          subtitle={tvlSub}
          h={[1444, 1092, 1096, 1159]}
          rowH={[86, 64, 64, 66]}
        />
      </div>
      <TextBlock h={[234, 117, 78, 78]} lines={4} className="-mt-2 px-1" />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {([7, 30] as const).map((days) => (
          <Section
            key={days}
            label={`Loading the net APY changes over ${days} days`}
            title={`Net APY changes, ${days} days`}
            subtitle={`Products with TVL of ${usd(APY_MOVE_MIN_TVL_USD)} or more, by size of the change in percentage points`}
            h={[1444, 1092, 1096, 1159]}
            rowH={[86, 64, 64, 66]}
          />
        ))}
      </div>
      <TextBlock h={[234, 117, 78, 78]} lines={4} className="-mt-2 px-1" />
      <Section
        label="Loading recent configuration changes"
        title="Recent configuration changes"
        subtitle="Fee, limit, cap, curator and state changes detected in the last 30 days"
        h={[1413, 1092, 1096, 1096]}
        rowH={[161, 123, 123, 123]}
        head={false}
      />
      <Section
        label="Loading detected, unverified events"
        title="Detected, unverified"
        subtitle="Drops found by an automatic rule in the last 30 days"
        h={[260, 220, 220, 220]}
        rowH={[60, 60, 60, 60]}
        head={false}
      />
      <Section
        label="Loading the largest gaps between 7-day and 30-day APY"
        title="Largest gaps between 7-day and 30-day APY"
        subtitle={`Products with TVL of ${usd(APY_MOVE_MIN_TVL_USD)} or more. A change, not a ranking: percentage points between the two windows, either direction`}
        h={[3016, 1453, 1168, 1168]}
        rowH={[175, 82, 64, 64]}
      />
    </>
  );
}

export function ChangesHeader() {
  return (
    <PageHeader
      {...PAGE_HEADS.changes}
      exports={false}
      actions={
        <Link
          href="/changes/feed.xml"
          className={BUTTON_SECONDARY}
          title="Launches, configuration changes and drops found by automatic rules"
        >
          <Rss size={15} aria-hidden />
          RSS feed
        </Link>
      }
    />
  );
}
