import Link from 'next/link';
import { Avatar } from '@/components/ui';
import { actionTypeLabel, type ActionListRow } from '@/lib/equity-actions';
import { date, initials } from '@/lib/format';

/** What the table needs to name and link a token (from the equity list); missing for unlisted ones. */
export interface ActionToken {
  slug: string;
  name: string;
  logo: string | null;
}

/** Small dollar amounts (a dividend of $0.62) keep their cents. */
const cents = (v: number | null) =>
  v === null
    ? '—'
    : v.toLocaleString('en-US', {
        style: 'currency',
        currency: 'USD',
        maximumFractionDigits: Math.abs(v) < 1 ? 4 : 2,
      });

const rate = (v: number | null) =>
  v === null
    ? null
    : `${(v > 1 ? v : v * 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}%`;

const mult = (v: number | null) =>
  v === null ? '—' : v.toLocaleString('en-US', { maximumFractionDigits: 8 });

const time = (iso: string) => `${iso.slice(11, 16)} UTC`;

/**
 * One row per event. Columns drop by the card's own width (container queries) and fold into the
 * token cell, like vault-table.tsx: multiplier and withholding first, then amounts, then type.
 * The effective date stays on every width.
 */
export function ActionsTable({
  rows,
  tokens,
}: {
  rows: ActionListRow[];
  tokens: ReadonlyMap<string, ActionToken>;
}) {
  return (
    <div className="@container">
      <table className="w-full text-[14px]">
        <thead>
          <tr className="border-y border-rule bg-wash text-left text-[13px] text-muted">
            <th scope="col" className="py-3 pr-3 pl-4 font-medium sm:pl-5 lg:pl-7">
              Token
            </th>
            <th scope="col" className="hidden px-3 py-3 font-medium @min-[560px]:table-cell">
              Type
            </th>
            <th scope="col" className="px-3 py-3 text-right font-medium @min-[560px]:text-left">
              Effective date
            </th>
            <th
              scope="col"
              className="hidden px-3 py-3 text-right font-medium @min-[720px]:table-cell"
            >
              Gross per share
            </th>
            <th
              scope="col"
              className="hidden px-3 py-3 text-right font-medium @min-[720px]:table-cell"
            >
              Net per share
            </th>
            <th
              scope="col"
              className="hidden px-3 py-3 text-right font-medium @min-[900px]:table-cell"
            >
              Withholding
            </th>
            <th
              scope="col"
              className="hidden py-3 pr-4 pl-3 text-right font-medium sm:pr-5 lg:pr-7 @min-[900px]:table-cell"
            >
              Multiplier
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const t = tokens.get(r.symbol.toLowerCase());
            const label = actionTypeLabel(r.type);
            const note = r.status === 'Corrected' ? 'Corrected' : null;
            const wh = rate(r.withholdingTaxRate);
            const hasMult = r.multiplierOld !== null || r.multiplierNew !== null;
            const inner = (
              <>
                <Avatar text={initials(r.symbol)} src={t?.logo} tone="soft" />
                <span className="min-w-0">
                  <span className="block text-[14px] font-medium wrap-anywhere text-ink sm:text-[15px]">
                    {r.symbol}
                  </span>
                  {t ? (
                    <span className="block text-[13px] wrap-anywhere text-muted">{t.name}</span>
                  ) : null}
                  <span className="block text-[13px] text-muted @min-[560px]:hidden">
                    {label}
                    {note ? ` · ${note}` : ''}
                  </span>
                  <span className="mt-0.5 block text-[12px] text-muted @min-[720px]:hidden">
                    {r.grossUsd !== null || r.netUsd !== null
                      ? `Gross ${cents(r.grossUsd)} · net ${cents(r.netUsd)}`
                      : null}
                    {wh ? ` · withholding ${wh}` : ''}
                  </span>
                  {hasMult ? (
                    <span className="block text-[12px] text-muted @min-[900px]:hidden">
                      Multiplier {mult(r.multiplierOld)} → {mult(r.multiplierNew)}
                    </span>
                  ) : null}
                </span>
              </>
            );
            return (
              <tr
                key={r.id}
                className="group relative border-b border-rule last:border-0 hover:bg-wash"
              >
                <td className="py-3.5 pr-3 pl-4 sm:pl-5 lg:pl-7">
                  {t ? (
                    <Link
                      href={`/equities/${t.slug}`}
                      className="flex min-w-0 items-center gap-3 py-0.5 after:absolute after:inset-0 after:content-['']"
                    >
                      {inner}
                    </Link>
                  ) : (
                    <div className="flex min-w-0 items-center gap-3 py-0.5">{inner}</div>
                  )}
                </td>
                <td className="hidden px-3 @min-[560px]:table-cell">
                  <span className="block text-ink">{label}</span>
                  {note ? <span className="block text-[13px] text-muted">{note}</span> : null}
                  {r.fromUnits !== null && r.toUnits !== null ? (
                    <span className="block text-[13px] text-muted">
                      {mult(r.fromUnits)} to {mult(r.toUnits)} units
                    </span>
                  ) : null}
                </td>
                <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums @min-[560px]:text-left">
                  <span className="block text-ink">{date(r.effectiveAt)}</span>
                  <span className="block text-[13px] text-muted">{time(r.effectiveAt)}</span>
                </td>
                <td className="hidden px-3 text-right font-mono tabular-nums @min-[720px]:table-cell">
                  {cents(r.grossUsd)}
                </td>
                <td className="hidden px-3 text-right font-mono tabular-nums @min-[720px]:table-cell">
                  {cents(r.netUsd)}
                </td>
                <td className="hidden px-3 text-right font-mono tabular-nums @min-[900px]:table-cell">
                  {wh ?? '—'}
                </td>
                <td className="hidden py-3 pr-4 pl-3 text-right font-mono whitespace-nowrap tabular-nums sm:pr-5 lg:pr-7 @min-[900px]:table-cell">
                  {hasMult ? (
                    <>
                      {mult(r.multiplierOld)}
                      <span className="text-faint"> → </span>
                      {mult(r.multiplierNew)}
                    </>
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
