import {
  ExplorerLink,
  FactsCard,
  FactsFooter,
  NotComputed,
  COL,
  Fold,
  ScrollTable,
  int,
  td,
  th,
  units,
} from './parts';
import type { AtomaView } from '@/lib/onchain-facts';
import { date, usd } from '@/lib/format';

const nav = (n: number | null) => (n === null ? '—' : n.toFixed(4));

/** Atoma vault history from its own events: fees, cap changes, upgrades and withdrawal epochs. */
export function AtomaHistory({ data }: { data: AtomaView | null }) {
  const title = 'On-chain history';
  if (!data) return <NotComputed title={title} />;
  const { vault: v } = data;
  if (!v.complete) {
    return (
      <FactsCard title={title}>
        <p className="text-[14px] text-muted">
          Hidden while the indexer is still reading this vault&apos;s history.
        </p>
      </FactsCard>
    );
  }
  const sub = 'mt-6 text-[13px] font-medium text-muted';
  return (
    <FactsCard title={title} subtitle="Events emitted by the vault contract">
      <h3 className="text-[13px] font-medium text-muted">Performance fee charges</h3>
      <p className="mt-1 text-[14px] text-ink tabular-nums">
        {int(v.fees.count)} charges
        {v.fees.first ? ` since ${date(v.fees.first)}` : ''}; {units(v.fees.totalFeeShares)} fee
        shares, worth {usd(v.fees.totalValueUsdc)} at the high-water mark of each charge.
      </p>
      <ScrollTable>
        <thead>
          <tr>
            <th className={th}>Month</th>
            <th className={`${th} ${COL[420]}`}>Charges</th>
            <th className={`${th} ${COL[520]}`}>Fee shares</th>
            <th className={th}>Value at HWM</th>
          </tr>
        </thead>
        <tbody>
          {v.fees.byMonth.map((m) => (
            <tr key={m.month}>
              <td className={td}>
                {m.month}
                <Fold at={420} label="Charges">
                  {int(m.count)}
                </Fold>
                <Fold at={520} label="Fee shares">
                  {units(m.feeShares)}
                </Fold>
              </td>
              <td className={`${td} ${COL[420]}`}>{int(m.count)}</td>
              <td className={`${td} ${COL[520]}`}>{units(m.feeShares)}</td>
              <td className={td}>{usd(m.valueUsdc)}</td>
            </tr>
          ))}
        </tbody>
      </ScrollTable>

      <h3 className={sub}>Deposit cap changes</h3>
      {v.caps.length === 0 ? (
        <p className="mt-1 text-[14px] text-muted">No cap change events.</p>
      ) : (
        <ScrollTable>
          <thead>
            <tr>
              <th className={th}>Date</th>
              <th className={`${th} ${COL[420]}`}>Previous cap</th>
              <th className={th}>New cap</th>
              <th className={`${th} ${COL[520]}`}>Transaction</th>
            </tr>
          </thead>
          <tbody>
            {v.caps.map((c) => (
              <tr key={c.txHash}>
                <td className={td}>
                  {date(c.at)}
                  <Fold at={420} label="Previous cap">
                    {c.oldCap === null ? 'not in data' : usd(c.oldCap)}
                  </Fold>
                  <Fold at={520} label="Transaction">
                    <ExplorerLink chainId={v.chainId} tx={c.txHash} />
                  </Fold>
                </td>
                <td className={`${td} ${COL[420]}`}>
                  {c.oldCap === null ? 'not in data' : usd(c.oldCap)}
                </td>
                <td className={td}>{usd(c.newCap)}</td>
                <td className={`${td} ${COL[520]}`}>
                  <ExplorerLink chainId={v.chainId} tx={c.txHash} />
                </td>
              </tr>
            ))}
          </tbody>
        </ScrollTable>
      )}

      <h3 className={sub}>Implementation upgrades</h3>
      {v.upgrades.length === 0 ? (
        <p className="mt-1 text-[14px] text-muted">No upgrade events.</p>
      ) : (
        <ScrollTable>
          <thead>
            <tr>
              <th className={th}>Date</th>
              <th className={`${th} ${COL[420]}`}>New implementation</th>
              <th className={th}>Transaction</th>
            </tr>
          </thead>
          <tbody>
            {v.upgrades.map((u) => (
              <tr key={u.txHash}>
                <td className={td}>
                  {date(u.at)}
                  <Fold at={420} label="Implementation">
                    <ExplorerLink chainId={v.chainId} address={u.implementation} />
                  </Fold>
                </td>
                <td className={`${td} ${COL[420]}`}>
                  <ExplorerLink chainId={v.chainId} address={u.implementation} />
                </td>
                <td className={td}>
                  <ExplorerLink chainId={v.chainId} tx={u.txHash} />
                </td>
              </tr>
            ))}
          </tbody>
        </ScrollTable>
      )}

      <h3 className={sub}>Withdrawal epochs</h3>
      {v.epochs.length === 0 ? (
        <p className="mt-1 text-[14px] text-muted">No withdrawal requests yet.</p>
      ) : (
        <ScrollTable>
          <thead>
            <tr>
              <th className={th}>Epoch</th>
              <th className={`${th} ${COL[520]}`}>Requests</th>
              <th className={`${th} ${COL[640]}`}>Shares requested</th>
              <th className={`${th} ${COL[760]}`}>Settlement NAV</th>
              <th className={th}>Settled</th>
            </tr>
          </thead>
          <tbody>
            {v.epochs.map((e) => (
              <tr key={e.epoch}>
                <td className={td}>
                  {e.epoch}
                  <Fold at={520} label="Requests">
                    {int(e.requests)}
                  </Fold>
                  <Fold at={640} label="Shares requested">
                    {units(e.requestedShares)}
                  </Fold>
                  <Fold at={760} label="Settlement NAV">
                    {nav(e.settlementNav)}
                  </Fold>
                </td>
                <td className={`${td} ${COL[520]}`}>{int(e.requests)}</td>
                <td className={`${td} ${COL[640]}`}>{units(e.requestedShares)}</td>
                <td className={`${td} ${COL[760]}`}>{nav(e.settlementNav)}</td>
                <td className={td}>{e.settledAt ? date(e.settledAt) : 'not yet'}</td>
              </tr>
            ))}
          </tbody>
        </ScrollTable>
      )}
      <FactsFooter>
        Method: PerformanceFeeCharged (feeShares times newHwm, 12-decimal values),
        MaxTotalAssetsUpdated (the previous cap is the one before it in this log), Upgraded,
        WithdrawalRequested grouped by settlementEpoch and EpochSettled (settlementNav in USDC per
        share). Latest 30 epochs shown.
      </FactsFooter>
    </FactsCard>
  );
}
