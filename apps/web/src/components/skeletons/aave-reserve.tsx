import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { Bone, TextBone } from '../skeleton';
import { PanelBone, Sized, SizedCard, TextBlock } from './parts';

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
      <Sized h={[127, 79, 79, 79]} className="flex items-center gap-5">
        <Bone className="size-14 shrink-0" />
        <span className="flex flex-col gap-2.5">
          <Bone className="h-8 w-48" />
          <Bone className="h-4 w-56 max-w-full" />
        </span>
      </Sized>
      <Sized h={[307, 313, 164, 168]} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {TILES.map((t) => (
          <SizedCard
            key={t}
            label={`Loading ${t.toLowerCase()}`}
            h={[147, 146, 164, 168]}
            className="p-4 sm:p-5 lg:p-6"
          >
            <div className="text-[14px] text-muted">{t}</div>
            <Bone className="mt-3 h-8 w-24" />
            <Bone className="mt-3 h-3 w-28 max-w-full" />
          </SizedCard>
        ))}
      </Sized>
      <TextBlock h={[63, 21, 21, 21]} lines={1} size={14} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <PanelBone
          label="Loading supply and borrow"
          title="Supply and borrow"
          h={[465, 341, 442, 421]}
          rows={8}
        />
        <PanelBone
          label="Loading risk parameters"
          title="Risk parameters"
          h={[572, 405, 442, 421]}
          rows={9}
        />
      </div>
      <PanelBone
        label="Loading the e-mode categories"
        title="E-mode categories"
        h={[554, 331, 328, 328]}
        rows={4}
      />
      <PanelBone label="Loading the rate model" title="Rate model" h={[899, 698, 699, 699]} chart />
      <PanelBone label="Loading the history" title="History" h={[636, 518, 500, 500]} chart />
      <PanelBone label="Loading incentives" title="Incentives" h={[812, 629, 579, 579]} rows={3} />
    </div>
  );
}
