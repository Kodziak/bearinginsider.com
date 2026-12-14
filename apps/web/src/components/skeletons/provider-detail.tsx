import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { Bone, TextBone } from '../skeleton';
import { PanelBone, RowBones, Sized, SizedCard } from './parts';

/**
 * A provider page while it loads. The provider is not known until the route params resolve, so the
 * name is a bone; heights follow Morpho, the largest provider page.
 */
export function ProviderSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <nav className="flex items-center gap-2 text-[14px] text-muted">
        <Link href="/providers" className="hover:text-ink">
          Providers
        </Link>
        <ChevronRight size={14} />
        <TextBone w={56} size={14} />
      </nav>
      <Sized
        h={[170, 102, 78, 78]}
        className="flex flex-col items-start gap-4 sm:flex-row sm:justify-between sm:gap-6"
      >
        <div className="flex items-center gap-4 sm:gap-5">
          <Bone className="size-16 shrink-0" />
          <span className="flex flex-col gap-2.5">
            <Bone className="h-8 w-40" />
            <Bone className="h-4 w-64 max-w-full" />
          </span>
        </div>
        <Bone className="h-11 w-40 shrink-0" />
      </Sized>
      <Sized h={[300, 293, 149, 149]} className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <SizedCard
            key={i}
            label="Loading a provider figure"
            h={[144, 137, 149, 149]}
            className="p-4 sm:p-5 lg:p-6"
          >
            <Bone className="h-3.5 w-24" />
            <Bone className="mt-3 h-8 w-28" />
            <Bone className="mt-3 h-3 w-32 max-w-full" />
          </SizedCard>
        ))}
      </Sized>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_440px]">
        <PanelBone label="Loading about the provider" h={[500, 380, 456, 456]} rows={0} chart />
        <PanelBone label="Loading the provider breakdown" h={[375, 312, 456, 456]} rows={6} />
      </div>
      <SizedCard label="Loading products" h={[1800, 1500, 1400, 1300]}>
        <div className="flex h-[66px] items-center justify-between gap-4 px-4 sm:px-5 lg:px-7">
          <h2 className="text-[17px] font-medium tracking-[-0.01em]">Products</h2>
          <TextBone w={150} size={14} />
        </div>
        <RowBones n={14} h={[117, 91, 91, 91]} />
      </SizedCard>
    </div>
  );
}
