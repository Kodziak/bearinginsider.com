import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { Bone, TextBone } from '../skeleton';
import { ON_GREY, PAD, PanelBone, Sized, SizedCard } from './parts';

const STATS = [
  'Supply APY',
  'Borrow APY',
  'Utilization',
  'LLTV',
  'Available to borrow',
  'Total supplied',
];

/**
 * A Morpho market page while it loads. The pair, chain and every figure are data; the breadcrumb
 * root, stat labels and card titles are static. Heights follow a market of at least $10K supplied
 * (the common case); a small market adds a 133 px notice at 390 and 70 px at 820 and up.
 */
export function MarketSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <nav className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-muted">
        <Link href="/markets" className="hover:text-ink">
          Markets
        </Link>
        <ChevronRight size={14} />
        <span aria-hidden className="flex h-[21px] items-center">
          <Bone className="h-3 w-24" style={ON_GREY} />
        </span>
        <span aria-hidden className="ml-auto flex h-[21px] items-center">
          <Bone className="h-3 w-28" style={ON_GREY} />
        </span>
      </nav>
      <Sized h={[121, 76, 76, 76]} className="flex items-center gap-3 sm:gap-5">
        <Bone className="h-9 w-14 shrink-0" style={ON_GREY} />
        <span aria-hidden className="flex min-w-0 flex-1 flex-col gap-2.5">
          <Bone className="h-7 w-[min(100%,260px)] sm:h-8" style={ON_GREY} />
          <Bone className="h-4 w-[min(100%,420px)]" style={ON_GREY} />
          <Bone className="h-4 w-[min(70%,300px)] sm:hidden" style={ON_GREY} />
        </span>
      </Sized>
      <SizedCard label="Loading market figures" h={[381, 269, 285, 285]} className={PAD}>
        <div className="grid grid-cols-2 gap-3 min-[1500px]:grid-cols-6 md:grid-cols-3">
          {STATS.map((label) => (
            <div key={label} className="h-[108px] min-w-0 rounded-2xl bg-tile px-4 py-3.5">
              <div className="truncate text-[13px] leading-5 text-muted">{label}</div>
              <Bone className="mt-3.5 h-6 w-24" style={ON_GREY} />
              <Bone className="mt-3.5 h-3 w-20 max-w-full" style={ON_GREY} />
            </div>
          ))}
        </div>
      </SizedCard>
      <SizedCard label="Loading the rate curve" h={[1160, 1032, 1104, 1113]} className={PAD}>
        <Sized h={[86, 67, 47, 47]} className="shrink-0">
          <h2 className="text-[17px] font-medium tracking-[-0.01em] text-ink">Rate curve</h2>
          <TextBone w="100%" size={13} className="mt-0.5" />
          <TextBone w="70%" size={13} className="sm:hidden" />
          <TextBone w="40%" size={13} className="hidden sm:flex" />
        </Sized>
        <Sized h={[424, 441, 516, 526]} className="mt-5 shrink-0">
          <Bone className="h-full" style={{ borderRadius: 16 }} />
        </Sized>
        <Sized h={[359, 330, 330, 330]} className="mt-6 shrink-0">
          <div className="pb-2 text-[13px] text-muted">Same curve as a table</div>
          <div aria-hidden>
            <div className="h-[37px] border-y border-rule bg-wash" />
            {Array.from({ length: 7 }, (_, i) => (
              <div key={i} className="flex h-[37px] items-center gap-6 border-b border-rule px-3">
                <Bone className="h-3 w-10" />
                <Bone className="h-3 w-14" />
                <Bone className="h-3 w-14" />
              </div>
            ))}
          </div>
        </Sized>
        <Sized h={[194, 89, 89, 89]} className="mt-5 shrink-0">
          <div aria-hidden className="flex flex-col">
            <TextBone w="100%" size={13} />
            <TextBone w="90%" size={13} />
            <TextBone w="60%" size={13} />
          </div>
        </Sized>
      </SizedCard>
      <Sized
        h={[1697, 1168, 1022, 1050]}
        className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_480px]"
      >
        <PanelBone
          label="Loading market parameters"
          title="Market parameters"
          subtitle="Each value with where it comes from"
          h={[1318, 859, 697, 1050]}
          rows={14}
        />
        <PanelBone
          label="Loading leveraged yield"
          title="Leveraged yield"
          subtitle="Borrow the loan asset against the collateral and re-deposit, up to the LLTV"
          h={[355, 285, 301, 1050]}
          rows={3}
        />
      </Sized>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <PanelBone label="Loading the oracle" h={[250, 218, 234, 255]} rows={3} />
        <PanelBone
          label="Loading lending vaults"
          title="Morpho vaults lending into this market"
          subtitle="Vaults we track that hold a supply position here. Share is of each vault's total assets."
          h={[207, 156, 172, 172]}
          rows={0}
        />
      </div>
    </div>
  );
}
