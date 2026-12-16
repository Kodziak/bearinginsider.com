'use client';

import { impliedPointsApy } from '@bearing/core/rates';
import { useState, useSyncExternalStore } from 'react';

export interface PointsRow {
  label: string;
  perDay: number;
  tvlUsd: number | null;
}

const KEY = 'bearing_ink_fdv';

/** "1b", "500m", "1,000,000,000" to USD; null when it does not parse. */
function parseUsd(s: string): number | null {
  const m = s
    .trim()
    .toLowerCase()
    .replace(/[$,\s]/g, '')
    .match(/^(\d+(?:\.\d+)?)([kmb]?)$/);
  if (!m) return null;
  const mult = { '': 1, k: 1e3, m: 1e6, b: 1e9 }[m[2] as '' | 'k' | 'm' | 'b'];
  const v = Number(m[1]) * mult;
  return v > 0 ? v : null;
}

const compactUsd = (v: number) =>
  `$${new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(v)}`;

/**
 * Tydro's INK APY calculator, reproduced: the reader enters an INK valuation, and each points
 * campaign is shown as the APY it would be worth at that valuation. Empty until a value is
 * entered; we never pick a valuation and never add the result to a total.
 */
export function PointsCalculator({ rows }: { rows: PointsRow[] }) {
  // The saved valuation is read after hydration (server renders the empty field).
  const saved = useSyncExternalStore(
    () => () => {},
    () => localStorage.getItem(KEY) ?? '',
    () => '',
  );
  const [typed, setText] = useState<string | null>(null);
  const text = typed ?? saved;
  const fdv = parseUsd(text);
  const usable = rows.filter((r) => r.tvlUsd);
  if (!usable.length) return null;

  return (
    <div className="mt-5 rounded-2xl bg-tile p-3 sm:p-4">
      <label className="flex flex-wrap items-center justify-between gap-3 text-[14px]">
        <span className="text-ink">INK valuation (FDV)</span>
        <span className="flex items-center gap-2">
          <input
            inputMode="decimal"
            placeholder="e.g. 1B"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (parseUsd(e.target.value)) localStorage.setItem(KEY, e.target.value);
              else if (!e.target.value) localStorage.removeItem(KEY);
            }}
            className="min-h-11 w-32 rounded-full border border-rule bg-surface px-2 py-1.5 text-right font-mono text-[16px] tabular-nums outline-none focus:border-ink md:text-[14px] lg:min-h-0"
          />
          {fdv ? (
            <span className="text-[12px] text-faint tabular-nums">
              INK ${(fdv / 1e9).toFixed(fdv < 1e8 ? 4 : 2)}
            </span>
          ) : null}
        </span>
      </label>
      <dl className="mt-3 divide-y divide-rule text-[14px]">
        {usable.map((r) => {
          const apy = fdv ? impliedPointsApy(r, fdv) : null;
          return (
            <div key={r.label} className="flex items-baseline justify-between gap-4 py-2">
              <dt className="text-muted">{r.label}</dt>
              <dd className="font-mono text-ink tabular-nums">
                {apy === null ? '—' : `${(apy * 100).toFixed(2)}%`}
              </dd>
            </div>
          );
        })}
      </dl>
      <p className="mt-3 text-[12px] text-muted">
        Hypothetical, not a yield. Uses Tydro&rsquo;s own calculator: one point counted as one INK,
        1B INK supply, the campaign&rsquo;s daily points over the TVL Merkl counts as eligible,
        compounded daily.{fdv ? ` At ${compactUsd(fdv)} FDV.` : ''} The one-to-one rate is an
        assumption in Tydro&rsquo;s app, not a published conversion we have verified. Tydro states
        points are discretionary and may carry eligibility requirements. Never added to the net APY.
      </p>
    </div>
  );
}
