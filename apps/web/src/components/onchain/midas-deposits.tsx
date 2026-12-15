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
import type { DepositView } from '@/lib/onchain-facts';
import type { DepositWindow } from '@bearing/core';
import { usd } from '@/lib/format';

function Summary({ label, w }: { label: string; w: DepositWindow }) {
  const share = w.deposits ? (w.request / w.deposits) * 100 : 0;
  return (
    <div className="min-w-0">
      <h3 className="text-[13px] font-medium text-muted">{label}</h3>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-[14px] tabular-nums">
        <dt className="text-muted">Addresses that deposited</dt>
        <dd className="text-right">{int(w.depositors)}</dd>
        <dt className="text-muted">Deposits</dt>
        <dd className="text-right">{int(w.deposits)}</dd>
        <dt className="text-muted">Instant</dt>
        <dd className="text-right">{int(w.instant)}</dd>
        <dt className="text-muted">Request</dt>
        <dd className="text-right">
          {int(w.request)} ({share.toFixed(share < 10 ? 1 : 0)}%)
        </dd>
        <dt className="text-muted">With a fee</dt>
        <dd className="text-right">{int(w.withFee)}</dd>
        <dt className="text-muted">Fees in USDC, USDT, DAI</dt>
        <dd className="text-right">
          {/* No deposit paid a fee: a measured zero, not a missing value. */}
          {w.feeUsdStable !== null ? usd(w.feeUsdStable) : w.withFee === 0 ? usd(0) : '—'}
        </dd>
      </dl>
    </div>
  );
}

/** Midas deposits for one product: who, how, in which token and what fees were charged. */
export function MidasDeposits({
  data,
  bare = false,
}: {
  data: DepositView | null;
  bare?: boolean;
}) {
  const title = 'Deposit detail';
  if (!data) return <NotComputed title={title} bare={bare} />;
  const { product, windowDays } = data;
  if (!product.complete || !product.last90d || !product.allTime) {
    return (
      <FactsCard title={title} bare={bare}>
        <p className="text-[14px] text-muted">
          Hidden while the indexer is still reading this product&apos;s deposit vault history.
        </p>
      </FactsCard>
    );
  }
  const all = product.allTime;
  const recentByToken = new Map(
    product.last90d.tokens.map((t) => [`${t.chainId}:${t.address}`, t]),
  );
  return (
    <FactsCard
      bare={bare}
      title={title}
      subtitle="Deposits into the product's deposit vault by route and token"
    >
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        <Summary label={`Last ${windowDays} days`} w={product.last90d} />
        <Summary label="All time" w={all} />
      </div>
      <h3 className="mt-6 text-[13px] font-medium text-muted">Deposits by token</h3>
      <ScrollTable>
        <thead>
          <tr>
            <th className={th}>Token</th>
            <th className={`${th} ${COL[760]}`}>Deposits, {windowDays} days</th>
            <th className={`${th} ${COL[640]}`}>Deposits, all time</th>
            <th className={th}>Amount, all time</th>
            <th className={`${th} ${COL[520]}`}>Fees, all time</th>
          </tr>
        </thead>
        <tbody>
          {all.tokens.slice(0, 12).map((t) => (
            <tr key={`${t.chainId}:${t.address}`}>
              <td className={td}>
                {t.symbol ? (
                  <span title={t.address}>{t.symbol}</span>
                ) : (
                  <ExplorerLink chainId={t.chainId} address={t.address} />
                )}
                <Fold at={760} label={`Deposits, ${windowDays} days`}>
                  {int(recentByToken.get(`${t.chainId}:${t.address}`)?.deposits ?? 0)}
                </Fold>
                <Fold at={640} label="Deposits, all time">
                  {int(t.deposits)}
                </Fold>
                <Fold at={520} label="Fees, all time">
                  {t.fee > 0 ? units(t.fee) : '0'}
                </Fold>
              </td>
              <td className={`${td} ${COL[760]}`}>
                {int(recentByToken.get(`${t.chainId}:${t.address}`)?.deposits ?? 0)}
              </td>
              <td className={`${td} ${COL[640]}`}>{int(t.deposits)}</td>
              <td className={td}>{units(t.amount)}</td>
              <td className={`${td} ${COL[520]}`}>{t.fee > 0 ? units(t.fee) : '0'}</td>
            </tr>
          ))}
        </tbody>
      </ScrollTable>
      <FactsFooter>
        Method: DepositInstant, DepositRequest and their custom-recipient variants on this
        product&apos;s deposit vault; addresses that deposited are distinct msg.sender addresses
        over the window, including ones that have since redeemed everything, so the all-time count
        is larger than the holder count, which is addresses with a balance now; amounts and fees are
        in units of the token deposited (the fee is charged in that token). Dollar totals add only
        USDC, USDT and DAI at one dollar per unit.
        {all.tokens.length > 12 ? ` Showing 12 of ${all.tokens.length} tokens.` : ''}
      </FactsFooter>
    </FactsCard>
  );
}
