import { Card, CardHeader } from '@/components/ui';
import { date, num } from '@/lib/format';
import type { FlowsYear } from '@/lib/vault';

/** Compact amount in the product's own unit: 1.2M, 340K, 12.5. */
function amount(x: number): string {
  const a = Math.abs(x);
  if (a >= 1e9) return `${num(x / 1e9, 2)}B`;
  if (a >= 1e6) return `${num(x / 1e6, 2)}M`;
  if (a >= 1e4) return `${num(x / 1e3, 1)}K`;
  if (a >= 100) return num(x, 0);
  return num(x, 2);
}

// Rounded before signing, so a tiny outflow never prints "−0".
const signed = (x: number) => {
  const text = amount(Math.abs(x));
  return /^[0.,]+$/.test(text) ? text : `${x >= 0 ? '+' : '−'}${text}`;
};
const monthLabel = (ms: number) =>
  new Date(ms).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/**
 * Gross mints and burns per calendar month for the last year. A table, not a chart: twelve rows
 * read faster than twelve pairs of bars and fit the card on a phone.
 */
export function FlowsYearCard({ flows, bare = false }: { flows: FlowsYear; bare?: boolean }) {
  const minted = flows.months.reduce((a, m) => a + m.minted, 0);
  const burned = flows.months.reduce((a, m) => a + m.burned, 0);
  const body = (
    <>
      <div className="@container mt-4">
        <table className="w-full text-[13px] tabular-nums">
          <thead>
            <tr className="border-b border-rule text-left text-[12px] text-muted">
              <th scope="col" className="py-2 pr-3 font-normal whitespace-nowrap">
                Month
              </th>
              <th scope="col" className="py-2 pr-3 text-right font-normal whitespace-nowrap">
                Minted
              </th>
              <th scope="col" className="py-2 pr-3 text-right font-normal whitespace-nowrap">
                Burned
              </th>
              <th scope="col" className="py-2 text-right font-normal whitespace-nowrap">
                Net
              </th>
            </tr>
          </thead>
          <tbody>
            {flows.months.toReversed().map((m) => (
              <tr key={m.month} className="border-b border-rule last:border-b-0">
                <th scope="row" className="py-2.5 pr-3 text-left font-normal">
                  {monthLabel(m.month)}
                </th>
                <td className="py-2.5 pr-3 text-right font-mono whitespace-nowrap">
                  {amount(m.minted)}
                </td>
                <td className="py-2.5 pr-3 text-right font-mono whitespace-nowrap">
                  {amount(m.burned)}
                </td>
                <td className="py-2.5 text-right font-mono whitespace-nowrap">
                  {signed(m.minted - m.burned)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-rule font-medium">
              <th scope="row" className="py-2.5 pr-3 text-left">
                Total
              </th>
              <td className="py-2.5 pr-3 text-right font-mono whitespace-nowrap">
                {amount(minted)}
              </td>
              <td className="py-2.5 pr-3 text-right font-mono whitespace-nowrap">
                {amount(burned)}
              </td>
              <td className="py-2.5 text-right font-mono whitespace-nowrap">
                {signed(minted - burned)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="mt-3 text-[12px] text-muted">
        Source: our indexer, daily share-token mints and burns (Transfer events from and to the zero
        address). {flows.basis}. Last day with data {date(flows.asOf)}.
      </p>
    </>
  );
  if (bare) {
    return (
      <>
        <p className="text-[13px] text-muted">
          Gross mints and burns per calendar month, in {flows.unit}. The current month is to date.
        </p>
        {body}
      </>
    );
  }
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Gross mints and burns, 12 months"
        subtitle={`Per calendar month, in ${flows.unit}. The current month is to date.`}
      />
      {body}
    </Card>
  );
}
