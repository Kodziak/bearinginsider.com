import type { ReactNode } from 'react';
import type { AccountableLoanEntry, LoanTerms } from '@bearing/core';
import { ExplorerLink, FactsCard, FactsFooter } from '@/components/onchain/parts';
import { date, num, pct } from '@/lib/format';
import type { AccountableLoanView } from '@/lib/accountable-loans';

const TITLE = 'Loan contract terms';

const th =
  'whitespace-nowrap border-b border-rule px-3 py-2 text-left text-[13px] font-medium text-muted first:pl-0';
const td =
  'border-b border-rule px-3 py-2.5 text-left align-top text-ink first:pl-0 first:text-muted';

interface Row {
  fact: string;
  value: ReactNode;
  /** Getter or event the value comes from. */
  method: string;
}

const day = (s: number) => {
  const d = s / 86_400;
  return d === 1 ? '1 day' : `${num(d, Number.isInteger(d) ? 0 : 1)} days`;
};
const when = (s: number | null) => (s === null ? 'Not set' : date(s * 1000));

function amount(raw: string, l: AccountableLoanEntry): string {
  const v = Number(raw) / 10 ** l.assetDecimals;
  return `${v.toLocaleString('en-US', { maximumFractionDigits: v >= 1000 ? 0 : 2 })} ${l.assetSymbol}`;
}

function termRows(t: LoanTerms, l: AccountableLoanEntry): Row[] {
  const fixed = t.durationSeconds > 0;
  const rows: Row[] = [
    {
      fact: 'Interest rate (annual)',
      value: pct(t.interestRate),
      method: 'loan().interestRate / 1e6',
    },
    {
      fact: 'Interest payment interval',
      value: day(t.interestIntervalSeconds),
      method: 'loan().interestInterval',
    },
    {
      fact: 'Term',
      value: fixed ? day(t.durationSeconds) : 'No fixed term (duration is 0)',
      method: 'loan().duration',
    },
    {
      fact: 'Maturity',
      value: t.maturityAt
        ? date(t.maturityAt * 1000)
        : fixed
          ? 'Not set (no start time yet)'
          : 'None',
      method: 'loan().startTime + loan().duration',
    },
    { fact: 'Loan start', value: when(t.startTime), method: 'loan().startTime' },
    { fact: 'Terms set', value: when(t.termsSetTime), method: 'loan().termsSetTime' },
    {
      fact: 'Terms last updated',
      value: when(t.termsUpdateTime),
      method: 'loan().termsUpdateTime',
    },
    {
      fact: 'Outstanding principal',
      value: amount(t.outstandingPrincipal, l),
      method: 'loan().outstandingPrincipal',
    },
    {
      fact: 'Outstanding interest',
      value: amount(t.outstandingInterest, l),
      method: 'loan().outstandingInterest',
    },
    {
      fact: 'Claimable interest',
      value: amount(t.claimableInterest, l),
      method: 'loan().claimableInterest',
    },
    { fact: 'Drawable funds', value: amount(t.drawableFunds, l), method: 'loan().drawableFunds' },
    { fact: 'Maximum capacity', value: amount(t.maxCapacity, l), method: 'loan().maxCapacity' },
    { fact: 'Minimum capacity', value: amount(t.minCapacity, l), method: 'loan().minCapacity' },
    { fact: 'Minimum deposit', value: amount(t.minDeposit, l), method: 'loan().minDeposit' },
    { fact: 'Minimum redeem', value: amount(t.minRedeem, l), method: 'loan().minRedeem' },
    {
      fact: 'Deposit period',
      value: day(t.depositPeriodSeconds),
      method: 'loan().depositPeriod',
    },
    {
      fact: 'Late interest grace period',
      value: day(t.lateInterestGracePeriodSeconds),
      method: 'loan().lateInterestGracePeriod',
    },
  ];
  if (t.lastPaidTime !== null || l.verification.optional.includes('lastPaidTime')) {
    rows.push({
      fact: 'Last interest payment',
      value: when(t.lastPaidTime),
      method: 'lastPaidTime()',
    });
  }
  if (l.verification.optional.includes('delinquencyStartTime')) {
    rows.push({
      fact: 'Delinquency start',
      value: when(t.delinquencyStartTime),
      method: 'delinquencyStartTime()',
    });
  }
  rows.push(
    {
      fact: 'Borrower',
      value: <ExplorerLink chainId={l.chainId} address={t.borrower} />,
      method: 'borrower()',
    },
    { fact: 'Paused', value: t.paused ? 'Yes' : 'No', method: 'paused()' },
    {
      fact: 'Loan state code',
      value: String(t.loanState),
      method: 'loanState(); the contract ABI does not name the values',
    },
  );
  return rows;
}

function flowRows(l: AccountableLoanEntry): Row[] {
  const f = l.flows;
  if (!f?.complete) return [];
  const upTo = `logs to block ${f.throughBlock.toLocaleString('en-US')}`;
  return [
    {
      fact: 'Drawn in total',
      value: `${amount(f.borrowed, l)} (${f.borrowEvents} draws)`,
      method: `Sum of Borrowed events, ${upTo}`,
    },
    {
      fact: 'Repaid in total',
      value: `${amount(f.repaid, l)} (${f.repayEvents} repayments)`,
      method: `Sum of LoanRepaid events, ${upTo}`,
    },
    {
      fact: 'Interest payment events',
      value:
        f.interestPayments === 0
          ? 'None emitted'
          : `${f.interestPayments} paid, ${amount(f.interestPaid, l)}${f.lastInterestPaidAt ? `, last ${date(f.lastInterestPaidAt * 1000)}` : ''}`,
      method: `InterestPaid events, ${upTo}`,
    },
  ];
}

/**
 * Terms of an Accountable vault's loan contract, read on chain (getters and events of the
 * verified implementation). Each row names the source contract, the getter or event, and the
 * block it was read at.
 */
export function AccountableLoans({ data }: { data: AccountableLoanView | null }) {
  if (!data) {
    return (
      <FactsCard title={TITLE}>
        <p className="text-[14px] text-muted">
          Not read yet. The indexer has not decoded this loan contract.
        </p>
      </FactsCard>
    );
  }
  const { loan: l, block } = data;
  const header = (
    <p className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
      Loan contract <ExplorerLink chainId={l.chainId} address={l.address} />
      {l.verification.contractName ? <span>({l.verification.contractName})</span> : null}
    </p>
  );

  if (!l.terms) {
    return (
      <FactsCard title={TITLE}>
        {header}
        <p className="text-[14px] text-muted">
          {l.verification.status === 'unverified'
            ? 'Terms not decoded. The source of this loan contract is not published on Sourcify, so its getters cannot be matched to an ABI.'
            : l.verification.status === 'unknown'
              ? 'Terms not decoded. The source check against Sourcify did not complete; it is retried hourly.'
              : 'Terms not decoded. The contract getters did not answer at the last read.'}
        </p>
        <FactsFooter>
          Method: Sourcify verification of the implementation behind the loan proxy, checked{' '}
          {date(l.verification.checkedAt)}.
        </FactsFooter>
      </FactsCard>
    );
  }

  const rows = [...termRows(l.terms, l), ...flowRows(l)];
  const asOf = block
    ? `block ${block.blockNumber.toLocaleString('en-US')}, ${new Date(block.blockTime * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC`
    : data.computedAt;
  return (
    <FactsCard title={TITLE} subtitle="Read from the loan contract on chain">
      {header}
      <div className="@container">
        <table className="w-full border-collapse text-[14px] tabular-nums">
          <thead>
            <tr>
              <th className={th}>Fact</th>
              <th className={th}>Value</th>
              <th className={`${th} hidden @min-[860px]:table-cell`}>Source</th>
              <th className={`${th} hidden @min-[640px]:table-cell`}>Method</th>
              <th className={`${th} hidden @min-[1000px]:table-cell`}>As of</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.fact}>
                <td className={td}>
                  {r.fact}
                  <span className="mt-1 block text-[13px] wrap-anywhere text-muted @min-[640px]:hidden">
                    {r.method}
                  </span>
                  <span className="mt-1 block text-[13px] text-muted @min-[860px]:hidden">
                    Source <ExplorerLink chainId={l.chainId} address={l.address} />
                  </span>
                  <span className="block text-[13px] text-muted @min-[1000px]:hidden">
                    As of {asOf}
                  </span>
                </td>
                <td className={`${td} wrap-anywhere`}>{r.value}</td>
                <td className={`${td} hidden @min-[860px]:table-cell`}>
                  <ExplorerLink chainId={l.chainId} address={l.address} />
                </td>
                <td
                  className={`${td} hidden text-[13px] wrap-anywhere text-muted @min-[640px]:table-cell`}
                >
                  {r.method}
                </td>
                <td className={`${td} hidden text-[13px] text-muted @min-[1000px]:table-cell`}>
                  {asOf}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <FactsFooter>
        Method: getters and events of the verified {l.verification.contractName ?? 'loan'}{' '}
        implementation (Sourcify, checked {date(l.verification.checkedAt)}), read in one multicall
        at the block shown. Amounts are in {l.assetSymbol}. Rate is the contract value in 1e6 units;
        Accountable&apos;s API reports the same unit. Totals sum the loan&apos;s logs once the
        indexer has them in full.
      </FactsFooter>
    </FactsCard>
  );
}
