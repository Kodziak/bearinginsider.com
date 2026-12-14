import { Card, CardHeader } from '@/components/ui';
import type { ProductEvent } from '@/lib/events';
import { EventFeed } from './event-feed';

/**
 * Events an automatic rule found (APY drops, NAV drops), shown apart from configuration changes.
 * Props only: the page loads them with getDetectedEvents.
 */
export function DetectedEvents({
  events,
  trackedSince,
  nameOf,
  logoOf,
  days,
  recorded,
}: {
  events: ProductEvent[];
  trackedSince: string | null;
  nameOf: (slug: string) => string;
  logoOf?: (slug: string) => string | null;
  days: number;
  /** Window we actually have, e.g. "since we started recording on Dec 5, 2026". */
  recorded?: string;
}) {
  const window = recorded ?? `in the last ${days} days`;
  return (
    <Card>
      <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
        <CardHeader
          title="Detected, unverified"
          subtitle={`Drops found by an automatic rule ${window}`}
        />
      </div>
      {events.length ? (
        <div className="px-4 pb-5 sm:px-5 lg:px-7">
          <EventFeed events={events} trackedSince={trackedSince} nameOf={nameOf} logoOf={logoOf} />
        </div>
      ) : (
        <p className="px-4 pb-6 text-[14px] text-muted sm:px-5 lg:px-7">
          The rules found no APY or NAV drop {window}.
        </p>
      )}
      <p className="border-t border-rule px-4 py-4 text-[13px] text-muted sm:px-5 lg:px-7">
        These come from an automatic rule applied to the data, not from a person or from the
        provider. They are not verified and are not incidents. The Incidents page lists documented
        cases only.
      </p>
    </Card>
  );
}
