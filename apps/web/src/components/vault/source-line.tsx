import { Pill } from '@/components/ui';
import { date, num } from '@/lib/format';
import { sourceIsStale, type FigureSource } from './figure-source';

const DAY_MS = 86_400_000;

/**
 * "as of Dec 11, 2026" for a figure, with an amber stale badge and the rule behind it when the
 * figure is older than its stale age. The rule is printed, not hidden behind a hover.
 */
export function AsOf({ source, now }: { source: FigureSource; now: number }) {
  if (source.asOf === null) return <>as of unknown</>;
  const stale = sourceIsStale(source, now);
  const ageDays = (now - new Date(source.asOf).getTime()) / DAY_MS;
  return (
    <>
      as of {date(source.asOf)}
      {stale ? (
        <>
          {' '}
          <Pill tone="stale">Stale</Pill>{' '}
          <span className="text-stale">
            {num(ageDays, 1)} days old at this read, {source.staleAfter?.rule ?? 'past its age'}
          </span>
        </>
      ) : null}
    </>
  );
}
