'use client';

import { StepChart, type StepPoint } from './step-chart';

const day = (t: number) =>
  new Date(t).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });

const pct = (v: number) =>
  `${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;

const mult = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 4 });

/** Shares held as a percent of circulating, one point per UTC day. */
export function ReserveRatioChart({
  points,
  symbol,
}: {
  /** UTC midnight (ms) and the ratio in percent. */
  points: { t: number; v: number }[];
  symbol: string;
}) {
  const since = points[0] ? ` We have recorded it since ${day(points[0].t)}.` : '';
  return (
    <StepChart
      points={points as StepPoint[]}
      format={pct}
      holdMs={86_400_000}
      minRange={1}
      ariaLabel={`Shares held per token in circulation for ${symbol}, as a percent, last 90 days`}
      emptyText={`Not enough history yet. The chart appears once two days are recorded.${since}`}
    />
  );
}

/** The rebasing multiplier over time as a step line. */
export function MultiplierChart({
  points,
  symbol,
}: {
  points: { t: number; v: number }[];
  symbol: string;
}) {
  return (
    <StepChart
      points={points as StepPoint[]}
      format={mult}
      ariaLabel={`Multiplier of ${symbol} over time, from Backed's corporate actions`}
      emptyText="No multiplier changes to chart."
    />
  );
}
