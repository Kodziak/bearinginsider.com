import { Card, CardHeader } from '@/components/ui';
import { getLargeTransfers } from '@/lib/transfers';
import { LargeTransfersTable } from './large-transfers-table';

const asOf = (t: number) =>
  `${new Date(t).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'UTC',
  })} UTC`;

/**
 * Largest mints and redemptions of the products BearingInsider indexes, by USD, in size tabs. Wrap in
 * Suspense with `LargeTransfersSkeleton` as the fallback.
 */
export async function LargeTransfers({ days = 7 }: { days?: 7 | 30 }) {
  const data = await getLargeTransfers({ days });
  return (
    <Card className="min-w-0 overflow-hidden">
      <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
        <CardHeader
          title="Largest mints and redemptions"
          subtitle={`Share tokens minted or burned in the last ${days} days, the ten biggest per size, across the ${data.products} products whose transfers we index`}
        />
      </div>
      <LargeTransfersTable rows={data.rows} days={days} />
      <p className="border-t border-rule px-4 py-4 text-[13px] text-muted sm:px-5 lg:px-7">
        On-chain Transfer events · as of {asOf(data.asOf)}. A mint is a transfer from the zero
        address, a redemption a transfer to it. Dollar values use the product’s current TVL per
        token, across {data.products} indexed products. Products without a TVL, or still
        backfilling, are left out. Only Midas, Accountable, Avant and Atoma share tokens are
        indexed, so a large move in a Morpho, Lagoon, Euler, Kamino or Upshift vault does not appear
        here; TVL moves below cover those.
      </p>
    </Card>
  );
}

export { LargeTransfersSkeleton } from '@/components/skeletons/large-transfers';
