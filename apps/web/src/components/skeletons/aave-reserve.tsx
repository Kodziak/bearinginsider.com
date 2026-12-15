import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { Bone, TextBone } from '../skeleton';
import { PanelBone, Sized, SizedCard } from './parts';

const TILES = ['Supply APY', 'Borrow APY', 'Utilization', 'Total supplied'];

/** An Aave-style reserve page (Tydro, Aave v3, SparkLend) while it loads: breadcrumb, header, four figures and the panels. */
export function AaveReserveSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <nav className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-muted">
        <Link href="/markets" className="hover:text-ink">
          Lending markets
        </Link>
        <ChevronRight size={14} />
        {/* The pool (Tydro, an Aave v3 pool or SparkLend) is not known until the id resolves. */}
        <TextBone w={56} size={14} />
        <ChevronRight size={14} />
        <TextBone w={44} size={14} />
      </nav>
      <Sized h={[66, 79, 79, 79]} className="flex items-center gap-5">
        <Bone className="size-14 shrink-0" />
        <span className="flex flex-col gap-2.5">
          <Bone className="h-8 w-48" />
          <Bone className="h-4 w-56 max-w-full" />
        </span>
      </Sized>
      <Sized h={[287, 293, 145, 149]} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {TILES.map((t) => (
          <SizedCard
            key={t}
            label={`Loading ${t.toLowerCase()}`}
            h={[144, 137, 145, 149]}
            className="p-4 sm:p-5 lg:p-6"
          >
            <div className="text-[14px] text-muted">{t}</div>
            <Bone className="mt-3 h-8 w-24" />
            <Bone className="mt-3 h-3 w-28 max-w-full" />
          </SizedCard>
        ))}
      </Sized>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <PanelBone
          label="Loading supply and borrow"
          title="Supply and borrow"
          h={[486, 362, 421, 421]}
          rows={8}
        />
        <PanelBone
          label="Loading risk parameters"
          title="Risk parameters"
          h={[551, 405, 421, 421]}
          rows={9}
        />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <PanelBone
          label="Loading the rate model"
          title="Rate model"
          h={[421, 319, 378, 378]}
          rows={5}
        />
        <PanelBone
          label="Loading contracts and oracle"
          title="Contracts and oracle"
          h={[486, 362, 378, 378]}
          rows={6}
        />
      </div>
      <PanelBone label="Loading the rate curve" title="Rate curve" h={[501, 550, 641, 651]} chart />
      <PanelBone label="Loading the history" title="History" h={[1223, 1125, 1125, 1125]} chart />
      <PanelBone label="Loading incentives" title="Incentives" h={[812, 629, 579, 579]} rows={3} />
    </div>
  );
}
