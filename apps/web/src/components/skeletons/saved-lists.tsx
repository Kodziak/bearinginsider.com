'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { useCompareSelection } from '../compare-toggle';
import { Bone, TextBone } from '../skeleton';
import { useWatchlist } from '../watch-toggle';
import { CompareSkeleton } from './compare';
import { PanelBone, SizedCard, type H4 } from './parts';

/**
 * Loading states of the two pages whose length depends on what the reader saved. The products are
 * in the address (or in this browser), so the number of rows is known before the data is.
 */
const countOf = (param: string | null, saved: readonly string[] | null) =>
  param === null ? (saved?.length ?? 0) : param.split(',').filter((s) => s.trim()).length;

/** One row of the table, and everything in the card above the rows. */
const ROW: H4 = [71, 53, 53, 53];
const ABOVE: H4 = [208, 130, 134, 134];

/** Suspense: the address is not known while the page is built, only when it is asked for. */
export function WatchlistSkeleton() {
  return (
    <Suspense fallback={null}>
      <WatchlistBones />
    </Suspense>
  );
}

function WatchlistBones() {
  const n = countOf(useSearchParams().get('slugs'), useWatchlist());
  if (n === 0)
    return (
      <SizedCard
        label="Loading your watchlist"
        h={[216, 182, 198, 177]}
        className="gap-3 p-4 sm:p-5 lg:p-7"
      >
        <TextBone w={160} size={17} />
        <TextBone w="80%" size={14} />
      </SizedCard>
    );
  const h = ROW.map((r, i) => ABOVE[i]! + r * n) as unknown as H4;
  return (
    <>
      <SizedCard label="Loading your watchlist" h={h}>
        <div className="flex h-[163px] shrink-0 flex-col gap-2 px-4 pt-5 sm:h-[84px] sm:px-5 lg:h-[88px] lg:px-7 lg:pt-6">
          <TextBone w={110} size={17} />
          <TextBone w="60%" size={13} />
        </div>
        <div aria-hidden className="h-[45px] shrink-0 border-y border-rule bg-wash" />
        {Array.from({ length: n }, (_, i) => (
          <div
            key={i}
            aria-hidden
            className="flex h-[71px] shrink-0 items-center gap-3 border-b border-rule px-4 last:border-0 sm:h-[53px] sm:px-5 lg:px-7"
          >
            <Bone className="size-7 shrink-0" />
            <Bone className="h-3 w-[40%] max-w-[220px]" />
            <Bone className="ml-auto h-3 w-14" />
          </div>
        ))}
      </SizedCard>
      <PanelBone label="Loading the feed address" title="Follow by RSS" h={[235, 204, 201, 201]} />
      <PanelBone
        label="Loading what changed"
        title="What changed"
        h={[300, 260, 260, 260]}
        rows={3}
      />
    </>
  );
}

export function CompareLoading({ max }: { max: number }) {
  return (
    <Suspense fallback={null}>
      <CompareBones max={max} />
    </Suspense>
  );
}

function CompareBones({ max }: { max: number }) {
  const n = countOf(useSearchParams().get('slugs'), useCompareSelection());
  if (n > 0) return <CompareSkeleton max={max} n={n} />;
  return (
    <PanelBone
      label="Loading the vaults to pick from"
      title="Pick vaults to compare"
      h={[602, 602, 606, 606]}
      subtitle={false}
      rows={8}
    />
  );
}
