import type { CSSProperties } from 'react';
import { Bone } from '../skeleton';
import { ON_GREY, Sized, SizedCard, TextBlock, type H4 } from './parts';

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

const HEAD: H4 = [280, 207, 69, 69];
const ROW: H4 = [246, 241, 68, 68];

/** The table's height by the number of vaults, one to four. Below 880 px of card width it stacks. */
const TABLE: readonly H4[] = [
  [2981, 2717, 1762, 1762],
  [5061, 4558, 1945, 1912],
  [7091, 6365, 2110, 2110],
  [9206, 8224, 2338, 2322],
];

/**
 * A comparison of `n` vaults while it loads: the card with the picked vaults, the as-of line, the
 * table and the two charts, at their loaded heights. The names and every value are data; the row
 * labels and the note under the table are static.
 */
export function CompareSkeleton({ max, n }: { max: number; n: number }) {
  const at = Math.min(Math.max(n, 1), TABLE.length);
  return (
    <>
      <SizedCard
        label="Loading the vaults in this comparison"
        h={at > 2 ? [326, 220, 180, 180] : [238, 176, 180, 180]}
      >
        <div className="px-4 pt-5 sm:px-5 lg:px-7 lg:pt-6">
          <h2 className="text-[17px] font-medium tracking-[-0.01em] text-ink">
            Vaults in this comparison
          </h2>
          <div aria-hidden className="mt-4 flex flex-wrap gap-2">
            {Array.from({ length: at }, (_, i) => (
              <Bone key={i} className="h-11 w-44" />
            ))}
          </div>
        </div>
      </SizedCard>
      <TextBlock h={[60, 20, 20, 20]} lines={1} />
      <div style={{ '--n': at } as CSSProperties}>
        <TableSkeleton max={max} n={at} />
      </div>
      {(
        [
          ['Share price or NAV, indexed to 100', [744, 601, 552, 552]],
          ['APY history', [680, 577, 545, 545]],
        ] as const
      ).map(([title, h]) => (
        <SizedCard key={title} label={`Loading ${title.toLowerCase()}`} h={h}>
          <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
            <h2 className="text-[17px] font-medium tracking-[-0.01em] text-ink">{title}</h2>
          </div>
          <Bone className="mx-4 h-[300px] sm:mx-5 lg:mx-7" />
        </SizedCard>
      ))}
    </>
  );
}

function TableSkeleton({ max, n }: { max: number; n: number }) {
  return (
    <SizedCard label="Loading the comparison" h={TABLE[n - 1]!} className="@container">
      <Sized
        h={HEAD}
        className="shrink-0 border-b border-rule bg-wash @min-[880px]:grid @min-[880px]:grid-cols-[150px_repeat(var(--n),minmax(0,1fr))]"
      >
        <span aria-hidden className="hidden @min-[880px]:block" />
        {Array.from({ length: n }, (_, i) => (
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
            className="border-b border-rule @min-[880px]:grid @min-[880px]:grid-cols-[150px_repeat(var(--n),minmax(0,1fr))]"
          >
            <span className="block px-4 pt-3 text-[13px] text-muted sm:px-5 lg:pl-7 @min-[880px]:py-3 @min-[880px]:pr-3 @min-[880px]:pl-5">
              {label}
            </span>
            {Array.from({ length: n }, (_, i) => (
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
