'use client';

import { useState } from 'react';
import { Card, CardHeader } from '@/components/ui';
import { asOfLabel, oldest } from '@/lib/as-of';
import { pct } from '@/lib/format';
import { run, type Result } from '@/lib/strategy/engine';
import { HORIZONS, type Strategy } from '@/lib/strategy/model';
import { INPUT, SMALL_BUTTON } from './fields';
import { openStrategy } from './store';
import { dollars, longestExit } from './text';
import type { Plan } from './use-plan';

const CELL = 'px-2 py-3 text-right sm:px-3';
const FIRST = 'pl-4 text-left sm:pl-5 lg:pl-7';
const LAST = 'pr-4 sm:pr-5 lg:pr-7';

const readAt = (r: Result) =>
  oldest(
    ...[...r.boxes.values()]
      .filter((b) => b.counted)
      .flatMap((b) => [(b.place ?? b.pair ?? b.loop)?.asOf, b.token?.priceAt]),
  );

/** The open plan beside another one of this browser: the same figures, in dollars. */
export function Compare({ p, list }: { p: Plan; list: Strategy[] }) {
  const others = list.filter((x) => x.id !== p.s.id);
  const [picked, setPicked] = useState('');
  const other = others.find((x) => x.id === picked) ?? null;
  const o = other ? run(other, p.cat) : null;
  if (!others.length) return null;
  const earned = (r: Result, d: number) => dollars(r.valueAt(d) - r.valueAt(0));
  const nearest = (r: Result) => {
    const l = r.loans.filter((x) => x.debtUsd > 0).toSorted((a, b) => a.buffer - b.buffer)[0];
    if (!l) return 'No loan';
    return l.buffer <= 0 ? 'Over the threshold' : `${pct(l.buffer, 1)} fall`;
  };
  const rows: { name: string; of: (r: Result) => string }[] = [
    { name: 'You start with', of: (r) => dollars(r.startUsd) },
    { name: 'Total net APY', of: (r) => pct(r.netApy) },
    ...HORIZONS.map((d) => ({ name: `Earned in ${d} days`, of: (r: Result) => earned(r, d) })),
    { name: 'Interest paid in a year', of: (r) => dollars(r.borrowCostAt(365)) },
    { name: 'Not placed', of: (r) => dollars(r.freeUsd) },
    { name: 'Nearest liquidation', of: nearest },
    { name: 'Longest exit', of: (r) => longestExit(r).text },
  ];
  const asOf = o ? oldest(readAt(p.r), readAt(o)) : null;
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-end justify-between gap-4 px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
        <CardHeader
          title="Beside another strategy"
          subtitle="The same figures for two of your plans, at today’s rates"
        />
        <label className="w-full text-[13px] text-muted sm:w-[280px]">
          <span className="sr-only">Strategy to compare with</span>
          <select
            value={other ? picked : ''}
            onChange={(e) => setPicked(e.target.value)}
            className={INPUT}
          >
            <option value="">Choose a strategy</option>
            {others.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {other && o ? (
        <>
          <table className="w-full table-fixed text-[14px]">
            <thead>
              <tr className="border-y border-rule bg-wash align-top text-[13px] text-muted">
                <th scope="col" className={`w-[34%] py-3 pr-2 font-medium ${FIRST}`}>
                  <span className="sr-only">Figure</span>
                </th>
                <th scope="col" className={`${CELL} font-medium wrap-anywhere text-ink`}>
                  {p.s.name}
                </th>
                <th scope="col" className={`${CELL} ${LAST} font-medium wrap-anywhere text-ink`}>
                  {other.name}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((x) => (
                <tr key={x.name} className="border-b border-rule align-top last:border-0">
                  <th scope="row" className={`py-3 pr-2 font-normal text-muted ${FIRST}`}>
                    {x.name}
                  </th>
                  <td className={`${CELL} wrap-anywhere text-ink tabular-nums`}>{x.of(p.r)}</td>
                  <td className={`${CELL} ${LAST} wrap-anywhere text-ink tabular-nums`}>
                    {x.of(o)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule px-4 py-4 text-[13px] text-muted sm:px-5 lg:px-7">
            <p className="min-w-0 flex-1 basis-[260px]">
              In dollars, rewards not included. Nearest liquidation is the fall of one loan’s
              collateral against what is owed.
              {asOf ? ` As of ${asOfLabel(asOf)}, the oldest read behind it.` : ''} Sources are
              under Every step of each plan.
            </p>
            <button type="button" onClick={() => openStrategy(other.id)} className={SMALL_BUTTON}>
              Open the other one
            </button>
          </div>
        </>
      ) : null}
    </Card>
  );
}
