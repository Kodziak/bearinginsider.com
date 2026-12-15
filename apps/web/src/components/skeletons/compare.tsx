import { Bone } from '../skeleton';
import { ON_GREY, Sized, SizedCard, type H4 } from './parts';

/** Row labels of the comparison table, in order; they are static. */
const LABELS = [
  'Provider',
  'Curator',
  'Category',
  'Chains',
  '30-day APY',
  'Net APY, as reported',
  'APY, 7 days',
  'Return since inception or first reading',
  'TVL',
  'Holders',
  'Top 10 holders’ share',
  'Exit',
  'Access',
  'Deposit status',
  'Fees',
  'Capacity used',
  'Price or NAV source',
  'Admin and timelock',
  'Contract control',
  'Audits',
  'Incidents',
  'Detected, unverified, last 90 days',
  'As of',
];

const COLS = 3;
const HEAD: H4 = [280, 207, 69, 69];
const ROW: H4 = [246, 241, 68, 68];

/**
 * The comparison table while it loads. The names and every value are data; the row labels and the
 * note under the table are static. Sized for three vaults, the common comparison: the table stacks
 * (one value per vault under each label) below 880 px of card width, and is a grid above it. With
 * two vaults the stacked rows are about 45 px shorter each; the empty page is a short card (275 px
 * at 390, 286 at 1180 and up).
 */
export function CompareSkeleton({ max }: { max: number }) {
  return (
    <>
      <TableSkeleton max={max} />
      {['Share price or NAV, indexed to 100', 'APY history'].map((title) => (
        <SizedCard key={title} label={`Loading ${title.toLowerCase()}`} h={[600, 580, 530, 530]}>
          <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
            <h2 className="text-[17px] font-medium tracking-[-0.01em] text-ink">{title}</h2>
          </div>
          <Bone className="mx-4 h-[300px] sm:mx-5 lg:mx-7" />
        </SizedCard>
      ))}
    </>
  );
}

function TableSkeleton({ max }: { max: number }) {
  return (
    <SizedCard label="Loading the comparison" h={[5346, 5115, 1511, 1511]} className="@container">
      <Sized
        h={HEAD}
        className="shrink-0 border-b border-rule bg-wash @min-[880px]:grid @min-[880px]:grid-cols-[150px_repeat(3,minmax(0,1fr))]"
      >
        <span aria-hidden className="hidden @min-[880px]:block" />
        {Array.from({ length: COLS }, (_, i) => (
          <span key={i} aria-hidden className="block px-4 py-3 sm:px-5 @min-[880px]:px-3">
            <Bone className="h-4 w-40 max-w-full" style={ON_GREY} />
            <Bone className="mt-3 h-3 w-32" style={ON_GREY} />
          </span>
        ))}
      </Sized>
      <div className="min-h-0 flex-1 overflow-hidden">
        {LABELS.map((label) => (
          <Sized
            key={label}
            h={ROW}
            className="border-b border-rule @min-[880px]:grid @min-[880px]:grid-cols-[150px_repeat(3,minmax(0,1fr))]"
          >
            <span className="block px-4 pt-3 text-[13px] text-muted sm:px-5 lg:pl-7 @min-[880px]:py-3 @min-[880px]:pr-3 @min-[880px]:pl-5">
              {label}
            </span>
            {Array.from({ length: COLS }, (_, i) => (
              <span
                key={i}
                aria-hidden
                className="block px-4 py-2 sm:px-5 @min-[880px]:px-3 @min-[880px]:py-3.5"
              >
                <Bone className="h-3 w-24 @min-[880px]:hidden" />
                <Bone className="mt-2 h-3.5 w-28 max-w-full @min-[880px]:mt-0" />
              </span>
            ))}
          </Sized>
        ))}
      </div>
      <p className="shrink-0 border-t border-rule px-4 py-4 text-[13px] text-muted sm:px-5 lg:px-7">
        Add up to {max} vaults. Figures are each vault’s own, with the method shown under each
        value; where two vaults measure a number differently, the difference is the point. Holders
        and top-10 share come from indexed Transfer events and exist only for vaults whose share
        token we index.
      </p>
    </SizedCard>
  );
}
