import { Bone, LoadingCard, TableBone } from '@/components/skeleton';
import { PAD, SizedCard } from './parts';

/** The filter card and the table of /fixed-rates, at their loaded heights. */
export function FixedRatesSkeleton() {
  return (
    <>
      <SizedCard label="Loading filters" h={[373, 258, 210, 210]} className={PAD}>
        <div className="flex flex-col gap-4">
          {['w-[80%]', 'w-full', 'w-[60%]'].map((w) => (
            <div key={w} className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <Bone className="my-1 h-3 w-16" />
              <Bone className={`h-[52px] max-w-[520px] rounded-full sm:h-10 ${w}`} />
            </div>
          ))}
        </div>
      </SizedCard>
      <LoadingCard label="Loading fixed rates">
        <div className="flex flex-col gap-3 p-4 sm:p-5 lg:p-7">
          <Bone className="h-4 w-48" />
          <Bone className="h-3 w-full max-w-[560px]" />
        </div>
        <TableBone rows={12} cols={3} rowH={72} />
      </LoadingCard>
    </>
  );
}
