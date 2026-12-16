'use client';

import { CornerDownRight } from 'lucide-react';
import { stacked } from '@/lib/strategy/edit';
import { BoxBody, NextStep } from './box-card';
import { units } from './text';
import { nameOf, type Plan } from './use-plan';

/** The same strategy without a board: each box under the one that feeds it. */
export function Stack({ p }: { p: Plan }) {
  return (
    <ul className="flex flex-col gap-2">
      {stacked(p.s).map(({ box, depth, arrow, also }) => {
        const st = arrow ? p.r.arrows.get(arrow.id) : undefined;
        return (
          // Indents stop growing after four steps, or a long plan would run off a phone.
          <li key={box.id} style={{ paddingLeft: Math.min(depth, 4) * 14 }}>
            {arrow ? (
              <p className="flex items-center gap-1.5 pt-1 pb-1.5 text-[12px] text-muted tabular-nums">
                <CornerDownRight size={14} aria-hidden className="shrink-0" />
                <span className="truncate">
                  {units(st?.units ?? 0)} {st?.token?.symbol}{' '}
                  {st?.pledge ? 'as collateral from' : 'from'} {nameOf(p, arrow.from)}
                  {also.length ? `, and ${also.map((a) => nameOf(p, a.from)).join(', ')}` : ''}
                </span>
              </p>
            ) : null}
            <div className="rounded-2xl border border-rule bg-surface">
              <button
                type="button"
                onClick={() => p.select({ type: 'box', id: box.id })}
                className="block w-full p-3 text-left"
                aria-label={`Edit ${nameOf(p, box.id)}`}
              >
                <BoxBody p={p} box={box} />
              </button>
              <NextStep
                p={p}
                id={box.id}
                className="min-h-11 w-full border-t border-rule px-3 text-left"
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
