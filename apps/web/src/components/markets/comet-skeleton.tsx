import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { Bone, TextBone } from '../skeleton';
import { PanelBone, Sized, SizedCard, TextBlock } from '../skeletons/parts';

const TILES = ['Supply APY', 'Borrow APY', 'Utilization', 'Total supplied'];

/** A Compound v3 market page while it loads: breadcrumb, header, four figures and the panels. */
export function CometSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <nav className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-muted">
        <Link href="/markets" className="hover:text-ink">
          Markets
        </Link>
        <ChevronRight size={14} />
        <Link href="/markets?venue=compound" className="hover:text-ink">
          Compound
        </Link>
        <ChevronRight size={14} />
        <TextBone w={44} size={14} />
      </nav>
      <Sized h={[152, 79, 79, 79]} className="flex items-center gap-5">
        <Bone className="size-14 shrink-0" />
        <span className="flex flex-col gap-2.5">
          <Bone className="h-8 w-48" />
          <Bone className="h-4 w-56 max-w-full" />
        </span>
      </Sized>
      <Sized h={[339, 313, 184, 188]} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {TILES.map((t) => (
          <SizedCard
            key={t}
            label={`Loading ${t.toLowerCase()}`}
            h={[163, 146, 184, 188]}
            className="p-4 sm:p-5 lg:p-6"
          >
            <div className="text-[14px] text-muted">{t}</div>
            <Bone className="mt-3 h-8 w-24" />
            <Bone className="mt-3 h-3 w-28 max-w-full" />
          </SizedCard>
        ))}
      </Sized>
      <TextBlock h={[63, 42, 21, 21]} lines={1} size={14} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <PanelBone
          label="Loading supply and borrow"
          title="Supply and borrow"
          h={[537, 394, 429, 429]}
          rows={6}
        />
        <PanelBone
          label="Loading market parameters"
          title="Market parameters"
          h={[421, 319, 429, 429]}
          rows={5}
        />
      </div>
      <PanelBone
        label="Loading collateral"
        title="Collateral"
        h={[2054, 1288, 1304, 1304]}
        rows={18}
      />
      <PanelBone label="Loading the rate model" title="Rate model" h={[932, 695, 751, 751]} chart />
    </div>
  );
}
