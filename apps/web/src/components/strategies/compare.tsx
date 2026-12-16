'use client';

import { useState } from 'react';
import { Card, CardHeader } from '@/components/ui';
import { asOfLabel, oldest } from '@/lib/as-of';
import type { Result } from '@/lib/strategy/engine';
import type { Strategy } from '@/lib/strategy/model';
import { PLANS_COMPARED, COMPARE_ROWS, readAt, runOf } from './figures';
import type { Plan } from './use-plan';

const CELL = 'px-2 py-3 text-right sm:px-3';
const FIRST = 'pl-4 text-left sm:pl-5 lg:pl-7';
const LAST = 'pr-4 sm:pr-5 lg:pr-7';

export interface Entry {
  s: Strategy;
  r: Result;
}

/**
 * Plans side by side with the same figures, in dollars. Two plans are a table at any width; three
 * or four are a table only where the card is wide enough, below that each figure lists the plans
 * under it. Either way nothing scrolls sideways. No column is marked as the better one.
 */
export function CompareTable({ entries }: { entries: Entry[] }) {
  const many = entries.length > 2;
  const asOf = oldest(...entries.map((e) => readAt(e.r)));
  return (
    <div className="@container">
      <table
        className={`w-full table-fixed text-[14px] ${many ? 'hidden @min-[720px]:table' : ''}`}
      >
        <thead>
          <tr className="border-y border-rule bg-wash align-top text-[13px] text-muted">
            <th scope="col" className={`w-[28%] py-3 pr-2 font-medium ${FIRST}`}>
              <span className="sr-only">Figure</span>
            </th>
            {entries.map((e, i) => (
              <th
                key={e.s.id}
                scope="col"
                className={`${CELL} ${i === entries.length - 1 ? LAST : ''} font-medium wrap-anywhere text-ink`}
              >
                {e.s.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {COMPARE_ROWS.map((x) => (
            <tr key={x.name} className="border-b border-rule align-top last:border-0">
              <th scope="row" className={`py-3 pr-2 font-normal text-muted ${FIRST}`}>
                {x.name}
              </th>
              {entries.map((e, i) => (
                <td
                  key={e.s.id}
                  className={`${CELL} ${i === entries.length - 1 ? LAST : ''} wrap-anywhere text-ink tabular-nums`}
                >
                  {x.of(e.r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {many ? (
        <dl className="border-y border-rule @min-[720px]:hidden">
          {COMPARE_ROWS.map((x) => (
            <div key={x.name} className="border-b border-rule px-4 py-3 last:border-0 sm:px-5">
              <dt className="text-[13px] text-muted">{x.name}</dt>
              {entries.map((e) => (
                <dd key={e.s.id} className="mt-1 flex justify-between gap-4 text-[14px] text-ink">
                  <span className="min-w-0 wrap-anywhere text-muted">{e.s.name}</span>
                  <span className="shrink-0 text-right tabular-nums">{x.of(e.r)}</span>
                </dd>
              ))}
            </div>
          ))}
        </dl>
      ) : null}
      <p className="px-4 py-4 text-[13px] text-muted sm:px-5 lg:px-7">
        At today’s rates, in dollars, rewards not included. Nearest liquidation is the fall of one
        loan’s collateral against what is owed.
        {asOf ? ` As of ${asOfLabel(asOf)}, the oldest read behind these figures.` : ''} Sources are
        under Every step of each plan.
      </p>
    </div>
  );
}

/** The open plan beside others of this browser, up to three more. */
export function Compare({ p, list }: { p: Plan; list: Strategy[] }) {
  const others = list.filter((x) => x.id !== p.s.id);
  const [picked, setPicked] = useState<string[]>([]);
  if (!others.length) return null;
  const chosen = others.filter((x) => picked.includes(x.id));
  const full = chosen.length >= PLANS_COMPARED - 1;
  const entries: Entry[] = [{ s: p.s, r: p.r }, ...chosen.map((s) => ({ s, r: runOf(s, p.cat) }))];
  return (
    <Card className="overflow-hidden">
      <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
        <CardHeader
          title="Beside other strategies"
          subtitle={`The same figures for ${PLANS_COMPARED} of your plans at most, at today’s rates`}
        />
        <fieldset className="mt-3">
          <legend className="sr-only">Strategies to compare with</legend>
          <ul className="flex flex-wrap gap-2">
            {others.map((x) => {
              const on = picked.includes(x.id);
              return (
                <li key={x.id}>
                  <label
                    className={`flex min-h-11 max-w-full cursor-pointer items-center gap-2 rounded-full border px-3.5 text-[13px] text-ink md:min-h-9 ${on ? 'border-ink' : 'border-rule'} ${!on && full ? 'cursor-not-allowed text-faint' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={!on && full}
                      onChange={() =>
                        setPicked(on ? picked.filter((i) => i !== x.id) : [...picked, x.id])
                      }
                      className="size-4 shrink-0 accent-accent"
                    />
                    <span className="min-w-0 truncate">{x.name}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </fieldset>
      </div>
      {chosen.length ? <CompareTable entries={entries} /> : null}
    </Card>
  );
}
