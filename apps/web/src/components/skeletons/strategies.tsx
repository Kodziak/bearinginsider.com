import type { CSSProperties } from 'react';
import { Bone, TextBone } from '../skeleton';
import { CardHeader } from '../ui';
import { BUTTON_PRIMARY } from '../page-header';
import { ListShell } from '../strategies/list-shell';
import { MAX_STRATEGIES } from '@/lib/strategy/codec';
import { Plus } from 'lucide-react';
import { ON_GREY, PAD, SizedCard } from './parts';

export const EXAMPLES_HEAD = {
  title: 'Or open an example',
  subtitle:
    'Examples, not recommendations: they use the largest place of each kind in our data, whatever its rate',
};

/**
 * A saved plan while the list of places loads: the board's card (its toolbar and board have fixed
 * heights) and the results under it. On a phone the boxes are a list, so the height follows their
 * number: from the caller, or from the script in <head> (saved-lists-boot.tsx) before React runs.
 */
export function StrategiesSkeleton({ boxes }: { boxes?: number }) {
  const n = boxes === undefined ? 'var(--plan-boxes, 4)' : String(boxes);
  return (
    <>
      <SizedCard label="Loading your strategies" h={[`calc(186px + 122px * ${n})`, 851, 631, 711]}>
        <div className="flex h-[68px] shrink-0 items-center gap-3 px-4 sm:px-5 lg:px-7">
          <Bone className="-ml-2 size-11 shrink-0 md:ml-0 md:h-9 md:w-32" />
          <TextBone w={150} size={17} />
          <span aria-hidden className="ml-auto flex gap-2">
            <Bone className="h-9 w-24" />
            <Bone className="hidden h-9 w-28 md:block" />
          </span>
        </div>
        <div className="min-h-0 flex-1 border-t border-rule bg-wash" />
      </SizedCard>
      <SizedCard label="Loading what the plan comes to" h={[800, 613, 609, 609]} className={PAD}>
        <CardHeader title="What it comes to" />
      </SizedCard>
    </>
  );
}

/** The three examples, which are built from the list of places. */
export function ExamplesSkeleton() {
  return (
    <SizedCard label="Loading examples" h={[429, 242, 217, 217]} className={PAD}>
      <CardHeader {...EXAMPLES_HEAD} />
      <div className="mt-4 grid min-h-0 flex-1 grid-cols-1 gap-3 md:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="rounded-2xl bg-tile p-4">
            <Bone className="h-3 w-3/4" style={ON_GREY} />
          </div>
        ))}
      </div>
    </SizedCard>
  );
}

/** Room for the note above a plan opened from a link; shown only for such an address. */
export function NoticeSkeleton() {
  return (
    <div className="plan-linked">
      <SizedCard label="Opening the link" h={[81, 54, 54, 54]} className="justify-center px-4">
        <Bone className="h-3 w-2/3" />
      </SizedCard>
    </div>
  );
}

/**
 * The list of strategies before React knows them. The script in <head> (saved-lists-boot.tsx) sets
 * --plan-rows to their number; every row past it has no height (globals.css, .plan-skel), so the
 * card is as tall as the list will be. Pass `rows` where the number is known.
 */
export function ListSkeleton({ rows }: { rows?: number }) {
  return (
    <ListShell
      asOf={null}
      action={
        <button
          type="button"
          disabled
          aria-label="New strategy"
          className={`${BUTTON_PRIMARY} opacity-50`}
        >
          <Plus size={16} aria-hidden /> New strategy
        </button>
      }
    >
      {Array.from({ length: rows ?? MAX_STRATEGIES }, (_, i) => (
        <li key={i} aria-hidden className="plan-skel" style={{ '--i': i } as CSSProperties}>
          <div className="plan-skel-row border-t border-rule" />
        </li>
      ))}
    </ListShell>
  );
}
