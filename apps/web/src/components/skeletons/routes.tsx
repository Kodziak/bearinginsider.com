import { CardHeader } from '../ui';
import { Bone, TextBone } from '../skeleton';
import { RowBones, Sized, SizedCard, type H4 } from './parts';

/** The list card: switch, 20 rows and the notes under them. */
const TABLE: H4 = [3772, 2639, 2498, 2498];

/** What /routes shows while its data loads: the picker, the chosen token and the list. */
export function RoutesSkeleton() {
  return (
    <>
      <SizedCard label="Loading the tokens" h={[660, 418, 305, 305]}>
        <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
          <CardHeader
            title="Asset you hold"
            subtitle="With the number of routes for each. USDC and USDT are separate lists: no two tokens are treated as one"
          />
        </div>
        <div aria-hidden className="flex flex-wrap gap-2 px-4 pb-5 sm:px-5 lg:px-7 lg:pb-6">
          {Array.from({ length: 7 }, (_, i) => (
            <Bone key={i} className="h-11 w-[118px]" />
          ))}
        </div>
        <div className="flex flex-col gap-5 border-t border-rule px-4 py-5 sm:px-5 lg:flex-row lg:items-center lg:justify-between lg:px-7">
          <span aria-hidden className="flex items-center gap-3">
            <Bone className="size-7 shrink-0" />
            <span className="flex flex-col gap-2">
              <Bone className="h-5 w-20" />
              <Bone className="h-3 w-20" />
            </span>
          </span>
          <span aria-hidden className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:w-[480px]">
            <Bone className="mt-6 h-11" />
            <Bone className="mt-6 h-11" />
          </span>
        </div>
        <div className="px-4 sm:px-5 lg:px-7">
          <TextBone w="60%" size={13} />
        </div>
      </SizedCard>
      <SizedCard label="Loading the routes" h={TABLE}>
        <Sized
          h={[149, 73, 73, 73]}
          className="flex shrink-0 flex-col gap-3 px-4 py-4 sm:px-5 md:flex-row md:items-center md:justify-between lg:px-7"
        >
          <Bone className="h-[54px] w-full sm:w-[334px] md:h-10" />
          <Bone className="h-[54px] w-64 md:h-10" />
        </Sized>
        <RowBones n={20} h={[160, 113, 108, 108]} cols={4} headH={45} />
      </SizedCard>
    </>
  );
}
