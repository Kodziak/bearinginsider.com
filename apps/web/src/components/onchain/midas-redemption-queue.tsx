import {
  ExplorerLink,
  FactsCard,
  FactsFooter,
  NotComputed,
  COL,
  Fold,
  ScrollTable,
  hours,
  int,
  td,
  th,
} from './parts';
import type { RedemptionView } from '@/lib/onchain-facts';
import type { RedemptionStats } from '@bearing/core';

const rows: { label: string; value: (s: RedemptionStats) => string }[] = [
  { label: 'Requests', value: (s) => int(s.requests) },
  { label: 'Approved', value: (s) => int(s.approved) },
  { label: 'Rejected', value: (s) => int(s.rejected) },
  { label: 'Still open', value: (s) => int(s.open) },
  { label: 'Median, request to approval', value: (s) => hours(s.medianHours) },
  { label: '90th percentile', value: (s) => hours(s.p90Hours) },
  { label: 'Oldest open request', value: (s) => hours(s.oldestOpenHours) },
  { label: 'Instant redemptions', value: (s) => int(s.instant) },
];

/**
 * Midas redemption requests for one product: how many, how they ended and how long approval took.
 * Pairing is per vault and requestId; an approval pays the user in the same transaction (except
 * fiat requests, which are marked processed and paid off-chain).
 */
export function MidasRedemptionQueue({
  data,
  bare = false,
}: {
  data: RedemptionView | null;
  bare?: boolean;
}) {
  const title = 'Redemption requests';
  if (!data) return <NotComputed title={title} bare={bare} />;
  const { product, windowDays } = data;
  if (!product.complete || !product.last90d || !product.allTime) {
    return (
      <FactsCard title={title} bare={bare}>
        <p className="text-[14px] text-muted">
          Hidden while the indexer is still reading this product&apos;s redemption vault history.
        </p>
      </FactsCard>
    );
  }
  const recent = product.last90d;
  const all = product.allTime;
  return (
    <FactsCard
      bare={bare}
      title={title}
      subtitle="Requests that wait for an operator, compared with instant redemptions"
    >
      <ScrollTable>
        <thead>
          <tr>
            <th className={th}>Fact</th>
            <th className={th}>Last {windowDays} days</th>
            <th className={`${th} ${COL[520]}`}>All time</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <td className={td}>
                {r.label}
                <Fold at={520} label="All time">
                  {r.value(all)}
                </Fold>
              </td>
              <td className={td}>{r.value(recent)}</td>
              <td className={`${td} ${COL[520]}`}>{r.value(all)}</td>
            </tr>
          ))}
        </tbody>
      </ScrollTable>
      <FactsFooter>
        Method: each RedeemRequest is matched to the first ApproveRequest, SafeApproveRequest or
        RejectRequest with the same requestId on the same vault; hours are block time to block time.
        Timing covers {int(recent.approved)} approved requests in the last {windowDays} days and{' '}
        {int(all.approved)} all time, grouped by request date, so requests still open are not in the
        median yet.
        {all.fiatRequests > 0
          ? ` ${int(all.fiatRequests)} requests ask for fiat payout, which is made off-chain after approval.`
          : ''}{' '}
        Vault{product.vaults.length > 1 ? 's' : ''}:{' '}
        {product.vaults.map((v, i) => (
          <span key={v.address}>
            {i ? ', ' : ''}
            <ExplorerLink chainId={v.chainId} address={v.address} />
          </span>
        ))}
        .
      </FactsFooter>
    </FactsCard>
  );
}
