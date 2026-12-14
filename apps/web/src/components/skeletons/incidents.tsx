import { PageHeader } from '../page-header';
import { Bone, TextBone } from '../skeleton';
import { PAD, RowBones, SizedCard, TextBlock } from './parts';

/** The three cards under the Incidents header, at their loaded heights (long lists are capped). */
export function IncidentsSkeleton() {
  return (
    <>
      <SizedCard label="Loading documented incidents" h={[1094, 777, 793, 793]} className={PAD}>
        <h2 className="text-[17px] font-medium tracking-[-0.01em] text-ink">
          Documented incidents
        </h2>
        <p className="mt-1 text-[14px] text-muted">
          Unlike the detected events below, which come from automatic rules, these are curated from
          public sources. Each was checked against a primary source or a reputable outlet, and only
          confirmed events are listed.
        </p>
        <div aria-hidden className="mt-3 flex flex-col">
          {Array.from({ length: 5 }, (_, i) => (
            <span
              key={i}
              className="grid gap-2 border-t border-rule py-5 first:border-t-0 sm:grid-cols-[7.5rem_1fr] sm:gap-x-4"
            >
              <Bone className="h-3 w-24" />
              <span className="flex flex-col gap-2.5">
                <Bone className="h-4 w-[60%]" />
                <Bone className="h-3 w-[85%]" />
                <Bone className="h-3 w-[70%]" />
                <Bone className="h-2.5 w-28" />
              </span>
            </span>
          ))}
        </div>
      </SizedCard>
      <SizedCard label="Loading detected events" h={[1200, 1200, 1200, 1200]} className={PAD}>
        <h2 className="text-[17px] font-medium tracking-[-0.01em] text-ink">Detected events</h2>
        <div aria-hidden className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          {Array.from({ length: 6 }, (_, i) => (
            <Bone key={i} className="h-[66px]" style={{ borderRadius: 22 }} />
          ))}
        </div>
        <div className="mt-5 min-h-0 flex-1 overflow-hidden">
          <RowBones n={10} h={[130, 100, 100, 100]} headH={0} cols={1} />
        </div>
      </SizedCard>
      <SizedCard label="Loading sources and coverage" h={[1365, 805, 821, 821]} className={PAD}>
        <h2 className="text-[17px] font-medium tracking-[-0.01em] text-ink">
          Sources and coverage
        </h2>
        <TextBone w="90%" size={14} className="mt-4" />
        <TextBlock h={[1000, 600, 600, 600]} lines={14} size={14} />
      </SizedCard>
    </>
  );
}

/** Title and intro of the Incidents page: static, shared by the page and its loading state. */
export function IncidentsHeader() {
  return (
    <PageHeader
      exports={false}
      title="Incidents"
      subtitle="Documented incidents, each with its sources and the date we verified it"
    />
  );
}
