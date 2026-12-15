import { CardHeader } from '../ui';
import { Bone, TextBone } from '../skeleton';
import { RowBones, Sized, SizedCard, type H4 } from './parts';

/** The first group's 15 rows; the groups under it start below the first screens. */
const TABLE: H4 = [2448, 1866, 1858, 1858];

/** What /routes shows while its data loads: the picker, the chosen token and the first table. */
export function RoutesSkeleton() {
  return (
    <>
      <SizedCard label="Loading the tokens" h={[672, 422, 357, 305]}>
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
          <span aria-hidden className="flex items-center gap-4">
            <Bone className="size-12 shrink-0" />
            <span className="flex flex-col gap-2">
              <Bone className="h-5 w-20" />
              <Bone className="h-3 w-52" />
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
        <Sized h={[150, 108, 88, 88]} className="px-4 pt-5 sm:px-5 lg:px-7 lg:pt-6">
          <h2 className="text-[17px] font-medium tracking-[-0.01em] text-ink">
            Vaults that take it
          </h2>
          <TextBone w="90%" size={13} className="mt-0.5" />
          <TextBone w="55%" size={13} />
        </Sized>
        <RowBones n={15} h={[146, 111, 111, 111]} cols={4} />
      </SizedCard>
    </>
  );
}
