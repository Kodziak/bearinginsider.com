import { Bone, TextBone } from '../skeleton';
import { SizedCard } from './parts';

/** The board's card while the list of places loads; the toolbar and board have fixed heights. */
export function StrategiesSkeleton() {
  return (
    <SizedCard label="Loading your strategies" h={[420, 847, 629, 709]}>
      <div className="flex h-[68px] shrink-0 items-center gap-3 px-4 sm:px-5 lg:px-7">
        <TextBone w={150} size={17} />
        <span aria-hidden className="ml-auto flex gap-2">
          <Bone className="h-9 w-24" />
          <Bone className="hidden h-9 w-28 md:block" />
        </span>
      </div>
      <div className="min-h-0 flex-1 border-t border-rule bg-wash" />
    </SizedCard>
  );
}
