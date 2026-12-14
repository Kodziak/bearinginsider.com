import { IncidentsHeader, IncidentsSkeleton } from '@/components/skeletons/incidents';

export default function Loading() {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <IncidentsHeader />
      <IncidentsSkeleton />
    </div>
  );
}
