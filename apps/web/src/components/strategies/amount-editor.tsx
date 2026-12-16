'use client';

import { Choice, NumberField } from './fields';
import * as edit from '@/lib/strategy/edit';
import type { Arrow } from '@/lib/strategy/model';
import { change } from './store';
import type { Plan } from './use-plan';

/** How much an arrow carries: a share of the box it leaves, or an amount. */
export function AmountEditor({
  p,
  arrow,
  autoFocus,
}: {
  p: Plan;
  arrow: Arrow;
  autoFocus?: boolean;
}) {
  const st = p.r.arrows.get(arrow.id);
  const out = p.r.boxes.get(arrow.from)?.out ?? 0;
  const symbol = st?.token?.symbol ?? '';
  const pct = arrow.mode === 'pct';
  const set = (patch: Partial<Arrow>) =>
    change((s) => edit.patchArrow(s, arrow.id, patch), `arrow:${arrow.id}`);
  return (
    <div className="flex items-center gap-2">
      <NumberField
        key={arrow.mode}
        autoFocus={autoFocus}
        label={pct ? 'Share in percent' : `Amount of ${symbol}`}
        value={pct ? arrow.value * 100 : arrow.value}
        digits={pct ? 4 : 8}
        max={pct ? 100 : 1e15}
        suffix={pct ? '%' : symbol}
        onChange={(v) => v !== null && set({ value: pct ? v / 100 : v })}
      />
      <Choice
        label="Carry a share or an amount"
        value={arrow.mode}
        options={[
          { value: 'pct', label: '%' },
          { value: 'amount', label: 'Amount' },
        ]}
        onChange={(mode) =>
          mode !== arrow.mode &&
          set({
            mode,
            // The same money, said the other way.
            value:
              mode === 'pct' ? (out > 0 ? Math.min(1, arrow.value / out) : 0) : (st?.units ?? 0),
          })
        }
      />
    </div>
  );
}
