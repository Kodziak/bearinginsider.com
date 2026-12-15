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
import type { CadenceView } from '@/lib/onchain-facts';
import { CHAIN_SHORT, date } from '@/lib/format';

/** How often the product's NAV feed was actually updated on chain. Observed, not a heartbeat. */
export function NavCadence({ data }: { data: CadenceView | null }) {
  const title = 'NAV update cadence';
  if (!data) return <NotComputed title={title} />;
  const feeds = data.feeds.filter((f) => f.complete && f.last90d && f.allTime);
  // Feeds left out are named, so a missing chain is not read as a feed without updates.
  const pending = data.feeds.filter((f) => !feeds.includes(f));
  if (feeds.length === 0) {
    return (
      <FactsCard title={title}>
        <p className="text-[14px] text-muted">
          Hidden while the indexer is still reading the feed history.
        </p>
      </FactsCard>
    );
  }
  const w = data.windowDays;
  return (
    <FactsCard title={title} subtitle="Observed spacing of price updates on the NAV feed">
      <ScrollTable>
        <thead>
          <tr>
            <th className={th}>Feed</th>
            <th className={th}>Last update</th>
            <th className={`${th} ${COL[520]}`}>Updates, {w} days</th>
            <th className={`${th} ${COL[640]}`}>Median gap, {w} days</th>
            <th className={`${th} ${COL[760]}`}>Longest gap, {w} days</th>
            <th className={`${th} ${COL[880]}`}>Median gap, all time</th>
            <th className={`${th} ${COL[1000]}`}>Longest gap, all time</th>
          </tr>
        </thead>
        <tbody>
          {feeds.map((f) => (
            <tr key={`${f.chainId}:${f.address}`}>
              <td className={td}>
                {CHAIN_SHORT[f.chainId] ?? f.chainId}{' '}
                <ExplorerLink chainId={f.chainId} address={f.address} />
                <Fold at={520} label={`Updates, ${w} days`}>
                  {int(f.last90d!.updates)}
                </Fold>
                <Fold at={640} label={`Median gap, ${w} days`}>
                  {hours(f.last90d!.medianIntervalHours)}
                </Fold>
                <Fold at={760} label={`Longest gap, ${w} days`}>
                  {hours(f.last90d!.longestGapHours)}
                </Fold>
                <Fold at={880} label="Median gap, all time">
                  {hours(f.allTime!.medianIntervalHours)}
                </Fold>
                <Fold at={1000} label="Longest gap, all time">
                  {hours(f.allTime!.longestGapHours)}
                </Fold>
              </td>
              <td className={td}>{f.lastUpdateAt ? date(f.lastUpdateAt) : '—'}</td>
              <td className={`${td} ${COL[520]}`}>{int(f.last90d!.updates)}</td>
              <td className={`${td} ${COL[640]}`}>{hours(f.last90d!.medianIntervalHours)}</td>
              <td className={`${td} ${COL[760]}`}>{hours(f.last90d!.longestGapHours)}</td>
              <td className={`${td} ${COL[880]}`}>{hours(f.allTime!.medianIntervalHours)}</td>
              <td className={`${td} ${COL[1000]}`}>{hours(f.allTime!.longestGapHours)}</td>
            </tr>
          ))}
        </tbody>
      </ScrollTable>
      <FactsFooter>
        Method: gaps between consecutive price updates, by block time. This describes what happened;
        the feed publishes no guaranteed update interval. All time covers{' '}
        {int(Math.max(...feeds.map((f) => f.allTime!.updates)))} updates on the busiest feed.
        {pending.length
          ? ` Not shown while the indexer reads their history: ${pending
              .map((f) => `${CHAIN_SHORT[f.chainId] ?? f.chainId} feed`)
              .join(', ')}.`
          : ''}
      </FactsFooter>
    </FactsCard>
  );
}
