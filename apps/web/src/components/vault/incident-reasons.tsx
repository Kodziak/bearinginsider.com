import { curatedIncidentsForProduct } from '@bearing/core';
import Link from 'next/link';
import { Card } from '@/components/ui';
import { date } from '@/lib/format';

/**
 * Why a documented incident is listed on this product, where its title names another party
 * (Stream Finance on mHYPER). From the curated record, in its sources' terms. Nothing when no
 * incident gives a reason for this product.
 */
export function IncidentReasons({ slug }: { slug: string }) {
  const rows = curatedIncidentsForProduct(slug).flatMap((i) => {
    const reason = i.productReasons?.[slug];
    return reason ? [{ i, reason }] : [];
  });
  if (rows.length === 0) return null;
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <h2 className="text-[15px] font-medium text-ink">Why these incidents are listed here</h2>
      <ul className="mt-3 flex flex-col gap-3">
        {rows.map(({ i, reason }) => (
          <li key={i.id} className="text-[14px] text-muted">
            <span className="text-ink">{i.title}</span>, {date(i.date)}. {reason}{' '}
            <Link href={`/incidents#${i.id}`} className="text-accent hover:underline">
              Sources
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
