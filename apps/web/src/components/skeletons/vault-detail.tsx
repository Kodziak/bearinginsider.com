import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { Bone, TextBone } from '../skeleton';
import { PanelBone, Sized, SizedCard, type H4 } from './parts';

/**
 * A vault page while it loads. The vault is not known until the route params resolve and the data
 * arrives (~4.5 s), so the name, numbers and chart are bones; breadcrumb root, the "Where this
 * yield sits" label and the three column questions are static and render for real.
 *
 * Heights follow a Morpho vault with a fresh snapshot, the most common product. Others differ at
 * the same widths (390/820/1180/1440): the hero is 200 to 250 px shorter on Midas and Accountable
 * and within 40 px on Atoma, almost all of it in the three-column block.
 */
const INDEX: H4 = [90, 46, 46, 46];
const HERO: H4 = [3325, 3046, 1844, 1844];
const TOP: H4 = [1078, 870, 759, 759];
const TITLE: H4 = [380, 282, 146, 146];
const NUMBER: H4 = [346, 270, 282, 282];
const RULER: H4 = [212, 176, 176, 176];
const COLUMNS: H4 = [1289, 1290, 580, 580];
const CHARTS: H4 = [958, 886, 505, 505];

const QUESTIONS = ['What do I earn?', 'What am I exposed to?', 'How do I get out?'];
/** Column heights stacked (390, 820), and rows shown below `lg`. At `lg` all three are as tall as the grid. */
const COLUMN_H: H4[] = [
  [650, 660, 580, 580],
  [260, 260, 580, 580],
  [379, 370, 580, 580],
];
const COLUMN_ROWS = [11, 2, 4];

function ColumnBone({ n, h, rows }: { n: number; h: H4; rows: number }) {
  return (
    <Sized
      h={h}
      className="border-t border-rule px-4 py-5 first:border-t-0 sm:px-6 lg:border-t-0 lg:border-l lg:px-8 lg:py-7 lg:first:border-l-0"
    >
      <h2 className="flex items-center gap-3 text-[14px] font-normal text-muted">
        <span className="inline-flex size-6 items-center justify-center rounded-full bg-ink font-mono text-[12px] text-white">
          {n}
        </span>
        {QUESTIONS[n - 1]}
      </h2>
      <div aria-hidden className="mt-5 flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1.5">
        <Bone className="h-6 w-32" />
        <Bone className="h-6 w-24" />
      </div>
      <dl aria-hidden className="mt-[50px]">
        {Array.from({ length: 11 }, (_, i) => (
          <div
            key={i}
            className={`min-h-11 items-center justify-between gap-4 border-b border-rule py-3 ${
              i < rows ? 'flex' : 'hidden lg:flex'
            }`}
          >
            <Bone className="h-3" style={{ width: `${30 + ((i * 13) % 22)}%` }} />
            <Bone className="h-3 w-16 shrink-0" />
          </div>
        ))}
      </dl>
    </Sized>
  );
}

export function VaultSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      {/* "On this page": the section links, two rows on a phone and one above it. */}
      <Sized h={INDEX} className="-mx-1 rounded-2xl border border-rule bg-surface px-1">
        <ul className="flex flex-wrap items-center gap-x-1 text-[14px] text-muted">
          {['Earn', 'Exposure', 'Exit', 'Returns', 'Risk facts', 'Yield breakdown', 'Activity'].map(
            (s) => (
              <li key={s} className="inline-flex min-h-11 items-center px-3">
                {s}
              </li>
            ),
          )}
        </ul>
      </Sized>
      <SizedCard label="Loading the vault" h={HERO}>
        <Sized h={TOP} className="shrink-0 px-4 pt-5 pb-6 sm:px-6 lg:px-8 lg:pt-7 lg:pb-8">
          <nav className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
            <Link href="/vaults" className="hover:text-ink">
              Vaults
            </Link>
            <ChevronRight size={13} />
            <TextBone w={72} size={13} />
          </nav>
          <Sized
            h={TITLE}
            className="mt-4 flex flex-col items-start justify-between gap-4 sm:flex-row sm:gap-6"
          >
            <div aria-hidden className="w-full min-w-0 sm:w-auto sm:flex-1">
              <Bone className="h-8 w-[min(100%,360px)] sm:h-9 lg:h-10" />
              <Bone className="mt-3 h-6 w-40 rounded-full" />
              <span className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:flex sm:flex-wrap sm:gap-x-8">
                {[150, 130, 70, 110].map((w, i) => (
                  <span
                    key={i}
                    className={`flex flex-col gap-1.5 ${i === 0 ? 'max-sm:col-span-2' : ''}`}
                  >
                    <TextBone w={56} size={12} />
                    <TextBone w={w} size={15} />
                  </span>
                ))}
              </span>
            </div>
            <div aria-hidden className="flex shrink-0 flex-wrap items-center gap-2">
              <Bone className="h-11 w-28" />
              <Bone className="h-11 w-20" />
              <Bone className="h-11 w-44" />
            </div>
          </Sized>
          <Sized h={NUMBER} className="mt-9">
            <div className="text-[14px] text-muted">Where this yield sits</div>
            <div aria-hidden className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <Bone className="h-11 w-44 sm:h-[52px] lg:h-16" />
              <Bone className="h-4 w-56 max-w-full" />
            </div>
            <div aria-hidden className="mt-8 flex flex-col gap-4">
              <Bone className="h-3 w-[70%]" />
              <Bone className="h-3 w-[55%]" />
              <Bone className="h-3 w-[62%]" />
            </div>
          </Sized>
          <Sized h={RULER} className="mt-6">
            <div aria-hidden className="flex flex-col gap-3">
              <Bone className="h-10 w-full" />
              <Bone className="h-3 w-[55%]" />
              <Bone className="h-3 w-[80%]" />
            </div>
          </Sized>
        </Sized>
        <Sized
          h={COLUMNS}
          className="grid shrink-0 grid-cols-1 border-t border-rule lg:grid-cols-3"
        >
          {COLUMN_H.map((h, i) => (
            <ColumnBone key={i} n={i + 1} h={h} rows={COLUMN_ROWS[i]!} />
          ))}
        </Sized>
        <Sized
          h={CHARTS}
          className="grid shrink-0 grid-cols-1 gap-8 border-t border-rule px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-12 lg:px-8 lg:py-8"
        >
          <Sized h={[492, 456, 440, 440]} className="flex min-w-0 flex-col">
            <TextBone w={280} size={17} />
            <Bone className="mt-4 min-h-0 flex-1" style={{ borderRadius: 16 }} />
          </Sized>
          <Sized h={[349, 331, 440, 440]}>
            <TextBone w={180} size={17} />
            <div aria-hidden className="mt-3 flex flex-col">
              {Array.from({ length: 5 }, (_, i) => (
                <span key={i} className="flex items-center justify-between gap-6 py-3.5">
                  <Bone className="h-3" style={{ width: `${40 + ((i * 17) % 25)}%` }} />
                  <Bone className="h-3 w-14 shrink-0" />
                </span>
              ))}
            </div>
          </Sized>
        </Sized>
      </SizedCard>
      <PanelBone
        label="Loading the risk facts"
        title="Risk facts"
        h={[1216, 630, 530, 530]}
        rows={6}
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <PanelBone
          label="Loading the yield breakdown"
          title="Yield breakdown"
          h={[556, 498, 564, 564]}
          rows={6}
        />
        <PanelBone label="Loading the vault facts" h={[556, 498, 564, 564]} rows={7} />
      </div>
      <div className="flex flex-col gap-5">
        <PanelBone
          label="Loading monthly returns"
          title="Monthly returns"
          h={[473, 381, 397, 397]}
          chart
        />
        <PanelBone label="Loading returns by period" h={[1173, 974, 668, 668]} rows={9} />
      </div>
    </div>
  );
}
