'use client';

import { HoverTip } from '@/components/hover-tip';
import { asOfLabel } from '@/lib/as-of';
import { RISK_LABEL, type RiskFact, type RiskFacts, type RiskKey } from '@/lib/risk-facts';

/**
 * Risk fact columns of the Vaults table, least important last. `show` is the container width from
 * which the column is on screen; below it `fold` shows the fact under the product name instead,
 * so every fact stays on screen at every width (class strings are literal for Tailwind).
 */
export const RISK_COLS: {
  key: RiskKey;
  label: string;
  align: 'start' | 'end';
  show: string;
  fold: string;
}[] = [
  {
    key: 'holders',
    label: 'Top 10 holders',
    align: 'end',
    show: 'hidden @min-[640px]:table-cell',
    fold: '@min-[640px]:hidden',
  },
  {
    key: 'exit',
    label: 'Exit',
    align: 'start',
    show: 'hidden @min-[760px]:table-cell',
    fold: '@min-[760px]:hidden',
  },
  {
    key: 'control',
    label: 'Admin and timelock',
    align: 'start',
    show: 'hidden @min-[900px]:table-cell',
    fold: '@min-[900px]:hidden',
  },
  {
    key: 'audits',
    label: 'Audits',
    align: 'start',
    show: 'hidden @min-[1000px]:table-cell',
    fold: '@min-[1000px]:hidden',
  },
  {
    key: 'incidents',
    label: 'Incidents',
    align: 'start',
    show: 'hidden @min-[1100px]:table-cell',
    fold: '@min-[1100px]:hidden',
  },
  {
    key: 'price',
    label: 'Price source',
    align: 'start',
    show: 'hidden @min-[1240px]:table-cell',
    fold: '@min-[1240px]:hidden',
  },
];

function Detail({ f }: { f: RiskFact }) {
  return (
    <>
      {f.detail}
      <span className="mt-1 block opacity-70">
        Source: {f.source}
        {f.asOf ? `, as of ${asOfLabel(f.asOf)}` : ''}.
      </span>
    </>
  );
}

/** One fact in a table cell: the short text, with the detail, source and as-of on hover or tap. */
export function RiskCell({
  k,
  f,
  align = 'start',
}: {
  k: RiskKey;
  f: RiskFact;
  align?: 'start' | 'end';
}) {
  return (
    <HoverTip
      align={align}
      wide
      isolate
      ariaLabel={`${RISK_LABEL[k]}: ${f.text}. ${f.detail}`}
      buttonClassName={`min-h-11 text-left text-[13px] leading-snug lg:min-h-0 ${
        f.known ? 'text-ink' : 'text-faint'
      } ${k === 'holders' && f.known ? 'font-mono whitespace-nowrap tabular-nums' : ''}`}
      trigger={f.text}
      content={<Detail f={f} />}
    />
  );
}

/**
 * The facts whose column is off screen at this width, under the product name, as plain text so a
 * phone row stays short. The reasons are on the product page and in the note under the table.
 */
export function RiskFold({ r }: { r: RiskFacts }) {
  return (
    <dl className="mt-1.5 flex flex-col gap-0.5 pl-12 text-[13px] leading-snug">
      {RISK_COLS.map((c) => (
        <div key={c.key} className={`flex flex-wrap items-baseline gap-x-1.5 ${c.fold}`}>
          <dt className="text-muted">{c.label}</dt>
          <dd className={`min-w-0 ${r[c.key].known ? 'text-ink' : 'text-faint'}`}>
            {r[c.key].text}
          </dd>
        </div>
      ))}
    </dl>
  );
}
